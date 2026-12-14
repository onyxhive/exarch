use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::SystemTime;

use jiff::Timestamp;
use jiff::tz::TimeZone;
use serde::Serialize;
use serde_json::Value;

use crate::chats::{self, AgentCommand, Chat};
use crate::db::now_millis;
use crate::error::{AppError, AppResult};
use crate::hive::Hive;
use crate::subagents::sidechain_folder;
use crate::transcripts::{self, for_each_line};
use crate::usage::epoch_millis_of;

const MILLIS_PER_DAY: i64 = 24 * 60 * 60 * 1_000;
const BUCKET_MILLIS: i64 = 15 * 60 * 1_000;
const WEEK_DAYS: i64 = 7;
const MONTH_DAYS: i64 = 30;
const TOP_CHAT_COUNT: usize = 10;
const TOKENS_PER_MILLION: f64 = 1_000_000.0;
const FIVE_MINUTE_WRITE_FACTOR: f64 = 1.25;
const ONE_HOUR_WRITE_FACTOR: f64 = 2.0;
const FAST_MODE_FACTOR: f64 = 2.0;
const FAST_SPEED: &str = "fast";
const ASSISTANT_TYPE: &str = "assistant";
const USAGE_MARKER: &str = "\"usage\"";
const TRANSCRIPT_EXTENSION: &str = "jsonl";

struct ModelPrice {
    prefix: &'static str,
    input: f64,
    output: f64,
    cache_read: f64,
}

const MODEL_PRICES: [ModelPrice; 17] = [
    ModelPrice { prefix: "claude-fable-5-2", input: 8.0, output: 40.0, cache_read: 0.20 },
    ModelPrice { prefix: "claude-mythos-5-2", input: 8.0, output: 40.0, cache_read: 0.20 },
    ModelPrice { prefix: "claude-fable-5-1", input: 10.0, output: 50.0, cache_read: 0.25 },
    ModelPrice { prefix: "claude-mythos-5-1", input: 10.0, output: 50.0, cache_read: 0.25 },
    ModelPrice { prefix: "claude-fable-5", input: 10.0, output: 50.0, cache_read: 1.00 },
    ModelPrice { prefix: "claude-mythos-5", input: 10.0, output: 50.0, cache_read: 1.00 },
    ModelPrice { prefix: "claude-opus-5-5", input: 4.0, output: 20.0, cache_read: 0.20 },
    ModelPrice { prefix: "claude-opus-5", input: 5.0, output: 25.0, cache_read: 0.50 },
    ModelPrice { prefix: "claude-opus-4-5", input: 5.0, output: 25.0, cache_read: 0.50 },
    ModelPrice { prefix: "claude-opus-4-6", input: 5.0, output: 25.0, cache_read: 0.50 },
    ModelPrice { prefix: "claude-opus-4-7", input: 5.0, output: 25.0, cache_read: 0.50 },
    ModelPrice { prefix: "claude-opus-4-8", input: 5.0, output: 25.0, cache_read: 0.50 },
    ModelPrice { prefix: "claude-sonnet-5-5", input: 2.0, output: 10.0, cache_read: 0.10 },
    ModelPrice { prefix: "claude-sonnet-5", input: 2.0, output: 10.0, cache_read: 0.20 },
    ModelPrice { prefix: "claude-sonnet-4", input: 3.0, output: 15.0, cache_read: 0.30 },
    ModelPrice { prefix: "claude-haiku-5-5", input: 0.10, output: 0.50, cache_read: 0.01 },
    ModelPrice { prefix: "claude-haiku-4-5", input: 1.0, output: 5.0, cache_read: 0.10 },
];

#[derive(Debug, Default, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Spend {
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cache_write_tokens: u64,
    pub cache_read_tokens: u64,
    pub cost_usd: f64,
}

#[derive(Debug, Default, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WindowSpend {
    pub today: Spend,
    pub week: Spend,
    pub month: Spend,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AccountSpend {
    pub command: AgentCommand,
    #[serde(flatten)]
    pub spend: WindowSpend,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ChatSpend {
    pub chat_id: String,
    pub title: String,
    pub command: AgentCommand,
    #[serde(flatten)]
    pub spend: WindowSpend,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UsageCosts {
    pub generated_at: i64,
    pub today_starts_at: i64,
    pub accounts: Vec<AccountSpend>,
    pub top_chats: Vec<ChatSpend>,
    pub unpriced_models: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Windows {
    pub today_start: i64,
    pub week_start: i64,
    pub month_start: i64,
}

#[derive(Clone, Copy, PartialEq)]
struct FileStamp {
    modified: SystemTime,
    length: u64,
}

#[derive(Default)]
struct FileSpend {
    buckets: BTreeMap<i64, Spend>,
    unpriced_models: BTreeSet<String>,
}

struct MessageUsage {
    at: i64,
    spend: Spend,
    unpriced_model: Option<String>,
}

#[derive(Default)]
pub struct SpendLedger {
    files: Mutex<HashMap<PathBuf, (FileStamp, FileSpend)>>,
}

impl Spend {
    fn add(&mut self, other: &Spend) {
        self.input_tokens += other.input_tokens;
        self.output_tokens += other.output_tokens;
        self.cache_write_tokens += other.cache_write_tokens;
        self.cache_read_tokens += other.cache_read_tokens;
        self.cost_usd += other.cost_usd;
    }

    fn token_total(&self) -> u64 {
        self.input_tokens + self.output_tokens + self.cache_write_tokens + self.cache_read_tokens
    }
}

impl WindowSpend {
    fn add(&mut self, other: &WindowSpend) {
        self.today.add(&other.today);
        self.week.add(&other.week);
        self.month.add(&other.month);
    }

    fn record(&mut self, at: i64, spend: &Spend, windows: &Windows) {
        if at >= windows.today_start {
            self.today.add(spend);
        }
        if at >= windows.week_start {
            self.week.add(spend);
        }
        if at >= windows.month_start {
            self.month.add(spend);
        }
    }
}

impl Windows {
    pub fn at(now: i64, zone: &TimeZone) -> Windows {
        let today_start = Timestamp::from_millisecond(now)
            .ok()
            .and_then(|moment| moment.to_zoned(zone.clone()).start_of_day().ok())
            .map_or(now - now.rem_euclid(MILLIS_PER_DAY), |midnight| midnight.timestamp().as_millisecond());
        Windows {
            today_start,
            week_start: now - WEEK_DAYS * MILLIS_PER_DAY,
            month_start: now - MONTH_DAYS * MILLIS_PER_DAY,
        }
    }
}

fn price_of(model: &str) -> Option<&'static ModelPrice> {
    MODEL_PRICES.iter().filter(|price| model.starts_with(price.prefix)).max_by_key(|price| price.prefix.len())
}

fn count(raw: &Value) -> u64 {
    raw.as_u64().unwrap_or(0)
}

fn cache_writes_of(usage: &Value) -> (u64, u64) {
    let split = &usage["cache_creation"];
    if split.is_object() {
        return (count(&split["ephemeral_5m_input_tokens"]), count(&split["ephemeral_1h_input_tokens"]));
    }
    (count(&usage["cache_creation_input_tokens"]), 0)
}

fn priced_cost(price: &ModelPrice, usage: &Value) -> f64 {
    let (five_minute_writes, one_hour_writes) = cache_writes_of(usage);
    let per_million = count(&usage["input_tokens"]) as f64 * price.input
        + count(&usage["output_tokens"]) as f64 * price.output
        + count(&usage["cache_read_input_tokens"]) as f64 * price.cache_read
        + five_minute_writes as f64 * price.input * FIVE_MINUTE_WRITE_FACTOR
        + one_hour_writes as f64 * price.input * ONE_HOUR_WRITE_FACTOR;
    let speed_factor = if usage["speed"].as_str() == Some(FAST_SPEED) { FAST_MODE_FACTOR } else { 1.0 };
    per_million / TOKENS_PER_MILLION * speed_factor
}

fn spend_of(usage: &Value, price: Option<&ModelPrice>) -> Spend {
    let (five_minute_writes, one_hour_writes) = cache_writes_of(usage);
    Spend {
        input_tokens: count(&usage["input_tokens"]),
        output_tokens: count(&usage["output_tokens"]),
        cache_write_tokens: five_minute_writes + one_hour_writes,
        cache_read_tokens: count(&usage["cache_read_input_tokens"]),
        cost_usd: price.map_or(0.0, |price| priced_cost(price, usage)),
    }
}

fn message_key(line: &Value) -> Option<String> {
    let message_id = line["message"]["id"].as_str()?;
    Some(format!("{message_id}:{}", line["requestId"].as_str().unwrap_or_default()))
}

fn message_usage_of(line: &str) -> Option<(String, MessageUsage)> {
    if !line.contains(USAGE_MARKER) {
        return None;
    }
    let value: Value = serde_json::from_str(line).ok()?;
    if value["type"].as_str() != Some(ASSISTANT_TYPE) {
        return None;
    }
    let model = value["message"]["model"].as_str()?;
    let price = price_of(model);
    let spend = spend_of(&value["message"]["usage"], price);
    if spend.token_total() == 0 {
        return None;
    }
    let at = epoch_millis_of(value["timestamp"].as_str()?)?;
    let unpriced_model = price.is_none().then(|| model.to_string());
    Some((message_key(&value)?, MessageUsage { at, spend, unpriced_model }))
}

fn file_spend_of(messages: HashMap<String, MessageUsage>) -> FileSpend {
    let mut file = FileSpend::default();
    for message in messages.into_values() {
        file.buckets.entry(message.at - message.at.rem_euclid(BUCKET_MILLIS)).or_default().add(&message.spend);
        file.unpriced_models.extend(message.unpriced_model);
    }
    file
}

fn read_file_spend(path: &Path) -> AppResult<FileSpend> {
    let mut messages = HashMap::new();
    for_each_line(path, |line| messages.extend(message_usage_of(line)))?;
    Ok(file_spend_of(messages))
}

fn stamp_of(path: &Path) -> Option<FileStamp> {
    let metadata = std::fs::metadata(path).ok()?;
    Some(FileStamp { modified: metadata.modified().ok()?, length: metadata.len() })
}

fn epoch_millis_of_time(time: SystemTime) -> i64 {
    time.duration_since(SystemTime::UNIX_EPOCH).map_or(0, |elapsed| elapsed.as_millis() as i64)
}

fn window_spend_of(buckets: &BTreeMap<i64, Spend>, windows: &Windows) -> WindowSpend {
    let mut spend = WindowSpend::default();
    let first_bucket = windows.month_start - windows.month_start.rem_euclid(BUCKET_MILLIS);
    for (at, bucket) in buckets.range(first_bucket..) {
        spend.record(*at, bucket, windows);
    }
    spend
}

fn chat_transcripts(transcript: &Path) -> Vec<PathBuf> {
    let sidechains = std::fs::read_dir(sidechain_folder(transcript))
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|extension| extension == TRANSCRIPT_EXTENSION));
    std::iter::once(transcript.to_path_buf()).chain(sidechains).collect()
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl SpendLedger {
    fn chat_spend(&self, transcript: &Path, windows: &Windows, unpriced: &mut BTreeSet<String>) -> WindowSpend {
        let mut total = WindowSpend::default();
        let mut files = locked(&self.files);
        for path in chat_transcripts(transcript) {
            let Some(stamp) = stamp_of(&path) else { continue };
            if epoch_millis_of_time(stamp.modified) < windows.month_start {
                continue;
            }
            let is_current = files.get(&path).is_some_and(|(seen, _)| *seen == stamp);
            if !is_current {
                let Ok(spend) = read_file_spend(&path) else { continue };
                files.insert(path.clone(), (stamp, spend));
            }
            let Some((_, file)) = files.get(&path) else { continue };
            total.add(&window_spend_of(&file.buckets, windows));
            unpriced.extend(file.unpriced_models.iter().cloned());
        }
        total
    }
}

fn top_chats(mut chats: Vec<ChatSpend>) -> Vec<ChatSpend> {
    chats.retain(|chat| chat.spend.month.token_total() > 0);
    chats.sort_by(|left, right| right.spend.month.cost_usd.total_cmp(&left.spend.month.cost_usd));
    chats.truncate(TOP_CHAT_COUNT);
    chats
}

fn account_totals(chats: &[ChatSpend]) -> Vec<AccountSpend> {
    AgentCommand::CLAUDE_ACCOUNTS
        .iter()
        .map(|command| {
            let mut spend = WindowSpend::default();
            chats.iter().filter(|chat| chat.command == *command).for_each(|chat| spend.add(&chat.spend));
            AccountSpend { command: *command, spend }
        })
        .collect()
}

pub(crate) fn usage_costs_of(chats: Vec<ChatSpend>, windows: &Windows, unpriced: BTreeSet<String>) -> UsageCosts {
    UsageCosts {
        generated_at: now_millis(),
        today_starts_at: windows.today_start,
        accounts: account_totals(&chats),
        top_chats: top_chats(chats),
        unpriced_models: unpriced.into_iter().collect(),
    }
}

impl Hive {
    pub fn usage_costs(&self) -> AppResult<UsageCosts> {
        let home = dirs::home_dir().ok_or(AppError::NotFound("home directory"))?;
        let chats: Vec<Chat> = chats::chats(&self.db().connection())?;
        let windows = Windows::at(now_millis(), &TimeZone::system());
        let transcripts = transcripts::by_session_in(&home);
        let mut unpriced = BTreeSet::new();
        let spends = chats
            .into_iter()
            .filter(|chat| AgentCommand::CLAUDE_ACCOUNTS.contains(&chat.command))
            .filter_map(|chat| {
                let transcript = transcripts.get(&chat.session_id)?;
                let spend = self.spend_ledger().chat_spend(transcript, &windows, &mut unpriced);
                Some(ChatSpend { chat_id: chat.id, title: chat.title, command: chat.command, spend })
            })
            .collect();
        Ok(usage_costs_of(spends, &windows, unpriced))
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    const HOUR: i64 = 60 * 60 * 1_000;
    const NOW: i64 = 1_797_000_000_000;

    fn line(id: &str, model: &str, at: &str, usage: Value) -> String {
        json!({"type": "assistant", "requestId": "r", "timestamp": at,
            "message": {"id": id, "model": model, "usage": usage}})
        .to_string()
    }

    fn windows() -> Windows {
        Windows { today_start: NOW - 5 * HOUR, week_start: NOW - 7 * 24 * HOUR, month_start: NOW - 30 * 24 * HOUR }
    }

    fn chat(id: &str, command: AgentCommand, cost_usd: f64) -> ChatSpend {
        let month = Spend { output_tokens: 1, cost_usd, ..Spend::default() };
        ChatSpend {
            chat_id: id.into(),
            title: id.into(),
            command,
            spend: WindowSpend { month, ..WindowSpend::default() },
        }
    }

    #[test]
    fn prices_by_the_longest_matching_model_prefix() {
        assert_eq!(price_of("claude-opus-5-5").map(|price| price.input), Some(4.0));
        assert_eq!(price_of("claude-opus-5").map(|price| price.input), Some(5.0));
        assert_eq!(price_of("claude-sonnet-4-5-20250929").map(|price| price.output), Some(15.0));
        assert_eq!(price_of("claude-fable-5-2").map(|price| price.cache_read), Some(0.20));
        assert!(price_of("<synthetic>").is_none());
    }

    #[test]
    fn costs_each_token_kind_at_its_own_rate_and_doubles_fast_mode() {
        let usage = json!({"input_tokens": 1_000_000, "output_tokens": 1_000_000, "cache_read_input_tokens": 1_000_000,
            "cache_creation": {"ephemeral_5m_input_tokens": 1_000_000, "ephemeral_1h_input_tokens": 1_000_000}});
        let opus = price_of("claude-opus-5-5").unwrap();
        let spend = spend_of(&usage, Some(opus));
        assert_eq!(spend.cache_write_tokens, 2_000_000);
        assert!((spend.cost_usd - (4.0 + 20.0 + 0.20 + 5.0 + 8.0)).abs() < 1e-9);
        let mut fast = usage.clone();
        fast["speed"] = json!("fast");
        assert!((spend_of(&fast, Some(opus)).cost_usd - 2.0 * spend.cost_usd).abs() < 1e-9);
        let legacy = json!({"cache_creation_input_tokens": 1_000_000});
        assert!((spend_of(&legacy, Some(opus)).cost_usd - 5.0).abs() < 1e-9);
    }

    #[test]
    fn counts_each_assistant_message_once_and_skips_empty_or_foreign_lines() {
        let usage = json!({"input_tokens": 10, "output_tokens": 5});
        let lines = [
            line("m1", "claude-opus-5-5", "2026-12-14T10:00:00Z", usage.clone()),
            line("m1", "claude-opus-5-5", "2026-12-14T10:00:01Z", usage.clone()),
            line("m2", "<synthetic>", "2026-12-14T10:00:02Z", json!({"input_tokens": 0, "output_tokens": 0})),
            line("m3", "gpt-unknown", "2026-12-14T10:00:03Z", usage.clone()),
            json!({"type": "user", "message": {"usage": usage}}).to_string(),
            "not json \"usage\"".to_string(),
        ];
        let file = file_spend_of(lines.iter().filter_map(|line| message_usage_of(line)).collect());
        let total = file.buckets.values().fold(Spend::default(), |mut sum, spend| {
            sum.add(spend);
            sum
        });
        assert_eq!((total.input_tokens, total.output_tokens), (20, 10));
        assert_eq!(file.unpriced_models.into_iter().collect::<Vec<_>>(), vec!["gpt-unknown".to_string()]);
    }

    #[test]
    fn sorts_spend_into_today_the_last_seven_days_and_the_last_thirty() {
        let windows = windows();
        let spend = Spend { output_tokens: 1, cost_usd: 1.0, ..Spend::default() };
        let buckets = BTreeMap::from([
            (NOW - HOUR, spend),
            (NOW - 6 * HOUR, spend),
            (NOW - 3 * 24 * HOUR, spend),
            (NOW - 20 * 24 * HOUR, spend),
            (NOW - 40 * 24 * HOUR, spend),
        ]);
        let totals = window_spend_of(&buckets, &windows);
        assert_eq!((totals.today.cost_usd, totals.week.cost_usd, totals.month.cost_usd), (1.0, 3.0, 4.0));
    }

    #[test]
    fn starts_today_at_local_midnight() {
        let zone = TimeZone::fixed(jiff::tz::offset(-5));
        let noon = "2026-12-14T12:00:00-05:00".parse::<Timestamp>().unwrap().as_millisecond();
        let midnight = "2026-12-14T00:00:00-05:00".parse::<Timestamp>().unwrap().as_millisecond();
        let windows = Windows::at(noon, &zone);
        assert_eq!(windows.today_start, midnight);
        assert_eq!(windows.week_start, noon - 7 * 24 * HOUR);
        assert_eq!(windows.month_start, noon - 30 * 24 * HOUR);
    }

    #[test]
    fn totals_each_account_and_ranks_the_costliest_chats() {
        let mut chats: Vec<ChatSpend> =
            (0..12).map(|index| chat(&format!("c{index}"), AgentCommand::Claude, index as f64)).collect();
        chats.push(chat("team", AgentCommand::ClaudeLyxaTeam, 100.0));
        chats.push(ChatSpend { spend: WindowSpend::default(), ..chat("idle", AgentCommand::ClaudeLyxa, 0.0) });
        let costs = usage_costs_of(chats, &windows(), BTreeSet::new());
        let accounts: Vec<(AgentCommand, f64)> =
            costs.accounts.iter().map(|account| (account.command, account.spend.month.cost_usd)).collect();
        assert_eq!(
            accounts,
            vec![(AgentCommand::Claude, 66.0), (AgentCommand::ClaudeLyxa, 0.0), (AgentCommand::ClaudeLyxaTeam, 100.0)]
        );
        let ranked: Vec<&str> = costs.top_chats.iter().map(|chat| chat.chat_id.as_str()).collect();
        assert_eq!(ranked, vec!["team", "c11", "c10", "c9", "c8", "c7", "c6", "c5", "c4", "c3"]);
    }

    #[test]
    fn serializes_windows_flat_for_the_phone() {
        let account = AccountSpend { command: AgentCommand::ClaudeLyxa, spend: WindowSpend::default() };
        let value = serde_json::to_value(account).unwrap();
        assert_eq!(value["command"], "claude-lyxa");
        assert_eq!(value["month"]["costUsd"], 0.0);
        assert_eq!(value["today"]["cacheReadTokens"], 0);
    }
}
