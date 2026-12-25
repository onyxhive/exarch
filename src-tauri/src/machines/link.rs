use std::collections::HashMap;
use std::future::Future;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use futures_util::{SinkExt, StreamExt};
use hive_server::UNAUTHORIZED_CLOSE_CODE;
use serde::Serialize;
use serde_json::Value;
use tokio::net::TcpStream;
use tokio::sync::{mpsc, oneshot, watch};
use tokio::time::{self, Instant};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::http::header::AUTHORIZATION;
use tokio_tungstenite::tungstenite::protocol::{CloseFrame, WebSocketConfig};
use tokio_tungstenite::tungstenite::{Bytes, Error as SocketError, Message};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

use super::frames::{HIVE_RESTARTING, HiveIdentity, ServerFrame, call_frame, parse_frame};

pub const OFFLINE: &str = "The machine is not connected";
const DISCONNECTED: &str = "The machine connection closed before it answered";
const TOO_LARGE: &str = "The machine's answer was too large to receive";
const TIMED_OUT: &str = "The machine took too long to answer";
const CALL_TIMEOUT: Duration = Duration::from_secs(60);
const SUMMARY_CALL_TIMEOUT: Duration = Duration::from_secs(200);
const SUMMARIZE_SIDE_CHAT: &str = "summarize_side_chat";
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const HELLO_TIMEOUT: Duration = Duration::from_secs(10);
const PULSE: Duration = Duration::from_secs(5);
const PING_EVERY: Duration = Duration::from_secs(30);
const SILENCE_LIMIT: Duration = Duration::from_secs(90);
const RESTART_RETRY: Duration = Duration::from_secs(2);
const RESTART_WAIT: Duration = Duration::from_secs(120);
const RETRY_DELAYS_MS: [u64; 6] = [500, 1000, 2000, 4000, 8000, 15000];
const MAX_JITTER_SHARE: f64 = 0.5;
const REQUEST_BACKLOG: usize = 64;
const MAX_MESSAGE_BYTES: usize = 64 * 1024 * 1024;
const BEARER_PREFIX: &str = "Bearer ";

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;
type Reply = oneshot::Sender<Result<Value, String>>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LinkStatus {
    Connecting,
    Online,
    Offline,
    Restarting,
    Unauthorized,
    NotAllowed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkState {
    pub status: LinkStatus,
    pub hive: Option<HiveIdentity>,
}

#[derive(Debug)]
pub enum Signal {
    Status(LinkState),
    Event { name: String, payload: Value },
}

pub type Reporter = Arc<dyn Fn(Signal) + Send + Sync>;

#[derive(Clone)]
pub struct Target {
    pub url: String,
    pub token: Option<String>,
}

struct Request {
    command: String,
    args: Value,
    reply: Reply,
}

enum Ending {
    Dropped,
    Refused,
    Stopped,
}

#[derive(Clone)]
pub struct Caller(mpsc::Sender<Request>);

fn call_timeout(command: &str) -> Duration {
    if command == SUMMARIZE_SIDE_CHAT { SUMMARY_CALL_TIMEOUT } else { CALL_TIMEOUT }
}

impl Caller {
    pub async fn call(&self, command: String, args: Value) -> Result<Value, String> {
        let (reply, answer) = oneshot::channel();
        let timeout = call_timeout(&command);
        self.0.send(Request { command, args, reply }).await.map_err(|_| OFFLINE.to_string())?;
        time::timeout(timeout, answer)
            .await
            .map_err(|_| TIMED_OUT.to_string())?
            .map_err(|_| DISCONNECTED.to_string())?
    }
}

pub struct Link {
    caller: Caller,
    state: Arc<Mutex<LinkState>>,
    stop: watch::Sender<bool>,
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Link {
    pub fn start(target: Target, reporter: Reporter) -> Link {
        Link::spawn(target, reporter, MAX_MESSAGE_BYTES)
    }

    fn spawn(target: Target, reporter: Reporter, max_message_bytes: usize) -> Link {
        let (requests, incoming) = mpsc::channel(REQUEST_BACKLOG);
        let (stop, stopped) = watch::channel(false);
        let state = Arc::new(Mutex::new(LinkState { status: LinkStatus::Connecting, hive: None }));
        let actor = Actor {
            target,
            reporter,
            state: Arc::clone(&state),
            requests: incoming,
            stopped,
            attempt: 0,
            restarting_until: None,
            max_message_bytes,
        };
        tauri::async_runtime::spawn(actor.run());
        Link { caller: Caller(requests), state, stop }
    }

    pub fn caller(&self) -> Caller {
        self.caller.clone()
    }

    pub fn state(&self) -> LinkState {
        locked(&self.state).clone()
    }
}

impl Drop for Link {
    fn drop(&mut self) {
        let _ = self.stop.send(true);
    }
}

fn jitter_share() -> f64 {
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |elapsed| elapsed.subsec_nanos());
    f64::from(nanos % 1000) / 1000.0
}

pub fn reconnect_delay(attempt: usize, share: f64) -> Duration {
    let ceiling = RETRY_DELAYS_MS[attempt.min(RETRY_DELAYS_MS.len() - 1)] as f64;
    Duration::from_millis((ceiling * (1.0 - MAX_JITTER_SHARE * share)).round() as u64)
}

fn ending_of_close(frame: Option<&CloseFrame>) -> Ending {
    let is_refusal = frame.is_some_and(|frame| u16::from(frame.code) == UNAUTHORIZED_CLOSE_CODE);
    if is_refusal { Ending::Refused } else { Ending::Dropped }
}

async fn dialed(target: Target, max_message_bytes: usize) -> Option<Socket> {
    let mut request = target.url.as_str().into_client_request().ok()?;
    if let Some(token) = &target.token {
        let header = HeaderValue::from_str(&format!("{BEARER_PREFIX}{token}")).ok()?;
        request.headers_mut().insert(AUTHORIZATION, header);
    }
    let config =
        WebSocketConfig::default().max_message_size(Some(max_message_bytes)).max_frame_size(Some(max_message_bytes));
    let connecting = tokio_tungstenite::connect_async_with_config(request, Some(config), false);
    let (socket, _) = time::timeout(CONNECT_TIMEOUT, connecting).await.ok()?.ok()?;
    Some(socket)
}

struct Actor {
    target: Target,
    reporter: Reporter,
    state: Arc<Mutex<LinkState>>,
    requests: mpsc::Receiver<Request>,
    stopped: watch::Receiver<bool>,
    attempt: usize,
    restarting_until: Option<Instant>,
    max_message_bytes: usize,
}

struct Conversation {
    pending: HashMap<u64, Reply>,
    last_id: u64,
    is_greeted: bool,
    opened_at: Instant,
    last_heard: Instant,
    last_ping: Instant,
}

impl Conversation {
    fn new() -> Self {
        let now = Instant::now();
        Conversation {
            pending: HashMap::new(),
            last_id: 0,
            is_greeted: false,
            opened_at: now,
            last_heard: now,
            last_ping: now,
        }
    }

    fn has_gone_quiet(&self) -> bool {
        let is_hello_late = !self.is_greeted && self.opened_at.elapsed() >= HELLO_TIMEOUT;
        is_hello_late || self.last_heard.elapsed() >= SILENCE_LIMIT
    }

    fn blame_lone_call(&mut self) {
        if self.pending.len() != 1 {
            return;
        }
        if let Some(reply) = self.pending.drain().map(|(_, reply)| reply).next() {
            let _ = reply.send(Err(TOO_LARGE.to_string()));
        }
    }

    fn settle(&mut self, id: u64, outcome: Result<Value, String>) {
        if let Some(reply) = self.pending.remove(&id) {
            let _ = reply.send(outcome);
        }
    }
}

impl Actor {
    async fn run(mut self) {
        loop {
            if *self.stopped.borrow() {
                return;
            }
            self.set_state(self.waiting_status(LinkStatus::Connecting), None);
            let dialing = dialed(self.target.clone(), self.max_message_bytes);
            let ending = match self.while_refusing_calls(dialing).await {
                None => Ending::Stopped,
                Some(Some(socket)) => self.converse(socket).await,
                Some(None) => Ending::Dropped,
            };
            match ending {
                Ending::Stopped => return,
                Ending::Refused => {
                    self.set_state(self.refused_status(), None);
                    let _ = self.while_refusing_calls(std::future::pending::<()>()).await;
                    return;
                }
                Ending::Dropped => {
                    self.set_state(self.waiting_status(LinkStatus::Offline), None);
                    if !self.wait_before_retry().await {
                        return;
                    }
                }
            }
        }
    }

    fn refused_status(&self) -> LinkStatus {
        if self.target.token.is_some() { LinkStatus::Unauthorized } else { LinkStatus::NotAllowed }
    }

    fn is_restarting(&self) -> bool {
        self.restarting_until.is_some_and(|until| Instant::now() < until)
    }

    fn waiting_status(&self, otherwise: LinkStatus) -> LinkStatus {
        if self.is_restarting() { LinkStatus::Restarting } else { otherwise }
    }

    async fn wait_before_retry(&mut self) -> bool {
        let delay = if self.is_restarting() { RESTART_RETRY } else { reconnect_delay(self.attempt, jitter_share()) };
        self.attempt += 1;
        self.while_refusing_calls(time::sleep(delay)).await.is_some()
    }

    async fn while_refusing_calls<T>(&mut self, work: impl Future<Output = T>) -> Option<T> {
        tokio::pin!(work);
        loop {
            tokio::select! {
                outcome = &mut work => return Some(outcome),
                Some(request) = self.requests.recv() => {
                    let _ = request.reply.send(Err(OFFLINE.to_string()));
                }
                _ = self.stopped.changed() => return None,
            }
        }
    }

    fn set_state(&self, status: LinkStatus, hive: Option<HiveIdentity>) {
        let next = LinkState { status, hive };
        {
            let mut current = locked(&self.state);
            if *current == next {
                return;
            }
            *current = next.clone();
        }
        (self.reporter)(Signal::Status(next));
    }

    fn greet(&mut self, conversation: &mut Conversation, identity: HiveIdentity) {
        conversation.is_greeted = true;
        self.attempt = 0;
        self.restarting_until = None;
        self.set_state(LinkStatus::Online, Some(identity));
    }

    fn receive_event(&mut self, name: String, payload: Value) {
        if name == HIVE_RESTARTING {
            self.restarting_until = Some(Instant::now() + RESTART_WAIT);
            let hive = locked(&self.state).hive.clone();
            self.set_state(LinkStatus::Restarting, hive);
        }
        (self.reporter)(Signal::Event { name, payload });
    }

    fn receive_text(&mut self, conversation: &mut Conversation, text: &str) {
        match parse_frame(text) {
            Some(ServerFrame::Hello(identity)) => self.greet(conversation, identity),
            Some(ServerFrame::Answer { id, outcome }) => conversation.settle(id, outcome),
            Some(ServerFrame::Event { name, payload }) => self.receive_event(name, payload),
            None => {}
        }
    }

    async fn forward(socket: &mut Socket, conversation: &mut Conversation, request: Request) -> bool {
        if !conversation.is_greeted {
            let _ = request.reply.send(Err(OFFLINE.to_string()));
            return true;
        }
        conversation.last_id += 1;
        let frame = call_frame(conversation.last_id, &request.command, &request.args);
        if socket.send(Message::text(frame)).await.is_err() {
            let _ = request.reply.send(Err(DISCONNECTED.to_string()));
            return false;
        }
        conversation.pending.insert(conversation.last_id, request.reply);
        true
    }

    async fn keep_alive(socket: &mut Socket, conversation: &mut Conversation) -> bool {
        conversation.pending.retain(|_, reply| !reply.is_closed());
        if conversation.has_gone_quiet() {
            return false;
        }
        if conversation.last_ping.elapsed() < PING_EVERY {
            return true;
        }
        conversation.last_ping = Instant::now();
        socket.send(Message::Ping(Bytes::new())).await.is_ok()
    }

    async fn converse(&mut self, mut socket: Socket) -> Ending {
        let mut conversation = Conversation::new();
        let mut pulse = time::interval_at(Instant::now() + PULSE, PULSE);
        loop {
            tokio::select! {
                incoming = socket.next() => {
                    conversation.last_heard = Instant::now();
                    match incoming {
                        Some(Ok(Message::Text(text))) => self.receive_text(&mut conversation, text.as_str()),
                        Some(Ok(Message::Close(frame))) => return ending_of_close(frame.as_ref()),
                        Some(Ok(_)) => {}
                        Some(Err(SocketError::Capacity(_))) => {
                            conversation.blame_lone_call();
                            return Ending::Dropped;
                        }
                        Some(Err(_)) | None => return Ending::Dropped,
                    }
                }
                Some(request) = self.requests.recv() => {
                    if !Self::forward(&mut socket, &mut conversation, request).await {
                        return Ending::Dropped;
                    }
                }
                _ = pulse.tick() => {
                    if !Self::keep_alive(&mut socket, &mut conversation).await {
                        return Ending::Dropped;
                    }
                }
                _ = self.stopped.changed() => {
                    let _ = socket.close(None).await;
                    return Ending::Stopped;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use tokio::net::TcpListener;
    use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;

    use super::*;

    const WAIT: Duration = Duration::from_secs(10);
    const HELLO: &str = r#"{"type":"hello","hive":{"name":"onyx","version":"0.10.0"}}"#;

    #[test]
    fn waits_longer_for_a_side_chat_summary_than_for_other_calls() {
        assert!(call_timeout(SUMMARIZE_SIDE_CHAT) > Duration::from_secs(180));
        assert_eq!(call_timeout("send_message"), CALL_TIMEOUT);
    }

    fn recording_reporter() -> (Reporter, mpsc::UnboundedReceiver<Signal>) {
        let (sender, signals) = mpsc::unbounded_channel();
        let reporter: Reporter = Arc::new(move |signal| drop(sender.send(signal)));
        (reporter, signals)
    }

    async fn next_status(signals: &mut mpsc::UnboundedReceiver<Signal>, wanted: LinkStatus) -> LinkState {
        loop {
            match time::timeout(WAIT, signals.recv()).await.expect("no status came").expect("reporter gone") {
                Signal::Status(state) if state.status == wanted => return state,
                _ => continue,
            }
        }
    }

    async fn fake_hive(answer: impl Fn(&Value) -> Option<Vec<String>> + Send + 'static) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                let mut phone = tokio_tungstenite::accept_async(stream).await.unwrap();
                phone.send(Message::text(HELLO)).await.unwrap();
                while let Some(Ok(Message::Text(text))) = phone.next().await {
                    let call: Value = serde_json::from_str(text.as_str()).unwrap();
                    let Some(replies) = answer(&call) else {
                        let frame = CloseFrame { code: CloseCode::from(UNAUTHORIZED_CLOSE_CODE), reason: "".into() };
                        let _ = phone.send(Message::Close(Some(frame))).await;
                        break;
                    };
                    for reply in replies {
                        if phone.send(Message::text(reply)).await.is_err() {
                            break;
                        }
                    }
                }
            }
        });
        format!("ws://{address}/ws")
    }

    fn echo_result(call: &Value) -> String {
        json!({"type": "result", "id": call["id"], "ok": true, "data": [call["cmd"]]}).to_string()
    }

    fn answer_or_refuse(call: &Value) -> Option<Vec<String>> {
        (call["cmd"] != "revoke").then(|| vec![echo_result(call)])
    }

    fn answer_amid_noise(call: &Value) -> Option<Vec<String>> {
        Some(vec![
            "not json".into(),
            json!({"type": "result", "id": "999", "ok": true, "data": "stray"}).to_string(),
            json!({"type": "event", "name": "open-the-door", "payload": {}}).to_string(),
            json!({"type": "event", "name": "chat-updated", "payload": {"id": "c1"}}).to_string(),
            echo_result(call),
        ])
    }

    fn answer_by_size(call: &Value) -> Option<Vec<String>> {
        let size = match call["cmd"].as_str() {
            Some("hold") => return Some(Vec::new()),
            Some("load_chat_history") => 4096,
            _ => 8,
        };
        Some(vec![json!({"type": "result", "id": call["id"], "ok": true, "data": "x".repeat(size)}).to_string()])
    }

    #[tokio::test]
    async fn an_oversized_answer_drops_the_link_and_names_only_a_lone_call_without_blocking_it() {
        let url = fake_hive(answer_by_size).await;
        let (reporter, mut signals) = recording_reporter();
        let link = Link::spawn(Target { url, token: None }, reporter, 1024);
        next_status(&mut signals, LinkStatus::Online).await;

        let waiting = link.caller();
        let held = tokio::spawn(async move { waiting.call("hold".into(), json!({})).await });
        time::sleep(Duration::from_millis(50)).await;
        let history = json!({"chatId": "c1"});
        assert_eq!(
            link.caller().call("load_chat_history".into(), history.clone()).await,
            Err(DISCONNECTED.to_string())
        );
        assert_eq!(held.await.unwrap(), Err(DISCONNECTED.to_string()));
        next_status(&mut signals, LinkStatus::Online).await;

        assert_eq!(link.caller().call("list_chats".into(), json!({})).await, Ok(json!("x".repeat(8))));
        assert_eq!(link.caller().call("load_chat_history".into(), history).await, Err(TOO_LARGE.to_string()));
        next_status(&mut signals, LinkStatus::Online).await;
        assert_eq!(link.caller().call("list_chats".into(), json!({})).await, Ok(json!("x".repeat(8))));
    }

    #[test]
    fn backs_off_with_jitter_up_to_a_ceiling() {
        assert_eq!(reconnect_delay(0, 0.0), Duration::from_millis(500));
        assert_eq!(reconnect_delay(0, 1.0), Duration::from_millis(250));
        assert_eq!(reconnect_delay(40, 0.0), Duration::from_millis(15000));
    }

    #[tokio::test]
    async fn greets_answers_calls_and_stops_after_a_refusal() {
        let url = fake_hive(answer_or_refuse).await;
        let (reporter, mut signals) = recording_reporter();
        let link = Link::start(Target { url, token: None }, reporter);

        let online = next_status(&mut signals, LinkStatus::Online).await;
        assert_eq!(online.hive.unwrap().name, "onyx");
        assert_eq!(link.caller().call("list_chats".into(), json!({})).await, Ok(json!(["list_chats"])));

        assert!(link.caller().call("revoke".into(), json!({})).await.is_err());
        next_status(&mut signals, LinkStatus::NotAllowed).await;
        assert_eq!(link.caller().call("list_chats".into(), json!({})).await, Err(OFFLINE.to_string()));
        assert_eq!(link.state().status, LinkStatus::NotAllowed);
    }

    #[tokio::test]
    async fn skips_unreadable_stray_and_unknown_frames_but_passes_known_events() {
        let url = fake_hive(answer_amid_noise).await;
        let (reporter, mut signals) = recording_reporter();
        let link = Link::start(Target { url, token: None }, reporter);
        next_status(&mut signals, LinkStatus::Online).await;

        let answered = link.caller().call("list_workspaces".into(), json!({})).await;

        assert_eq!(answered, Ok(json!(["list_workspaces"])));
        let mut events = Vec::new();
        while let Ok(signal) = signals.try_recv() {
            if let Signal::Event { name, payload } = signal {
                events.push((name, payload));
            }
        }
        assert_eq!(events, vec![("chat-updated".to_string(), json!({"id": "c1"}))]);
    }

    #[tokio::test]
    async fn an_unreachable_machine_reads_as_offline_and_refuses_calls() {
        let (reporter, mut signals) = recording_reporter();
        let link = Link::start(Target { url: "ws://127.0.0.1:9/ws".into(), token: None }, reporter);
        next_status(&mut signals, LinkStatus::Offline).await;
        assert_eq!(link.caller().call("list_chats".into(), json!({})).await, Err(OFFLINE.to_string()));
    }
}
