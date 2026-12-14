use std::net::IpAddr;
use std::sync::Arc;

use axum::http::HeaderMap;
use axum::http::header::{HOST, ORIGIN};
use axum::http::uri::{Authority, Uri};
use serde::Deserialize;

use crate::identity::Tailnet;

const LOOPBACK_NAMES: [&str; 3] = ["localhost", "127.0.0.1", "::1"];
const HTTP_SCHEME: &str = "http";
const HTTPS_SCHEME: &str = "https";
const HTTP_PORT: u16 = 80;
const HTTPS_PORT: u16 = 443;
const ROOT_PATH: &str = "/";

#[derive(Deserialize)]
struct SelfNode {
    #[serde(rename = "DNSName")]
    dns_name: Option<String>,
    #[serde(rename = "TailscaleIPs")]
    addresses: Option<Vec<IpAddr>>,
}

#[derive(Deserialize)]
struct SelfStatus {
    #[serde(rename = "Self")]
    self_node: SelfNode,
}

impl SelfNode {
    fn is_named(&self, name: &str) -> bool {
        if let Ok(address) = name.parse::<IpAddr>() {
            return self.addresses.iter().flatten().any(|own| own.to_canonical() == address.to_canonical());
        }
        let Some(full_name) = self.dns_name.as_deref().map(normalized_name).filter(|full| !full.is_empty()) else {
            return false;
        };
        let short_name = full_name.split('.').next().unwrap_or_default();
        name == full_name || name == short_name
    }
}

#[derive(Clone)]
pub(crate) struct OwnHosts {
    bind: IpAddr,
    tailnet: Arc<dyn Tailnet>,
}

impl OwnHosts {
    pub fn new(bind: IpAddr, tailnet: Arc<dyn Tailnet>) -> Self {
        OwnHosts { bind, tailnet }
    }

    pub async fn admits_socket_request(&self, headers: &HeaderMap) -> bool {
        let Some(host) = host_of(headers) else { return false };
        let is_same_origin =
            headers.get(ORIGIN).is_none_or(|origin| origin.to_str().is_ok_and(|origin| is_origin_of(origin, host)));
        is_same_origin && self.includes(host).await
    }

    pub async fn admits_host_of(&self, headers: &HeaderMap) -> bool {
        match host_of(headers) {
            Some(host) => self.includes(host).await,
            None => false,
        }
    }

    async fn includes(&self, host: &str) -> bool {
        let Some(name) = name_of(host) else { return false };
        if self.is_known_locally(&name) {
            return true;
        }
        let tailnet = Arc::clone(&self.tailnet);
        let is_tailnet_name = move || tailnet.self_status_json().is_some_and(|status| is_self_named(&status, &name));
        tokio::task::spawn_blocking(is_tailnet_name).await.unwrap_or(false)
    }

    fn is_known_locally(&self, name: &str) -> bool {
        if LOOPBACK_NAMES.contains(&name) {
            return true;
        }
        name.parse::<IpAddr>()
            .is_ok_and(|address| self.bind.is_unspecified() || address.to_canonical() == self.bind.to_canonical())
    }
}

fn host_of(headers: &HeaderMap) -> Option<&str> {
    headers.get(HOST)?.to_str().ok()
}

fn normalized_name(name: &str) -> String {
    name.trim_end_matches('.').to_ascii_lowercase()
}

fn name_of(host: &str) -> Option<String> {
    let authority = host.parse::<Authority>().ok()?;
    let name = authority.host().trim_start_matches('[').trim_end_matches(']');
    Some(normalized_name(name)).filter(|name| !name.is_empty())
}

fn is_self_named(status_json: &str, name: &str) -> bool {
    serde_json::from_str::<SelfStatus>(status_json).is_ok_and(|status| status.self_node.is_named(name))
}

fn default_port_of(scheme: &str) -> Option<u16> {
    match scheme {
        HTTP_SCHEME => Some(HTTP_PORT),
        HTTPS_SCHEME => Some(HTTPS_PORT),
        _ => None,
    }
}

fn is_origin_of(origin: &str, host: &str) -> bool {
    let Ok(origin) = origin.parse::<Uri>() else { return false };
    let Some(default_port) = origin.scheme_str().and_then(default_port_of) else { return false };
    let (Some(origin_authority), Ok(host_authority)) = (origin.authority(), host.parse::<Authority>()) else {
        return false;
    };
    let has_only_root = origin.path() == ROOT_PATH && origin.query().is_none();
    let is_same_name = name_of(origin_authority.as_str()) == name_of(host_authority.as_str());
    let is_same_port =
        origin_authority.port_u16().unwrap_or(default_port) == host_authority.port_u16().unwrap_or(default_port);
    has_only_root && is_same_name && is_same_port
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_phone_origin_matches_the_host_it_dialed() {
        assert!(is_origin_of("http://100.64.0.1:7878", "100.64.0.1:7878"));
        assert!(is_origin_of("http://My-MacBook.tail.ts.net:7878", "my-macbook.tail.ts.net:7878"));
        assert!(is_origin_of("http://hive", "hive:80"));
        assert!(is_origin_of("https://hive", "hive"));
        assert!(is_origin_of("http://[fd7a:115c:a1e0::1]:7878", "[fd7a:115c:a1e0::1]:7878"));
    }

    #[test]
    fn a_web_page_origin_never_matches_the_hive_host() {
        assert!(!is_origin_of("https://evil.example", "100.64.0.1:7878"));
        assert!(!is_origin_of("http://100.64.0.1:8080", "100.64.0.1:7878"));
        assert!(!is_origin_of("null", "100.64.0.1:7878"));
        assert!(!is_origin_of("file://", "100.64.0.1:7878"));
        assert!(!is_origin_of("chrome-extension://abc", "abc"));
        assert!(!is_origin_of("http://100.64.0.1:7878/page", "100.64.0.1:7878"));
    }
}
