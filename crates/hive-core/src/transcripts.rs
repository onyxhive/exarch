use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::chats;
use crate::error::{AppError, AppResult};
use crate::hive::Hive;
use crate::protocol::{AgentEvent, LineEvent, Source, StreamParser, UserImage};
use crate::runtime::rename_chat;
use crate::side_chats;

const DEFAULT_CONFIG_DIR: &str = ".claude";
const ALTERNATE_CONFIG_PREFIX: &str = ".claude-";
const PROJECTS_DIR: &str = "projects";
const TRANSCRIPT_EXTENSION: &str = "jsonl";
const TITLE_LINE_MARKER: &str = "-title\"";
const DEFAULT_HISTORY_PAGE_EVENTS: usize = 60;
const MIN_HISTORY_PAGE_EVENTS: usize = 1;
const MAX_HISTORY_PAGE_EVENTS: usize = 1000;

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HistoryPageQuery {
    pub chat_id: String,
    pub before: Option<String>,
    pub limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChatImageQuery {
    pub chat_id: String,
    pub line_id: String,
    pub index: usize,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPage {
    pub events: Vec<LineEvent>,
    pub before_cursor: Option<String>,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
enum TitleLine {
    CustomTitle {
        #[serde(rename = "customTitle")]
        custom_title: String,
    },
    AiTitle {
        #[serde(rename = "aiTitle")]
        ai_title: String,
    },
    #[serde(other)]
    Other,
}

#[derive(Default)]
struct SessionTitles {
    custom: Option<String>,
    generated: Option<String>,
}

impl SessionTitles {
    fn record(&mut self, line: &str) {
        if !line.contains(TITLE_LINE_MARKER) {
            return;
        }
        match serde_json::from_str::<TitleLine>(line) {
            Ok(TitleLine::CustomTitle { custom_title }) => self.custom = Some(custom_title),
            Ok(TitleLine::AiTitle { ai_title }) => self.generated = Some(ai_title),
            _ => {}
        }
    }

    fn preferred(self) -> Option<String> {
        self.custom.filter(|title| !title.trim().is_empty()).or(self.generated)
    }
}

fn config_dirs(home: &Path) -> Vec<PathBuf> {
    let alternates = std::fs::read_dir(home)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|entry| entry.file_name().to_string_lossy().starts_with(ALTERNATE_CONFIG_PREFIX))
        .map(|entry| entry.path());
    std::iter::once(home.join(DEFAULT_CONFIG_DIR)).chain(alternates).collect()
}

pub(crate) fn projects_dirs(home: &Path) -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    config_dirs(home)
        .into_iter()
        .filter_map(|config_dir| config_dir.join(PROJECTS_DIR).canonicalize().ok())
        .filter(|projects_dir| seen.insert(projects_dir.clone()))
        .collect()
}

pub fn find_in(home: &Path, session_id: &str) -> Option<PathBuf> {
    uuid::Uuid::parse_str(session_id).ok()?;
    let file_name = format!("{session_id}.{TRANSCRIPT_EXTENSION}");
    projects_dirs(home)
        .into_iter()
        .flat_map(|projects_dir| std::fs::read_dir(projects_dir).into_iter().flatten().flatten())
        .map(|project_dir| project_dir.path().join(&file_name))
        .find(|candidate| candidate.is_file())
}

pub fn by_session_in(home: &Path) -> HashMap<String, PathBuf> {
    projects_dirs(home)
        .into_iter()
        .flat_map(|projects_dir| std::fs::read_dir(projects_dir).into_iter().flatten().flatten())
        .flat_map(|project_dir| std::fs::read_dir(project_dir.path()).into_iter().flatten().flatten())
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|extension| extension == TRANSCRIPT_EXTENSION))
        .filter_map(|path| Some((path.file_stem()?.to_str()?.to_string(), path)))
        .collect()
}

pub fn find(session_id: &str) -> Option<PathBuf> {
    find_in(&dirs::home_dir()?, session_id)
}

pub fn for_each_line(transcript: &Path, mut on_line: impl FnMut(&str)) -> AppResult<()> {
    let mut reader = BufReader::new(std::fs::File::open(transcript)?);
    let mut buffer = Vec::new();
    while reader.read_until(b'\n', &mut buffer)? > 0 {
        on_line(String::from_utf8_lossy(&buffer).trim_end());
        buffer.clear();
    }
    Ok(())
}

pub fn history(transcript: &Path) -> AppResult<Vec<LineEvent>> {
    let mut parser = StreamParser::new(Source::Transcript);
    let mut events = Vec::new();
    for_each_line(transcript, |line| events.extend(parser.parse_line_events(line)))?;
    Ok(events)
}

fn tool_use_id(event: &AgentEvent) -> Option<&str> {
    match event {
        AgentEvent::ToolStarted { tool_use_id, .. }
        | AgentEvent::ToolFinished { tool_use_id, .. }
        | AgentEvent::SubagentStarted { tool_use_id, .. }
        | AgentEvent::SubagentProgress { tool_use_id, .. }
        | AgentEvent::SubagentFinished { tool_use_id, .. } => Some(tool_use_id),
        _ => None,
    }
}

fn last_mention_by_first_mention(events: &[LineEvent]) -> Vec<usize> {
    let mut first_mentions = HashMap::new();
    let mut reach: Vec<usize> = (0..events.len()).collect();
    for (index, event) in events.iter().enumerate() {
        if let Some(id) = tool_use_id(&event.event) {
            let first = *first_mentions.entry(id).or_insert(index);
            reach[first] = index;
        }
    }
    reach
}

fn starts_turn(event: &AgentEvent) -> bool {
    matches!(event, AgentEvent::UserText { .. } | AgentEvent::TurnEnded { .. })
}

fn turn_starts(events: &[LineEvent]) -> Vec<usize> {
    let reach = last_mention_by_first_mention(events);
    let mut furthest_open = 0;
    let mut starts = vec![0];
    for (index, event) in events.iter().enumerate() {
        if index > 0 && starts_turn(&event.event) && furthest_open < index {
            starts.push(index);
        }
        furthest_open = furthest_open.max(reach[index]);
    }
    starts
}

fn decoded_cursor(cursor: &str, event_count: usize) -> AppResult<usize> {
    cursor
        .parse()
        .ok()
        .filter(|end| *end <= event_count)
        .ok_or_else(|| AppError::Invalid("the cursor is not one this hive handed out".into()))
}

fn history_page_limit(requested: Option<usize>) -> usize {
    requested.unwrap_or(DEFAULT_HISTORY_PAGE_EVENTS).clamp(MIN_HISTORY_PAGE_EVENTS, MAX_HISTORY_PAGE_EVENTS)
}

pub fn history_page(mut events: Vec<LineEvent>, before: Option<&str>, limit: usize) -> AppResult<HistoryPage> {
    let end = before.map_or(Ok(events.len()), |cursor| decoded_cursor(cursor, events.len()))?;
    let start = turn_starts(&events[..end]).into_iter().rev().find(|start| end - start >= limit).unwrap_or(0);
    events.truncate(end);
    Ok(HistoryPage { events: events.split_off(start), before_cursor: (start > 0).then(|| start.to_string()) })
}

pub fn image_at(events: Vec<LineEvent>, line_id: &str, index: usize) -> AppResult<UserImage> {
    events
        .into_iter()
        .filter(|event| event.line_id.as_deref() == Some(line_id))
        .find_map(|event| match event.event {
            AgentEvent::UserText { images, .. } => images.into_iter().nth(index),
            _ => None,
        })
        .ok_or(AppError::NotFound("image"))
}

pub fn session_title(transcript: &Path) -> AppResult<Option<String>> {
    let mut titles = SessionTitles::default();
    for_each_line(transcript, |line| titles.record(line))?;
    Ok(titles.preferred())
}

impl Hive {
    pub fn load_chat_history(&self, chat_id: &str) -> AppResult<Vec<LineEvent>> {
        let mut events = self.transcript_history(chat_id)?;
        events.extend(self.runtime().pending_prompts(chat_id));
        Ok(events)
    }

    pub fn load_chat_image(&self, query: &ChatImageQuery) -> AppResult<UserImage> {
        image_at(self.transcript_history(&query.chat_id)?, &query.line_id, query.index)
    }

    fn transcript_history(&self, chat_id: &str) -> AppResult<Vec<LineEvent>> {
        let chat = chats::chat(&self.db().connection(), chat_id)?;
        let Some(transcript) = find(&chat.session_id) else {
            return Ok(Vec::new());
        };
        if let Some(title) = session_title(&transcript)? {
            rename_chat(self, chat_id, &title);
        }
        let events = history(&transcript)?;
        let Some(parent_chat_id) = &chat.parent_chat_id else {
            return Ok(events);
        };
        Ok(side_chats::events_after_fork(events, &self.session_history(parent_chat_id)?))
    }

    fn session_history(&self, chat_id: &str) -> AppResult<Vec<LineEvent>> {
        let session_id = chats::chat(&self.db().connection(), chat_id)?.session_id;
        find(&session_id).map_or_else(|| Ok(Vec::new()), |transcript| history(&transcript))
    }

    pub fn load_chat_history_page(&self, query: &HistoryPageQuery) -> AppResult<HistoryPage> {
        let events = self.load_chat_history(&query.chat_id)?;
        history_page(events, query.before.as_deref(), history_page_limit(query.limit))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::AgentEvent;

    const SESSION: &str = "ef40303a-7b7d-4e3e-b1ec-5bb732289b8a";

    fn scratch_home(name: &str) -> PathBuf {
        let home = std::env::temp_dir().join(format!("exarch-{name}-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&home).unwrap();
        home
    }

    #[test]
    fn finds_transcripts_in_alternate_config_dirs() {
        let home = scratch_home("alternate");
        let project = home.join(".claude-team/projects/-tmp-probe");
        std::fs::create_dir_all(&project).unwrap();
        std::fs::create_dir_all(home.join(".claude/projects")).unwrap();
        std::fs::write(project.join(format!("{SESSION}.jsonl")), "{}\n").unwrap();
        assert_eq!(find_in(&home, SESSION), Some(project.canonicalize().unwrap().join(format!("{SESSION}.jsonl"))));
        assert_eq!(find_in(&home, "6a1f0a3e-0000-4000-8000-000000000000"), None);
    }

    #[test]
    fn indexes_every_transcript_by_its_session_across_config_dirs() {
        let home = scratch_home("by-session");
        let project = home.join(".claude-team/projects/-tmp-probe");
        std::fs::create_dir_all(project.join(SESSION)).unwrap();
        std::fs::write(project.join(format!("{SESSION}.jsonl")), "{}\n").unwrap();
        std::fs::write(project.join("notes.txt"), "x").unwrap();
        let index = by_session_in(&home);
        assert_eq!(index.len(), 1);
        assert_eq!(index.get(SESSION), Some(&project.canonicalize().unwrap().join(format!("{SESSION}.jsonl"))));
    }

    #[test]
    fn visits_a_symlinked_projects_dir_once() {
        let home = scratch_home("symlink");
        std::fs::create_dir_all(home.join(".claude/projects")).unwrap();
        std::fs::create_dir_all(home.join(".claude-alt")).unwrap();
        std::os::unix::fs::symlink(home.join(".claude/projects"), home.join(".claude-alt/projects")).unwrap();
        assert_eq!(projects_dirs(&home).len(), 1);
    }

    #[test]
    fn rebuilds_the_conversation_from_a_transcript() {
        let home = scratch_home("history");
        let transcript = home.join("session.jsonl");
        let lines = [
            r#"{"type":"queue-operation","operation":"enqueue"}"#,
            r#"{"type":"user","uuid":"u1","isSidechain":false,"message":{"role":"user","content":[{"type":"text","text":"hi"}]}}"#,
            r#"{"type":"user","isMeta":true,"message":{"role":"user","content":"<local-command-caveat>"}}"#,
            r#"{"type":"assistant","message":{"id":"m1","content":[{"type":"thinking","thinking":""}]}}"#,
            r#"{"type":"assistant","uuid":"a2","message":{"id":"m1","content":[{"type":"text","text":"ok"}]}}"#,
            r#"{"type":"assistant","message":{"id":"m1","content":[{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"ls"}}]}}"#,
            r#"{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":"x"}]}}"#,
        ];
        std::fs::write(&transcript, lines.join("\n")).unwrap();
        let events = history(&transcript).unwrap();
        assert_eq!(events.len(), 4, "{events:?}");
        assert_eq!(events[0].event, AgentEvent::UserText { text: "hi".into(), images: Vec::new() });
        assert_eq!(events[0].line_id.as_deref(), Some("u1"));
        assert_eq!(events[1].event, AgentEvent::Text { message_id: "m1".into(), text: "ok".into() });
        assert_eq!(events[1].line_id.as_deref(), Some("a2"));
        assert!(matches!(&events[2].event, AgentEvent::ToolStarted { tool_use_id, .. } if tool_use_id == "t1"));
        assert_eq!(events[3].event, AgentEvent::ToolFinished { tool_use_id: "t1".into(), is_error: false });
        assert_eq!(events[3].line_id, None);
    }

    #[test]
    fn finds_an_image_by_its_transcript_line_and_position() {
        let image = |data: &str| UserImage { media_type: "image/png".into(), data_base64: data.into() };
        let events = vec![
            LineEvent {
                event: AgentEvent::Text { message_id: "m1".into(), text: "a".into() },
                line_id: Some("u1".into()),
                happened_at: None,
            },
            LineEvent {
                event: AgentEvent::UserText { text: "look".into(), images: vec![image("AAAA"), image("BBBB")] },
                line_id: Some("u1".into()),
                happened_at: None,
            },
        ];
        assert_eq!(image_at(events.clone(), "u1", 1).unwrap(), image("BBBB"));
        assert!(matches!(image_at(events.clone(), "u1", 2), Err(AppError::NotFound(_))));
        assert!(matches!(image_at(events, "u2", 0), Err(AppError::NotFound(_))));
    }

    fn paged_transcript() -> Vec<LineEvent> {
        let home = scratch_home("paged");
        let transcript = home.join("session.jsonl");
        let lines = [
            r#"{"type":"user","message":{"role":"user","content":"one"}}"#,
            r#"{"type":"assistant","message":{"id":"m1","content":[{"type":"text","text":"a"}]}}"#,
            r#"{"type":"assistant","message":{"id":"m1","content":[{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"ls"}}]}}"#,
            r#"{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":"x"}]}}"#,
            r#"{"type":"user","message":{"role":"user","content":"two"}}"#,
            r#"{"type":"assistant","message":{"id":"m2","content":[{"type":"text","text":"b"}]}}"#,
            r#"{"type":"user","message":{"role":"user","content":"three"}}"#,
            r#"{"type":"assistant","message":{"id":"m3","content":[{"type":"tool_use","id":"t2","name":"Bash","input":{"command":"ls"}}]}}"#,
            r#"{"type":"user","message":{"role":"user","content":[{"type":"text","text":"steer"},{"type":"tool_result","tool_use_id":"t2","content":"y"}]}}"#,
            r#"{"type":"assistant","message":{"id":"m4","content":[{"type":"text","text":"c"}]}}"#,
        ];
        std::fs::write(&transcript, lines.join("\n")).unwrap();
        let events = history(&transcript).unwrap();
        assert_eq!(events.len(), 11, "{events:?}");
        events
    }

    fn user_texts(page: &HistoryPage) -> Vec<&str> {
        page.events
            .iter()
            .filter_map(|event| match &event.event {
                AgentEvent::UserText { text, .. } => Some(text.as_str()),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn starts_with_the_newest_whole_turns() {
        let events = paged_transcript();
        let newest = history_page(events.clone(), None, 1).unwrap();
        assert_eq!(user_texts(&newest), ["three", "steer"]);
        assert_eq!(newest.events[..], events[6..]);
        assert_eq!(newest.before_cursor.as_deref(), Some("6"));
        let wider = history_page(events.clone(), None, 6).unwrap();
        assert_eq!(user_texts(&wider), ["two", "three", "steer"]);
        assert_eq!(history_page(events, None, 100).unwrap().before_cursor, None);
    }

    #[test]
    fn pages_back_to_the_start_without_splitting_a_turn_or_a_tool_call() {
        let events = paged_transcript();
        let middle = history_page(events.clone(), Some("6"), 1).unwrap();
        assert_eq!(user_texts(&middle), ["two"]);
        assert_eq!(middle.before_cursor.as_deref(), Some("4"));
        let oldest = history_page(events.clone(), middle.before_cursor.as_deref(), 1).unwrap();
        assert_eq!(oldest.events[..], events[..4]);
        assert!(matches!(&oldest.events[3].event, AgentEvent::ToolFinished { tool_use_id, .. } if tool_use_id == "t1"));
        assert_eq!(oldest.before_cursor, None);
    }

    #[test]
    fn starts_a_page_at_the_turn_an_automatic_note_began() {
        let transcript = scratch_home("automatic").join("session.jsonl");
        let lines = [
            r#"{"type":"user","message":{"role":"user","content":"one"}}"#,
            r#"{"type":"assistant","message":{"id":"m1","content":[{"type":"text","text":"a"}]}}"#,
            r#"{"type":"user","uuid":"n1","origin":{"kind":"task-notification"},"message":{"role":"user","content":"note"}}"#,
            r#"{"type":"assistant","message":{"id":"m2","content":[{"type":"text","text":"b"}]}}"#,
        ];
        std::fs::write(&transcript, lines.join("\n")).unwrap();
        let newest = history_page(history(&transcript).unwrap(), None, 1).unwrap();
        assert_eq!(newest.events.len(), 2);
        assert!(matches!(newest.events[0].event, AgentEvent::TurnEnded { is_error: false, .. }));
        assert_eq!(newest.events[0].line_id.as_deref(), Some("n1"));
        assert_eq!(newest.before_cursor.as_deref(), Some("2"));
    }

    #[test]
    fn rejects_cursors_it_never_handed_out() {
        let events = paged_transcript();
        assert!(history_page(events.clone(), Some("12"), 1).is_err());
        assert!(history_page(events, Some("later"), 1).is_err());
    }

    #[test]
    fn refuses_a_page_for_an_unknown_chat() {
        let hive = Hive::in_memory(&scratch_home("unknown-chat")).unwrap();
        let query = HistoryPageQuery { chat_id: "nope".into(), ..HistoryPageQuery::default() };
        assert_eq!(hive.load_chat_history_page(&query).unwrap_err().to_string(), "chat not found");
    }

    #[test]
    fn takes_the_title_claude_generated_for_the_session() {
        let home = scratch_home("ai-title");
        let transcript = home.join("session.jsonl");
        std::fs::write(&transcript, include_str!("fixtures/titles.jsonl")).unwrap();
        assert_eq!(session_title(&transcript).unwrap().as_deref(), Some("Nearby stores sorting in src/order.ts"));
    }

    #[test]
    fn prefers_a_custom_name_over_the_generated_title_until_it_is_cleared() {
        let home = scratch_home("custom-title");
        let transcript = home.join("session.jsonl");
        let renamed = r#"{"type":"custom-title","customTitle":"Store sort walkthrough","sessionId":"s"}"#;
        let later_ai = r#"{"type":"ai-title","aiTitle":"Something else","sessionId":"s"}"#;
        std::fs::write(&transcript, [renamed, later_ai].join("\n")).unwrap();
        assert_eq!(session_title(&transcript).unwrap().as_deref(), Some("Store sort walkthrough"));
        let cleared = r#"{"type":"custom-title","customTitle":"","sessionId":"s"}"#;
        std::fs::write(&transcript, [renamed, later_ai, cleared].join("\n")).unwrap();
        assert_eq!(session_title(&transcript).unwrap().as_deref(), Some("Something else"));
    }

    #[test]
    fn has_no_title_before_claude_writes_one() {
        let home = scratch_home("untitled");
        let transcript = home.join("session.jsonl");
        std::fs::write(&transcript, r#"{"type":"user","message":{"role":"user","content":"hi"}}"#).unwrap();
        assert_eq!(session_title(&transcript).unwrap(), None);
    }

    #[test]
    fn rejects_session_ids_that_are_not_uuids() {
        let home = scratch_home("traversal");
        assert_eq!(find_in(&home, "../../etc/passwd"), None);
    }
}
