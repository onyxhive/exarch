use std::thread;
use std::time::Duration;

use jiff::tz::TimeZone;
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use crate::chats::{self, AgentCommand, ChatOptions, NewChat, PermissionMode, Provider};
use crate::db::{new_id, now_millis};
use crate::error::{AppError, AppResult};
use crate::hive::Hive;
use crate::presets::validated_options;
use crate::schedule_timing::{ScheduleTiming, next_run_after, validated_timing};
use crate::workspaces::project;

pub const SCHEDULES_UPDATED: &str = "schedules-updated";
const SCHEDULER_POLL: Duration = Duration::from_secs(15);
const MAX_SCHEDULE_NAME_LENGTH: usize = 80;
const MAX_SCHEDULE_PROMPT_LENGTH: usize = 20_000;
const MAX_RUN_DETAIL_LENGTH: usize = 500;
const MAX_SCHEDULES: i64 = 50;
const STILL_GOING: &str = "the previous run was still going";
const MOMENT_PASSED: &str = "pick a one-time moment that is still ahead";
const CLAUDE_ONLY: &str = "scheduled sessions run Claude accounts only";
const SCHEDULE_COLUMNS: &str = "schedules.id, schedules.name, schedules.enabled, schedules.timing, \
    projects.workspace_id, schedules.project_id, schedules.command, schedules.model, schedules.effort, \
    schedules.permission_mode, schedules.fast_mode, schedules.ultracode, schedules.agent, schedules.prompt, \
    schedules.skip_if_running, schedules.next_run_at, schedules.run_requested, schedules.last_run_at, \
    schedules.last_outcome, schedules.last_chat_id, schedules.last_detail, schedules.created_at, schedules.updated_at";
const SCHEDULE_SOURCE: &str = "schedules JOIN projects ON projects.id = schedules.project_id";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScheduleDraft {
    pub name: String,
    #[serde(rename = "enabled")]
    pub is_enabled: bool,
    pub timing: ScheduleTiming,
    pub project_id: String,
    pub options: ChatOptions,
    pub prompt: String,
    #[serde(rename = "skipIfRunning")]
    pub skips_if_running: bool,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum RunOutcome {
    Started,
    Skipped,
    Failed,
}

impl RunOutcome {
    fn as_str(self) -> &'static str {
        match self {
            RunOutcome::Started => "started",
            RunOutcome::Skipped => "skipped",
            RunOutcome::Failed => "failed",
        }
    }

    fn parse(text: &str) -> RunOutcome {
        match text {
            "started" => RunOutcome::Started,
            "skipped" => RunOutcome::Skipped,
            _ => RunOutcome::Failed,
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleRun {
    pub at: i64,
    pub outcome: RunOutcome,
    pub chat_id: Option<String>,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Schedule {
    pub id: String,
    pub name: String,
    #[serde(rename = "enabled")]
    pub is_enabled: bool,
    pub timing: ScheduleTiming,
    pub workspace_id: String,
    pub project_id: String,
    pub options: ChatOptions,
    pub prompt: String,
    #[serde(rename = "skipIfRunning")]
    pub skips_if_running: bool,
    pub next_run_at: Option<i64>,
    #[serde(skip)]
    pub is_run_requested: bool,
    pub last_run: Option<ScheduleRun>,
    pub created_at: i64,
    pub updated_at: i64,
}

pub(crate) struct Clock {
    pub now: i64,
    pub zone: TimeZone,
}

impl Clock {
    fn system() -> Clock {
        Clock { now: now_millis(), zone: TimeZone::system() }
    }
}

pub(crate) struct Launch {
    pub chat_id: Option<String>,
    pub problem: Option<String>,
}

pub(crate) type Launcher = fn(&Hive, &Schedule) -> Launch;

fn conversion_failure(error: serde_json::Error) -> rusqlite::Error {
    rusqlite::Error::FromSqlConversionFailure(3, rusqlite::types::Type::Text, Box::new(error))
}

fn last_run_from_row(row: &Row<'_>) -> rusqlite::Result<Option<ScheduleRun>> {
    let Some(at) = row.get::<_, Option<i64>>(17)? else { return Ok(None) };
    let outcome = RunOutcome::parse(&row.get::<_, Option<String>>(18)?.unwrap_or_default());
    Ok(Some(ScheduleRun { at, outcome, chat_id: row.get(19)?, detail: row.get(20)? }))
}

fn schedule_from_row(row: &Row<'_>) -> rusqlite::Result<Schedule> {
    let timing = serde_json::from_str(&row.get::<_, String>(3)?).map_err(conversion_failure)?;
    Ok(Schedule {
        id: row.get(0)?,
        name: row.get(1)?,
        is_enabled: row.get(2)?,
        timing,
        workspace_id: row.get(4)?,
        project_id: row.get(5)?,
        options: ChatOptions {
            command: AgentCommand::parse(&row.get::<_, String>(6)?),
            model: row.get(7)?,
            effort: row.get(8)?,
            permission_mode: PermissionMode::parse(&row.get::<_, String>(9)?),
            is_fast_mode: row.get(10)?,
            is_ultracode: row.get(11)?,
            agent: row.get(12)?,
        },
        prompt: row.get(13)?,
        skips_if_running: row.get(14)?,
        next_run_at: row.get(15)?,
        is_run_requested: row.get(16)?,
        last_run: last_run_from_row(row)?,
        created_at: row.get(21)?,
        updated_at: row.get(22)?,
    })
}

fn validated_name(name: &str) -> AppResult<String> {
    let trimmed = name.trim();
    let is_sized = !trimmed.is_empty() && trimmed.chars().count() <= MAX_SCHEDULE_NAME_LENGTH;
    if !is_sized || trimmed.chars().any(char::is_control) {
        return Err(AppError::Invalid(format!(
            "schedule names must be one line of 1 to {MAX_SCHEDULE_NAME_LENGTH} characters"
        )));
    }
    Ok(trimmed.to_string())
}

fn validated_prompt(prompt: &str) -> AppResult<String> {
    let trimmed = prompt.trim();
    if trimmed.is_empty() || trimmed.chars().count() > MAX_SCHEDULE_PROMPT_LENGTH || trimmed.contains('\0') {
        return Err(AppError::Invalid(format!(
            "schedule prompts must be 1 to {MAX_SCHEDULE_PROMPT_LENGTH} characters"
        )));
    }
    Ok(trimmed.to_string())
}

fn validated_schedule_options(options: &ChatOptions) -> AppResult<()> {
    if options.command == AgentCommand::Codex {
        return Err(AppError::Invalid(CLAUDE_ONLY.into()));
    }
    validated_options(options)
}

fn planned_run(timing: &ScheduleTiming, is_enabled: bool, clock: &Clock) -> AppResult<Option<i64>> {
    if !is_enabled {
        return Ok(None);
    }
    let next = next_run_after(timing, clock.now, &clock.zone);
    next.map(Some).ok_or_else(|| AppError::Invalid(MOMENT_PASSED.into()))
}

struct CheckedDraft {
    name: String,
    timing: ScheduleTiming,
    prompt: String,
    next_run_at: Option<i64>,
}

fn checked(connection: &Connection, draft: &ScheduleDraft, clock: &Clock) -> AppResult<CheckedDraft> {
    let name = validated_name(&draft.name)?;
    let prompt = validated_prompt(&draft.prompt)?;
    let timing = validated_timing(&draft.timing)?;
    validated_schedule_options(&draft.options)?;
    project(connection, &draft.project_id)?;
    let next_run_at = planned_run(&timing, draft.is_enabled, clock)?;
    Ok(CheckedDraft { name, timing, prompt, next_run_at })
}

fn timing_json(timing: &ScheduleTiming) -> AppResult<String> {
    serde_json::to_string(timing).map_err(|error| AppError::Invalid(error.to_string()))
}

pub fn schedules(connection: &Connection) -> AppResult<Vec<Schedule>> {
    let mut statement = connection.prepare(&format!(
        "SELECT {SCHEDULE_COLUMNS} FROM {SCHEDULE_SOURCE} ORDER BY schedules.name COLLATE NOCASE, schedules.id"
    ))?;
    let all = statement.query_map([], schedule_from_row)?.collect::<Result<Vec<_>, _>>()?;
    Ok(all)
}

pub fn schedule(connection: &Connection, schedule_id: &str) -> AppResult<Schedule> {
    connection
        .query_row(
            &format!("SELECT {SCHEDULE_COLUMNS} FROM {SCHEDULE_SOURCE} WHERE schedules.id = ?1"),
            [schedule_id],
            schedule_from_row,
        )
        .optional()?
        .ok_or(AppError::NotFound("schedule"))
}

fn ensure_room(connection: &Connection) -> AppResult<()> {
    let count: i64 = connection.query_row("SELECT COUNT(*) FROM schedules", [], |row| row.get(0))?;
    if count >= MAX_SCHEDULES {
        return Err(AppError::Invalid(format!("a hive keeps at most {MAX_SCHEDULES} schedules")));
    }
    Ok(())
}

pub(crate) fn insert_schedule(connection: &Connection, draft: &ScheduleDraft, clock: &Clock) -> AppResult<Schedule> {
    let checked = checked(connection, draft, clock)?;
    ensure_room(connection)?;
    let id = new_id();
    let options = &draft.options;
    connection.execute(
        "INSERT INTO schedules (id, name, enabled, timing, project_id, command, model, effort, permission_mode, \
         fast_mode, ultracode, agent, prompt, skip_if_running, next_run_at, created_at, updated_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?16)",
        params![
            id,
            checked.name,
            draft.is_enabled,
            timing_json(&checked.timing)?,
            draft.project_id,
            options.command.as_str(),
            options.model,
            options.effort,
            options.permission_mode.as_str(),
            options.is_fast_mode,
            options.is_ultracode,
            options.agent,
            checked.prompt,
            draft.skips_if_running,
            checked.next_run_at,
            clock.now
        ],
    )?;
    schedule(connection, &id)
}

pub(crate) fn replace_schedule(
    connection: &Connection,
    schedule_id: &str,
    draft: &ScheduleDraft,
    clock: &Clock,
) -> AppResult<Schedule> {
    let checked = checked(connection, draft, clock)?;
    let options = &draft.options;
    let changed = connection.execute(
        "UPDATE schedules SET name = ?2, enabled = ?3, timing = ?4, project_id = ?5, command = ?6, model = ?7, \
         effort = ?8, permission_mode = ?9, fast_mode = ?10, ultracode = ?11, agent = ?12, prompt = ?13, \
         skip_if_running = ?14, next_run_at = ?15, updated_at = ?16 WHERE id = ?1",
        params![
            schedule_id,
            checked.name,
            draft.is_enabled,
            timing_json(&checked.timing)?,
            draft.project_id,
            options.command.as_str(),
            options.model,
            options.effort,
            options.permission_mode.as_str(),
            options.is_fast_mode,
            options.is_ultracode,
            options.agent,
            checked.prompt,
            draft.skips_if_running,
            checked.next_run_at,
            clock.now
        ],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound("schedule"));
    }
    schedule(connection, schedule_id)
}

pub(crate) fn switch_schedule(
    connection: &Connection,
    schedule_id: &str,
    is_enabled: bool,
    clock: &Clock,
) -> AppResult<Schedule> {
    let current = schedule(connection, schedule_id)?;
    let next_run_at = planned_run(&current.timing, is_enabled, clock)?;
    connection.execute(
        "UPDATE schedules SET enabled = ?2, next_run_at = ?3, updated_at = ?4 WHERE id = ?1",
        params![schedule_id, is_enabled, next_run_at, clock.now],
    )?;
    schedule(connection, schedule_id)
}

fn remove_schedule(connection: &Connection, schedule_id: &str) -> AppResult<()> {
    let removed = connection.execute("DELETE FROM schedules WHERE id = ?1", [schedule_id])?;
    if removed == 0 {
        return Err(AppError::NotFound("schedule"));
    }
    Ok(())
}

fn mark_run_requested(connection: &Connection, schedule_id: &str) -> AppResult<()> {
    let marked = connection.execute("UPDATE schedules SET run_requested = 1 WHERE id = ?1", [schedule_id])?;
    if marked == 0 {
        return Err(AppError::NotFound("schedule"));
    }
    Ok(())
}

fn due_schedules(connection: &Connection, now: i64) -> AppResult<Vec<Schedule>> {
    let mut statement = connection.prepare(&format!(
        "SELECT {SCHEDULE_COLUMNS} FROM {SCHEDULE_SOURCE} \
         WHERE (schedules.enabled = 1 AND schedules.next_run_at <= ?1) OR schedules.run_requested = 1"
    ))?;
    let due = statement.query_map([now], schedule_from_row)?.collect::<Result<Vec<_>, _>>()?;
    Ok(due)
}

fn is_due(schedule: &Schedule, now: i64) -> bool {
    schedule.is_enabled && schedule.next_run_at.is_some_and(|planned| planned <= now)
}

fn following_run(schedule: &Schedule, clock: &Clock) -> Option<i64> {
    let planned = schedule.next_run_at?;
    next_run_after(&schedule.timing, planned, &clock.zone)
        .filter(|next| *next > clock.now)
        .or_else(|| next_run_after(&schedule.timing, clock.now, &clock.zone))
}

fn claim_run(connection: &Connection, schedule: &Schedule, clock: &Clock) -> AppResult<bool> {
    let next_run_at = if is_due(schedule, clock.now) { following_run(schedule, clock) } else { schedule.next_run_at };
    let is_enabled = schedule.is_enabled && next_run_at.is_some();
    let claimed = connection.execute(
        "UPDATE schedules SET next_run_at = ?2, enabled = ?3, run_requested = 0 \
         WHERE id = ?1 AND next_run_at IS ?4 AND enabled = ?5 AND run_requested = ?6",
        params![
            schedule.id,
            next_run_at,
            is_enabled,
            schedule.next_run_at,
            schedule.is_enabled,
            schedule.is_run_requested
        ],
    )?;
    Ok(claimed == 1)
}

fn is_previous_run_going(connection: &Connection, schedule: &Schedule) -> bool {
    let previous = schedule.last_run.as_ref().and_then(|run| run.chat_id.as_deref());
    previous.and_then(|chat_id| chats::chat(connection, chat_id).ok()).is_some_and(|chat| chat.state.is_turn_active())
}

fn shortened(problem: String) -> String {
    problem.chars().take(MAX_RUN_DETAIL_LENGTH).collect()
}

fn skipped_run(schedule: &Schedule, at: i64) -> ScheduleRun {
    let chat_id = schedule.last_run.as_ref().and_then(|run| run.chat_id.clone());
    ScheduleRun { at, outcome: RunOutcome::Skipped, chat_id, detail: Some(STILL_GOING.into()) }
}

fn launched_run(launch: Launch, at: i64) -> ScheduleRun {
    let outcome = if launch.problem.is_some() { RunOutcome::Failed } else { RunOutcome::Started };
    ScheduleRun { at, outcome, chat_id: launch.chat_id, detail: launch.problem.map(shortened) }
}

fn record_run(connection: &Connection, schedule_id: &str, run: &ScheduleRun) -> AppResult<()> {
    connection.execute(
        "UPDATE schedules SET last_run_at = ?2, last_outcome = ?3, last_chat_id = ?4, last_detail = ?5 WHERE id = ?1",
        params![schedule_id, run.at, run.outcome.as_str(), run.chat_id, run.detail],
    )?;
    Ok(())
}

pub(crate) fn new_chat_for(schedule: &Schedule) -> NewChat {
    let options = schedule.options.clone();
    NewChat {
        project_id: schedule.project_id.clone(),
        provider: Provider::Claude,
        command: options.command,
        model: options.model,
        effort: options.effort,
        permission_mode: options.permission_mode,
        is_fast_mode: options.is_fast_mode,
        is_ultracode: options.is_ultracode,
        agent: options.agent,
        title: schedule.name.clone(),
    }
}

fn launch_session(hive: &Hive, schedule: &Schedule) -> Launch {
    let chat = match hive.create_chat(new_chat_for(schedule)) {
        Ok(chat) => chat,
        Err(error) => return Launch { chat_id: None, problem: Some(error.to_string()) },
    };
    let problem = hive.send_message(&chat.id, &schedule.prompt, None).err().map(|error| error.to_string());
    Launch { chat_id: Some(chat.id), problem }
}

impl Hive {
    pub fn list_schedules(&self) -> AppResult<Vec<Schedule>> {
        schedules(&self.db().connection())
    }

    pub fn create_schedule(&self, draft: &ScheduleDraft) -> AppResult<Schedule> {
        let created = insert_schedule(&self.db().connection(), draft, &Clock::system())?;
        self.emit(SCHEDULES_UPDATED, &());
        Ok(created)
    }

    pub fn update_schedule(&self, schedule_id: &str, draft: &ScheduleDraft) -> AppResult<Schedule> {
        let updated = replace_schedule(&self.db().connection(), schedule_id, draft, &Clock::system())?;
        self.emit(SCHEDULES_UPDATED, &());
        Ok(updated)
    }

    pub fn set_schedule_enabled(&self, schedule_id: &str, is_enabled: bool) -> AppResult<Schedule> {
        let switched = switch_schedule(&self.db().connection(), schedule_id, is_enabled, &Clock::system())?;
        self.emit(SCHEDULES_UPDATED, &());
        Ok(switched)
    }

    pub fn delete_schedule(&self, schedule_id: &str) -> AppResult<()> {
        remove_schedule(&self.db().connection(), schedule_id)?;
        self.emit(SCHEDULES_UPDATED, &());
        Ok(())
    }

    pub fn request_schedule_run(&self, schedule_id: &str) -> AppResult<()> {
        mark_run_requested(&self.db().connection(), schedule_id)
    }

    pub fn run_schedule(&self, schedule_id: &str) -> AppResult<Schedule> {
        self.run_schedule_with(schedule_id, now_millis(), launch_session)
    }

    pub fn start_scheduler(&self) {
        let hive = self.clone();
        thread::spawn(move || {
            loop {
                let _ = hive.run_due_schedules(&Clock::system(), launch_session);
                thread::sleep(SCHEDULER_POLL);
            }
        });
    }

    pub(crate) fn run_schedule_with(&self, schedule_id: &str, at: i64, launcher: Launcher) -> AppResult<Schedule> {
        let found = schedule(&self.db().connection(), schedule_id)?;
        self.fire(&found, at, launcher)?;
        self.emit(SCHEDULES_UPDATED, &());
        schedule(&self.db().connection(), schedule_id)
    }

    pub(crate) fn run_due_schedules(&self, clock: &Clock, launcher: Launcher) -> AppResult<()> {
        let due = due_schedules(&self.db().connection(), clock.now)?;
        let mut has_run = false;
        for candidate in &due {
            if !claim_run(&self.db().connection(), candidate, clock)? {
                continue;
            }
            self.fire(candidate, clock.now, launcher)?;
            has_run = true;
        }
        if has_run {
            self.emit(SCHEDULES_UPDATED, &());
        }
        Ok(())
    }

    fn fire(&self, schedule: &Schedule, at: i64, launcher: Launcher) -> AppResult<()> {
        let is_going = schedule.skips_if_running && is_previous_run_going(&self.db().connection(), schedule);
        let run = if is_going { skipped_run(schedule, at) } else { launched_run(launcher(self, schedule), at) };
        record_run(&self.db().connection(), &schedule.id, &run)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex};

    use jiff::civil::DateTime;
    use serde_json::{Value, json};

    use super::*;
    use crate::chats::ChatState;

    const NEW_YORK: &str = "EST5EDT,M3.2.0,M11.1.0";
    const HOUR_MS: i64 = 3_600_000;

    struct Scratch {
        hive: Hive,
        project_id: String,
    }

    fn scratch() -> Scratch {
        let folder = std::env::temp_dir().join(format!("onyx-hive-schedules-{}", new_id()));
        std::fs::create_dir_all(&folder).unwrap();
        let hive = Hive::in_memory(&folder).unwrap();
        let workspace_id = hive.list_workspaces().unwrap()[0].id.clone();
        let project_id = hive.add_project(&workspace_id, &folder).unwrap().id;
        Scratch { hive, project_id }
    }

    fn clock_at(local: &str) -> Clock {
        let zone = TimeZone::posix(NEW_YORK).unwrap();
        let now = local.parse::<DateTime>().unwrap().to_zoned(zone.clone()).unwrap().timestamp().as_millisecond();
        Clock { now, zone }
    }

    fn options() -> Value {
        json!({"command": "claude", "model": "opus", "effort": "high", "permissionMode": "acceptEdits",
            "fastMode": false, "ultracode": false, "agent": ""})
    }

    fn draft_json(project_id: &str, timing: Value) -> Value {
        json!({"name": " Nightly triage ", "enabled": true, "timing": timing, "projectId": project_id,
            "options": options(), "prompt": " Triage new issues ", "skipIfRunning": true})
    }

    fn draft(project_id: &str, timing: Value) -> ScheduleDraft {
        serde_json::from_value(draft_json(project_id, timing)).unwrap()
    }

    fn create(scratch: &Scratch, timing: Value, clock: &Clock) -> Schedule {
        insert_schedule(&scratch.hive.db().connection(), &draft(&scratch.project_id, timing), clock).unwrap()
    }

    fn started_turn(hive: &Hive, schedule: &Schedule) -> Launch {
        let chat = hive.create_chat(new_chat_for(schedule)).unwrap();
        chats::update_state(&hive.db().connection(), &chat.id, ChatState::Running).unwrap();
        Launch { chat_id: Some(chat.id), problem: None }
    }

    fn refused_start(_: &Hive, _: &Schedule) -> Launch {
        Launch { chat_id: None, problem: Some("x".repeat(MAX_RUN_DETAIL_LENGTH * 2)) }
    }

    fn reload(scratch: &Scratch, schedule: &Schedule) -> Schedule {
        self::schedule(&scratch.hive.db().connection(), &schedule.id).unwrap()
    }

    fn chat_count(hive: &Hive) -> usize {
        hive.list_chats().unwrap().len()
    }

    fn finish_chat(hive: &Hive, chat_id: &str) {
        chats::update_state(&hive.db().connection(), chat_id, ChatState::Review).unwrap();
    }

    #[test]
    fn saves_a_schedule_with_its_workspace_and_plans_the_first_run() {
        let scratch = scratch();
        let clock = clock_at("2026-12-14T08:00");
        let created = create(&scratch, json!({"kind": "daily", "time": "09:30"}), &clock);
        assert_eq!(created.name, "Nightly triage");
        assert_eq!(created.prompt, "Triage new issues");
        assert_eq!(created.workspace_id, scratch.hive.list_workspaces().unwrap()[0].id);
        assert_eq!(created.next_run_at, Some(clock_at("2026-12-14T09:30").now));
        let wire = serde_json::to_value(&created).unwrap();
        assert_eq!(wire["options"], options());
        assert_eq!(wire["timing"], json!({"kind": "daily", "time": "09:30"}));
        assert_eq!((wire["enabled"].clone(), wire["skipIfRunning"].clone()), (json!(true), json!(true)));
        assert_eq!(wire["lastRun"], Value::Null);
        assert!(wire.get("isRunRequested").is_none());
    }

    #[test]
    fn refuses_bad_names_prompts_options_projects_and_past_one_time_moments() {
        let scratch = scratch();
        let clock = clock_at("2026-12-14T08:00");
        let daily = json!({"kind": "daily", "time": "09:30"});
        let mut refused = Vec::new();
        for (key, value) in [
            ("name", json!(" ")),
            ("name", json!("a".repeat(MAX_SCHEDULE_NAME_LENGTH + 1))),
            ("name", json!("two\nlines")),
            ("prompt", json!("  ")),
            ("prompt", json!("a".repeat(MAX_SCHEDULE_PROMPT_LENGTH + 1))),
            ("projectId", json!("ghost")),
            ("timing", json!({"kind": "every", "amount": 1, "unit": "minutes"})),
            ("timing", json!({"kind": "once", "at": "2026-12-13T09:00"})),
        ] {
            let mut candidate = draft_json(&scratch.project_id, daily.clone());
            candidate[key] = value;
            refused.push(candidate);
        }
        let mut codex = draft_json(&scratch.project_id, daily.clone());
        codex["options"]["command"] = json!("codex");
        let mut bad_model = draft_json(&scratch.project_id, daily.clone());
        bad_model["options"]["model"] = json!("opus; rm -rf");
        refused.extend([codex, bad_model]);
        for candidate in refused {
            let parsed: ScheduleDraft = serde_json::from_value(candidate.clone()).unwrap();
            let outcome = insert_schedule(&scratch.hive.db().connection(), &parsed, &clock);
            assert!(outcome.is_err(), "{candidate}");
        }
        let mut extra = draft_json(&scratch.project_id, daily);
        extra["path"] = json!("/etc");
        assert!(serde_json::from_value::<ScheduleDraft>(extra).is_err());
        assert!(scratch.hive.list_schedules().unwrap().is_empty());
    }

    #[test]
    fn catches_up_a_repeating_schedule_once_after_downtime_and_keeps_its_cadence() {
        let scratch = scratch();
        let created =
            create(&scratch, json!({"kind": "every", "amount": 2, "unit": "hours"}), &clock_at("2026-12-14T08:00"));
        let after_downtime = clock_at("2026-12-14T17:10");
        scratch.hive.run_due_schedules(&after_downtime, started_turn).unwrap();
        scratch.hive.run_due_schedules(&after_downtime, started_turn).unwrap();
        let caught_up = reload(&scratch, &created);
        assert_eq!(chat_count(&scratch.hive), 1);
        assert_eq!(caught_up.next_run_at, Some(after_downtime.now + 2 * HOUR_MS));
        let last = caught_up.last_run.unwrap();
        assert_eq!((last.at, last.outcome), (after_downtime.now, RunOutcome::Started));
        finish_chat(&scratch.hive, last.chat_id.as_deref().unwrap());
        let on_time = clock_at("2026-12-14T19:10");
        scratch.hive.run_due_schedules(&on_time, started_turn).unwrap();
        assert_eq!(reload(&scratch, &created).next_run_at, Some(on_time.now + 2 * HOUR_MS));
        assert_eq!(chat_count(&scratch.hive), 2);
    }

    #[test]
    fn catches_up_a_daily_schedule_once_and_returns_to_its_wall_clock_time() {
        let scratch = scratch();
        let created = create(&scratch, json!({"kind": "daily", "time": "09:30"}), &clock_at("2026-12-10T08:00"));
        scratch.hive.run_due_schedules(&clock_at("2026-12-14T12:00"), started_turn).unwrap();
        assert_eq!(chat_count(&scratch.hive), 1);
        assert_eq!(reload(&scratch, &created).next_run_at, Some(clock_at("2026-12-15T09:30").now));
    }

    #[test]
    fn skips_a_run_while_the_previous_one_is_still_going_unless_told_not_to() {
        let scratch = scratch();
        let created =
            create(&scratch, json!({"kind": "every", "amount": 1, "unit": "hours"}), &clock_at("2026-12-14T08:00"));
        scratch.hive.run_due_schedules(&clock_at("2026-12-14T09:00"), started_turn).unwrap();
        let first_chat = reload(&scratch, &created).last_run.unwrap().chat_id;
        scratch.hive.run_due_schedules(&clock_at("2026-12-14T10:00"), started_turn).unwrap();
        let skipped = reload(&scratch, &created).last_run.unwrap();
        assert_eq!((skipped.outcome, skipped.chat_id.clone()), (RunOutcome::Skipped, first_chat.clone()));
        assert_eq!(skipped.detail.as_deref(), Some(STILL_GOING));
        assert_eq!(chat_count(&scratch.hive), 1);
        let mut overlapping = draft(&scratch.project_id, json!({"kind": "every", "amount": 1, "unit": "hours"}));
        overlapping.skips_if_running = false;
        replace_schedule(&scratch.hive.db().connection(), &created.id, &overlapping, &clock_at("2026-12-14T10:00"))
            .unwrap();
        scratch.hive.run_due_schedules(&clock_at("2026-12-14T11:00"), started_turn).unwrap();
        let overlapped = reload(&scratch, &created).last_run.unwrap();
        assert_eq!(overlapped.outcome, RunOutcome::Started);
        assert_ne!(overlapped.chat_id, first_chat);
        assert_eq!(chat_count(&scratch.hive), 2);
    }

    #[test]
    fn runs_a_one_time_schedule_once_and_then_switches_it_off() {
        let scratch = scratch();
        let created =
            create(&scratch, json!({"kind": "once", "at": "2026-12-14T09:00"}), &clock_at("2026-12-14T08:00"));
        scratch.hive.run_due_schedules(&clock_at("2026-12-14T08:59"), started_turn).unwrap();
        assert_eq!(chat_count(&scratch.hive), 0);
        scratch.hive.run_due_schedules(&clock_at("2026-12-15T07:00"), started_turn).unwrap();
        scratch.hive.run_due_schedules(&clock_at("2026-12-16T07:00"), started_turn).unwrap();
        let done = reload(&scratch, &created);
        assert_eq!((done.is_enabled, done.next_run_at), (false, None));
        assert_eq!(chat_count(&scratch.hive), 1);
        let reopened =
            switch_schedule(&scratch.hive.db().connection(), &created.id, true, &clock_at("2026-12-16T07:00"));
        assert!(reopened.unwrap_err().to_string().contains(MOMENT_PASSED));
    }

    #[test]
    fn runs_a_requested_schedule_on_the_next_pass_even_when_switched_off() {
        let scratch = scratch();
        let clock = clock_at("2026-12-14T08:00");
        let created = create(&scratch, json!({"kind": "daily", "time": "09:30"}), &clock);
        switch_schedule(&scratch.hive.db().connection(), &created.id, false, &clock).unwrap();
        scratch.hive.request_schedule_run(&created.id).unwrap();
        scratch.hive.run_due_schedules(&clock, started_turn).unwrap();
        scratch.hive.run_due_schedules(&clock, started_turn).unwrap();
        let ran = reload(&scratch, &created);
        assert_eq!((ran.is_enabled, ran.next_run_at, ran.is_run_requested), (false, None, false));
        assert_eq!(chat_count(&scratch.hive), 1);
        assert!(scratch.hive.request_schedule_run("ghost").is_err());
    }

    #[test]
    fn records_a_failed_start_with_a_short_reason_and_keeps_the_plan() {
        let scratch = scratch();
        let created = create(&scratch, json!({"kind": "daily", "time": "09:30"}), &clock_at("2026-12-14T08:00"));
        scratch.hive.run_due_schedules(&clock_at("2026-12-14T09:30"), refused_start).unwrap();
        let failed = reload(&scratch, &created);
        let last = failed.last_run.unwrap();
        assert_eq!((last.outcome, last.chat_id), (RunOutcome::Failed, None));
        assert_eq!(last.detail.unwrap().chars().count(), MAX_RUN_DETAIL_LENGTH);
        assert_eq!(failed.next_run_at, Some(clock_at("2026-12-15T09:30").now));
    }

    #[test]
    fn leaves_a_due_run_to_whoever_claims_it_first() {
        let scratch = scratch();
        let created = create(&scratch, json!({"kind": "daily", "time": "09:30"}), &clock_at("2026-12-14T08:00"));
        let stale = reload(&scratch, &created);
        let clock = clock_at("2026-12-14T09:31");
        assert!(claim_run(&scratch.hive.db().connection(), &stale, &clock).unwrap());
        assert!(!claim_run(&scratch.hive.db().connection(), &stale, &clock).unwrap());
    }

    #[test]
    fn runs_now_on_request_and_starts_a_normal_chat_titled_after_the_schedule() {
        let scratch = scratch();
        let created = create(&scratch, json!({"kind": "daily", "time": "09:30"}), &clock_at("2026-12-14T08:00"));
        let ran = scratch.hive.run_schedule_with(&created.id, 42, started_turn).unwrap();
        let chat_id = ran.last_run.as_ref().and_then(|run| run.chat_id.clone()).unwrap();
        let chat = scratch.hive.get_chat(&chat_id).unwrap().chat;
        assert_eq!((chat.title.as_str(), chat.model.as_str()), ("Nightly triage", "opus"));
        assert_eq!(ran.next_run_at, created.next_run_at);
        assert_eq!(ran.last_run.unwrap().at, 42);
    }

    #[test]
    fn drops_schedules_with_their_project_and_announces_every_change() {
        let scratch = scratch();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let sink = seen.clone();
        scratch.hive.events().subscribe(move |event| sink.lock().unwrap().push(event.name));
        let timing = json!({"kind": "weekly", "days": ["mon", "fri"], "time": "09:30"});
        let created =
            scratch.hive.dispatch("create_schedule", &json!({"draft": draft_json(&scratch.project_id, timing)}));
        let id = created.unwrap()["id"].clone();
        scratch.hive.dispatch("set_schedule_enabled", &json!({"scheduleId": id, "enabled": false})).unwrap();
        let listed = scratch.hive.dispatch("list_schedules", &json!({})).unwrap();
        assert_eq!((listed[0]["enabled"].clone(), listed[0]["nextRunAt"].clone()), (json!(false), Value::Null));
        scratch.hive.dispatch("delete_schedule", &json!({"scheduleId": id})).unwrap();
        assert!(scratch.hive.dispatch("delete_schedule", &json!({"scheduleId": id})).is_err());
        create(&scratch, json!({"kind": "daily", "time": "09:30"}), &clock_at("2026-12-14T08:00"));
        scratch.hive.remove_project(&scratch.project_id).unwrap();
        assert!(scratch.hive.list_schedules().unwrap().is_empty());
        let announced: Vec<&str> =
            seen.lock().unwrap().iter().copied().filter(|name| *name == SCHEDULES_UPDATED).collect();
        assert_eq!(announced.len(), 3);
    }
}
