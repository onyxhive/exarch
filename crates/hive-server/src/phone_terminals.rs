use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{SyncSender, TrySendError, sync_channel};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use axum::extract::ws::Utf8Bytes;
use hive_core::Hive;
use hive_core::git::GitTarget;
use hive_core::secrets::{random_hex, secrets_match};
use hive_core::terminals::{
    MAX_WRITE_BYTES, TERMINAL_EXITED, TERMINAL_OUTPUT, TerminalEvent, TerminalExited, TerminalOutput, TerminalSink,
    validated_size,
};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tokio::sync::Notify;

pub(crate) const PHONE_TERMINAL_COMMANDS: [&str; 5] =
    [TERMINAL_OPEN, TERMINAL_ATTACH, TERMINAL_WRITE, TERMINAL_RESIZE, TERMINAL_CLOSE];
pub(crate) const TERMINAL_GRACE: Duration = Duration::from_secs(180);
pub(crate) const MAX_TERMINALS_PER_CONNECTION: usize = 4;
pub(crate) const MAX_PHONE_TERMINALS: usize = 16;
pub(crate) const SCROLLBACK_BYTES: usize = 256 * 1024;
const TERMINAL_OPEN: &str = "terminal_open";
const TERMINAL_ATTACH: &str = "terminal_attach";
const TERMINAL_WRITE: &str = "terminal_write";
const TERMINAL_RESIZE: &str = "terminal_resize";
const TERMINAL_CLOSE: &str = "terminal_close";
const UNKNOWN_TERMINAL: &str = "terminal not found";
const INPUT_BACKLOG: usize = 256;
const REATTACH_KEY_BYTES: usize = 32;
const SWEEPS_PER_GRACE: u32 = 12;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OpenRequest {
    target: GitTarget,
    cols: u16,
    rows: u16,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AttachRequest {
    terminal_id: String,
    reattach_key: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WriteRequest {
    terminal_id: String,
    data: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ResizeRequest {
    terminal_id: String,
    cols: u16,
    rows: u16,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CloseRequest {
    terminal_id: String,
}

#[derive(Clone)]
struct Owner {
    connection: u64,
    wake: Arc<Notify>,
}

#[derive(Default)]
struct TerminalState {
    owner: Option<Owner>,
    scrollback: String,
    unsent: String,
    exit: Option<Option<u32>>,
    detached_at: Option<Instant>,
}

impl TerminalState {
    fn is_owned_by(&self, connection: u64) -> bool {
        self.owner.as_ref().is_some_and(|owner| owner.connection == connection)
    }

    fn record(&mut self, event: TerminalEvent) {
        match event {
            TerminalEvent::Output(output) => {
                append_capped(&mut self.scrollback, &output.data);
                append_capped(&mut self.unsent, &output.data);
            }
            TerminalEvent::Exited(exited) => self.exit = Some(exited.code),
        }
        if let Some(owner) = &self.owner {
            owner.wake.notify_one();
        }
    }

    fn detach(&mut self, now: Instant) {
        self.owner = None;
        self.unsent.clear();
        self.detached_at = Some(now);
    }

    fn is_abandoned(&self, grace: Duration) -> bool {
        let is_detached_too_long = self.detached_at.is_some_and(|since| since.elapsed() >= grace);
        is_detached_too_long || (self.owner.is_none() && self.exit.is_some())
    }
}

type SharedState = Arc<Mutex<TerminalState>>;

struct PhoneTerminal {
    state: SharedState,
    reattach_key: String,
    input: SyncSender<String>,
}

#[derive(Clone)]
pub(crate) struct PhoneTerminals {
    hive: Hive,
    grace: Duration,
    terminals: Arc<Mutex<HashMap<String, PhoneTerminal>>>,
    connections: Arc<AtomicU64>,
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn append_capped(text: &mut String, more: &str) {
    text.push_str(more);
    if text.len() <= SCROLLBACK_BYTES {
        return;
    }
    let mut cut = text.len() - SCROLLBACK_BYTES;
    while !text.is_char_boundary(cut) {
        cut += 1;
    }
    text.drain(..cut);
}

fn parsed<T: DeserializeOwned>(args: &Value) -> Result<T, String> {
    serde_json::from_value(args.clone()).map_err(|error| format!("invalid arguments: {error}"))
}

fn sink_into(state: SharedState) -> TerminalSink {
    Arc::new(move |event| locked(&state).record(event))
}

fn input_writer(hive: Hive, terminal_id: String) -> SyncSender<String> {
    let (sender, inputs) = sync_channel::<String>(INPUT_BACKLOG);
    thread::spawn(move || {
        for data in inputs {
            if hive.terminal_write(&terminal_id, &data).is_err() {
                return;
            }
        }
    });
    sender
}

fn event_message<T: serde::Serialize>(name: &str, payload: &T) -> Utf8Bytes {
    json!({"type": "event", "name": name, "payload": payload}).to_string().into()
}

impl PhoneTerminals {
    pub(crate) fn new(hive: Hive, grace: Duration) -> Self {
        PhoneTerminals { hive, grace, terminals: Arc::default(), connections: Arc::default() }
    }

    pub(crate) fn lease(&self) -> TerminalLease {
        let connection = self.connections.fetch_add(1, Ordering::Relaxed);
        TerminalLease { terminals: self.clone(), owner: Owner { connection, wake: Arc::new(Notify::new()) } }
    }

    pub(crate) async fn sweep_forever(self) {
        let mut sweeps = tokio::time::interval(self.grace / SWEEPS_PER_GRACE);
        loop {
            sweeps.tick().await;
            let terminals = self.clone();
            let _ = tokio::task::spawn_blocking(move || terminals.sweep()).await;
        }
    }

    pub(crate) fn sweep(&self) {
        let abandoned: Vec<String> = {
            let mut terminals = locked(&self.terminals);
            let ids: Vec<String> = terminals
                .iter()
                .filter(|(_, terminal)| locked(&terminal.state).is_abandoned(self.grace))
                .map(|(id, _)| id.clone())
                .collect();
            ids.iter().for_each(|id| drop(terminals.remove(id)));
            ids
        };
        abandoned.iter().for_each(|id| drop(self.hive.terminal_close(id)));
    }

    pub(crate) fn close_all(&self) {
        let ids: Vec<String> = locked(&self.terminals).drain().map(|(id, _)| id).collect();
        ids.iter().for_each(|id| drop(self.hive.terminal_close(id)));
    }

    fn owned_count(terminals: &HashMap<String, PhoneTerminal>, connection: u64) -> usize {
        terminals.values().filter(|terminal| locked(&terminal.state).is_owned_by(connection)).count()
    }

    fn admit(&self, owner: &Owner, terminal_id: &str, terminal: PhoneTerminal) -> Result<(), String> {
        let mut terminals = locked(&self.terminals);
        if Self::owned_count(&terminals, owner.connection) >= MAX_TERMINALS_PER_CONNECTION {
            return Err(format!("a phone can keep at most {MAX_TERMINALS_PER_CONNECTION} terminals open"));
        }
        if terminals.len() >= MAX_PHONE_TERMINALS {
            return Err(format!("phones can keep at most {MAX_PHONE_TERMINALS} terminals open on this machine"));
        }
        terminals.insert(terminal_id.to_string(), terminal);
        Ok(())
    }

    fn owned_input(&self, connection: u64, terminal_id: &str) -> Result<SyncSender<String>, String> {
        let terminals = locked(&self.terminals);
        let terminal = terminals.get(terminal_id).ok_or(UNKNOWN_TERMINAL)?;
        if !locked(&terminal.state).is_owned_by(connection) {
            return Err(UNKNOWN_TERMINAL.to_string());
        }
        Ok(terminal.input.clone())
    }

    fn ensure_owned(&self, connection: u64, terminal_id: &str) -> Result<(), String> {
        self.owned_input(connection, terminal_id).map(drop)
    }
}

pub(crate) struct TerminalLease {
    terminals: PhoneTerminals,
    owner: Owner,
}

impl TerminalLease {
    pub(crate) async fn woken(&self) {
        self.owner.wake.notified().await;
    }

    pub(crate) fn is_terminal_command(command: &str) -> bool {
        PHONE_TERMINAL_COMMANDS.contains(&command)
    }

    pub(crate) async fn answer(&self, command: &str, args: &Value) -> Result<Value, String> {
        match command {
            TERMINAL_OPEN => self.open(parsed(args)?).await,
            TERMINAL_ATTACH => self.attach(&parsed(args)?),
            TERMINAL_WRITE => self.write(parsed(args)?),
            TERMINAL_RESIZE => self.resize(&parsed(args)?),
            TERMINAL_CLOSE => self.close(parsed(args)?).await,
            _ => Err(UNKNOWN_TERMINAL.to_string()),
        }
    }

    pub(crate) fn take_output(&self) -> Vec<Utf8Bytes> {
        let mut terminals = locked(&self.terminals.terminals);
        let mut messages = Vec::new();
        let mut finished = Vec::new();
        for (terminal_id, terminal) in terminals.iter() {
            let mut state = locked(&terminal.state);
            if !state.is_owned_by(self.owner.connection) {
                continue;
            }
            if !state.unsent.is_empty() {
                let data = std::mem::take(&mut state.unsent);
                messages
                    .push(event_message(TERMINAL_OUTPUT, &TerminalOutput { terminal_id: terminal_id.clone(), data }));
            }
            if let Some(code) = state.exit {
                let exited = TerminalExited { terminal_id: terminal_id.clone(), code };
                messages.push(event_message(TERMINAL_EXITED, &exited));
                finished.push(terminal_id.clone());
            }
        }
        finished.iter().for_each(|terminal_id| drop(terminals.remove(terminal_id)));
        messages
    }

    async fn open(&self, request: OpenRequest) -> Result<Value, String> {
        let size = validated_size(request.cols, request.rows).map_err(|error| error.to_string())?;
        let state =
            SharedState::new(Mutex::new(TerminalState { owner: Some(self.owner.clone()), ..Default::default() }));
        let hive = self.terminals.hive.clone();
        let sink = sink_into(Arc::clone(&state));
        let terminal_id =
            tokio::task::spawn_blocking(move || hive.terminal_open_streaming(&request.target, size, sink))
                .await
                .map_err(|error| error.to_string())?
                .map_err(|error| error.to_string())?;
        let reattach_key = random_hex(REATTACH_KEY_BYTES).map_err(|error| error.to_string())?;
        let input = input_writer(self.terminals.hive.clone(), terminal_id.clone());
        let terminal = PhoneTerminal { state, reattach_key: reattach_key.clone(), input };
        if let Err(refusal) = self.terminals.admit(&self.owner, &terminal_id, terminal) {
            let _ = self.terminals.hive.terminal_close(&terminal_id);
            return Err(refusal);
        }
        self.owner.wake.notify_one();
        Ok(json!({"terminalId": terminal_id, "reattachKey": reattach_key}))
    }

    fn attach(&self, request: &AttachRequest) -> Result<Value, String> {
        let terminals = locked(&self.terminals.terminals);
        let terminal = terminals.get(&request.terminal_id).ok_or(UNKNOWN_TERMINAL)?;
        if !secrets_match(&request.reattach_key, &terminal.reattach_key) {
            return Err(UNKNOWN_TERMINAL.to_string());
        }
        let is_already_mine = locked(&terminal.state).is_owned_by(self.owner.connection);
        let is_full = PhoneTerminals::owned_count(&terminals, self.owner.connection) >= MAX_TERMINALS_PER_CONNECTION;
        if is_full && !is_already_mine {
            return Err(format!("a phone can keep at most {MAX_TERMINALS_PER_CONNECTION} terminals open"));
        }
        let mut state = locked(&terminal.state);
        state.owner = Some(self.owner.clone());
        state.detached_at = None;
        state.unsent.clear();
        self.owner.wake.notify_one();
        Ok(json!({"scrollback": state.scrollback}))
    }

    fn write(&self, request: WriteRequest) -> Result<Value, String> {
        if request.data.len() > MAX_WRITE_BYTES {
            return Err(format!("terminal input is capped at {MAX_WRITE_BYTES} bytes"));
        }
        let input = self.terminals.owned_input(self.owner.connection, &request.terminal_id)?;
        match input.try_send(request.data) {
            Ok(()) => Ok(Value::Null),
            Err(TrySendError::Full(_)) => Err("the terminal is not reading input, try again".to_string()),
            Err(TrySendError::Disconnected(_)) => Err(UNKNOWN_TERMINAL.to_string()),
        }
    }

    fn resize(&self, request: &ResizeRequest) -> Result<Value, String> {
        self.terminals.ensure_owned(self.owner.connection, &request.terminal_id)?;
        let hive = &self.terminals.hive;
        hive.terminal_resize(&request.terminal_id, request.cols, request.rows).map_err(|error| error.to_string())?;
        Ok(Value::Null)
    }

    async fn close(&self, request: CloseRequest) -> Result<Value, String> {
        self.terminals.ensure_owned(self.owner.connection, &request.terminal_id)?;
        let hive = self.terminals.hive.clone();
        let _ = tokio::task::spawn_blocking(move || hive.terminal_close(&request.terminal_id)).await;
        Ok(Value::Null)
    }
}

impl Drop for TerminalLease {
    fn drop(&mut self) {
        let now = Instant::now();
        let terminals = locked(&self.terminals.terminals);
        for terminal in terminals.values() {
            let mut state = locked(&terminal.state);
            if state.is_owned_by(self.owner.connection) {
                state.detach(now);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use std::net::{IpAddr, SocketAddr};

    use futures_util::{SinkExt, StreamExt};
    use tokio::sync::broadcast;
    use tokio_tungstenite::tungstenite::Message;
    use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

    use super::*;
    use crate::connection::ServerState;
    use crate::connection::tests::served_on_loopback;
    use crate::identity::tests::{FakeTailnet, OWNER_WHOIS, owner_only};
    use crate::identity::{IdentityGate, Tailnet};
    use crate::own_hosts::OwnHosts;

    type Phone = WebSocketStream<MaybeTlsStream<tokio::net::TcpStream>>;

    const WAIT: Duration = Duration::from_secs(15);
    const QUICK_GRACE: Duration = Duration::from_millis(600);
    const HEARTBEAT: Duration = Duration::from_secs(30);
    const SIZE: (u16, u16) = (80, 24);

    struct Served {
        hive: Hive,
        address: SocketAddr,
        project: Value,
    }

    async fn served(label: &str) -> Served {
        let folder = std::env::temp_dir().join(format!("hive-server-terminals-{label}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        let hive = Hive::open(&folder).unwrap();
        let project_folder = folder.join("project");
        std::fs::create_dir_all(&project_folder).unwrap();
        let project = hive.add_project(&hive.list_workspaces().unwrap()[0].id, &project_folder).unwrap();
        let tailnet = FakeTailnet::answering(Some(OWNER_WHOIS));
        let own_hosts = OwnHosts::new(IpAddr::from([127, 0, 0, 1]), Arc::clone(&tailnet) as Arc<dyn Tailnet>);
        let identity = IdentityGate::with_tailnet(owner_only(), tailnet as Arc<dyn Tailnet>, Duration::ZERO);
        let (events, _) = broadcast::channel(16);
        let phone_terminals = PhoneTerminals::new(hive.clone(), QUICK_GRACE);
        tokio::spawn(phone_terminals.clone().sweep_forever());
        let state = ServerState {
            hive: hive.clone(),
            data_dir: folder,
            hello: "{}".into(),
            events,
            heartbeat: HEARTBEAT,
            identity,
            own_hosts,
            phone_terminals,
        };
        Served { hive, address: served_on_loopback(state).await, project: json!({"project": project.id}) }
    }

    async fn phone(served: &Served) -> Phone {
        let (mut phone, _) = tokio_tungstenite::connect_async(format!("ws://{}/ws", served.address)).await.unwrap();
        next_json(&mut phone).await;
        phone
    }

    async fn next_json(phone: &mut Phone) -> Value {
        loop {
            let message = tokio::time::timeout(WAIT, phone.next()).await.expect("server went quiet");
            match message.expect("socket ended").unwrap() {
                Message::Text(text) => return serde_json::from_str(text.as_str()).unwrap(),
                Message::Ping(_) => continue,
                other => panic!("unexpected message {other:?}"),
            }
        }
    }

    async fn send(phone: &mut Phone, id: &str, cmd: &str, args: Value) {
        let request = json!({"type": "call", "id": id, "cmd": cmd, "args": args});
        phone.send(Message::text(request.to_string())).await.unwrap();
    }

    async fn call(phone: &mut Phone, id: &str, cmd: &str, args: Value) -> Value {
        send(phone, id, cmd, args).await;
        loop {
            let message = next_json(phone).await;
            if message["type"] == "result" && message["id"] == id {
                return message;
            }
        }
    }

    async fn open(phone: &mut Phone, served: &Served, id: &str) -> Value {
        let args = json!({"target": served.project, "cols": SIZE.0, "rows": SIZE.1});
        call(phone, id, TERMINAL_OPEN, args).await
    }

    async fn output_until(phone: &mut Phone, terminal_id: &Value, expected: &str) -> String {
        let mut seen = String::new();
        while !seen.contains(expected) {
            let message = next_json(phone).await;
            if message["name"] == TERMINAL_OUTPUT && message["payload"]["terminalId"] == *terminal_id {
                seen.push_str(message["payload"]["data"].as_str().unwrap());
            }
        }
        seen
    }

    fn error_of(reply: &Value) -> &str {
        reply["error"].as_str().unwrap_or_default()
    }

    #[tokio::test]
    async fn only_the_opening_connection_can_read_write_resize_or_close_its_terminal() {
        let served = served("isolation").await;
        let seen_on_hive = Arc::new(Mutex::new(Vec::new()));
        let recorder = Arc::clone(&seen_on_hive);
        served.hive.events().subscribe(move |event| locked(&recorder).push(event.name.to_string()));
        let mut owner = phone(&served).await;
        let mut intruder = phone(&served).await;

        let opened = open(&mut owner, &served, "1").await;
        let terminal_id = opened["data"]["terminalId"].clone();
        let write = json!({"terminalId": terminal_id, "data": "echo exarch-$((6*7))\n"});
        assert_eq!(call(&mut owner, "2", TERMINAL_WRITE, write.clone()).await["ok"], true);
        output_until(&mut owner, &terminal_id, "exarch-42").await;

        let resize = json!({"terminalId": terminal_id, "cols": 100, "rows": 30});
        let wrong_key = json!({"terminalId": terminal_id, "reattachKey": "0".repeat(64)});
        assert_eq!(error_of(&call(&mut intruder, "1", TERMINAL_WRITE, write).await), UNKNOWN_TERMINAL);
        assert_eq!(error_of(&call(&mut intruder, "2", TERMINAL_RESIZE, resize.clone()).await), UNKNOWN_TERMINAL);
        assert_eq!(error_of(&call(&mut intruder, "3", TERMINAL_ATTACH, wrong_key).await), UNKNOWN_TERMINAL);
        let close = json!({"terminalId": terminal_id});
        assert_eq!(error_of(&call(&mut intruder, "4", TERMINAL_CLOSE, close.clone()).await), UNKNOWN_TERMINAL);
        send(&mut intruder, "5", "watch_chats", json!({"chatIds": []})).await;
        assert_eq!(next_json(&mut intruder).await["id"], "5");

        assert_eq!(call(&mut owner, "3", TERMINAL_RESIZE, resize).await["ok"], true);
        assert_eq!(call(&mut owner, "4", TERMINAL_CLOSE, close).await["ok"], true);
        loop {
            let message = next_json(&mut owner).await;
            if message["name"] == TERMINAL_EXITED {
                assert_eq!(message["payload"]["terminalId"], terminal_id);
                break;
            }
        }
        assert!(!locked(&seen_on_hive).iter().any(|name| name.starts_with("terminal")));
        served.hive.shutdown();
    }

    #[tokio::test]
    async fn refuses_bad_input_and_caps_terminals_per_connection() {
        let served = served("caps").await;
        let mut owner = phone(&served).await;

        let bad_size = json!({"target": served.project, "cols": 0, "rows": 24});
        assert_eq!(call(&mut owner, "a", TERMINAL_OPEN, bad_size).await["ok"], false);
        let negative = json!({"target": served.project, "cols": -1, "rows": 24});
        assert_eq!(call(&mut owner, "b", TERMINAL_OPEN, negative).await["ok"], false);
        let unknown_project = json!({"target": {"project": "missing"}, "cols": 80, "rows": 24});
        assert_eq!(call(&mut owner, "c", TERMINAL_OPEN, unknown_project).await["ok"], false);
        let extra = json!({"target": served.project, "cols": 80, "rows": 24, "cwd": "/"});
        assert_eq!(call(&mut owner, "d", TERMINAL_OPEN, extra).await["ok"], false);

        for index in 0..MAX_TERMINALS_PER_CONNECTION {
            assert_eq!(open(&mut owner, &served, &format!("open-{index}")).await["ok"], true);
        }
        let refused = open(&mut owner, &served, "one-too-many").await;
        assert!(error_of(&refused).contains("at most"), "{refused}");
        let oversized = json!({"terminalId": "any", "data": "x".repeat(MAX_WRITE_BYTES + 1)});
        assert!(error_of(&call(&mut owner, "e", TERMINAL_WRITE, oversized).await).contains("capped"));
        served.hive.shutdown();
    }

    #[tokio::test]
    async fn a_reconnecting_phone_reattaches_with_scrollback_until_the_grace_period_ends() {
        let served = served("grace").await;
        let mut first = phone(&served).await;
        let opened = open(&mut first, &served, "1").await;
        let terminal_id = opened["data"]["terminalId"].clone();
        let reattach = json!({"terminalId": terminal_id, "reattachKey": opened["data"]["reattachKey"]});
        let write = json!({"terminalId": terminal_id, "data": "echo first-$((1+1))\n"});
        call(&mut first, "2", TERMINAL_WRITE, write).await;
        output_until(&mut first, &terminal_id, "first-2").await;
        first.close(None).await.unwrap();

        let mut second = phone(&served).await;
        let attached = call(&mut second, "1", TERMINAL_ATTACH, reattach.clone()).await;
        assert!(attached["data"]["scrollback"].as_str().unwrap().contains("first-2"), "{attached}");
        let write = json!({"terminalId": terminal_id, "data": "echo second-$((2+1))\n"});
        call(&mut second, "2", TERMINAL_WRITE, write).await;
        output_until(&mut second, &terminal_id, "second-3").await;
        second.close(None).await.unwrap();

        tokio::time::sleep(QUICK_GRACE * 3).await;
        let mut third = phone(&served).await;
        assert_eq!(error_of(&call(&mut third, "1", TERMINAL_ATTACH, reattach).await), UNKNOWN_TERMINAL);
        served.hive.shutdown();
    }

    #[test]
    fn keeps_only_the_newest_scrollback_on_a_character_boundary() {
        let mut text = "é".repeat(SCROLLBACK_BYTES / 2);
        append_capped(&mut text, "abc");
        assert!(text.len() <= SCROLLBACK_BYTES);
        assert!(text.ends_with("éabc"));
    }
}
