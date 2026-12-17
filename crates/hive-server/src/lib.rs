mod connection;
mod host;
mod identity;
mod image_refs;
mod machines;
mod own_hosts;
mod phone_approval;
mod phone_terminals;
mod token;
mod watch;

use std::collections::BTreeSet;
use std::io;
use std::net::{SocketAddr, TcpListener};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::Duration;

use axum::Router;
use axum::extract::ws::Utf8Bytes;
use axum::routing::get;
use hive_core::{Hive, HiveEvent, SubscriptionId};
use serde_json::{Value, json};
use tokio::sync::{broadcast, oneshot};

use connection::ServerState;
use host::InstalledTailscale;
use identity::IdentityGate;
use own_hosts::OwnHosts;
use phone_terminals::{PhoneTerminals, TERMINAL_GRACE};
use watch::ForwardedEvent;

pub use connection::{NOT_ALLOWED_REMOTELY, REMOTE_COMMANDS, UNAUTHORIZED_CLOSE_CODE};
pub use host::{DEFAULT_PORT, tailnet_node, tailscale_ipv4};
pub use identity::TailnetNode;
pub use token::{TOKEN_FILE, remote_token, rotate_remote_token, token_path};

pub const HEARTBEAT: Duration = Duration::from_secs(30);
const SOCKET_ROUTE: &str = "/ws";
const EVENT_BACKLOG: usize = 1024;
const SHUTDOWN_GRACE: Duration = Duration::from_secs(1);
const THREAD_NAME: &str = "hive-server";
const FORWARDED_EVENTS: [&str; 10] = [
    "chat-event",
    "chat-updated",
    "chat-option-rejected",
    "usage-updated",
    "workspaces-updated",
    "presets-updated",
    "schedules-updated",
    "voice-status",
    "hive-restarting",
    "phone-alert",
];

pub struct ServerOptions {
    pub address: SocketAddr,
    pub heartbeat: Duration,
    pub allowed_logins: BTreeSet<String>,
}

pub struct ServerHandle {
    address: SocketAddr,
    hive: Hive,
    phone_terminals: PhoneTerminals,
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
        self.hive.stop_phone_approvals();
        if let Some(shutdown) = self.shutdown.take() {
            let _ = shutdown.send(());
        }
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
        self.phone_terminals.close_all();
    }
}

impl Drop for ServerHandle {
    fn drop(&mut self) {
        self.halt();
    }
}

pub fn start(hive: Hive, options: ServerOptions) -> io::Result<ServerHandle> {
    remote_token(hive.data_dir())?;
    let listener = TcpListener::bind(options.address)?;
    listener.set_nonblocking(true)?;
    let address = listener.local_addr()?;
    let runtime = tokio::runtime::Builder::new_current_thread().enable_io().enable_time().build()?;
    let (events, _) = broadcast::channel(EVENT_BACKLOG);
    let data_dir = hive.data_dir().to_path_buf();
    let phone_terminals = PhoneTerminals::new(hive.clone(), TERMINAL_GRACE);
    let state = ServerState {
        hive: hive.clone(),
        data_dir,
        hello: hello_message(),
        events: events.clone(),
        heartbeat: options.heartbeat,
        identity: IdentityGate::new(options.allowed_logins),
        own_hosts: OwnHosts::new(address.ip(), Arc::new(InstalledTailscale)),
        phone_terminals: phone_terminals.clone(),
    };
    let (shutdown, stopped) = oneshot::channel();
    let thread = thread::Builder::new().name(THREAD_NAME.into()).spawn(move || {
        runtime.block_on(serve(listener, state, stopped));
        runtime.shutdown_timeout(SHUTDOWN_GRACE);
    })?;
    let subscription = forward_events(&hive, events);
    phone_approval::offer_phone_approvals(&hive, address);
    Ok(ServerHandle { address, hive, phone_terminals, subscription, shutdown: Some(shutdown), thread: Some(thread) })
}

async fn serve(listener: TcpListener, state: ServerState, stopped: oneshot::Receiver<()>) {
    let Ok(listener) = tokio::net::TcpListener::from_std(listener) else { return };
    tokio::spawn(state.phone_terminals.clone().sweep_forever());
    let sockets = Router::new().route(SOCKET_ROUTE, get(connection::upgrade));
    let app = phone_approval::with_phone_approvals(sockets).with_state(state);
    let _ = axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>())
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

fn forward_events(hive: &Hive, events: broadcast::Sender<ForwardedEvent>) -> SubscriptionId {
    hive.events().subscribe(move |event| {
        if events.receiver_count() > 0 && FORWARDED_EVENTS.contains(&event.name) {
            let _ = events.send(ForwardedEvent::new(event, event_message(event)));
        }
    })
}
