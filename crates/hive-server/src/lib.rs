mod connection;
mod host;
mod token;

use std::io;
use std::net::{SocketAddr, TcpListener};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use axum::Router;
use axum::extract::ws::Utf8Bytes;
use axum::routing::get;
use hive_core::{Hive, HiveEvent, SubscriptionId};
use serde_json::{Value, json};
use tokio::sync::{broadcast, oneshot};

use connection::ServerState;

pub use connection::{NOT_ALLOWED_REMOTELY, REMOTE_COMMANDS, UNAUTHORIZED_CLOSE_CODE};
pub use host::{DEFAULT_PORT, tailscale_ipv4};
pub use token::{TOKEN_FILE, remote_token, rotate_remote_token, token_path};

const SOCKET_ROUTE: &str = "/ws";
const EVENT_BACKLOG: usize = 1024;
const SHUTDOWN_GRACE: Duration = Duration::from_secs(1);
const THREAD_NAME: &str = "hive-server";
const MALFORMED_TOKEN: &str = "the remote token must be 64 hex characters";
const FORWARDED_EVENTS: [&str; 4] = ["chat-event", "chat-updated", "chat-option-rejected", "usage-updated"];

pub struct ServerHandle {
    address: SocketAddr,
    hive: Hive,
    subscription: SubscriptionId,
    shutdown: Option<oneshot::Sender<()>>,
    thread: Option<JoinHandle<()>>,
}

impl ServerHandle {
    pub fn address(&self) -> SocketAddr {
        self.address
    }

    pub fn socket_url(&self) -> String {
        format!("ws://{}{SOCKET_ROUTE}", self.address)
    }

    pub fn stop(mut self) {
        self.halt();
    }

    fn halt(&mut self) {
        self.hive.events().unsubscribe(self.subscription);
        if let Some(shutdown) = self.shutdown.take() {
            let _ = shutdown.send(());
        }
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

impl Drop for ServerHandle {
    fn drop(&mut self) {
        self.halt();
    }
}

pub fn start(hive: Hive, addr: SocketAddr, token: String) -> io::Result<ServerHandle> {
    if !token::is_well_formed(&token) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, MALFORMED_TOKEN));
    }
    let listener = TcpListener::bind(addr)?;
    listener.set_nonblocking(true)?;
    let address = listener.local_addr()?;
    let runtime = tokio::runtime::Builder::new_current_thread().enable_io().build()?;
    let (events, _) = broadcast::channel(EVENT_BACKLOG);
    let state = ServerState { hive: hive.clone(), token, hello: hello_message(), events: events.clone() };
    let (shutdown, stopped) = oneshot::channel();
    let thread = thread::Builder::new().name(THREAD_NAME.into()).spawn(move || {
        runtime.block_on(serve(listener, state, stopped));
        runtime.shutdown_timeout(SHUTDOWN_GRACE);
    })?;
    let subscription = forward_events(&hive, events);
    Ok(ServerHandle { address, hive, subscription, shutdown: Some(shutdown), thread: Some(thread) })
}

async fn serve(listener: TcpListener, state: ServerState, stopped: oneshot::Receiver<()>) {
    let Ok(listener) = tokio::net::TcpListener::from_std(listener) else { return };
    let app = Router::new().route(SOCKET_ROUTE, get(connection::upgrade)).with_state(state);
    let _ = axum::serve(listener, app)
        .with_graceful_shutdown(async {
            let _ = stopped.await;
        })
        .await;
}

fn hello_message() -> Utf8Bytes {
    let identity = json!({"name": host::machine_name(), "version": env!("CARGO_PKG_VERSION")});
    json!({"type": "hello", "hive": identity}).to_string().into()
}

fn event_message(event: &HiveEvent) -> Utf8Bytes {
    format!(r#"{{"type":"event","name":{},"payload":{}}}"#, Value::from(event.name), event.payload.get()).into()
}

fn forward_events(hive: &Hive, events: broadcast::Sender<Utf8Bytes>) -> SubscriptionId {
    hive.events().subscribe(move |event| {
        if events.receiver_count() > 0 && FORWARDED_EVENTS.contains(&event.name) {
            let _ = events.send(event_message(event));
        }
    })
}
