use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::chats::{self, Chat, ChatState};
use crate::error::AppResult;
use crate::git::validated_id;
use crate::hive::Hive;
use crate::protocol::{AgentEvent, SUMMARY_LENGTH, Source, StreamParser, clipped, moment_of};
use crate::transcripts::{self, for_each_line};

const NOTIFICATION_TAG: &str = "<task-notification>";
const SIDECHAIN_FOLDER: &str = "subagents";
const META_SUFFIX: &str = ".meta.json";
const SIDECHAIN_PREFIX: &str = "agent-";
const TRANSCRIPT_SUFFIX: &str = ".jsonl";
const COMPLETED_STATUS: &str = "completed";
const STOPPED_STATUS: &str = "stopped";

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SubagentStatus {
    Running,
    Completed,
    Failed,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Subagent {
    pub tool_use_id: String,
    pub agent_type: String,
    pub description: String,
    pub status: SubagentStatus,
    pub last_tool: Option<String>,
    pub summary: Option<String>,
    pub started_at: Option<String>,
    pub last_activity_at: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SidechainMeta {
    tool_use_id: String,
    #[serde(default)]
    agent_type: String,
    #[serde(default)]
    description: String,
}

#[derive(Debug, Default)]
struct SidechainActivity {
    last_tool: Option<String>,
    last_text: Option<String>,
    started_at: Option<String>,
    last_activity_at: Option<String>,
}

#[derive(Default)]
struct Roster {
    subagents: Vec<Subagent>,
}

impl Roster {
    fn find(&mut self, tool_use_id: &str) -> Option<&mut Subagent> {
        self.subagents.iter_mut().find(|subagent| subagent.tool_use_id == tool_use_id)
    }

    fn start(&mut self, tool_use_id: &str, agent_type: &str, description: &str) {
        if self.find(tool_use_id).is_some() {
            return;
        }
        self.subagents.push(Subagent {
            tool_use_id: tool_use_id.to_string(),
            agent_type: agent_type.to_string(),
            description: description.to_string(),
            status: SubagentStatus::Running,
            last_tool: None,
            summary: None,
            started_at: None,
            last_activity_at: None,
        });
    }

    fn apply(&mut self, event: &AgentEvent) {
        match event {
            AgentEvent::SubagentStarted { tool_use_id, agent_type, description } => {
                self.start(tool_use_id, agent_type, description)
            }
            AgentEvent::SubagentProgress { tool_use_id, last_tool: Some(tool), .. } => {
                if let Some(subagent) = self.find(tool_use_id) {
                    subagent.last_tool = Some(tool.clone());
                }
            }
            AgentEvent::SubagentFinished { tool_use_id, is_error, summary } => {
                if let Some(subagent) = self.find(tool_use_id) {
                    subagent.status = if *is_error { SubagentStatus::Failed } else { SubagentStatus::Completed };
                    subagent.summary = Some(summary.clone()).filter(|summary| !summary.is_empty());
                }
            }
            _ => {}
        }
    }

    fn follow_resumes(&mut self, stopped_runs: &[StoppedRun], parser: &StreamParser) {
        for StoppedRun { agent_id, tool_use_id } in stopped_runs {
            let Some(latest) = parser.notified_run(None, Some(agent_id)).filter(|latest| latest != tool_use_id) else {
                continue;
            };
            let Some(latest_status) = self.find(&latest).map(|run| run.status) else { continue };
            if let Some(stopped) = self.find(tool_use_id) {
                stopped.status = latest_status;
            }
        }
    }

    fn merge_sidechain(&mut self, tool_use_id: &str, activity: SidechainActivity) {
        let Some(subagent) = self.find(tool_use_id) else { return };
        subagent.last_tool = activity.last_tool.or(subagent.last_tool.take());
        subagent.summary = activity.last_text.map(|text| clipped(&text, SUMMARY_LENGTH)).or(subagent.summary.take());
        subagent.started_at = activity.started_at;
        subagent.last_activity_at = activity.last_activity_at;
    }
}

fn tag<'a>(text: &'a str, name: &str) -> Option<&'a str> {
    let open = format!("<{name}>");
    let start = text.find(&open)? + open.len();
    let end = text[start..].find(&format!("</{name}>"))? + start;
    Some(text[start..end].trim())
}

fn notification_event(notification: &str, parser: &StreamParser) -> Option<AgentEvent> {
    Some(AgentEvent::SubagentFinished {
        tool_use_id: parser.notified_run(tag(notification, "tool-use-id"), tag(notification, "task-id"))?,
        is_error: tag(notification, "status")? != COMPLETED_STATUS,
        summary: clipped(tag(notification, "summary").unwrap_or_default(), SUMMARY_LENGTH),
    })
}

struct StoppedRun {
    agent_id: String,
    tool_use_id: String,
}

fn stopped_run(notification: &str, parser: &StreamParser) -> Option<StoppedRun> {
    if tag(notification, "status")? != STOPPED_STATUS {
        return None;
    }
    let agent_id = tag(notification, "task-id")?;
    let tool_use_id = parser.notified_run(tag(notification, "tool-use-id"), Some(agent_id))?;
    Some(StoppedRun { agent_id: agent_id.to_string(), tool_use_id })
}

fn collect_notifications(value: &Value, notifications: &mut Vec<String>) {
    match value {
        Value::String(text) if text.contains(NOTIFICATION_TAG) => {
            notifications.extend(text.split(NOTIFICATION_TAG).skip(1).map(String::from))
        }
        Value::Array(items) => items.iter().for_each(|item| collect_notifications(item, notifications)),
        Value::Object(fields) => fields.values().for_each(|field| collect_notifications(field, notifications)),
        _ => {}
    }
}

fn notifications_of(line: &str) -> Vec<String> {
    let mut notifications = Vec::new();
    if let Ok(value) = serde_json::from_str::<Value>(line) {
        collect_notifications(&value, &mut notifications);
    }
    notifications
}

fn record_timestamp(value: &Value, activity: &mut SidechainActivity) {
    let Some(timestamp) = value.get("timestamp").and_then(Value::as_str) else { return };
    activity.started_at.get_or_insert_with(|| timestamp.to_string());
    activity.last_activity_at = Some(timestamp.to_string());
}

fn record_assistant_blocks(value: &Value, activity: &mut SidechainActivity) {
    if value.get("type").and_then(Value::as_str) != Some("assistant") {
        return;
    }
    let blocks = value.pointer("/message/content").and_then(Value::as_array).cloned().unwrap_or_default();
    for block in blocks {
        match block.get("type").and_then(Value::as_str) {
            Some("tool_use") => activity.last_tool = block.get("name").and_then(Value::as_str).map(String::from),
            Some("text") => {
                let text = block.get("text").and_then(Value::as_str).unwrap_or_default().trim();
                if !text.is_empty() {
                    activity.last_text = Some(text.to_string());
                }
            }
            _ => {}
        }
    }
}

fn sidechain_activities(transcript: &Path, resumed_at: &[i64]) -> Vec<SidechainActivity> {
    let mut activities: Vec<SidechainActivity> = (0..=resumed_at.len()).map(|_| SidechainActivity::default()).collect();
    let mut run = 0;
    let _ = for_each_line(transcript, |line| {
        let Ok(value) = serde_json::from_str::<Value>(line) else { return };
        if let Some(moment) = moment_of(value.get("timestamp")) {
            run = resumed_at.iter().filter(|resumed| moment >= **resumed).count();
        }
        record_timestamp(&value, &mut activities[run]);
        record_assistant_blocks(&value, &mut activities[run]);
    });
    activities
}

pub(crate) fn sidechain_folder(transcript: &Path) -> PathBuf {
    transcript.with_extension("").join(SIDECHAIN_FOLDER)
}

struct Sidechain {
    agent_id: String,
    meta: SidechainMeta,
    transcript: PathBuf,
}

fn sidechains(folder: &Path) -> Vec<Sidechain> {
    let mut metas: Vec<PathBuf> = std::fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.to_string_lossy().ends_with(META_SUFFIX))
        .collect();
    metas.sort();
    metas
        .into_iter()
        .filter_map(|meta_path| {
            let meta: SidechainMeta = serde_json::from_str(&std::fs::read_to_string(&meta_path).ok()?).ok()?;
            let meta_text = meta_path.to_string_lossy();
            let transcript = PathBuf::from(format!("{}{TRANSCRIPT_SUFFIX}", meta_text.strip_suffix(META_SUFFIX)?));
            let file_name = meta_path.file_name()?.to_string_lossy();
            let agent_id = file_name.strip_prefix(SIDECHAIN_PREFIX)?.strip_suffix(META_SUFFIX)?.to_string();
            Some(Sidechain { agent_id, meta, transcript })
        })
        .collect()
}

pub fn subagents_of(transcript: &Path) -> AppResult<Vec<Subagent>> {
    let mut roster = Roster::default();
    let mut parser = StreamParser::new(Source::Transcript);
    let mut stopped_runs = Vec::new();
    for_each_line(transcript, |line| {
        for event in parser.parse_line(line) {
            roster.apply(&event);
        }
        if !line.contains(NOTIFICATION_TAG) {
            return;
        }
        for notification in notifications_of(line) {
            notification_event(&notification, &parser).iter().for_each(|event| roster.apply(event));
            stopped_runs.extend(stopped_run(&notification, &parser));
        }
    })?;
    roster.follow_resumes(&stopped_runs, &parser);
    for Sidechain { agent_id, meta, transcript } in sidechains(&sidechain_folder(transcript)) {
        roster.start(&meta.tool_use_id, &meta.agent_type, &meta.description);
        let resumes = parser.resumes_of(&agent_id);
        let resumed_at: Vec<i64> = resumes.iter().map(|(_, started_at)| *started_at).collect();
        let runs = std::iter::once(meta.tool_use_id.as_str()).chain(resumes.iter().map(|(run, _)| run.as_str()));
        for (run, activity) in runs.zip(sidechain_activities(&transcript, &resumed_at)) {
            roster.merge_sidechain(run, activity);
        }
    }
    Ok(roster.subagents)
}

impl Hive {
    pub fn list_subagents(&self, chat_id: &str) -> AppResult<Vec<Subagent>> {
        validated_id(chat_id, "chat")?;
        let chat = chats::chat(&self.db().connection(), chat_id)?;
        let Some(transcript) = transcripts::find(&chat.session_id) else {
            return Ok(Vec::new());
        };
        Ok(self.settled_once_done(&chat, subagents_of(&transcript)?))
    }

    fn settled_once_done(&self, chat: &Chat, mut subagents: Vec<Subagent>) -> Vec<Subagent> {
        if chat.state != ChatState::Done {
            return subagents;
        }
        for subagent in subagents.iter_mut().filter(|subagent| subagent.status == SubagentStatus::Running) {
            if !self.runtime().has_unfinished_subagent(&chat.id, &subagent.tool_use_id) {
                subagent.status = SubagentStatus::Completed;
            }
        }
        subagents
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch_session() -> PathBuf {
        let folder = std::env::temp_dir().join(format!("exarch-subagents-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&folder).unwrap();
        folder.join("session.jsonl")
    }

    #[test]
    fn settles_cut_off_subagents_only_in_done_chats() {
        let folder = scratch_session().parent().unwrap().to_path_buf();
        let hive = Hive::in_memory(&folder).unwrap();
        let workspace_id = hive.list_workspaces().unwrap()[0].id.clone();
        let project = hive.add_project(&workspace_id, &folder).unwrap();
        let draft = serde_json::json!({"projectId": project.id, "provider": "Claude Code", "command": "claude",
            "model": "default", "effort": "", "permissionMode": "default", "title": "Hello"});
        let chat = hive.create_chat(serde_json::from_value(draft).unwrap()).unwrap();
        let mut roster = Roster::default();
        ["cut-off", "failed"].iter().for_each(|id| roster.start(id, "coding", ""));
        roster.find("failed").unwrap().status = SubagentStatus::Failed;
        let statuses_in = |state: ChatState| {
            let chat = Chat { state, ..chat.clone() };
            let settled = hive.settled_once_done(&chat, roster.subagents.clone());
            settled.iter().map(|subagent| subagent.status).collect::<Vec<_>>()
        };
        for state in [ChatState::Review, ChatState::Failed, ChatState::Running] {
            assert_eq!(statuses_in(state), [SubagentStatus::Running, SubagentStatus::Failed]);
        }
        assert_eq!(statuses_in(ChatState::Done), [SubagentStatus::Completed, SubagentStatus::Failed]);
    }

    #[test]
    fn lists_a_subagent_run_resumed_by_send_message() {
        let transcript = scratch_session();
        std::fs::write(&transcript, include_str!("fixtures/resumed_subagent.jsonl")).unwrap();
        let listed = subagents_of(&transcript).unwrap();
        let summary: Vec<_> = listed.iter().map(|agent| (agent.tool_use_id.as_str(), agent.status)).collect();
        assert_eq!(summary, [("toolu_agent", SubagentStatus::Failed), ("toolu_resume", SubagentStatus::Completed)]);
    }

    #[test]
    fn credits_sidechain_work_after_a_resume_to_the_resumed_run() {
        let transcript = scratch_session();
        std::fs::write(&transcript, include_str!("fixtures/resumed_subagent.jsonl")).unwrap();
        let folder = sidechain_folder(&transcript);
        std::fs::create_dir_all(&folder).unwrap();
        let meta = r#"{"agentType":"coding","description":"Persistent APK build","toolUseId":"toolu_agent"}"#;
        std::fs::write(folder.join("agent-a894c7004f2de9307.meta.json"), meta).unwrap();
        let lines = [
            ("2026-12-19T10:00:00.500Z", r#"{"type":"tool_use","id":"t1","name":"Grep","input":{}}"#),
            ("2026-12-19T10:00:00.600Z", r#"{"type":"text","text":"First run stopped."}"#),
            ("2026-12-19T10:00:05.000Z", r#"{"type":"tool_use","id":"t2","name":"Edit","input":{}}"#),
            ("2026-12-19T10:00:06.000Z", r#"{"type":"text","text":"Built after the resume."}"#),
        ];
        let sidechain: String = lines
            .iter()
            .map(|(timestamp, block)| {
                format!(r#"{{"type":"assistant","timestamp":"{timestamp}","isSidechain":true,"message":{{"content":[{block}]}}}}"#) + "\n"
            })
            .collect();
        std::fs::write(folder.join("agent-a894c7004f2de9307.jsonl"), sidechain).unwrap();
        let listed = subagents_of(&transcript).unwrap();
        let rows: Vec<_> = listed
            .iter()
            .map(|agent| (agent.last_tool.as_deref(), agent.summary.as_deref(), agent.started_at.as_deref()))
            .collect();
        assert_eq!(
            rows,
            [
                (Some("Grep"), Some("First run stopped."), Some("2026-12-19T10:00:00.500Z")),
                (Some("Edit"), Some("Built after the resume."), Some("2026-12-19T10:00:05.000Z")),
            ]
        );
    }

    #[test]
    fn rebuilds_subagents_from_the_stream_shapes() {
        let transcript = scratch_session();
        std::fs::write(&transcript, include_str!("fixtures/subagents.jsonl")).unwrap();
        let listed = subagents_of(&transcript).unwrap();
        let summary: Vec<_> = listed.iter().map(|agent| (agent.tool_use_id.as_str(), agent.status)).collect();
        assert_eq!(
            summary,
            vec![
                ("toolu_fg", SubagentStatus::Completed),
                ("toolu_bg", SubagentStatus::Failed),
                ("toolu_late", SubagentStatus::Failed),
            ]
        );
        assert_eq!(listed[0].last_tool.as_deref(), Some("Grep"));
        assert_eq!(listed[0].summary.as_deref(), Some("It lives in src/order.ts"));
    }

    #[test]
    fn finishes_background_agents_from_queued_task_notifications_and_reads_sidechains() {
        let transcript = scratch_session();
        std::fs::write(&transcript, include_str!("fixtures/background_subagent.jsonl")).unwrap();
        let folder = sidechain_folder(&transcript);
        std::fs::create_dir_all(&folder).unwrap();
        let meta = r#"{"agentType":"coding","description":"Build it","toolUseId":"toolu_bg","spawnDepth":1}"#;
        std::fs::write(folder.join("agent-a1.meta.json"), meta).unwrap();
        let orphan = r#"{"agentType":"Explore","description":"Look around","toolUseId":"toolu_orphan"}"#;
        std::fs::write(folder.join("agent-a2.meta.json"), orphan).unwrap();
        std::fs::write(folder.join("agent-a1.jsonl"), include_str!("fixtures/sidechain.jsonl")).unwrap();
        let listed = subagents_of(&transcript).unwrap();
        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0].status, SubagentStatus::Completed);
        assert_eq!(listed[0].last_tool.as_deref(), Some("Edit"));
        assert_eq!(listed[0].summary.as_deref(), Some("Built and tested."));
        assert_eq!(listed[0].started_at.as_deref(), Some("2026-10-10T20:46:01.085Z"));
        assert_eq!(listed[0].last_activity_at.as_deref(), Some("2026-10-10T20:49:30.000Z"));
        assert_eq!((listed[1].agent_type.as_str(), listed[1].status), ("Explore", SubagentStatus::Running));
    }

    #[test]
    fn finishes_a_background_agent_from_a_notification_line_that_shows_no_text() {
        let transcript = scratch_session();
        let launch = include_str!("fixtures/background_subagent.jsonl").lines().take(2);
        let note = r#"{"type":"user","origin":{"kind":"task-notification"},"message":{"role":"user","content":"<task-notification><tool-use-id>toolu_bg</tool-use-id><status>completed</status><summary>Built</summary></task-notification>"}}"#;
        std::fs::write(&transcript, launch.chain([note]).collect::<Vec<_>>().join("\n")).unwrap();
        let listed = subagents_of(&transcript).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!((listed[0].status, listed[0].summary.as_deref()), (SubagentStatus::Completed, Some("Built")));
    }

    #[test]
    fn shows_a_stopped_run_as_its_resume_and_keeps_a_never_resumed_one_failed() {
        let transcript = scratch_session();
        std::fs::write(&transcript, include_str!("fixtures/restarted_subagent.jsonl")).unwrap();
        let listed = subagents_of(&transcript).unwrap();
        let summary: Vec<_> = listed.iter().map(|agent| (agent.tool_use_id.as_str(), agent.status)).collect();
        assert_eq!(
            summary,
            [
                ("toolu_0188jshWTC16bS8xMqdfCdKt", SubagentStatus::Completed),
                ("toolu_never_resumed", SubagentStatus::Failed),
                ("toolu_01D2kA7wS54BQYAmx588eMCg", SubagentStatus::Completed),
            ]
        );
    }

    #[test]
    fn reads_tags_out_of_a_notification() {
        let parser = StreamParser::new(Source::Transcript);
        let event = notification_event("<tool-use-id>t1</tool-use-id><status>killed</status>", &parser).unwrap();
        assert_eq!(
            event,
            AgentEvent::SubagentFinished { tool_use_id: "t1".into(), is_error: true, summary: "".into() }
        );
        assert!(notification_event("<status>completed</status>", &parser).is_none());
        assert!(notification_event("<task-id>unknown</task-id><status>stopped</status>", &parser).is_none());
    }
}
