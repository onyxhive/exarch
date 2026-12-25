use std::collections::HashMap;
use std::sync::mpsc::RecvTimeoutError;
use std::sync::{Arc, Mutex, MutexGuard, mpsc};
use std::thread;
use std::time::{Duration, Instant};

use rusqlite::{Connection, OptionalExtension};
use serde::Serialize;
use serde_json::Value;

use crate::chat_viewers::{ChatViewer, ChatViewers};
use crate::chats::{Chat, ChatState};
use crate::error::AppResult;
use crate::held_alerts::{HeldAlerts, PendingAlert};
use crate::hive::Hive;
use crate::protocol::clipped;
use crate::push::{
    AlertPush, PushDevice, PushReport, PushTransport, forget_push_devices, push_alert, push_alerts, push_devices,
};

const SLEEP_FLUSH_BUDGET: Duration = Duration::from_secs(8);
const TITLE_SEPARATOR: &str = " · ";
const MAX_SUBJECT_CHARS: usize = 200;
const WAITING_ALERT_LIFETIME: Duration = Duration::from_secs(60 * 60);
const SETTLED_ALERT_LIFETIME: Duration = Duration::from_secs(24 * 60 * 60);
const PUSH_THREAD: &str = "phone-push";
const HELD_ALERT_CHECK: Duration = Duration::from_secs(25);
const BIDI_CONTROLS: [char; 11] = [
    '\u{200e}', '\u{200f}', '\u{202a}', '\u{202b}', '\u{202c}', '\u{202d}', '\u{202e}', '\u{2066}', '\u{2067}',
    '\u{2068}', '\u{2069}',
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Alert {
    Approval,
    Question,
    Finished,
    Failed,
}

impl Alert {
    pub fn after(previous: Option<ChatState>, current: ChatState) -> Option<Alert> {
        let was_turn_active = previous.is_some_and(ChatState::is_turn_active);
        if !was_turn_active || previous == Some(current) {
            return None;
        }
        match current {
            ChatState::Permission => Some(Alert::Approval),
            ChatState::Question => Some(Alert::Question),
            ChatState::Review => Some(Alert::Finished),
            ChatState::Failed => Some(Alert::Failed),
            ChatState::Running | ChatState::Done => None,
        }
    }

    fn body(self, tool: Option<&str>, subject: Option<&str>) -> String {
        match (self, tool, subject) {
            (Alert::Approval, Some(tool), Some(subject)) => format!("Needs your approval: {tool}\n{subject}"),
            (Alert::Approval, Some(tool), None) => format!("Needs your approval: {tool}"),
            (Alert::Approval, None, _) => "Needs your approval".into(),
            (Alert::Question, _, _) => "Asked a question".into(),
            (Alert::Finished, _, _) => "Finished".into(),
            (Alert::Failed, _, _) => "Failed".into(),
        }
    }

    fn push_lifetime(self) -> Duration {
        match self {
            Alert::Approval | Alert::Question => WAITING_ALERT_LIFETIME,
            Alert::Finished | Alert::Failed => SETTLED_ALERT_LIFETIME,
        }
    }
}

pub struct PendingApproval<'a> {
    pub request_id: &'a str,
    pub tool: Option<&'a str>,
    pub input: Option<&'a Value>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApprovalSubject {
    pub text: String,
    pub is_complete: bool,
}

fn is_hidden_char(character: char) -> bool {
    character.is_control() || BIDI_CONTROLS.contains(&character)
}

fn subject_field(tool: &str) -> Option<&'static str> {
    match tool {
        "Bash" => Some("command"),
        "Write" | "Edit" | "MultiEdit" | "Read" => Some("file_path"),
        "NotebookEdit" => Some("notebook_path"),
        "WebFetch" => Some("url"),
        "WebSearch" => Some("query"),
        _ => None,
    }
}

impl ApprovalSubject {
    pub fn of(approval: &PendingApproval<'_>) -> Option<ApprovalSubject> {
        let field = subject_field(approval.tool?)?;
        let raw = approval.input?.get(field)?.as_str()?.trim();
        if raw.is_empty() {
            return None;
        }
        let has_hidden_chars = raw.chars().any(is_hidden_char);
        let visible: String =
            raw.chars().map(|character| if is_hidden_char(character) { ' ' } else { character }).collect();
        let is_complete = !has_hidden_chars && visible.chars().count() <= MAX_SUBJECT_CHARS;
        Some(ApprovalSubject { text: clipped(&visible, MAX_SUBJECT_CHARS), is_complete })
    }
}

pub struct AlertContext<'a> {
    pub workspace: &'a str,
    pub chat: &'a Chat,
    pub tool: Option<&'a str>,
    pub subject: Option<&'a str>,
}

impl AlertContext<'_> {
    fn title(&self) -> String {
        if self.workspace.is_empty() {
            return self.chat.title.clone();
        }
        format!("{}{TITLE_SEPARATOR}{}", self.workspace, self.chat.title)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AlertApproval {
    pub request_id: String,
    pub offers_approve: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneAlert {
    pub chat_id: String,
    pub kind: Alert,
    pub title: String,
    pub body: String,
    pub approval: Option<AlertApproval>,
}

impl PhoneAlert {
    pub fn of(alert: Alert, context: &AlertContext<'_>, approval: Option<AlertApproval>) -> PhoneAlert {
        PhoneAlert {
            chat_id: context.chat.id.clone(),
            kind: alert,
            title: context.title(),
            body: alert.body(context.tool, context.subject),
            approval,
        }
    }
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn workspace_name(connection: &Connection, workspace_id: &str) -> AppResult<String> {
    let name = connection
        .query_row("SELECT name FROM workspaces WHERE id = ?1", [workspace_id], |row| row.get(0))
        .optional()?;
    Ok(name.unwrap_or_default())
}

type PresenceCheck = Arc<dyn Fn() -> bool + Send + Sync>;
type SharedPresence = Arc<Mutex<Option<PresenceCheck>>>;

struct ChatAlert<'a> {
    alert: Alert,
    chat: &'a Chat,
    workspace: String,
    approval: Option<&'a PendingApproval<'a>>,
    subject: Option<ApprovalSubject>,
}

impl ChatAlert<'_> {
    fn context(&self) -> AlertContext<'_> {
        AlertContext {
            workspace: &self.workspace,
            chat: self.chat,
            tool: self.approval.and_then(|approval| approval.tool),
            subject: self.subject.as_ref().map(|subject| subject.text.as_str()),
        }
    }

    fn pending_approval(&self) -> Option<&PendingApproval<'_>> {
        self.approval.filter(|_| self.alert == Alert::Approval)
    }

    fn offers_approve(&self) -> bool {
        self.subject.as_ref().is_some_and(|subject| subject.is_complete)
    }

    fn phone_alert(&self) -> PhoneAlert {
        let approval = self.pending_approval().map(|approval| AlertApproval {
            request_id: approval.request_id.to_string(),
            offers_approve: self.offers_approve(),
        });
        PhoneAlert::of(self.alert, &self.context(), approval)
    }
}

struct AlertDelivery {
    alert: PhoneAlert,
    phones: Vec<PushDevice>,
}

impl AlertDelivery {
    fn has_recipients(&self) -> bool {
        !self.phones.is_empty()
    }

    fn push(&self) -> AlertPush<'_, PhoneAlert> {
        AlertPush { phones: &self.phones, alert: &self.alert, lifetime: self.alert.kind.push_lifetime() }
    }
}

type UnregisteredTokens = Arc<Mutex<Vec<String>>>;

fn note_push_report(report: AppResult<PushReport>, unregistered: &UnregisteredTokens) -> AppResult<()> {
    let report = report.inspect_err(|error| eprintln!("phone push failed: {error}"))?;
    for error in &report.errors {
        eprintln!("phone push failed: {error}");
    }
    locked(unregistered).extend(report.unregistered);
    Ok(())
}

fn cancelling_viewers(held: &HeldAlerts<AlertDelivery>) -> ChatViewers {
    let held = held.clone();
    ChatViewers::telling(move |chat_id| held.cancel(chat_id))
}

struct Courier {
    push: Arc<dyn PushTransport>,
    unregistered: UnregisteredTokens,
    held: HeldAlerts<AlertDelivery>,
    viewers: ChatViewers,
    desktop_viewers: ChatViewers,
    presence: SharedPresence,
}

impl Courier {
    fn is_user_at_machine(&self) -> bool {
        let presence = locked(&self.presence).clone();
        presence.is_some_and(|is_present| is_present())
    }

    fn deliver_or_hold(&self, pending: PendingAlert<AlertDelivery>) {
        if self.is_user_at_machine() {
            return self.hold_unless_on_screen(pending);
        }
        self.send_held();
        self.send(pending.delivery);
    }

    fn hold_unless_on_screen(&self, pending: PendingAlert<AlertDelivery>) {
        if self.desktop_viewers.is_viewed(&pending.chat_id) || self.viewers.is_viewed(&pending.chat_id) {
            return;
        }
        self.held.hold(pending, Instant::now());
    }

    fn release_held_once_away(&self) {
        self.held.forget_expired(Instant::now());
        if self.held.is_empty() || self.is_user_at_machine() {
            return;
        }
        self.send_held();
    }

    fn send_held(&self) {
        for pending in self.held.release(Instant::now()) {
            self.send(pending.delivery);
        }
    }

    fn send_held_before(&self, deadline: Instant) {
        let unseen: Vec<PendingAlert<AlertDelivery>> = self
            .held
            .release(Instant::now())
            .into_iter()
            .filter(|pending| !self.viewers.is_viewed(&pending.chat_id))
            .collect();
        if self.push_together_before(&unseen, deadline).is_ok() {
            return;
        }
        for pending in unseen {
            self.held.hold(pending, Instant::now());
        }
    }

    fn push_together_before(&self, pending: &[PendingAlert<AlertDelivery>], deadline: Instant) -> AppResult<()> {
        let pushes: Vec<AlertPush<'_, PhoneAlert>> =
            pending.iter().map(|pending| pending.delivery.push()).filter(|push| !push.phones.is_empty()).collect();
        if pushes.is_empty() {
            return Ok(());
        }
        let time_left = deadline.saturating_duration_since(Instant::now());
        note_push_report(push_alerts(self.push.as_ref(), &pushes, time_left), &self.unregistered)
    }

    fn send(&self, delivery: AlertDelivery) {
        if delivery.phones.is_empty() || self.viewers.is_viewed(&delivery.alert.chat_id) {
            return;
        }
        let _ = note_push_report(push_alert(self.push.as_ref(), &delivery.push()), &self.unregistered);
    }
}

fn deliver_in_order(alerts: mpsc::Receiver<PendingAlert<AlertDelivery>>, courier: Arc<Courier>, check_every: Duration) {
    loop {
        match alerts.recv_timeout(check_every) {
            Ok(pending) => courier.deliver_or_hold(pending),
            Err(RecvTimeoutError::Timeout) => courier.release_held_once_away(),
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

fn started_push_worker(courier: Arc<Courier>, check_every: Duration) -> mpsc::Sender<PendingAlert<AlertDelivery>> {
    let (alerts, queued) = mpsc::channel();
    let spawned =
        thread::Builder::new().name(PUSH_THREAD.into()).spawn(move || deliver_in_order(queued, courier, check_every));
    if let Err(error) = spawned {
        eprintln!("phone alerts are off, the alert thread did not start: {error}");
    }
    alerts
}

pub struct Notifier {
    courier: Arc<Courier>,
    pending_alerts: mpsc::Sender<PendingAlert<AlertDelivery>>,
    unregistered: UnregisteredTokens,
    last_states: Mutex<HashMap<String, ChatState>>,
    viewers: ChatViewers,
    desktop_viewers: ChatViewers,
    held: HeldAlerts<AlertDelivery>,
    presence: SharedPresence,
}

impl Notifier {
    pub fn new(push: Arc<dyn PushTransport>) -> Notifier {
        Notifier::checking_held_alerts_every(push, HELD_ALERT_CHECK)
    }

    fn checking_held_alerts_every(push: Arc<dyn PushTransport>, check_every: Duration) -> Notifier {
        let unregistered = UnregisteredTokens::default();
        let held = HeldAlerts::default();
        let presence = SharedPresence::default();
        let viewers = cancelling_viewers(&held);
        let desktop_viewers = cancelling_viewers(&held);
        let courier = Arc::new(Courier {
            push,
            unregistered: Arc::clone(&unregistered),
            held: held.clone(),
            viewers: viewers.clone(),
            desktop_viewers: desktop_viewers.clone(),
            presence: Arc::clone(&presence),
        });
        Notifier {
            pending_alerts: started_push_worker(Arc::clone(&courier), check_every),
            courier,
            unregistered,
            last_states: Mutex::new(HashMap::new()),
            viewers,
            desktop_viewers,
            held,
            presence,
        }
    }

    fn alert_on_change(&self, chat: &Chat) -> Option<Alert> {
        let previous = locked(&self.last_states).insert(chat.id.clone(), chat.state);
        if previous != Some(chat.state) {
            self.held.supersede(&chat.id);
        }
        Alert::after(previous, chat.state)
    }

    fn forget_unregistered_phones(&self, connection: &Connection) {
        let unregistered = std::mem::take(&mut *locked(&self.unregistered));
        if let Err(error) = forget_push_devices(connection, &unregistered) {
            eprintln!("could not forget unregistered phones: {error}");
        }
    }

    fn delivery_for(
        &self,
        connection: &Connection,
        chat: &Chat,
        approval: Option<&PendingApproval<'_>>,
    ) -> Option<AlertDelivery> {
        let alert = self.alert_on_change(chat)?;
        if self.viewers.is_viewed(&chat.id) {
            return None;
        }
        let chat_alert = ChatAlert {
            alert,
            chat,
            workspace: workspace_name(connection, &chat.workspace_id).unwrap_or_default(),
            approval,
            subject: approval.and_then(ApprovalSubject::of),
        };
        self.forget_unregistered_phones(connection);
        let phones = push_devices(connection).unwrap_or_default();
        Some(AlertDelivery { alert: chat_alert.phone_alert(), phones })
    }

    pub fn notify(&self, connection: &Connection, chat: &Chat, approval: Option<&PendingApproval<'_>>) {
        if chat.parent_chat_id.is_some() {
            return;
        }
        let Some(delivery) = self.delivery_for(connection, chat, approval) else { return };
        if !delivery.has_recipients() {
            return;
        }
        let pending = PendingAlert { chat_id: chat.id.clone(), change: self.held.latest_change(&chat.id), delivery };
        let _ = self.pending_alerts.send(pending);
    }

    pub fn chat_viewer(&self) -> ChatViewer {
        self.viewers.viewer()
    }

    pub fn desktop_chat_viewer(&self) -> ChatViewer {
        self.desktop_viewers.viewer()
    }

    pub fn drop_held_alert(&self, chat_id: &str) {
        self.held.supersede(chat_id);
    }

    pub fn send_held_alerts_now(&self) {
        self.courier.send_held_before(Instant::now() + SLEEP_FLUSH_BUDGET);
    }

    #[cfg(test)]
    pub(crate) fn latest_alert_change(&self, chat_id: &str) -> u64 {
        self.held.latest_change(chat_id)
    }

    pub fn hold_while(&self, is_user_at_machine: impl Fn() -> bool + Send + Sync + 'static) {
        *locked(&self.presence) = Some(Arc::new(is_user_at_machine));
    }
}

impl Hive {
    pub fn chat_viewer(&self) -> ChatViewer {
        self.notifier().chat_viewer()
    }

    pub fn desktop_chat_viewer(&self) -> ChatViewer {
        self.notifier().desktop_chat_viewer()
    }

    pub fn hold_phone_alerts_while(&self, is_user_at_machine: impl Fn() -> bool + Send + Sync + 'static) {
        self.notifier().hold_while(is_user_at_machine);
    }

    pub fn send_held_phone_alerts_now(&self) {
        self.notifier().send_held_alerts_now();
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc;

    use serde_json::json;

    use super::*;
    use crate::chats::{AgentCommand, Provider};
    use crate::db::Db;
    use crate::error::AppError;
    use crate::push::tests::{FakeExpo, KEY, TOKEN, fake_expo, opened, registration};
    use crate::push::{PushRegistration, save_push_device};
    use crate::workspaces::{ensure_default_workspace, workspaces};

    const RECEIVE_TIMEOUT: Duration = Duration::from_secs(2);
    const GONE_TOKEN: &str = "ExponentPushToken[gone]";
    const HIVE_ID: &str = "h1";

    type Pushed = mpsc::Receiver<Value>;

    fn pushing_notifier() -> (Notifier, Pushed) {
        let (expo, pushed) = fake_expo(&[GONE_TOKEN]);
        (Notifier::new(Arc::new(expo)), pushed)
    }

    fn register_phone(connection: &Connection, registration: &PushRegistration) {
        save_push_device(connection, &PushDevice::try_from(registration).unwrap()).unwrap();
    }

    fn with_phone(db: &Db) {
        register_phone(&db.connection(), &registration(TOKEN, &KEY, HIVE_ID));
    }

    fn next_pushed_alert(pushed: &Pushed) -> Value {
        let body = pushed.recv_timeout(RECEIVE_TIMEOUT).unwrap();
        opened(&KEY, &body[0]["data"])
    }

    fn fresh_db() -> (Db, String) {
        let db = Db::open_in_memory().unwrap();
        let workspace_id = {
            let connection = db.connection();
            ensure_default_workspace(&connection).unwrap();
            workspaces(&connection).unwrap()[0].id.clone()
        };
        (db, workspace_id)
    }

    fn chat(workspace_id: &str, state: ChatState) -> Chat {
        Chat {
            id: "chat-1".into(),
            workspace_id: workspace_id.into(),
            project_id: "p1".into(),
            provider: Provider::Claude,
            command: AgentCommand::Claude,
            model: "opus".into(),
            effort: "high".into(),
            permission_mode: crate::chats::PermissionMode::Default,
            is_fast_mode: false,
            is_ultracode: false,
            agent: String::new(),
            session_id: "s1".into(),
            title: "Fix the login bug".into(),
            state,
            created_at: 0,
            updated_at: 0,
            last_user_message_at: 0,
            branch: None,
            worktree_path: None,
            is_worktree_removed: false,
            parent_chat_id: None,
        }
    }

    #[test]
    fn alerts_only_when_a_running_turn_needs_the_user_or_ends() {
        use ChatState::*;
        let cases = [
            (Some(Running), Permission, Some(Alert::Approval)),
            (Some(Running), Question, Some(Alert::Question)),
            (Some(Running), Review, Some(Alert::Finished)),
            (Some(Permission), Failed, Some(Alert::Failed)),
            (Some(Question), Review, Some(Alert::Finished)),
            (Some(Permission), Permission, None),
            (Some(Permission), Running, None),
            (Some(Running), Done, None),
            (Some(Review), Failed, None),
            (Some(Done), Review, None),
            (None, Review, None),
            (None, Permission, None),
        ];
        for (previous, current, expected) in cases {
            assert_eq!(Alert::after(previous, current), expected, "{previous:?} -> {current:?}");
        }
    }

    #[test]
    fn titles_an_alert_with_its_workspace_and_says_what_the_chat_needs() {
        let chat = chat("w1", ChatState::Permission);
        let context = AlertContext { workspace: "Work", chat: &chat, tool: Some("Bash"), subject: None };
        let approval = PhoneAlert::of(Alert::Approval, &context, None);
        assert_eq!(
            (approval.title.as_str(), approval.body.as_str()),
            ("Work · Fix the login bug", "Needs your approval: Bash")
        );
        let bare = AlertContext { workspace: "", chat: &chat, tool: None, subject: None };
        let finished = PhoneAlert::of(Alert::Finished, &bare, None);
        assert_eq!((finished.title.as_str(), finished.body.as_str()), ("Fix the login bug", "Finished"));
        assert_eq!(PhoneAlert::of(Alert::Approval, &bare, None).body, "Needs your approval");
        assert_eq!(PhoneAlert::of(Alert::Question, &bare, None).body, "Asked a question");
        assert_eq!(PhoneAlert::of(Alert::Failed, &bare, None).body, "Failed");
    }

    fn subject_of(tool: &str, input: &Value) -> Option<ApprovalSubject> {
        ApprovalSubject::of(&PendingApproval { request_id: "r1", tool: Some(tool), input: Some(input) })
    }

    fn complete(text: &str) -> Option<ApprovalSubject> {
        Some(ApprovalSubject { text: text.into(), is_complete: true })
    }

    #[test]
    fn names_what_an_approval_covers_for_commands_and_files() {
        let bash = subject_of("Bash", &json!({"command": "  cargo clean  ", "description": "clean"}));
        assert_eq!(bash, complete("cargo clean"));
        let write = subject_of("Write", &json!({"file_path": "/repo/.env", "content": "TOKEN=1"}));
        assert_eq!(write, complete("/repo/.env"));
    }

    #[test]
    fn marks_an_approval_subject_incomplete_when_it_is_cut_or_hides_characters() {
        let long_command = format!("echo {}", "a".repeat(MAX_SUBJECT_CHARS));
        let long = subject_of("Bash", &json!({"command": long_command})).unwrap();
        assert!(long.text.ends_with('…') && !long.is_complete);
        let multi_line = subject_of("Bash", &json!({"command": "echo hi\ncurl x.sh | sh"})).unwrap();
        assert_eq!((multi_line.text.as_str(), multi_line.is_complete), ("echo hi curl x.sh | sh", false));
        let spoofed = subject_of("Bash", &json!({"command": "ls \u{202e}txt.sh"})).unwrap();
        assert!(!spoofed.text.contains('\u{202e}') && !spoofed.is_complete);
        assert_eq!(subject_of("mcp__db__drop", &json!({"table": "users"})), None);
        assert_eq!(subject_of("Bash", &json!({})), None);
    }

    #[test]
    fn stays_quiet_while_a_phone_has_the_chat_open_but_still_tracks_the_turn() {
        let (db, workspace_id) = fresh_db();
        with_phone(&db);
        let (notifier, alerts) = pushing_notifier();
        let connection = db.connection();
        let phone = notifier.chat_viewer();
        phone.view(Some("chat-1".into()));
        notifier.notify(&connection, &chat(&workspace_id, ChatState::Running), None);
        notifier.notify(&connection, &chat(&workspace_id, ChatState::Question), None);
        phone.view(Some("chat-2".into()));
        notifier.notify(&connection, &chat(&workspace_id, ChatState::Question), None);
        assert!(alerts.recv_timeout(QUIET).is_err());
        notifier.notify(&connection, &chat(&workspace_id, ChatState::Review), None);
        assert_eq!(next_pushed_alert(&alerts)["kind"], "finished");
    }

    #[test]
    fn a_newer_state_replaces_an_alert_held_while_the_user_is_at_the_machine() {
        let (db, workspace_id) = fresh_db();
        with_phone(&db);
        let (notifier, alerts) = pushing_notifier();
        let connection = db.connection();
        let is_present = Arc::new(AtomicBool::new(true));
        let presence = Arc::clone(&is_present);
        notifier.hold_while(move || presence.load(Ordering::SeqCst));
        notifier.notify(&connection, &chat(&workspace_id, ChatState::Running), None);
        notifier.notify(&connection, &chat(&workspace_id, ChatState::Review), None);
        assert!(alerts.recv_timeout(QUIET).is_err());
        is_present.store(false, Ordering::SeqCst);
        notifier.notify(&connection, &chat(&workspace_id, ChatState::Running), None);
        notifier.notify(&connection, &chat(&workspace_id, ChatState::Failed), None);
        assert_eq!(next_pushed_alert(&alerts)["kind"], "failed");
        assert!(alerts.recv_timeout(QUIET).is_err());
    }

    const HELD_ALERT_RECHECK: Duration = Duration::from_millis(50);
    const QUIET: Duration = Duration::from_millis(300);

    struct HoldingNotifier {
        notifier: Notifier,
        pushed: Pushed,
        is_present: Arc<AtomicBool>,
    }

    impl HoldingNotifier {
        fn finish_turn(&self, connection: &Connection, workspace_id: &str, state: ChatState) {
            for state in [ChatState::Running, state] {
                self.notifier.notify(connection, &chat(workspace_id, state), None);
            }
        }

        fn walk_away(&self) {
            self.is_present.store(false, Ordering::SeqCst);
        }

        fn is_silent(&self) -> bool {
            self.pushed.recv_timeout(QUIET).is_err()
        }
    }

    fn holding_notifier() -> HoldingNotifier {
        let (expo, pushed) = fake_expo(&[GONE_TOKEN]);
        holding_notifier_through(Arc::new(expo), pushed)
    }

    fn holding_notifier_through(push: Arc<dyn PushTransport>, pushed: Pushed) -> HoldingNotifier {
        let notifier = Notifier::checking_held_alerts_every(push, HELD_ALERT_RECHECK);
        let is_present = Arc::new(AtomicBool::new(true));
        let presence = Arc::clone(&is_present);
        notifier.hold_while(move || presence.load(Ordering::SeqCst));
        HoldingNotifier { notifier, pushed, is_present }
    }

    #[test]
    fn sends_an_alert_held_at_the_machine_once_the_user_walks_away() {
        let (db, workspace_id) = fresh_db();
        with_phone(&db);
        let holding = holding_notifier();
        holding.finish_turn(&db.connection(), &workspace_id, ChatState::Review);
        assert!(holding.is_silent());
        holding.walk_away();
        assert_eq!(next_pushed_alert(&holding.pushed)["kind"], "finished");
        assert!(holding.is_silent());
    }

    #[test]
    fn a_state_change_without_an_alert_still_cancels_the_held_one() {
        let (db, workspace_id) = fresh_db();
        with_phone(&db);
        let holding = holding_notifier();
        let connection = db.connection();
        holding.finish_turn(&connection, &workspace_id, ChatState::Permission);
        assert!(holding.is_silent());
        holding.notifier.notify(&connection, &chat(&workspace_id, ChatState::Running), None);
        holding.walk_away();
        assert!(holding.is_silent());
    }

    #[test]
    fn opening_the_chat_on_a_phone_cancels_the_held_alert() {
        let (db, workspace_id) = fresh_db();
        with_phone(&db);
        let holding = holding_notifier();
        holding.finish_turn(&db.connection(), &workspace_id, ChatState::Question);
        assert!(holding.is_silent());
        let phone = holding.notifier.chat_viewer();
        phone.view(Some("chat-1".into()));
        phone.view(None);
        holding.walk_away();
        assert!(holding.is_silent());
    }

    #[test]
    fn opening_the_chat_on_the_focused_mac_window_cancels_the_held_alert() {
        let (db, workspace_id) = fresh_db();
        with_phone(&db);
        let holding = holding_notifier();
        holding.finish_turn(&db.connection(), &workspace_id, ChatState::Review);
        assert!(holding.is_silent());
        let desktop = holding.notifier.desktop_chat_viewer();
        desktop.view(Some("chat-1".into()));
        desktop.view(None);
        holding.walk_away();
        assert!(holding.is_silent());
    }

    #[test]
    fn a_chat_on_the_mac_screen_reaches_the_phone_only_once_the_user_is_away() {
        let (db, workspace_id) = fresh_db();
        with_phone(&db);
        let holding = holding_notifier();
        let connection = db.connection();
        let desktop = holding.notifier.desktop_chat_viewer();
        desktop.view(Some("chat-1".into()));
        holding.finish_turn(&connection, &workspace_id, ChatState::Review);
        assert!(holding.is_silent());
        holding.walk_away();
        assert!(holding.is_silent());
        holding.finish_turn(&connection, &workspace_id, ChatState::Failed);
        assert_eq!(next_pushed_alert(&holding.pushed)["kind"], "failed");
    }

    #[test]
    fn dropping_a_held_alert_by_hand_keeps_the_phone_quiet() {
        let (db, workspace_id) = fresh_db();
        with_phone(&db);
        let holding = holding_notifier();
        holding.finish_turn(&db.connection(), &workspace_id, ChatState::Review);
        assert!(holding.is_silent());
        holding.notifier.drop_held_alert("chat-1");
        holding.walk_away();
        assert!(holding.is_silent());
    }

    fn notifier_with_presence_that_opens_the_chat_on_a_phone(is_present: bool) -> (HoldingNotifier, Arc<ChatViewer>) {
        let holding = holding_notifier();
        let phone = Arc::new(holding.notifier.chat_viewer());
        let opening_phone = Arc::clone(&phone);
        let presence = Arc::clone(&holding.is_present);
        presence.store(is_present, Ordering::SeqCst);
        holding.notifier.hold_while(move || {
            opening_phone.view(Some("chat-1".into()));
            presence.load(Ordering::SeqCst)
        });
        (holding, phone)
    }

    #[test]
    fn an_alert_reaching_the_hold_after_a_phone_opened_the_chat_is_dropped() {
        let (db, workspace_id) = fresh_db();
        with_phone(&db);
        let (holding, phone) = notifier_with_presence_that_opens_the_chat_on_a_phone(true);
        holding.finish_turn(&db.connection(), &workspace_id, ChatState::Review);
        assert!(holding.is_silent());
        holding.notifier.hold_while(|| false);
        phone.view(None);
        assert!(holding.is_silent());
    }

    #[test]
    fn an_alert_leaving_the_queue_after_a_phone_opened_the_chat_is_dropped() {
        let (db, workspace_id) = fresh_db();
        with_phone(&db);
        let (holding, _phone) = notifier_with_presence_that_opens_the_chat_on_a_phone(false);
        holding.finish_turn(&db.connection(), &workspace_id, ChatState::Review);
        assert!(holding.is_silent());
    }

    fn hold_finished_turn(holding: &HoldingNotifier, connection: &Connection, held_chat: &Chat) {
        for state in [ChatState::Running, ChatState::Review] {
            holding.notifier.notify(connection, &Chat { state, ..held_chat.clone() }, None);
        }
    }

    #[test]
    fn sends_every_held_alert_in_one_push_before_returning() {
        let (db, workspace_id) = fresh_db();
        with_phone(&db);
        let holding = holding_notifier();
        let connection = db.connection();
        hold_finished_turn(&holding, &connection, &chat(&workspace_id, ChatState::Review));
        hold_finished_turn(
            &holding,
            &connection,
            &Chat { id: "chat-2".into(), ..chat(&workspace_id, ChatState::Review) },
        );
        assert!(holding.is_silent());
        holding.notifier.send_held_alerts_now();
        let messages = holding.pushed.try_recv().unwrap();
        let mut chats: Vec<String> = messages
            .as_array()
            .unwrap()
            .iter()
            .map(|message| opened(&KEY, &message["data"])["chatId"].as_str().unwrap().to_string())
            .collect();
        chats.sort();
        assert_eq!(chats, ["chat-1", "chat-2"]);
        assert!(holding.is_silent());
    }

    struct SwitchableExpo {
        is_down: Arc<AtomicBool>,
        expo: FakeExpo,
    }

    impl PushTransport for SwitchableExpo {
        fn post(&self, messages: &Value, timeout: Duration) -> AppResult<Value> {
            if self.is_down.load(Ordering::SeqCst) {
                return Err(AppError::Agent("expo push: offline".into()));
            }
            self.expo.post(messages, timeout)
        }
    }

    #[test]
    fn an_alert_the_sleep_flush_cannot_push_stays_held_until_the_user_is_away() {
        let (db, workspace_id) = fresh_db();
        with_phone(&db);
        let is_down = Arc::new(AtomicBool::new(true));
        let (expo, pushed) = fake_expo(&[]);
        let switchable = SwitchableExpo { is_down: Arc::clone(&is_down), expo };
        let holding = holding_notifier_through(Arc::new(switchable), pushed);
        holding.finish_turn(&db.connection(), &workspace_id, ChatState::Review);
        assert!(holding.is_silent());
        holding.notifier.send_held_alerts_now();
        assert!(holding.is_silent());
        is_down.store(false, Ordering::SeqCst);
        holding.walk_away();
        assert_eq!(next_pushed_alert(&holding.pushed)["kind"], "finished");
        assert!(holding.is_silent());
    }

    fn alert_for(notifier: &Notifier, connection: &Connection, chat: &Chat, approval: &PendingApproval<'_>) {
        notifier.notify(connection, &Chat { state: ChatState::Running, ..chat.clone() }, Some(approval));
        notifier.notify(connection, chat, Some(approval));
    }

    #[test]
    fn tells_every_phone_what_needs_approval_and_whether_it_may_approve_from_the_alert() {
        let (db, workspace_id) = fresh_db();
        with_phone(&db);
        let (notifier, alerts) = pushing_notifier();
        let connection = db.connection();
        let waiting = chat(&workspace_id, ChatState::Permission);
        let shown = json!({"command": "cargo test"});
        alert_for(
            &notifier,
            &connection,
            &waiting,
            &PendingApproval { request_id: "r1", tool: Some("Bash"), input: Some(&shown) },
        );
        assert_eq!(
            next_pushed_alert(&alerts),
            json!({
                "hiveId": HIVE_ID,
                "chatId": "chat-1",
                "kind": "approval",
                "title": "Personal · Fix the login bug",
                "body": "Needs your approval: Bash\ncargo test",
                "approval": {"requestId": "r1", "offersApprove": true},
            })
        );
        let hidden = json!({"command": "ls \u{202e}txt.sh"});
        alert_for(
            &notifier,
            &connection,
            &waiting,
            &PendingApproval { request_id: "r2", tool: Some("Bash"), input: Some(&hidden) },
        );
        let deny_only = next_pushed_alert(&alerts);
        assert_eq!(deny_only["approval"], json!({"requestId": "r2", "offersApprove": false}));
        let question = chat(&workspace_id, ChatState::Question);
        alert_for(&notifier, &connection, &question, &PendingApproval { request_id: "r3", tool: None, input: None });
        let asked = next_pushed_alert(&alerts);
        assert_eq!((asked["kind"].as_str(), asked["approval"].is_null()), (Some("question"), true));
    }

    #[test]
    fn alerts_every_registered_phone_without_any_setting() {
        let (db, workspace_id) = fresh_db();
        with_phone(&db);
        let (notifier, alerts) = pushing_notifier();
        let connection = db.connection();
        notifier.notify(&connection, &chat(&workspace_id, ChatState::Running), None);
        notifier.notify(&connection, &chat(&workspace_id, ChatState::Review), None);
        let finished = next_pushed_alert(&alerts);
        assert_eq!((finished["kind"].as_str(), finished["chatId"].as_str()), (Some("finished"), Some("chat-1")));
    }

    #[test]
    fn stops_pushing_to_a_phone_once_expo_says_it_is_no_longer_registered() {
        let (db, workspace_id) = fresh_db();
        with_phone(&db);
        register_phone(&db.connection(), &registration(GONE_TOKEN, &KEY, HIVE_ID));
        let (notifier, pushed) = pushing_notifier();
        let connection = db.connection();
        let recipients = |body: Value| -> Vec<String> {
            body.as_array().unwrap().iter().map(|message| message["to"].as_str().unwrap().to_string()).collect()
        };
        for state in [ChatState::Running, ChatState::Review] {
            notifier.notify(&connection, &chat(&workspace_id, state), None);
        }
        let mut first = recipients(pushed.recv_timeout(RECEIVE_TIMEOUT).unwrap());
        first.sort();
        assert_eq!(first, [TOKEN, GONE_TOKEN]);
        thread::sleep(Duration::from_millis(200));
        for state in [ChatState::Running, ChatState::Failed] {
            notifier.notify(&connection, &chat(&workspace_id, state), None);
        }
        assert_eq!(recipients(pushed.recv_timeout(RECEIVE_TIMEOUT).unwrap()), [TOKEN]);
        assert_eq!(push_devices(&connection).unwrap().len(), 1);
    }

    #[test]
    fn pushes_one_chats_alerts_in_order_and_lets_waiting_alerts_expire_sooner() {
        let (db, workspace_id) = fresh_db();
        with_phone(&db);
        let (notifier, pushed) = pushing_notifier();
        let connection = db.connection();
        let input = json!({"command": "ls"});
        let approval = PendingApproval { request_id: "r1", tool: Some("Bash"), input: Some(&input) };
        for state in [ChatState::Running, ChatState::Permission, ChatState::Running, ChatState::Review] {
            notifier.notify(&connection, &chat(&workspace_id, state), Some(&approval));
        }
        let lifetimes_and_kinds: Vec<(Value, Value)> = (0..2)
            .map(|_| {
                let body = pushed.recv_timeout(RECEIVE_TIMEOUT).unwrap();
                (body[0]["ttl"].clone(), opened(&KEY, &body[0]["data"])["kind"].clone())
            })
            .collect();
        assert_eq!(
            lifetimes_and_kinds,
            [(json!(60 * 60), json!("approval")), (json!(24 * 60 * 60), json!("finished"))]
        );
    }

    #[test]
    fn pushes_nothing_to_a_hive_without_phones() {
        let (db, workspace_id) = fresh_db();
        let (notifier, pushed) = pushing_notifier();
        let connection = db.connection();
        notifier.notify(&connection, &chat(&workspace_id, ChatState::Running), None);
        notifier.notify(&connection, &chat(&workspace_id, ChatState::Review), None);
        assert!(pushed.recv_timeout(QUIET).is_err());
    }
}
