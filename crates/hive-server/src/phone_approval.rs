use std::net::SocketAddr;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{ConnectInfo, DefaultBodyLimit, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::post;
use hive_core::{AppError, Hive};

use crate::connection::ServerState;

pub(crate) const PHONE_APPROVAL_ROUTE: &str = "/phone-approval";
const MAX_BODY_BYTES: usize = 256;

pub(crate) fn offer_phone_approvals(hive: &Hive, address: SocketAddr) {
    if address.ip().is_unspecified() {
        return;
    }
    hive.accept_phone_approvals_at(format!("http://{address}{PHONE_APPROVAL_ROUTE}"));
}

pub(crate) fn with_phone_approvals(router: Router<ServerState>) -> Router<ServerState> {
    router.route(PHONE_APPROVAL_ROUTE, post(decide).layer(DefaultBodyLimit::max(MAX_BODY_BYTES)))
}

async fn decide(
    State(state): State<ServerState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    body: Bytes,
) -> StatusCode {
    if !state.own_hosts.admits_host_of(&headers).await {
        return StatusCode::FORBIDDEN;
    }
    if !state.identity.admits(peer.ip()).await {
        return StatusCode::FORBIDDEN;
    }
    let Ok(presented) = String::from_utf8(body.to_vec()) else { return StatusCode::BAD_REQUEST };
    let hive = state.hive.clone();
    let outcome = tokio::task::spawn_blocking(move || hive.answer_permission_from_phone(presented.trim())).await;
    match outcome {
        Ok(Ok(())) => StatusCode::NO_CONTENT,
        Ok(Err(AppError::Invalid(_))) => StatusCode::BAD_REQUEST,
        Ok(Err(AppError::NotFound(_))) => StatusCode::GONE,
        _ => StatusCode::INTERNAL_SERVER_ERROR,
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;
    use std::time::Duration;

    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;
    use tokio::sync::broadcast;

    use super::*;
    use crate::identity::tests::{FakeTailnet, OWNER_WHOIS, STRANGER_WHOIS, owner_only};
    use crate::identity::{IdentityGate, Tailnet};
    use crate::own_hosts::OwnHosts;
    use crate::phone_terminals::{PhoneTerminals, TERMINAL_GRACE};

    const LOOPBACK: &str = "127.0.0.1:0";
    const UNKNOWN_TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    async fn served(label: &str, whois: &'static str) -> (Hive, SocketAddr) {
        let folder = std::env::temp_dir().join(format!("hive-server-approval-{label}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        let hive = Hive::open(&folder).unwrap();
        let tailnet = FakeTailnet::answering(Some(whois));
        let own_hosts = OwnHosts::new(address_ip(), Arc::clone(&tailnet) as Arc<dyn Tailnet>);
        let identity = IdentityGate::with_tailnet(owner_only(), tailnet as Arc<dyn Tailnet>, Duration::ZERO);
        let (events, _) = broadcast::channel(1);
        let hello = "{}".into();
        let heartbeat = Duration::from_secs(30);
        let phone_terminals = PhoneTerminals::new(hive.clone(), TERMINAL_GRACE);
        let state = ServerState {
            hive: hive.clone(),
            data_dir: folder,
            hello,
            events,
            heartbeat,
            identity,
            own_hosts,
            phone_terminals,
        };
        let listener = tokio::net::TcpListener::bind(LOOPBACK).await.unwrap();
        let address = listener.local_addr().unwrap();
        let app = with_phone_approvals(Router::new()).with_state(state);
        tokio::spawn(
            async move { axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).await },
        );
        (hive, address)
    }

    fn address_ip() -> std::net::IpAddr {
        LOOPBACK.parse::<SocketAddr>().unwrap().ip()
    }

    async fn status_of_post(address: SocketAddr, body: &str) -> u16 {
        status_of_post_to_host(address, &address.to_string(), body).await
    }

    async fn status_of_post_to_host(address: SocketAddr, host: &str, body: &str) -> u16 {
        let mut stream = TcpStream::connect(address).await.unwrap();
        let request = format!(
            "POST {PHONE_APPROVAL_ROUTE} HTTP/1.1\r\nHost: {host}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        stream.write_all(request.as_bytes()).await.unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).await.unwrap();
        response.split(' ').nth(1).unwrap().parse().unwrap()
    }

    #[tokio::test]
    async fn refuses_a_caller_tailscale_does_not_vouch_for_even_with_a_well_formed_token() {
        let (hive, address) = served("stranger", STRANGER_WHOIS).await;
        assert_eq!(status_of_post(address, UNKNOWN_TOKEN).await, 403);
        assert_eq!(status_of_post(address, "garbage").await, 403);
        hive.shutdown();
    }

    #[tokio::test]
    async fn an_owner_device_gets_gone_for_unknown_tokens_and_bad_request_for_garbage() {
        let (hive, address) = served("owner", OWNER_WHOIS).await;
        assert_eq!(status_of_post(address, UNKNOWN_TOKEN).await, 410);
        assert_eq!(status_of_post(address, "garbage").await, 400);
        assert_eq!(status_of_post(address, &"a".repeat(MAX_BODY_BYTES + 1)).await, 413);
        hive.shutdown();
    }

    #[tokio::test]
    async fn refuses_an_owner_device_that_reached_the_hive_through_a_rebound_domain() {
        let (hive, address) = served("rebinding", OWNER_WHOIS).await;
        let rebound_host = format!("evil.example:{}", address.port());
        assert_eq!(status_of_post_to_host(address, &rebound_host, UNKNOWN_TOKEN).await, 403);
        hive.shutdown();
    }
}
