use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, ChildStdout};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::attachments::{self, Attachment};
use crate::chats::{self, AgentCommand, Chat, ChatOptions, ChatState, PermissionMode, Provider};
use crate::db::{Db, new_id, now_millis};
use crate::error::{AppError, AppResult};
use crate::git;
use crate::hive::Hive;
use crate::notifier::PendingApproval;
use crate::process::{self, Launch, SessionFlag};
use crate::project_rules;
use crate::protocol::{
    self, AgentEvent, Capabilities, ControlNotice, LineEvent, PermissionRequest, QUIET_TURN_END, RuleScope, Source,
    StreamParser,
};
use crate::side_chats;
use crate::transcripts;
use crate::usage::{PlanUsage, RateLimitWindows, UsageReport};
use crate::workspaces::project;

pub const CHAT_EVENT: &str = "chat-event";
pub const CHAT_UPDATED: &str = "chat-updated";
pub const CHAT_OPTION_REJECTED: &str = "chat-option-rejected";
pub const USAGE_UPDATED: &str = "usage-updated";
const IDLE_LIMIT: Duration = Duration::from_secs(10 * 60);
const REAP_INTERVAL: Duration = Duration::from_secs(30);
const DONE_UNDO_WINDOW: Duration = Duration::from_secs(8);
const DISCOVERY_TIMEOUT: Duration = Duration::from_secs(45);
const SETTINGS_TIMEOUT: Duration = Duration::from_secs(10);
const USAGE_TIMEOUT: Duration = Duration::from_secs(15);
const ONE_TURN_TIMEOUT: Duration = Duration::from_secs(180);
const USAGE_FRESHNESS_MS: i64 = 60_000;
const EXIT_WAIT: Duration = Duration::from_secs(5);
const EXIT_POLL_INTERVAL: Duration = Duration::from_millis(100);
const STDERR_TAIL_LENGTH: usize = 2000;
const MAX_MESSAGE_LENGTH: usize = 200_000;
const MAX_TITLE_DESCRIPTION_LENGTH: usize = 2_000;
const DENY_MESSAGE: &str = "The user denied this tool use.";
const SUMMARY_RUNNING: &str = "a summary of this side chat is already being written";
const ONE_TURN_DENIAL: &str = "Answer from the conversation only, without tools.";
const INVALID_MODEL: &str = "model may only hold letters, digits and -_.[]";
const NO_PROJECT_RULES: &str = "Claude offered no rule that can be saved for this project";
const RULE_NEEDS_ALWAYS: &str = "a rule scope only applies to an always-allow answer";
const CODEX_UNSUPPORTED: &str = "Codex support coming next";
const TURN_IS_RUNNING: &str =
    "the agent is working; wait for this turn to finish or stop it before a change that restarts it";

const LIVE_EFFORT_LEVELS: [&str; 4] = ["low", "medium", "high", "xhigh"];

#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct FlagChange {
    effort: Option<String>,
    is_fast_mode: Option<bool>,
    is_ultracode: Option<bool>,
}

impl FlagChange {
    fn between(chat: &Chat, options: &ChatOptions) -> Option<FlagChange> {
        let change = FlagChange {
            effort: (chat.effort != options.effort).then(|| options.effort.clone()),
            is_fast_mode: (chat.is_fast_mode != options.is_fast_mode).then_some(options.is_fast_mode),
            is_ultracode: (chat.is_ultracode != options.is_ultracode).then_some(options.is_ultracode),
        };
        (change != FlagChange::default()).then_some(change)
    }

    fn settings(&self) -> serde_json::Value {
        let mut settings = serde_json::Map::new();
        if let Some(effort) = &self.effort {
            settings.insert("effortLevel".into(), effort.clone().into());
        }
        if let Some(is_fast_mode) = self.is_fast_mode {
            settings.insert("fastMode".into(), is_fast_mode.into());
        }
        if let Some(is_ultracode) = self.is_ultracode {
            settings.insert("ultracode".into(), is_ultracode.into());
        }
        serde_json::Value::Object(settings)
    }

    fn undo_from(&self, before: &Chat) -> FlagChange {
        FlagChange {
            effort: self.effort.as_ref().map(|_| before.effort.clone()),
            is_fast_mode: self.is_fast_mode.map(|_| before.is_fast_mode),
            is_ultracode: self.is_ultracode.map(|_| before.is_ultracode),
        }
    }

    fn applied_to(&self, options: ChatOptions) -> ChatOptions {
        ChatOptions {
            effort: self.effort.clone().unwrap_or(options.effort.clone()),
            is_fast_mode: self.is_fast_mode.unwrap_or(options.is_fast_mode),
            is_ultracode: self.is_ultracode.unwrap_or(options.is_ultracode),
            ..options
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum LiveSwitch {
    Model(String),
    PermissionMode(PermissionMode),
    Flags(FlagChange),
}

impl LiveSwitch {
    fn request(&self, request_id: &str) -> String {
        match self {
            LiveSwitch::Model(model) => protocol::set_model_request(request_id, model),
            LiveSwitch::PermissionMode(mode) => protocol::set_permission_mode_request(request_id, mode.as_str()),
            LiveSwitch::Flags(change) => protocol::apply_flag_settings_request(request_id, change.settings()),
        }
    }

    fn undo_from(&self, before: &Chat) -> LiveSwitch {
        match self {
            LiveSwitch::Model(_) => LiveSwitch::Model(before.model.clone()),
            LiveSwitch::PermissionMode(_) => LiveSwitch::PermissionMode(before.permission_mode),
            LiveSwitch::Flags(change) => LiveSwitch::Flags(change.undo_from(before)),
        }
    }

    fn applied_to(&self, options: ChatOptions) -> ChatOptions {
        match self {
            LiveSwitch::Model(model) => ChatOptions { model: model.clone(), ..options },
            LiveSwitch::PermissionMode(permission_mode) => ChatOptions { permission_mode: *permission_mode, ..options },
            LiveSwitch::Flags(change) => change.applied_to(options),
        }
    }

    fn refusal(&self, reason: &str) -> String {
        let setting = match self {
            LiveSwitch::Model(_) => "model",
            LiveSwitch::PermissionMode(_) => "permission mode",
            LiveSwitch::Flags(_) => "effort and speed settings",
        };
        format!("Claude Code kept the previous {setting}: {reason}")
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum LiveChange {
    Switch(Vec<LiveSwitch>),
    Respawn,
}

fn needs_respawn(chat: &Chat, options: &ChatOptions) -> bool {
    let enters_launch_only_mode =
        chat.permission_mode != options.permission_mode && options.permission_mode.needs_launch_flag();
    let needs_effort_flag = chat.effort != options.effort && !LIVE_EFFORT_LEVELS.contains(&options.effort.as_str());
    let changes_agent = chat.agent != options.agent;
    chat.command != options.command || changes_agent || needs_effort_flag || enters_launch_only_mode
}

fn ensure_switchable_mid_turn(chat: &Chat, options: &ChatOptions) -> AppResult<()> {
    if needs_respawn(chat, options) {
        return Err(AppError::Invalid(TURN_IS_RUNNING.into()));
    }
    Ok(())
}

fn live_change(chat: &Chat, options: &ChatOptions) -> LiveChange {
    if needs_respawn(chat, options) {
        return LiveChange::Respawn;
    }
    let model = (chat.model != options.model).then(|| LiveSwitch::Model(options.model.clone()));
    let mode = (chat.permission_mode != options.permission_mode)
        .then_some(LiveSwitch::PermissionMode(options.permission_mode));
    let flags = FlagChange::between(chat, options).map(LiveSwitch::Flags);
    LiveChange::Switch(model.into_iter().chain(mode).chain(flags).collect())
}

fn chat_options(chat: &Chat) -> ChatOptions {
    ChatOptions {
        command: chat.command,
        model: chat.model.clone(),
        effort: chat.effort.clone(),
        permission_mode: chat.permission_mode,
        is_fast_mode: chat.is_fast_mode,
        is_ultracode: chat.is_ultracode,
        agent: chat.agent.clone(),
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChatEventPayload<'a> {
    chat_id: &'a str,
    event: &'a LineEvent,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct OptionRejectedPayload<'a> {
    chat_id: &'a str,
    message: &'a str,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum PermissionDecision {
    Once,
    Always,
    Deny,
}

#[derive(Debug, Clone)]
pub struct PermissionAnswer {
    pub request_id: String,
    pub decision: PermissionDecision,
    pub suggestion: Option<RuleScope>,
}

struct Activity {
    last_seen: Instant,
    is_turn_active: bool,
    was_interrupted: bool,
    is_closing: bool,
    done_at: Option<Instant>,
    has_requested_title: bool,
    unfinished_subagents: HashSet<String>,
    background_shells: HashSet<String>,
    last_turn_outcome: ChatState,
}

impl Activity {
    fn new() -> Self {
        Activity {
            last_seen: Instant::now(),
            is_turn_active: false,
            was_interrupted: false,
            is_closing: false,
            done_at: None,
            has_requested_title: false,
            unfinished_subagents: HashSet::new(),
            background_shells: HashSet::new(),
            last_turn_outcome: ChatState::Review,
        }
    }

    fn is_busy(&self) -> bool {
        self.is_turn_active || !self.unfinished_subagents.is_empty()
    }

    fn is_idle_for(&self, limit: Duration) -> bool {
        !self.is_busy() && !self.is_closing && self.last_seen.elapsed() >= limit
    }

    fn is_done_for(&self, window: Duration) -> bool {
        self.done_at.is_some_and(|done_at| done_at.elapsed() >= window)
    }

    fn accepts_agent_states(&self) -> bool {
        self.done_at.is_none() && !self.is_closing
    }

    fn settled_state(&self) -> Option<ChatState> {
        (!self.is_busy()).then_some(self.last_turn_outcome)
    }
}

struct AgentProcess {
    child: Mutex<Child>,
    stdin: Mutex<ChildStdin>,
    activity: Mutex<Activity>,
    permissions: Mutex<HashMap<String, PermissionRequest>>,
    pending_undos: Mutex<HashMap<String, LiveSwitch>>,
    stderr_tail: Arc<Mutex<String>>,
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl AgentProcess {
    fn write_line(&self, line: &str) -> AppResult<()> {
        let mut stdin = locked(&self.stdin);
        stdin.write_all(line.as_bytes())?;
        stdin.write_all(b"\n")?;
        stdin.flush()?;
        Ok(())
    }

    fn touch(&self) {
        locked(&self.activity).last_seen = Instant::now();
    }

    fn is_idle_for(&self, limit: Duration) -> bool {
        locked(&self.activity).is_idle_for(limit)
    }

    fn is_closing(&self) -> bool {
        locked(&self.activity).is_closing
    }

    fn has_work_cut_short(&self) -> bool {
        let activity = locked(&self.activity);
        activity.is_busy() && !activity.is_closing
    }

    fn live_state(&self) -> ChatState {
        if let Some(request) = locked(&self.permissions).values().next() {
            let is_question = matches!(request.prompt, AgentEvent::QuestionAsked { .. });
            return if is_question { ChatState::Question } else { ChatState::Permission };
        }
        locked(&self.activity).settled_state().unwrap_or(ChatState::Running)
    }

    fn take_unfinished_work(&self) -> Vec<AgentEvent> {
        let requests = std::mem::take(&mut *locked(&self.permissions));
        let mut activity = locked(&self.activity);
        let subagents = std::mem::take(&mut activity.unfinished_subagents);
        let shells = std::mem::take(&mut activity.background_shells);
        let was_turn_active = std::mem::take(&mut activity.is_turn_active);
        let cancelled = requests.into_keys().map(|request_id| AgentEvent::PermissionCancelled { request_id });
        let finished = subagents.into_iter().map(|tool_use_id| AgentEvent::SubagentFinished {
            tool_use_id,
            is_error: false,
            summary: String::new(),
        });
        let stopped = shells.into_iter().map(|tool_use_id| AgentEvent::ShellFinished { tool_use_id });
        cancelled.chain(finished).chain(stopped).chain(was_turn_active.then_some(QUIET_TURN_END)).collect()
    }

    fn permission(&self, request_id: &str) -> AppResult<PermissionRequest> {
        locked(&self.permissions).get(request_id).cloned().ok_or(AppError::NotFound("permission request"))
    }

    fn take_permission(&self, request_id: &str) -> AppResult<PermissionRequest> {
        locked(&self.permissions).remove(request_id).ok_or(AppError::NotFound("permission request"))
    }

    fn pending_prompts(&self) -> Vec<LineEvent> {
        let permissions = locked(&self.permissions);
        permissions
            .values()
            .map(|request| LineEvent { event: request.prompt.clone(), line_id: None, happened_at: None })
            .collect()
    }

    fn send_switch(&self, switch: &LiveSwitch, before: &Chat) -> AppResult<()> {
        let request_id = new_id();
        locked(&self.pending_undos).insert(request_id.clone(), switch.undo_from(before));
        self.write_line(&switch.request(&request_id))
    }
}

#[derive(Default)]
pub struct AgentRuntime {
    processes: Mutex<HashMap<String, Arc<AgentProcess>>>,
    launch_locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
    capabilities: Mutex<HashMap<(AgentCommand, String, String), Capabilities>>,
    usage: Mutex<HashMap<AgentCommand, UsageReport>>,
    summaries: Mutex<HashSet<String>>,
}

pub(crate) struct SummaryClaim<'a> {
    runtime: &'a AgentRuntime,
    chat_id: String,
}

impl Drop for SummaryClaim<'_> {
    fn drop(&mut self) {
        locked(&self.runtime.summaries).remove(&self.chat_id);
    }
}

fn emit_event(hive: &Hive, chat_id: &str, event: &LineEvent) {
    hive.emit(CHAT_EVENT, &ChatEventPayload { chat_id, event });
}

fn announce(hive: &Hive, chat_id: &str, event: AgentEvent) {
    emit_event(hive, chat_id, &LineEvent::happening_now(event));
}

fn change_state(hive: &Hive, chat_id: &str, process: &AgentProcess, state: ChatState) {
    record_agent_state(hive, chat_id, process, state, None);
}

fn ask_permission(hive: &Hive, chat_id: &str, process: &AgentProcess, request_id: &str) {
    let request = process.permission(request_id).ok();
    let approval = PendingApproval {
        request_id,
        tool: request.as_ref().map(|request| request.tool_name.as_str()),
        input: request.as_ref().map(|request| &request.input),
    };
    record_agent_state(hive, chat_id, process, ChatState::Permission, Some(&approval));
}

fn record_agent_state(
    hive: &Hive,
    chat_id: &str,
    process: &AgentProcess,
    state: ChatState,
    approval: Option<&PendingApproval<'_>>,
) {
    let connection = hive.db().connection();
    if locked(&process.activity).accepts_agent_states() {
        record_state(hive, &connection, chat_id, state, approval);
    }
}

fn record_state(
    hive: &Hive,
    connection: &Connection,
    chat_id: &str,
    state: ChatState,
    approval: Option<&PendingApproval<'_>>,
) {
    if chats::update_state(connection, chat_id, state).is_err() {
        return;
    }
    if let Ok(chat) = chats::chat(connection, chat_id) {
        hive.emit_chat_updated(&chat);
        hive.notifier().notify(connection, &chat, approval);
    }
}

pub fn rename_chat(hive: &Hive, chat_id: &str, title: &str) {
    let connection = hive.db().connection();
    if !matches!(chats::update_title(&connection, chat_id, title), Ok(true)) {
        return;
    }
    if let Ok(chat) = chats::chat(&connection, chat_id) {
        hive.emit_chat_updated(&chat);
    }
}

fn store_switch(hive: &Hive, chat_id: &str, switch: &LiveSwitch) -> AppResult<()> {
    let connection = hive.db().connection();
    let chat = chats::chat(&connection, chat_id)?;
    let options = switch.applied_to(chat_options(&chat));
    if options == chat_options(&chat) {
        return Ok(());
    }
    side_chats::ensure_read_only(&chat, options.permission_mode)?;
    chats::update_options(&connection, chat_id, &options)?;
    hive.emit_chat_updated(&chats::chat(&connection, chat_id)?);
    Ok(())
}

fn keep_reported_mode(hive: &Hive, chat_id: &str, process: &AgentProcess, mode: PermissionMode) {
    let Ok(chat) = chats::chat(&hive.db().connection(), chat_id) else { return };
    if side_chats::ensure_read_only(&chat, mode).is_err() {
        let restore = protocol::set_permission_mode_request(&new_id(), side_chats::SIDE_CHAT_PERMISSION_MODE.as_str());
        let _ = process.write_line(&restore);
        return;
    }
    let _ = store_switch(hive, chat_id, &LiveSwitch::PermissionMode(mode));
}

fn undo_refused_switch(hive: &Hive, chat_id: &str, process: &AgentProcess, request_id: &str, reason: &str) {
    let Some(undo) = locked(&process.pending_undos).remove(request_id) else { return };
    let _ = store_switch(hive, chat_id, &undo);
    let message = undo.refusal(reason);
    hive.emit(CHAT_OPTION_REJECTED, &OptionRejectedPayload { chat_id, message: &message });
}

fn apply_notice(hive: &Hive, chat_id: &str, process: &AgentProcess, notice: ControlNotice) {
    match notice {
        ControlNotice::PermissionModeReported(mode) => keep_reported_mode(hive, chat_id, process, mode),
        ControlNotice::RequestFailed { request_id, message } => {
            undo_refused_switch(hive, chat_id, process, &request_id, &message)
        }
        ControlNotice::RateLimitsReported(windows) => refresh_rate_limits(hive, chat_id, windows),
        ControlNotice::UltracodeAvailability(_) | ControlNotice::UsageReported(_) => {}
    }
}

fn refresh_rate_limits(hive: &Hive, chat_id: &str, windows: RateLimitWindows) {
    let Ok(chat) = chats::chat(&hive.db().connection(), chat_id) else { return };
    let runtime = hive.runtime();
    runtime.merge_rate_limits(chat.command, windows);
    if let Some(report) = runtime.cached_usage(chat.command) {
        hive.emit(USAGE_UPDATED, &report);
    }
}

pub fn sync_chat_branches(hive: &Hive, project_id: &str, root: &Path) {
    let branch = git::head_label_at(root);
    let connection = hive.db().connection();
    let Ok(open_chats) = chats::open_chats_at(&connection, project_id, root) else { return };
    for open_chat in open_chats {
        if !matches!(chats::update_branch(&connection, &open_chat.id, branch.as_deref()), Ok(true)) {
            continue;
        }
        if let Ok(updated) = chats::chat(&connection, &open_chat.id) {
            hive.emit_chat_updated(&updated);
        }
    }
}

fn sync_branch_of(hive: &Hive, chat_id: &str) {
    let Ok((chat, cwd)) = chat_and_cwd(hive.db(), chat_id) else { return };
    sync_chat_branches(hive, &chat.project_id, Path::new(&cwd));
}

fn remember_session(hive: &Hive, chat_id: &str, session_id: &str) {
    let _ = chats::update_session_id(&hive.db().connection(), chat_id, session_id);
}

fn state_after_turn(activity: &mut Activity, is_error: bool) -> Option<ChatState> {
    activity.is_turn_active = false;
    let was_interrupted = std::mem::take(&mut activity.was_interrupted);
    activity.last_turn_outcome = if is_error && !was_interrupted { ChatState::Failed } else { ChatState::Review };
    activity.settled_state()
}

fn is_main_agent_output(event: &AgentEvent) -> bool {
    matches!(
        event,
        AgentEvent::TextDelta { .. }
            | AgentEvent::Text { .. }
            | AgentEvent::ToolStarted { parent_tool_use_id: None, .. }
    )
}

fn state_after_event(activity: &mut Activity, event: &AgentEvent) -> Option<ChatState> {
    match event {
        AgentEvent::TurnEnded { is_error, .. } => state_after_turn(activity, *is_error),
        AgentEvent::SubagentStarted { tool_use_id, .. } => {
            let was_busy = activity.is_busy();
            activity.unfinished_subagents.insert(tool_use_id.clone());
            (!was_busy).then_some(ChatState::Running)
        }
        AgentEvent::SubagentFinished { tool_use_id, .. } => {
            activity.unfinished_subagents.remove(tool_use_id).then(|| activity.settled_state()).flatten()
        }
        AgentEvent::ShellBackgrounded { tool_use_id } => {
            activity.background_shells.insert(tool_use_id.clone());
            None
        }
        AgentEvent::ShellFinished { tool_use_id } => {
            activity.background_shells.remove(tool_use_id);
            None
        }
        output if is_main_agent_output(output) && !activity.is_turn_active => {
            activity.is_turn_active = true;
            Some(ChatState::Running)
        }
        _ => None,
    }
}

fn apply_activity(hive: &Hive, chat_id: &str, process: &AgentProcess, event: &AgentEvent) {
    let state = state_after_event(&mut locked(&process.activity), event);
    if let Some(state) = state {
        change_state(hive, chat_id, process, state);
    }
}

fn apply_event(hive: &Hive, chat_id: &str, process: &AgentProcess, event: &AgentEvent) {
    match event {
        AgentEvent::Session { session_id } => remember_session(hive, chat_id, session_id),
        AgentEvent::PermissionRequested { request_id, .. } => ask_permission(hive, chat_id, process, request_id),
        AgentEvent::QuestionAsked { .. } => change_state(hive, chat_id, process, ChatState::Question),
        AgentEvent::TitleChanged { title } => rename_chat(hive, chat_id, title),
        AgentEvent::PermissionCancelled { request_id } => {
            locked(&process.permissions).remove(request_id);
            change_state(hive, chat_id, process, ChatState::Running);
        }
        AgentEvent::TurnEnded { .. } => {
            sync_branch_of(hive, chat_id);
            apply_activity(hive, chat_id, process, event);
        }
        _ => apply_activity(hive, chat_id, process, event),
    }
}

fn read_lines(stream: impl Read, mut on_line: impl FnMut(&str)) {
    let mut reader = BufReader::new(stream);
    let mut buffer = Vec::new();
    while matches!(reader.read_until(b'\n', &mut buffer), Ok(read) if read > 0) {
        on_line(String::from_utf8_lossy(&buffer).trim_end());
        buffer.clear();
    }
}

fn collect_stderr(stderr: impl Read + Send + 'static, tail: Arc<Mutex<String>>) {
    thread::spawn(move || {
        read_lines(stderr, |line| {
            let mut tail = locked(&tail);
            tail.push_str(line);
            tail.push('\n');
            if tail.len() > STDERR_TAIL_LENGTH {
                let cut = tail.len() - STDERR_TAIL_LENGTH;
                let boundary = (cut..tail.len()).find(|index| tail.is_char_boundary(*index)).unwrap_or(0);
                tail.drain(..boundary);
            }
        });
    });
}

fn exit_message(process: &AgentProcess) -> String {
    let tail = locked(&process.stderr_tail).trim().to_string();
    if tail.is_empty() { "The agent process exited unexpectedly.".to_string() } else { tail }
}

fn wait_for_exit(process: &AgentProcess) {
    let deadline = Instant::now() + EXIT_WAIT;
    while Instant::now() < deadline {
        if !matches!(locked(&process.child).try_wait(), Ok(None)) {
            return;
        }
        thread::sleep(EXIT_POLL_INTERVAL);
    }
}

fn pump_stdout(hive: Hive, chat_id: String, process: Arc<AgentProcess>, stdout: ChildStdout) {
    thread::spawn(move || {
        let mut parser = StreamParser::new(Source::Live);
        read_lines(stdout, |line| {
            process.touch();
            if process.is_closing() {
                return;
            }
            let events = parser.parse_line_events(line);
            for request in parser.take_permission_requests() {
                locked(&process.permissions).insert(request.request_id.clone(), request);
            }
            for notice in parser.take_control_notices() {
                apply_notice(&hive, &chat_id, &process, notice);
            }
            for line_event in events.into_iter().map(LineEvent::or_happening_now) {
                apply_event(&hive, &chat_id, &process, &line_event.event);
                emit_event(&hive, &chat_id, &line_event);
            }
        });
        wait_for_exit(&process);
        hive.runtime().forget(&chat_id, &process);
        if process.has_work_cut_short() {
            let exited = AgentEvent::ProcessExited { message: exit_message(&process) };
            announce(&hive, &chat_id, exited);
            change_state(&hive, &chat_id, &process, ChatState::Failed);
        }
    });
}

fn session_flag(connection: &Connection, chat: &Chat) -> SessionFlag {
    if transcripts::find(&chat.session_id).is_some() {
        return SessionFlag::Resume(chat.session_id.clone());
    }
    side_chats::first_session_flag(chat, side_chats::fork_session_id(connection, &chat.id).ok().flatten())
}

fn spawn_process(launch: &Launch<'_>) -> AppResult<(Arc<AgentProcess>, ChildStdout)> {
    let mut child = process::spawn(launch)?;
    let stdin = child.stdin.take().ok_or(AppError::NotFound("agent stdin"))?;
    let stdout = child.stdout.take().ok_or(AppError::NotFound("agent stdout"))?;
    let stderr = child.stderr.take().ok_or(AppError::NotFound("agent stderr"))?;
    let stderr_tail = Arc::new(Mutex::new(String::new()));
    collect_stderr(stderr, stderr_tail.clone());
    let process = Arc::new(AgentProcess {
        child: Mutex::new(child),
        stdin: Mutex::new(stdin),
        activity: Mutex::new(Activity::new()),
        permissions: Mutex::new(HashMap::new()),
        pending_undos: Mutex::new(HashMap::new()),
        stderr_tail,
    });
    process.write_line(&protocol::initialize_request(&new_id()))?;
    Ok((process, stdout))
}

fn close_processes(processes: Vec<Arc<AgentProcess>>) {
    for process in &processes {
        locked(&process.activity).is_closing = true;
    }
    let mut children: Vec<_> = processes.iter().map(|process| locked(&process.child)).collect();
    let mut handles: Vec<&mut Child> = children.iter_mut().map(|child| &mut **child).collect();
    process::terminate_all(&mut handles);
}

fn probe_launch<'a>(command: AgentCommand, cwd: &'a Path, model: &'a str) -> Launch<'a> {
    Launch {
        command,
        model,
        effort: "",
        permission_mode: PermissionMode::Default,
        is_fast_mode: false,
        is_ultracode: false,
        agent: "",
        project_permissions: None,
        session: SessionFlag::Discover,
        cwd,
    }
}

fn discover(command: AgentCommand, cwd: &Path, model: &str) -> AppResult<Capabilities> {
    let (process, stdout) = spawn_process(&probe_launch(command, cwd, model))?;
    process.write_line(&protocol::get_settings_request(&new_id()))?;
    let (sender, receiver) = mpsc::channel();
    let (ultracode_sender, ultracode_receiver) = mpsc::channel();
    thread::spawn(move || {
        let mut parser = StreamParser::new(Source::Live);
        read_lines(stdout, |line| {
            for event in parser.parse_line(line) {
                if let AgentEvent::Initialized { capabilities } = event {
                    let _ = sender.send(capabilities);
                }
            }
            for notice in parser.take_control_notices() {
                if let ControlNotice::UltracodeAvailability(is_available) = notice {
                    let _ = ultracode_sender.send(is_available);
                }
            }
        });
    });
    let outcome = receiver.recv_timeout(DISCOVERY_TIMEOUT);
    let is_ultracode_available = ultracode_receiver.recv_timeout(SETTINGS_TIMEOUT).unwrap_or(false);
    close_processes(vec![process.clone()]);
    let capabilities = outcome.map_err(|_| {
        AppError::Agent(format!("{} did not answer the handshake: {}", command.as_str(), exit_message(&process)))
    })?;
    Ok(Capabilities { is_ultracode_available, ..capabilities })
}

fn has_turn_ended(events: &[AgentEvent]) -> bool {
    events.iter().any(|event| matches!(event, AgentEvent::TurnEnded { .. }))
}

pub(crate) fn one_turn_events(launch: &Launch<'_>, prompt: &str) -> AppResult<Vec<AgentEvent>> {
    let (process, stdout) = spawn_process(launch)?;
    process.write_line(&protocol::user_message(prompt, &[], &new_id()))?;
    let (sender, receiver) = mpsc::channel();
    let answering = process.clone();
    thread::spawn(move || {
        let mut parser = StreamParser::new(Source::Live);
        let mut events = Vec::new();
        read_lines(stdout, |line| {
            events.extend(parser.parse_line(line));
            for request in parser.take_permission_requests() {
                let _ = answering.write_line(&protocol::deny(&request, ONE_TURN_DENIAL));
            }
            if has_turn_ended(&events) {
                let _ = sender.send(std::mem::take(&mut events));
            }
        });
    });
    let outcome = receiver.recv_timeout(ONE_TURN_TIMEOUT);
    close_processes(vec![process.clone()]);
    outcome.map_err(|_| {
        AppError::Agent(format!("{} did not finish its turn: {}", launch.command.as_str(), exit_message(&process)))
    })
}

fn usage_answer(notice: ControlNotice, request_id: &str) -> Option<AppResult<PlanUsage>> {
    match notice {
        ControlNotice::UsageReported(usage) => Some(Ok(usage)),
        ControlNotice::RequestFailed { request_id: failed, message } if failed == request_id => {
            Some(Err(AppError::Agent(message)))
        }
        _ => None,
    }
}

fn fetch_usage(command: AgentCommand, cwd: &Path) -> AppResult<PlanUsage> {
    let (process, stdout) = spawn_process(&probe_launch(command, cwd, ""))?;
    let request_id = new_id();
    process.write_line(&protocol::get_usage_request(&request_id))?;
    let (sender, receiver) = mpsc::channel();
    thread::spawn(move || {
        let mut parser = StreamParser::new(Source::Live);
        read_lines(stdout, |line| {
            parser.parse_line(line);
            for answer in
                parser.take_control_notices().into_iter().filter_map(|notice| usage_answer(notice, &request_id))
            {
                let _ = sender.send(answer);
            }
        });
    });
    let outcome = receiver.recv_timeout(USAGE_TIMEOUT);
    close_processes(vec![process.clone()]);
    outcome.map_err(|_| {
        AppError::Agent(format!("{} did not report usage: {}", command.as_str(), exit_message(&process)))
    })?
}

fn worktree_permissions(db: &Db, chat: &Chat, cwd: &Path) -> Option<serde_json::Value> {
    let project_root = crate::git::project_root(db, &chat.project_id).ok()?;
    if project_root == cwd {
        return None;
    }
    project_rules::launch_permissions(&project_root)
}

fn launch_permissions(db: &Db, chat: &Chat, cwd: &Path) -> Option<serde_json::Value> {
    if chat.parent_chat_id.is_some() {
        return Some(side_chats::side_chat_permissions());
    }
    worktree_permissions(db, chat, cwd)
}

impl AgentRuntime {
    fn process(&self, chat_id: &str) -> Option<Arc<AgentProcess>> {
        locked(&self.processes).get(chat_id).filter(|process| !process.is_closing()).cloned()
    }

    fn process_to_continue(&self, chat_id: &str) -> Option<Arc<AgentProcess>> {
        let process = self.process(chat_id)?;
        {
            let mut activity = locked(&process.activity);
            if activity.is_closing {
                return None;
            }
            activity.done_at = None;
        }
        Some(process)
    }

    fn process_awaiting(&self, chat_id: &str, request_id: &str) -> AppResult<Arc<AgentProcess>> {
        self.running_process(chat_id)?.permission(request_id)?;
        self.process_to_continue(chat_id).ok_or(AppError::NotFound("running agent"))
    }

    pub(crate) fn reopened_state(&self, chat_id: &str, requested: ChatState) -> ChatState {
        let process = self.process_to_continue(chat_id);
        if !requested.is_turn_active() {
            return requested;
        }
        process.map_or(ChatState::Review, |process| process.live_state())
    }

    pub(crate) fn has_unfinished_subagent(&self, chat_id: &str, tool_use_id: &str) -> bool {
        self.process(chat_id)
            .is_some_and(|process| locked(&process.activity).unfinished_subagents.contains(tool_use_id))
    }

    fn wait_for_closing(&self, chat_id: &str) {
        let closing = locked(&self.processes).get(chat_id).cloned();
        if let Some(process) = closing {
            wait_for_exit(&process);
        }
    }

    fn running_process(&self, chat_id: &str) -> AppResult<Arc<AgentProcess>> {
        self.process(chat_id).ok_or(AppError::NotFound("running agent"))
    }

    pub(crate) fn pending_prompts(&self, chat_id: &str) -> Vec<LineEvent> {
        self.process(chat_id).map(|process| process.pending_prompts()).unwrap_or_default()
    }

    fn forget(&self, chat_id: &str, process: &Arc<AgentProcess>) {
        let mut processes = locked(&self.processes);
        if processes.get(chat_id).is_some_and(|current| Arc::ptr_eq(current, process)) {
            processes.remove(chat_id);
        }
    }

    fn launch_lock(&self, chat_id: &str) -> Arc<Mutex<()>> {
        locked(&self.launch_locks).entry(chat_id.to_string()).or_default().clone()
    }

    fn process_for(&self, hive: &Hive, chat_id: &str) -> AppResult<Arc<AgentProcess>> {
        if let Some(existing) = self.process_to_continue(chat_id) {
            return Ok(existing);
        }
        self.wait_for_closing(chat_id);
        let (chat, cwd) = chat_and_cwd(hive.db(), chat_id)?;
        let cwd = Path::new(&cwd);
        let session = session_flag(&hive.db().connection(), &chat);
        if matches!(session, SessionFlag::Fork { .. }) {
            side_chats::forget_opening(&hive.db().connection(), &chat.id)?;
        }
        let launch = Launch {
            command: chat.command,
            model: &chat.model,
            effort: &chat.effort,
            permission_mode: chat.permission_mode,
            is_fast_mode: chat.is_fast_mode,
            is_ultracode: chat.is_ultracode,
            agent: &chat.agent,
            project_permissions: launch_permissions(hive.db(), &chat, cwd),
            session,
            cwd,
        };
        let (process, stdout) = spawn_process(&launch)?;
        locked(&self.processes).insert(chat.id.clone(), process.clone());
        pump_stdout(hive.clone(), chat.id.clone(), process.clone(), stdout);
        Ok(process)
    }

    fn reap_idle(&self) {
        let idle: Vec<_> = {
            let mut processes = locked(&self.processes);
            let idle_ids: Vec<String> = processes
                .iter()
                .filter(|(_, process)| process.is_idle_for(IDLE_LIMIT))
                .map(|(chat_id, _)| chat_id.clone())
                .collect();
            idle_ids.iter().filter_map(|chat_id| processes.remove(chat_id)).collect()
        };
        if !idle.is_empty() {
            close_processes(idle);
        }
    }

    fn cached_usage(&self, command: AgentCommand) -> Option<UsageReport> {
        locked(&self.usage).get(&command).cloned()
    }

    fn merge_rate_limits(&self, command: AgentCommand, windows: RateLimitWindows) {
        if let Some(report) = locked(&self.usage).get_mut(&command) {
            report.merge_rate_limits(windows, now_millis());
        }
    }

    fn remember_usage(&self, report: UsageReport) {
        locked(&self.usage).insert(report.command, report);
    }

    pub(crate) fn claim_summary(&self, chat_id: &str) -> AppResult<SummaryClaim<'_>> {
        if !locked(&self.summaries).insert(chat_id.to_string()) {
            return Err(AppError::Invalid(SUMMARY_RUNNING.into()));
        }
        Ok(SummaryClaim { runtime: self, chat_id: chat_id.to_string() })
    }

    pub(crate) fn busy_agent_count(&self) -> usize {
        locked(&self.processes).values().filter(|process| locked(&process.activity).is_busy()).count()
    }

    pub fn shutdown(&self) {
        let all: Vec<_> = locked(&self.processes).drain().map(|(_, process)| process).collect();
        close_processes(all);
    }
}

fn chat_and_cwd(db: &Db, chat_id: &str) -> AppResult<(Chat, String)> {
    let connection = db.connection();
    let chat = chats::chat(&connection, chat_id)?;
    let cwd = chats::chat_root(&connection, &chat)?.to_string_lossy().into_owned();
    Ok((chat, cwd))
}

fn validated_message(text: &str, attachments: &[Attachment]) -> AppResult<()> {
    if text.len() > MAX_MESSAGE_LENGTH {
        return Err(AppError::Invalid("message must be under 200 KB".into()));
    }
    if text.trim().is_empty() && attachments.is_empty() {
        return Err(AppError::Invalid("message needs text or an image".into()));
    }
    attachments::validated(attachments)
}

fn resume_running(hive: &Hive, chat_id: &str, process: &AgentProcess) {
    let connection = hive.db().connection();
    locked(&process.activity).done_at = None;
    record_state(hive, &connection, chat_id, ChatState::Running, None);
}

fn begin_closing_once_done(process: &AgentProcess, window: Duration) -> bool {
    let mut activity = locked(&process.activity);
    if activity.is_closing || !activity.is_done_for(window) {
        return false;
    }
    activity.is_closing = true;
    true
}

fn is_turn_running(runtime: &AgentRuntime, chat: &Chat) -> bool {
    let is_live_turn = runtime.process(&chat.id).is_some_and(|process| locked(&process.activity).is_turn_active);
    chat.state.is_turn_active() || is_live_turn
}

fn rule_scope(decision: PermissionDecision, suggestion: Option<RuleScope>) -> AppResult<Option<RuleScope>> {
    match (decision, suggestion) {
        (PermissionDecision::Always, scope) => Ok(Some(scope.unwrap_or(RuleScope::Session))),
        (_, None) => Ok(None),
        (_, Some(_)) => Err(AppError::Invalid(RULE_NEEDS_ALWAYS.into())),
    }
}

fn save_project_rules(db: &Db, chat_id: &str, request: &PermissionRequest) -> AppResult<()> {
    let rules = protocol::project_rules(request);
    if rules.is_empty() {
        return Err(AppError::Invalid(NO_PROJECT_RULES.into()));
    }
    let project_id = chats::chat(&db.connection(), chat_id)?.project_id;
    let project_root = crate::git::project_root(db, &project_id)?;
    project_rules::save(&project_root, &rules)
}

fn discovery_model(model: Option<String>) -> AppResult<String> {
    let model = model.filter(|model| model != process::DEFAULT_MODEL).unwrap_or_default();
    if !chats::is_option_value(&model) {
        return Err(AppError::Invalid(INVALID_MODEL.into()));
    }
    Ok(model)
}

fn refreshed_usage(runtime: &AgentRuntime, command: AgentCommand) -> AppResult<UsageReport> {
    if command == AgentCommand::Codex {
        return Err(AppError::Agent(CODEX_UNSUPPORTED.into()));
    }
    let home = dirs::home_dir().ok_or(AppError::NotFound("home directory"))?;
    let usage = fetch_usage(command, &home)?;
    let report = UsageReport { command, updated_at: now_millis(), usage };
    runtime.remember_usage(report.clone());
    Ok(report)
}

impl Hive {
    pub fn start_reaper(&self) {
        let hive = self.clone();
        thread::spawn(move || {
            loop {
                thread::sleep(REAP_INTERVAL);
                hive.runtime().reap_idle();
            }
        });
    }

    pub(crate) fn close_after_undo_window(&self, chat_id: &str) {
        let Some(process) = self.runtime().process(chat_id) else { return };
        locked(&process.activity).done_at = Some(Instant::now());
        let (hive, chat_id) = (self.clone(), chat_id.to_string());
        thread::spawn(move || {
            thread::sleep(DONE_UNDO_WINDOW);
            hive.close_done_process(&chat_id);
        });
    }

    fn close_done_process(&self, chat_id: &str) {
        let Some(process) = self.runtime().process(chat_id) else { return };
        if !begin_closing_once_done(&process, DONE_UNDO_WINDOW) {
            return;
        }
        for event in process.take_unfinished_work() {
            announce(self, chat_id, event);
        }
        close_processes(vec![process.clone()]);
        self.runtime().forget(chat_id, &process);
    }

    fn process_for_message(&self, chat_id: &str) -> AppResult<Arc<AgentProcess>> {
        let launch_lock = self.runtime().launch_lock(chat_id);
        let _launching = locked(&launch_lock);
        let process = self.runtime().process_for(self, chat_id)?;
        chats::stamp_user_message(&self.db().connection(), chat_id)?;
        let mut activity = locked(&process.activity);
        activity.is_turn_active = true;
        activity.last_seen = Instant::now();
        drop(activity);
        Ok(process)
    }

    pub fn send_message(&self, chat_id: &str, text: &str, attachments: Option<Vec<Attachment>>) -> AppResult<()> {
        let attachments = attachments.unwrap_or_default();
        validated_message(text, &attachments)?;
        let has_text = !text.trim().is_empty();
        let (chat, _) = chat_and_cwd(self.db(), chat_id)?;
        if chat.provider == Provider::Codex {
            return Err(AppError::Agent(CODEX_UNSUPPORTED.into()));
        }
        let process = self.process_for_message(chat_id)?;
        let is_first_message = has_text && !std::mem::replace(&mut locked(&process.activity).has_requested_title, true);
        let message_id = new_id();
        process.write_line(&protocol::user_message(text, &attachments, &message_id))?;
        if chat.parent_chat_id.is_some() {
            side_chats::remember_opening(&self.db().connection(), chat_id, &message_id)?;
        }
        let sent = LineEvent {
            line_id: Some(message_id),
            ..LineEvent::happening_now(protocol::sent_user_text(text, &attachments))
        };
        emit_event(self, chat_id, &sent);
        if is_first_message {
            let description: String = text.chars().take(MAX_TITLE_DESCRIPTION_LENGTH).collect();
            process.write_line(&protocol::title_request(&new_id(), &description))?;
        }
        resume_running(self, chat_id, &process);
        Ok(())
    }

    fn relaunch(&self, chat_id: &str) -> AppResult<()> {
        if chats::chat(&self.db().connection(), chat_id)?.state == ChatState::Done {
            return Ok(());
        }
        self.runtime().process_for(self, chat_id)?;
        let connection = self.db().connection();
        if chats::chat(&connection, chat_id)?.state == ChatState::Done {
            self.close_after_undo_window(chat_id);
        }
        Ok(())
    }

    fn apply_live_change(&self, before: &Chat, updated: &Chat) -> AppResult<()> {
        let runtime = self.runtime();
        let launch_lock = runtime.launch_lock(&updated.id);
        let _launching = locked(&launch_lock);
        let Some(process) = runtime.process(&updated.id) else { return Ok(()) };
        match live_change(before, &chat_options(updated)) {
            LiveChange::Switch(switches) => switches.iter().try_for_each(|switch| process.send_switch(switch, before)),
            LiveChange::Respawn if locked(&process.activity).is_turn_active => Ok(()),
            LiveChange::Respawn => {
                runtime.forget(&updated.id, &process);
                close_processes(vec![process]);
                self.relaunch(&updated.id)
            }
        }
    }

    pub fn update_chat_options(&self, chat_id: &str, options: &ChatOptions) -> AppResult<Chat> {
        crate::git::validated_id(chat_id, "chat")?;
        let before = chats::chat(&self.db().connection(), chat_id)?;
        side_chats::ensure_read_only(&before, options.permission_mode)?;
        if is_turn_running(self.runtime(), &before) {
            ensure_switchable_mid_turn(&before, options)?;
        }
        chats::update_options(&self.db().connection(), chat_id, options)?;
        let updated = chats::chat(&self.db().connection(), chat_id)?;
        self.apply_live_change(&before, &updated)?;
        let updated = chats::chat(&self.db().connection(), chat_id)?;
        self.emit_chat_updated(&updated);
        Ok(updated)
    }

    pub fn interrupt_chat(&self, chat_id: &str) -> AppResult<()> {
        let process = self.runtime().running_process(chat_id)?;
        locked(&process.activity).was_interrupted = true;
        locked(&process.permissions).clear();
        process.write_line(&protocol::interrupt_request(&new_id()))?;
        announce(self, chat_id, AgentEvent::Interrupted);
        Ok(())
    }

    pub fn answer_permission(&self, chat_id: &str, answer: &PermissionAnswer) -> AppResult<()> {
        let scope = rule_scope(answer.decision, answer.suggestion)?;
        let scope = side_chats::allowed_scope(&self.db().connection(), chat_id, scope)?;
        let process = self.runtime().running_process(chat_id)?;
        if scope == Some(RuleScope::LocalSettings) {
            save_project_rules(self.db(), chat_id, &process.permission(&answer.request_id)?)?;
        }
        let process = self.runtime().process_awaiting(chat_id, &answer.request_id)?;
        let request = process.take_permission(&answer.request_id)?;
        let request = side_chats::answerable(&self.db().connection(), chat_id, request)?;
        let reply = match (answer.decision, scope) {
            (PermissionDecision::Always, Some(scope)) => protocol::allow_with_rules(&request, scope),
            (PermissionDecision::Deny, _) => protocol::deny(&request, DENY_MESSAGE),
            _ => protocol::allow_once(&request),
        };
        process.write_line(&reply)?;
        let request_id = answer.request_id.clone();
        announce(self, chat_id, AgentEvent::PermissionDecided { request_id, decision: answer.decision });
        resume_running(self, chat_id, &process);
        Ok(())
    }

    pub fn answer_question(&self, chat_id: &str, request_id: &str, answers: &HashMap<String, String>) -> AppResult<()> {
        let process = self.runtime().process_awaiting(chat_id, request_id)?;
        let request = process.take_permission(request_id)?;
        process.write_line(&protocol::answer_questions(&request, answers))?;
        let answered = AgentEvent::QuestionAnswered { request_id: request_id.to_string(), answers: answers.clone() };
        announce(self, chat_id, answered);
        resume_running(self, chat_id, &process);
        Ok(())
    }

    pub fn discover_capabilities(
        &self,
        command: AgentCommand,
        project_id: &str,
        model: Option<String>,
    ) -> AppResult<Capabilities> {
        if command == AgentCommand::Codex {
            return Err(AppError::Agent(CODEX_UNSUPPORTED.into()));
        }
        let model = discovery_model(model)?;
        let cwd = project(&self.db().connection(), project_id)?.path;
        let key = (command, cwd.clone(), model.clone());
        let runtime = self.runtime();
        if let Some(cached) = locked(&runtime.capabilities).get(&key) {
            return Ok(cached.clone());
        }
        let capabilities = discover(command, Path::new(&cwd), &model)?;
        if capabilities.account.is_logged_in() {
            locked(&runtime.capabilities).insert(key, capabilities.clone());
        }
        Ok(capabilities)
    }

    pub fn plan_usage(&self, command: AgentCommand) -> AppResult<UsageReport> {
        let runtime = self.runtime();
        let cached = runtime.cached_usage(command).filter(|report| report.is_fresh(now_millis(), USAGE_FRESHNESS_MS));
        match cached {
            Some(report) => Ok(report),
            None => refreshed_usage(runtime, command),
        }
    }

    pub fn refresh_plan_usage(&self, command: AgentCommand) -> AppResult<UsageReport> {
        refreshed_usage(self.runtime(), command)
    }
}

#[cfg(test)]
mod tests {
    use std::os::unix::process::CommandExt;

    use super::*;

    fn chat_with(command: AgentCommand, model: &str, effort: &str) -> Chat {
        Chat {
            id: "c1".into(),
            workspace_id: "w1".into(),
            project_id: "p1".into(),
            provider: Provider::Claude,
            command,
            model: model.into(),
            effort: effort.into(),
            session_id: "s1".into(),
            title: "t".into(),
            state: ChatState::Review,
            created_at: 0,
            updated_at: 0,
            last_user_message_at: 0,
            branch: None,
            worktree_path: None,
            is_worktree_removed: false,
            permission_mode: PermissionMode::Default,
            is_fast_mode: false,
            is_ultracode: false,
            agent: String::new(),
            parent_chat_id: None,
        }
    }

    fn options(command: AgentCommand, model: &str, effort: &str) -> ChatOptions {
        ChatOptions {
            command,
            model: model.into(),
            effort: effort.into(),
            permission_mode: PermissionMode::Default,
            is_fast_mode: false,
            is_ultracode: false,
            agent: String::new(),
        }
    }

    fn with_mode(options: ChatOptions, permission_mode: PermissionMode) -> ChatOptions {
        ChatOptions { permission_mode, ..options }
    }

    #[test]
    fn discovers_each_model_once_and_rejects_odd_model_names() {
        assert_eq!(discovery_model(None).unwrap(), "");
        assert_eq!(discovery_model(Some("default".into())).unwrap(), "");
        assert_eq!(discovery_model(Some("claude-opus-4-1[1m]".into())).unwrap(), "claude-opus-4-1[1m]");
        assert!(discovery_model(Some("opus --dangerously-skip-permissions".into())).is_err());
    }

    #[test]
    fn switches_models_live_but_respawns_for_max_effort_or_command_changes() {
        let chat = chat_with(AgentCommand::Claude, "sonnet", "high");
        assert_eq!(live_change(&chat, &options(AgentCommand::Claude, "sonnet", "high")), LiveChange::Switch(vec![]));
        assert_eq!(
            live_change(&chat, &options(AgentCommand::Claude, "opus", "high")),
            LiveChange::Switch(vec![LiveSwitch::Model("opus".into())])
        );
        assert_eq!(live_change(&chat, &options(AgentCommand::Claude, "opus", "max")), LiveChange::Respawn);
        assert_eq!(live_change(&chat, &options(AgentCommand::ClaudeLyxa, "sonnet", "high")), LiveChange::Respawn);
        assert_eq!(live_change(&chat, &options(AgentCommand::Claude, "sonnet", "")), LiveChange::Respawn);
    }

    #[test]
    fn allows_live_switches_mid_turn_but_refuses_changes_that_respawn() {
        let chat = chat_with(AgentCommand::Claude, "sonnet", "high");
        assert!(ensure_switchable_mid_turn(&chat, &options(AgentCommand::Claude, "opus", "xhigh")).is_ok());
        let planning = with_mode(options(AgentCommand::Claude, "opus", "high"), PermissionMode::Plan);
        assert!(ensure_switchable_mid_turn(&chat, &planning).is_ok());
        assert!(ensure_switchable_mid_turn(&chat, &options(AgentCommand::Claude, "sonnet", "max")).is_err());
        assert!(ensure_switchable_mid_turn(&chat, &options(AgentCommand::ClaudeLyxa, "sonnet", "high")).is_err());
        let bypassing = with_mode(options(AgentCommand::Claude, "sonnet", "high"), PermissionMode::BypassPermissions);
        assert!(ensure_switchable_mid_turn(&chat, &bypassing).is_err());
        let designing = ChatOptions { agent: "design".into(), ..options(AgentCommand::Claude, "sonnet", "high") };
        assert!(ensure_switchable_mid_turn(&chat, &designing).is_err());
        assert_eq!(live_change(&chat, &designing), LiveChange::Respawn);
    }

    #[test]
    fn applies_effort_fast_mode_and_ultracode_live_as_flag_settings() {
        let chat = chat_with(AgentCommand::Claude, "sonnet", "high");
        let faster =
            ChatOptions { is_fast_mode: true, is_ultracode: true, ..options(AgentCommand::Claude, "sonnet", "xhigh") };
        let LiveChange::Switch(switches) = live_change(&chat, &faster) else { panic!("expected a live switch") };
        let expected = FlagChange { effort: Some("xhigh".into()), is_fast_mode: Some(true), is_ultracode: Some(true) };
        assert_eq!(switches, vec![LiveSwitch::Flags(expected.clone())]);
        let request: serde_json::Value = serde_json::from_str(&switches[0].request("f1")).unwrap();
        assert_eq!(
            request["request"],
            serde_json::json!({"subtype": "apply_flag_settings",
                "settings": {"effortLevel": "xhigh", "fastMode": true, "ultracode": true}})
        );
        let undo = switches[0].undo_from(&chat);
        let undo_expected =
            FlagChange { effort: Some("high".into()), is_fast_mode: Some(false), is_ultracode: Some(false) };
        assert_eq!(undo, LiveSwitch::Flags(undo_expected));
        assert_eq!(undo.applied_to(faster), chat_options(&chat));
        let only_fast = ChatOptions { is_fast_mode: true, ..options(AgentCommand::Claude, "sonnet", "high") };
        let LiveChange::Switch(fast_switch) = live_change(&chat, &only_fast) else { panic!("expected a live switch") };
        let request: serde_json::Value = serde_json::from_str(&fast_switch[0].request("f2")).unwrap();
        assert_eq!(request["request"]["settings"], serde_json::json!({"fastMode": true}));
    }

    #[test]
    fn switches_permission_modes_live_but_respawns_to_bypass_them() {
        let chat = chat_with(AgentCommand::Claude, "sonnet", "high");
        let same = options(AgentCommand::Claude, "sonnet", "high");
        assert_eq!(
            live_change(&chat, &with_mode(same.clone(), PermissionMode::Plan)),
            LiveChange::Switch(vec![LiveSwitch::PermissionMode(PermissionMode::Plan)])
        );
        assert_eq!(
            live_change(&chat, &with_mode(options(AgentCommand::Claude, "opus", "high"), PermissionMode::AcceptEdits)),
            LiveChange::Switch(vec![
                LiveSwitch::Model("opus".into()),
                LiveSwitch::PermissionMode(PermissionMode::AcceptEdits)
            ])
        );
        assert_eq!(
            live_change(&chat, &with_mode(same.clone(), PermissionMode::BypassPermissions)),
            LiveChange::Respawn
        );
        let bypassing = Chat { permission_mode: PermissionMode::BypassPermissions, ..chat };
        assert_eq!(
            live_change(&bypassing, &same),
            LiveChange::Switch(vec![LiveSwitch::PermissionMode(PermissionMode::Default)])
        );
    }

    #[test]
    fn switches_into_auto_live_without_a_restart() {
        let chat = chat_with(AgentCommand::Claude, "sonnet", "high");
        let auto = with_mode(options(AgentCommand::Claude, "sonnet", "high"), PermissionMode::Auto);
        assert_eq!(
            live_change(&chat, &auto),
            LiveChange::Switch(vec![LiveSwitch::PermissionMode(PermissionMode::Auto)])
        );
        let request: serde_json::Value =
            serde_json::from_str(&LiveSwitch::PermissionMode(PermissionMode::Auto).request("a1")).unwrap();
        assert_eq!(request["request"], serde_json::json!({"subtype": "set_permission_mode", "mode": "auto"}));
    }

    #[test]
    fn sends_set_permission_mode_with_the_cli_mode_name() {
        let request: serde_json::Value =
            serde_json::from_str(&LiveSwitch::PermissionMode(PermissionMode::BypassPermissions).request("r1")).unwrap();
        assert_eq!(request["request_id"], "r1");
        assert_eq!(request["request"]["subtype"], "set_permission_mode");
        assert_eq!(request["request"]["mode"], "bypassPermissions");
    }

    #[test]
    fn undoes_a_refused_switch_back_to_the_value_before_it() {
        let before = chat_with(AgentCommand::Claude, "sonnet", "high");
        let to_plan = LiveSwitch::PermissionMode(PermissionMode::Plan);
        let undo = to_plan.undo_from(&before);
        assert_eq!(undo, LiveSwitch::PermissionMode(PermissionMode::Default));
        let switched = to_plan.applied_to(chat_options(&before));
        assert_eq!(undo.applied_to(switched), chat_options(&before));
        assert_eq!(LiveSwitch::Model("opus".into()).undo_from(&before), LiveSwitch::Model("sonnet".into()));
        assert_eq!(
            undo.refusal("bypass_restricted"),
            "Claude Code kept the previous permission mode: bypass_restricted"
        );
    }

    #[test]
    fn accepts_text_images_or_both_but_not_an_empty_message() {
        let image: Attachment =
            serde_json::from_value(serde_json::json!({"mediaType": "image/png", "dataBase64": "aGk="})).unwrap();
        assert!(validated_message("hi", &[]).is_ok());
        assert!(validated_message("  ", std::slice::from_ref(&image)).is_ok());
        assert!(validated_message("look", &[image]).is_ok());
        assert!(validated_message(" \n ", &[]).is_err());
        assert!(validated_message(&"a".repeat(MAX_MESSAGE_LENGTH + 1), &[]).is_err());
        let broken: Attachment =
            serde_json::from_value(serde_json::json!({"mediaType": "image/gif", "dataBase64": "%%"})).unwrap();
        assert!(validated_message("hi", &[broken]).is_err());
    }

    #[test]
    fn scopes_always_allow_answers_and_rejects_scopes_on_other_answers() {
        assert_eq!(rule_scope(PermissionDecision::Always, None).unwrap(), Some(RuleScope::Session));
        let project = rule_scope(PermissionDecision::Always, Some(RuleScope::LocalSettings)).unwrap();
        assert_eq!(project, Some(RuleScope::LocalSettings));
        assert_eq!(rule_scope(PermissionDecision::Once, None).unwrap(), None);
        assert!(rule_scope(PermissionDecision::Deny, Some(RuleScope::Session)).is_err());
        assert!(serde_json::from_str::<RuleScope>("\"userSettings\"").is_err());
        assert!(serde_json::from_str::<RuleScope>("\"localSettings\"").is_ok());
    }

    const BACKGROUND_TURN: &str = include_str!("fixtures/background_turn.jsonl");

    fn events_of(capture: &str) -> Vec<AgentEvent> {
        let mut parser = StreamParser::new(Source::Live);
        capture.lines().flat_map(|line| parser.parse_line(line)).collect()
    }

    fn turn_in_progress() -> Activity {
        Activity { is_turn_active: true, ..Activity::new() }
    }

    #[test]
    fn stays_running_while_a_background_subagent_works_after_the_turn_ends() {
        let mut activity = turn_in_progress();
        let events = events_of(BACKGROUND_TURN);
        let first_end = events.iter().position(|event| matches!(event, AgentEvent::TurnEnded { .. })).unwrap();
        let (first_turn, rest) = events.split_at(first_end + 1);
        let mut states: Vec<_> =
            first_turn.iter().filter_map(|event| state_after_event(&mut activity, event)).collect();
        assert!(states.is_empty() && activity.is_busy() && !activity.is_idle_for(Duration::ZERO));
        states.extend(rest.iter().filter_map(|event| state_after_event(&mut activity, event)));
        assert_eq!(states, vec![ChatState::Review, ChatState::Running, ChatState::Review]);
        assert!(activity.is_idle_for(Duration::ZERO));
    }

    #[test]
    fn settles_a_failed_turn_only_once_its_subagents_finish() {
        let mut activity = turn_in_progress();
        let started = AgentEvent::SubagentStarted {
            tool_use_id: "a".into(),
            agent_type: "coding".into(),
            description: "".into(),
        };
        let failed = AgentEvent::TurnEnded { is_error: true, cost_usd: None, message: Some("boom".into()) };
        let finished = AgentEvent::SubagentFinished { tool_use_id: "a".into(), is_error: false, summary: "".into() };
        assert_eq!(state_after_event(&mut activity, &started), None);
        assert_eq!(state_after_event(&mut activity, &failed), None);
        assert_eq!(state_after_event(&mut activity, &finished), Some(ChatState::Failed));
        assert_eq!(state_after_event(&mut activity, &finished), None);
        assert_eq!(state_after_event(&mut activity, &started), Some(ChatState::Running));
    }

    #[test]
    fn treats_any_waiting_state_as_a_running_turn() {
        let runtime = AgentRuntime::default();
        let mut chat = chat_with(AgentCommand::Claude, "sonnet", "high");
        assert!(!is_turn_running(&runtime, &chat));
        for state in [ChatState::Running, ChatState::Permission, ChatState::Question] {
            chat.state = state;
            assert!(is_turn_running(&runtime, &chat));
        }
    }

    type ChatEvents = Arc<Mutex<Vec<serde_json::Value>>>;

    fn scratch_hive() -> (Hive, std::path::PathBuf) {
        let folder = std::env::temp_dir().join(format!("exarch-runtime-{}", new_id()));
        std::fs::create_dir_all(&folder).unwrap();
        (Hive::in_memory(&folder).unwrap(), folder)
    }

    fn created_chat_id(hive: &Hive, folder: &Path) -> String {
        let workspace_id = hive.list_workspaces().unwrap()[0].id.clone();
        let project = hive.add_project(&workspace_id, folder).unwrap();
        let draft = serde_json::json!({"projectId": project.id, "provider": "Claude Code", "command": "claude",
            "model": "default", "effort": "", "permissionMode": "default", "title": "Hello"});
        let chat = hive.dispatch("create_chat", &serde_json::json!({"draft": draft})).unwrap();
        chat["id"].as_str().unwrap().to_string()
    }

    fn stand_in_agent(hive: &Hive, chat_id: &str) -> (Arc<AgentProcess>, BufReader<ChildStdout>) {
        let (process, stdout) = scripted_agent(hive, chat_id, "exec cat");
        (process, BufReader::new(stdout))
    }

    fn scripted_agent(hive: &Hive, chat_id: &str, script: &str) -> (Arc<AgentProcess>, ChildStdout) {
        let mut child = std::process::Command::new("/bin/sh")
            .args(["-c", script])
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .process_group(0)
            .spawn()
            .unwrap();
        let stdin = child.stdin.take().unwrap();
        let stdout = child.stdout.take().unwrap();
        let process = Arc::new(AgentProcess {
            child: Mutex::new(child),
            stdin: Mutex::new(stdin),
            activity: Mutex::new(Activity::new()),
            permissions: Mutex::new(HashMap::new()),
            pending_undos: Mutex::new(HashMap::new()),
            stderr_tail: Arc::default(),
        });
        locked(&hive.runtime().processes).insert(chat_id.to_string(), process.clone());
        (process, stdout)
    }

    fn stop_stand_in(process: &AgentProcess) {
        let mut child = locked(&process.child);
        let _ = child.kill();
        let _ = child.wait();
    }

    fn recorded_chat_events(hive: &Hive) -> ChatEvents {
        let seen = ChatEvents::default();
        let sink = seen.clone();
        hive.events().subscribe(move |event| {
            if event.name == CHAT_EVENT {
                let mut payload: serde_json::Value = serde_json::from_str(event.payload.get()).unwrap();
                let moment = payload["event"].as_object_mut().unwrap().remove("happenedAt");
                assert!(moment.is_some_and(|moment| moment.is_i64()), "{payload}");
                locked(&sink).push(payload["event"].clone());
            }
        });
        seen
    }

    fn pending_request(request_id: &str, tool_name: &str, input: serde_json::Value) -> PermissionRequest {
        PermissionRequest {
            request_id: request_id.into(),
            tool_use_id: None,
            tool_name: tool_name.into(),
            input,
            suggestions: Vec::new(),
            is_rule_suppressed: false,
            prompt: AgentEvent::QuestionAsked { request_id: request_id.into(), questions: Vec::new() },
        }
    }

    #[test]
    fn announces_each_sent_message_under_the_uuid_claude_stores_it_with() {
        let (hive, folder) = scratch_hive();
        let chat_id = created_chat_id(&hive, &folder);
        let (process, mut written) = stand_in_agent(&hive, &chat_id);
        let seen = recorded_chat_events(&hive);
        hive.send_message(&chat_id, "hello", None).unwrap();
        let mut first_line = String::new();
        written.read_line(&mut first_line).unwrap();
        stop_stand_in(&process);
        let sent: serde_json::Value = serde_json::from_str(&first_line).unwrap();
        let expected = serde_json::json!({"kind": "userText", "text": "hello", "images": [], "lineId": sent["uuid"]});
        assert!(sent["uuid"].is_string());
        assert_eq!(*locked(&seen), vec![expected]);
    }

    #[test]
    fn announces_answers_and_interrupts_so_every_client_settles_them() {
        let (hive, _) = scratch_hive();
        let (process, _written) = stand_in_agent(&hive, "c1");
        let questions = serde_json::json!({"questions": [{"question": "Color?"}]});
        locked(&process.permissions).insert("r1".into(), pending_request("r1", "Bash", serde_json::json!({})));
        locked(&process.permissions).insert("r2".into(), pending_request("r2", "AskUserQuestion", questions));
        let seen = recorded_chat_events(&hive);
        let denial = PermissionAnswer { request_id: "r1".into(), decision: PermissionDecision::Deny, suggestion: None };
        hive.answer_permission("c1", &denial).unwrap();
        let answers = HashMap::from([("Color?".to_string(), "Blue".to_string())]);
        hive.answer_question("c1", "r2", &answers).unwrap();
        hive.interrupt_chat("c1").unwrap();
        stop_stand_in(&process);
        let expected = vec![
            serde_json::json!({"kind": "permissionDecided", "requestId": "r1", "decision": "deny"}),
            serde_json::json!({"kind": "questionAnswered", "requestId": "r2", "answers": {"Color?": "Blue"}}),
            serde_json::json!({"kind": "interrupted"}),
        ];
        assert_eq!(*locked(&seen), expected);
    }

    #[test]
    fn ends_the_newest_history_page_with_prompts_still_waiting_for_an_answer() {
        let (hive, folder) = scratch_hive();
        let chat_id = created_chat_id(&hive, &folder);
        let (process, _written) = stand_in_agent(&hive, &chat_id);
        let line = r#"{"type":"control_request","request_id":"b1","request":{"subtype":"can_use_tool",
            "tool_name":"Bash","tool_use_id":"toolu_b","input":{"command":"ls"}}}"#
            .replace('\n', "");
        let mut parser = StreamParser::new(Source::Live);
        let asked = parser.parse_line_events(&line);
        for request in parser.take_permission_requests() {
            locked(&process.permissions).insert(request.request_id.clone(), request);
        }
        let newest = crate::transcripts::HistoryPageQuery { chat_id: chat_id.clone(), before: None, limit: None };
        let waiting = hive.load_chat_history_page(&newest).unwrap();
        let denial = PermissionAnswer { request_id: "b1".into(), decision: PermissionDecision::Deny, suggestion: None };
        hive.answer_permission(&chat_id, &denial).unwrap();
        let settled = hive.load_chat_history_page(&newest).unwrap();
        stop_stand_in(&process);
        assert!(matches!(&asked[0].event, AgentEvent::PermissionRequested { request_id, .. } if request_id == "b1"));
        assert_eq!(waiting.events, asked);
        assert!(settled.events.is_empty(), "{:?}", settled.events);
    }

    const FAILS_WHEN_TERMINATED: &str = r#"trap 'echo "{\"type\":\"result\",\"subtype\":\"error\",\"is_error\":true,\"result\":\"killed\"}"; exit 1' TERM
        echo "{\"type\":\"ready\"}"; while :; do sleep 0.05; done"#;
    const SLOW_TO_STOP: &str = r#"trap 'sleep 0.4; exit 0' TERM; echo ready; while :; do sleep 0.05; done"#;

    fn set_state(hive: &Hive, chat_id: &str, state: &str) -> serde_json::Value {
        let changed = hive.dispatch("set_chat_state", &serde_json::json!({"chatId": chat_id, "state": state})).unwrap();
        changed["state"].clone()
    }

    fn state_of(hive: &Hive, chat_id: &str) -> ChatState {
        chats::chat(&hive.db().connection(), chat_id).unwrap().state
    }

    fn pass_undo_window(process: &AgentProcess) {
        let mut activity = locked(&process.activity);
        activity.done_at = activity.done_at.map(|done_at| done_at - DONE_UNDO_WINDOW);
    }

    fn has_stopped(process: &AgentProcess) -> bool {
        !matches!(locked(&process.child).try_wait(), Ok(None))
    }

    fn wait_until(is_met: impl Fn() -> bool) {
        let deadline = Instant::now() + DONE_UNDO_WINDOW * 3;
        while !is_met() {
            assert!(Instant::now() < deadline, "the awaited change never happened");
            thread::sleep(Duration::from_millis(10));
        }
    }

    fn failed_turn() -> AgentEvent {
        AgentEvent::TurnEnded { is_error: true, cost_usd: None, message: Some("boom".into()) }
    }

    #[test]
    fn closes_only_the_done_chats_agent_once_the_undo_window_has_passed() {
        let (hive, folder) = scratch_hive();
        let chat_id = created_chat_id(&hive, &folder);
        let (process, _written) = stand_in_agent(&hive, &chat_id);
        let (other, _other_written) = stand_in_agent(&hive, "other");
        let seen = recorded_chat_events(&hive);
        let marked_at = Instant::now();
        assert_eq!(set_state(&hive, &chat_id, "done"), "done");
        wait_until(|| has_stopped(&process));
        assert!(marked_at.elapsed() >= DONE_UNDO_WINDOW);
        wait_until(|| !locked(&hive.runtime().processes).contains_key(&chat_id));
        assert_eq!(state_of(&hive, &chat_id), ChatState::Done);
        assert!(locked(&seen).is_empty());
        assert!(!has_stopped(&other));
        stop_stand_in(&other);
    }

    #[test]
    fn keeps_a_reopened_chat_open_and_counts_from_the_last_done() {
        let (hive, folder) = scratch_hive();
        let chat_id = created_chat_id(&hive, &folder);
        let (process, _written) = stand_in_agent(&hive, &chat_id);
        set_state(&hive, &chat_id, "done");
        pass_undo_window(&process);
        set_state(&hive, &chat_id, "review");
        hive.close_done_process(&chat_id);
        assert!(!has_stopped(&process));
        set_state(&hive, &chat_id, "done");
        hive.close_done_process(&chat_id);
        assert!(!has_stopped(&process));
        pass_undo_window(&process);
        hive.close_done_process(&chat_id);
        assert!(has_stopped(&process));
    }

    #[test]
    fn closes_a_busy_agent_without_a_failure_or_anything_left_running() {
        let (hive, folder) = scratch_hive();
        let chat_id = created_chat_id(&hive, &folder);
        let (process, stdout) = scripted_agent(&hive, &chat_id, FAILS_WHEN_TERMINATED);
        pump_stdout(hive.clone(), chat_id.clone(), process.clone(), stdout);
        let spawned_at = locked(&process.activity).last_seen;
        wait_until(|| locked(&process.activity).last_seen > spawned_at);
        resume_running(&hive, &chat_id, &process);
        {
            let mut activity = locked(&process.activity);
            activity.is_turn_active = true;
            activity.unfinished_subagents.insert("agent".into());
            activity.background_shells.insert("shell".into());
        }
        let request = pending_request("r1", "Bash", serde_json::json!({}));
        locked(&process.permissions).insert("r1".into(), request);
        set_state(&hive, &chat_id, "done");
        let alerts = hive.notifier().latest_alert_change(&chat_id);
        let seen = recorded_chat_events(&hive);
        ask_permission(&hive, &chat_id, &process, "r1");
        assert_eq!(state_of(&hive, &chat_id), ChatState::Done);
        pass_undo_window(&process);
        hive.close_done_process(&chat_id);
        wait_until(|| Arc::strong_count(&process) == 1);
        let expected = vec![
            serde_json::json!({"kind": "permissionCancelled", "requestId": "r1"}),
            serde_json::json!({"kind": "subagentFinished", "toolUseId": "agent", "isError": false, "summary": ""}),
            serde_json::json!({"kind": "shellFinished", "toolUseId": "shell"}),
            serde_json::json!({"kind": "turnEnded", "isError": false, "costUsd": null, "message": null}),
        ];
        assert_eq!(*locked(&seen), expected);
        assert_eq!(state_of(&hive, &chat_id), ChatState::Done);
        assert_eq!(hive.notifier().latest_alert_change(&chat_id), alerts);
        assert_eq!(hive.runtime().busy_agent_count(), 0);
        assert!(hive.runtime().pending_prompts(&chat_id).is_empty());
    }

    #[test]
    fn a_message_within_the_undo_window_keeps_the_agent_and_is_delivered() {
        let (hive, folder) = scratch_hive();
        let chat_id = created_chat_id(&hive, &folder);
        let (process, mut written) = stand_in_agent(&hive, &chat_id);
        set_state(&hive, &chat_id, "done");
        pass_undo_window(&process);
        hive.send_message(&chat_id, "one more thing", None).unwrap();
        hive.close_done_process(&chat_id);
        let mut first_line = String::new();
        written.read_line(&mut first_line).unwrap();
        assert!(first_line.contains("one more thing") && !has_stopped(&process));
        assert_eq!(state_of(&hive, &chat_id), ChatState::Running);
        apply_event(&hive, &chat_id, &process, &QUIET_TURN_END);
        assert_eq!(state_of(&hive, &chat_id), ChatState::Review);
        stop_stand_in(&process);
    }

    #[test]
    fn a_message_during_the_close_waits_for_the_old_agent_and_never_reaches_it() {
        let (hive, folder) = scratch_hive();
        let chat_id = created_chat_id(&hive, &folder);
        let (process, stdout) = scripted_agent(&hive, &chat_id, SLOW_TO_STOP);
        BufReader::new(stdout).read_line(&mut String::new()).unwrap();
        set_state(&hive, &chat_id, "done");
        pass_undo_window(&process);
        let closing = thread::spawn({
            let (hive, chat_id) = (hive.clone(), chat_id.clone());
            move || hive.close_done_process(&chat_id)
        });
        wait_until(|| process.is_closing());
        assert!(hive.runtime().process_to_continue(&chat_id).is_none());
        hive.runtime().wait_for_closing(&chat_id);
        assert!(has_stopped(&process));
        closing.join().unwrap();
        let (resumed, _written) = stand_in_agent(&hive, &chat_id);
        hive.send_message(&chat_id, "still there?", None).unwrap();
        apply_event(&hive, &chat_id, &process, &failed_turn());
        assert_eq!(state_of(&hive, &chat_id), ChatState::Running);
        assert!(!has_stopped(&resumed));
        stop_stand_in(&resumed);
    }

    const PHONE_UNDO_VISIBLE: Duration = Duration::from_secs(6);
    const STAND_IN_SCRIPT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/src/fixtures/stand_in_agent.sh");

    struct LaunchedChat {
        hive: Hive,
        folder: std::path::PathBuf,
        chat_id: String,
        process: Arc<AgentProcess>,
    }

    impl LaunchedChat {
        fn idle() -> LaunchedChat {
            let (hive, folder) = scratch_hive();
            let chat_id = created_chat_id(&hive, &folder);
            std::os::unix::fs::symlink(STAND_IN_SCRIPT, folder.join(process::STAND_IN_AGENT)).unwrap();
            hive.send_message(&chat_id, "first", None).unwrap();
            let process = hive.runtime().process(&chat_id).unwrap();
            let chat = LaunchedChat { hive, folder, chat_id, process };
            wait_until(|| chat.recorded("received").contains("first"));
            apply_event(&chat.hive, &chat.chat_id, &chat.process, &QUIET_TURN_END);
            chat
        }

        fn recorded(&self, file: &str) -> String {
            std::fs::read_to_string(self.folder.join(file)).unwrap_or_default()
        }

        fn start_closing(&self) -> thread::JoinHandle<()> {
            set_state(&self.hive, &self.chat_id, "done");
            pass_undo_window(&self.process);
            let (hive, chat_id) = (self.hive.clone(), self.chat_id.clone());
            let closing = thread::spawn(move || hive.close_done_process(&chat_id));
            wait_until(|| self.process.is_closing());
            closing
        }

        fn living_agents(&self) -> usize {
            let is_living = |pid: &&str| {
                let mut probe = std::process::Command::new("/bin/kill");
                probe.args(["-0", pid]).stderr(std::process::Stdio::null()).status().unwrap().success()
            };
            self.recorded("pids").lines().filter(is_living).count()
        }

        fn change_options(&self, change: ChatOptions) -> thread::JoinHandle<Chat> {
            let (hive, chat_id) = (self.hive.clone(), self.chat_id.clone());
            thread::spawn(move || hive.update_chat_options(&chat_id, &change).unwrap())
        }

        fn agent(&self) -> Option<Arc<AgentProcess>> {
            self.hive.runtime().process(&self.chat_id)
        }
    }

    fn messages_sharing_one_agent(gap: Duration) {
        let chat = LaunchedChat::idle();
        let closing = chat.start_closing();
        thread::scope(|scope| {
            scope.spawn(|| chat.hive.send_message(&chat.chat_id, "message A", None).unwrap());
            thread::sleep(gap);
            scope.spawn(|| chat.hive.send_message(&chat.chat_id, "message B", None).unwrap());
        });
        closing.join().unwrap();
        wait_until(|| ["message A", "message B"].iter().all(|text| chat.recorded("received").contains(text)));
        let (launches, living) = (chat.recorded("launches").lines().count(), chat.living_agents());
        chat.hive.shutdown();
        let left_after_shutdown = chat.living_agents();
        for pid in chat.recorded("pids").lines().skip(1) {
            let _ = std::process::Command::new("/bin/kill").args(["-KILL", pid]).output();
        }
        assert_eq!((launches, living, left_after_shutdown), (2, 1, 0), "messages {gap:?} apart");
    }

    #[test]
    fn messages_sent_during_one_close_share_a_single_new_agent() {
        thread::scope(|scope| {
            for gap in [0, 5, 250] {
                scope.spawn(move || messages_sharing_one_agent(Duration::from_millis(gap)));
            }
        });
    }

    #[test]
    fn a_message_waiting_for_the_close_launches_with_the_newest_options() {
        let chat = LaunchedChat::idle();
        let closing = chat.start_closing();
        let launch_lock = chat.hive.runtime().launch_lock(&chat.chat_id);
        thread::scope(|scope| {
            scope.spawn(|| chat.hive.send_message(&chat.chat_id, "second", None).unwrap());
            wait_until(|| launch_lock.try_lock().is_err());
            let chosen = options(AgentCommand::Claude, "opus", "max");
            chat.hive.update_chat_options(&chat.chat_id, &chosen).unwrap();
        });
        closing.join().unwrap();
        wait_until(|| chat.recorded("received").contains("second"));
        let launches = chat.recorded("launches");
        chat.hive.shutdown();
        assert_eq!(launches.lines().count(), 2);
        assert!(launches.lines().last().unwrap().contains("--model opus --effort max"), "{launches}");
    }

    #[test]
    fn done_during_a_restarting_option_change_starts_no_new_agent() {
        let chat = LaunchedChat::idle();
        let changing = chat.change_options(options(AgentCommand::Claude, "default", "max"));
        wait_until(|| chat.process.is_closing());
        set_state(&chat.hive, &chat.chat_id, "done");
        let updated = changing.join().unwrap();
        let has_agent = chat.agent().is_some();
        chat.hive.shutdown();
        assert!(!has_agent);
        assert_eq!(updated.state, ChatState::Done);
    }

    #[test]
    fn done_just_before_the_new_agent_is_tracked_still_closes_it() {
        let chat = LaunchedChat::idle();
        let changing = chat.change_options(options(AgentCommand::Claude, "default", "max"));
        wait_until(|| chat.process.is_closing());
        {
            let _untracked = locked(&chat.hive.runtime().processes);
            wait_until(|| has_stopped(&chat.process));
            thread::sleep(Duration::from_millis(100));
            chats::update_state(&chat.hive.db().connection(), &chat.chat_id, ChatState::Done).unwrap();
        }
        changing.join().unwrap();
        let is_kept = chat.agent().is_some_and(|agent| locked(&agent.activity).done_at.is_none());
        chat.hive.shutdown();
        assert!(!is_kept);
    }

    #[test]
    fn done_just_after_the_new_agent_is_tracked_closes_it() {
        let chat = LaunchedChat::idle();
        chat.change_options(options(AgentCommand::Claude, "default", "max")).join().unwrap();
        let relaunched = chat.agent().unwrap();
        set_state(&chat.hive, &chat.chat_id, "done");
        pass_undo_window(&relaunched);
        chat.hive.close_done_process(&chat.chat_id);
        assert!(has_stopped(&relaunched) && chat.agent().is_none());
    }

    #[test]
    fn keeps_the_agent_for_as_long_as_the_phone_offers_undo() {
        let (hive, folder) = scratch_hive();
        let chat_id = created_chat_id(&hive, &folder);
        let (process, _written) = stand_in_agent(&hive, &chat_id);
        set_state(&hive, &chat_id, "done");
        {
            let mut activity = locked(&process.activity);
            activity.done_at = activity.done_at.map(|done_at| done_at - PHONE_UNDO_VISIBLE);
        }
        hive.close_done_process(&chat_id);
        let has_closed = has_stopped(&process);
        stop_stand_in(&process);
        assert!(!has_closed);
    }

    #[test]
    fn an_undo_shows_what_the_agent_is_really_doing() {
        let (hive, folder) = scratch_hive();
        let chat_id = created_chat_id(&hive, &folder);
        let (process, _written) = stand_in_agent(&hive, &chat_id);
        locked(&process.activity).is_turn_active = true;
        set_state(&hive, &chat_id, "done");
        assert_eq!(set_state(&hive, &chat_id, "running"), "running");
        let request = pending_request("r1", "AskUserQuestion", serde_json::json!({}));
        locked(&process.permissions).insert("r1".into(), request);
        set_state(&hive, &chat_id, "done");
        assert_eq!(set_state(&hive, &chat_id, "running"), "question");
        set_state(&hive, &chat_id, "done");
        pass_undo_window(&process);
        hive.close_done_process(&chat_id);
        assert_eq!(set_state(&hive, &chat_id, "running"), "review");
    }

    #[test]
    fn answering_a_waiting_request_in_the_undo_window_keeps_the_agent() {
        let (hive, folder) = scratch_hive();
        let chat_id = created_chat_id(&hive, &folder);
        let (process, _written) = stand_in_agent(&hive, &chat_id);
        locked(&process.permissions).insert("r1".into(), pending_request("r1", "Bash", serde_json::json!({})));
        set_state(&hive, &chat_id, "done");
        pass_undo_window(&process);
        let approval =
            PermissionAnswer { request_id: "r1".into(), decision: PermissionDecision::Once, suggestion: None };
        hive.answer_permission(&chat_id, &approval).unwrap();
        hive.close_done_process(&chat_id);
        assert!(!has_stopped(&process));
        assert_eq!(state_of(&hive, &chat_id), ChatState::Running);
        stop_stand_in(&process);
    }
}

#[cfg(test)]
mod live_tests {
    use super::*;

    const MODEL: &str = "haiku";
    const TURN_TIMEOUT: Duration = Duration::from_secs(120);

    struct LiveChat {
        process: Arc<AgentProcess>,
        events: mpsc::Receiver<(AgentEvent, Vec<PermissionRequest>)>,
    }

    fn scratch_dir() -> std::path::PathBuf {
        let root = std::env::var("EXARCH_LIVE_DIR").unwrap_or_else(|_| std::env::temp_dir().display().to_string());
        let dir = Path::new(&root).join(format!("live-{}", new_id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn start(command: AgentCommand, session: SessionFlag, cwd: &Path) -> LiveChat {
        let launch = Launch {
            command,
            model: MODEL,
            effort: "",
            permission_mode: PermissionMode::Default,
            is_fast_mode: false,
            is_ultracode: false,
            agent: "",
            project_permissions: None,
            session,
            cwd,
        };
        let (process, stdout) = spawn_process(&launch).unwrap();
        let (sender, events) = mpsc::channel();
        thread::spawn(move || {
            let mut parser = StreamParser::new(Source::Live);
            read_lines(stdout, |line| {
                for event in parser.parse_line(line) {
                    let _ = sender.send((event, parser.take_permission_requests()));
                }
            });
        });
        LiveChat { process, events }
    }

    fn run_turn(
        chat: &LiveChat,
        text: &str,
        mut on_permission: impl FnMut(&PermissionRequest) -> String,
    ) -> Vec<AgentEvent> {
        chat.process.write_line(&protocol::user_message(text, &[], &new_id())).unwrap();
        let mut seen = Vec::new();
        let deadline = Instant::now() + TURN_TIMEOUT;
        while Instant::now() < deadline {
            let Ok((event, requests)) = chat.events.recv_timeout(TURN_TIMEOUT) else { break };
            eprintln!("event: {}", serde_json::to_string(&event).unwrap());
            for request in &requests {
                chat.process.write_line(&on_permission(request)).unwrap();
            }
            let is_end = matches!(event, AgentEvent::TurnEnded { .. });
            seen.push(event);
            if is_end {
                break;
            }
        }
        seen
    }

    fn streamed_text(events: &[AgentEvent]) -> String {
        events
            .iter()
            .filter_map(|event| match event {
                AgentEvent::TextDelta { text, .. } => Some(text.as_str()),
                _ => None,
            })
            .collect()
    }

    #[test]
    #[ignore = "spawns real claude processes"]
    fn live_handshake_reports_a_subscription_account() {
        for command in [AgentCommand::Claude, AgentCommand::ClaudeLyxaTeam] {
            let capabilities = discover(command, &scratch_dir(), "").unwrap();
            eprintln!("{} account: {:?}", command.as_str(), capabilities.account);
            eprintln!(
                "{} models: {:?}",
                command.as_str(),
                capabilities.models.iter().map(|m| &m.value).collect::<Vec<_>>()
            );
            assert!(capabilities.account.subscription_type.is_some());
        }
    }

    #[test]
    #[ignore = "spawns real claude processes"]
    fn live_usage_reports_plan_limits() {
        let usage = fetch_usage(AgentCommand::Claude, &scratch_dir()).unwrap();
        eprintln!("usage: {}", serde_json::to_string(&usage).unwrap());
        assert!(usage.has_plan_limits);
        assert!(usage.session.is_some() && usage.week.is_some());
    }

    #[test]
    #[ignore = "spawns real claude processes"]
    fn live_reply_streams_then_resumes_by_session_id() {
        let cwd = scratch_dir();
        let session_id = new_id();
        let chat = start(AgentCommand::Claude, SessionFlag::Start(session_id.clone()), &cwd);
        let events = run_turn(&chat, "Reply with the word ok and nothing else.", |_| unreachable!());
        assert!(streamed_text(&events).to_lowercase().contains("ok"), "{events:?}");
        assert!(events.contains(&AgentEvent::Session { session_id: session_id.clone() }));
        close_processes(vec![chat.process]);
        assert!(transcripts::find(&session_id).is_some());
        let resumed = start(AgentCommand::Claude, SessionFlag::Resume(session_id.clone()), &cwd);
        let events =
            run_turn(&resumed, "Which single word did you reply with before? Answer with just it.", |_| unreachable!());
        assert!(streamed_text(&events).to_lowercase().contains("ok"), "{events:?}");
        close_processes(vec![resumed.process]);
    }

    #[test]
    #[ignore = "spawns real claude processes"]
    fn live_message_during_a_done_close_resumes_the_chat() {
        let folder = scratch_dir();
        let hive = Hive::in_memory(&folder).unwrap();
        let workspace_id = hive.list_workspaces().unwrap()[0].id.clone();
        let project = hive.add_project(&workspace_id, &folder).unwrap();
        let draft = serde_json::json!({"projectId": project.id, "provider": "Claude Code", "command": "claude",
            "model": MODEL, "effort": "", "permissionMode": "default", "title": "Hello"});
        let chat = hive.dispatch("create_chat", &serde_json::json!({"draft": draft})).unwrap();
        let chat_id = chat["id"].as_str().unwrap();
        let state = || chats::chat(&hive.db().connection(), chat_id).unwrap().state;
        let wait_for_review = || {
            let deadline = Instant::now() + TURN_TIMEOUT;
            while state() != ChatState::Review {
                assert!(Instant::now() < deadline, "the turn never settled");
                thread::sleep(EXIT_POLL_INTERVAL);
            }
        };
        hive.send_message(chat_id, "Reply with the word ok and nothing else.", None).unwrap();
        let first = hive.runtime().process(chat_id).unwrap();
        wait_for_review();
        hive.set_chat_state(chat_id, ChatState::Done).unwrap();
        while !first.is_closing() {
            thread::sleep(Duration::from_millis(1));
        }
        hive.send_message(chat_id, "Reply with that word again.", None).unwrap();
        assert!(!matches!(locked(&first.child).try_wait(), Ok(None)));
        assert!(!Arc::ptr_eq(&first, &hive.runtime().process(chat_id).unwrap()));
        wait_for_review();
        hive.shutdown();
    }

    #[test]
    #[ignore = "spawns real claude processes"]
    fn live_permission_round_trip_runs_the_allowed_command() {
        let cwd = scratch_dir();
        let chat = start(AgentCommand::Claude, SessionFlag::Start(new_id()), &cwd);
        let mut asked = 0;
        let events =
            run_turn(&chat, "Use the Bash tool to run exactly: echo hi > f.txt . Then reply done.", |request| {
                asked += 1;
                protocol::allow_once(request)
            });
        close_processes(vec![chat.process]);
        assert!(asked >= 1, "{events:?}");
        assert!(events.iter().any(|event| matches!(event, AgentEvent::ToolFinished { is_error: false, .. })));
        assert_eq!(std::fs::read_to_string(cwd.join("f.txt")).unwrap().trim(), "hi");
    }

    #[test]
    #[ignore = "spawns real claude processes"]
    fn live_interrupt_ends_the_turn() {
        let cwd = scratch_dir();
        let chat = start(AgentCommand::Claude, SessionFlag::Start(new_id()), &cwd);
        chat.process
            .write_line(&protocol::user_message("Count from 1 to 300, one number per line.", &[], &new_id()))
            .unwrap();
        let mut seen = Vec::new();
        while let Ok((event, _)) = chat.events.recv_timeout(TURN_TIMEOUT) {
            eprintln!("event: {}", serde_json::to_string(&event).unwrap());
            if matches!(event, AgentEvent::TextDelta { .. })
                && !seen.iter().any(|e| matches!(e, AgentEvent::TextDelta { .. }))
            {
                chat.process.write_line(&protocol::interrupt_request(&new_id())).unwrap();
            }
            let is_end = matches!(event, AgentEvent::TurnEnded { .. });
            seen.push(event);
            if is_end {
                break;
            }
        }
        let after = run_turn(&chat, "Reply with the word ok and nothing else.", |_| unreachable!());
        close_processes(vec![chat.process]);
        assert!(seen.iter().any(|event| matches!(event, AgentEvent::TurnEnded { .. })));
        assert!(streamed_text(&after).to_lowercase().contains("ok"));
    }
}
