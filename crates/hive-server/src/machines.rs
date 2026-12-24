use std::collections::HashMap;
use std::net::IpAddr;

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Deserialize)]
struct StatusNode {
    #[serde(rename = "HostName")]
    host_name: String,
    #[serde(rename = "DNSName")]
    dns_name: String,
    #[serde(rename = "TailscaleIPs")]
    tailscale_ips: Option<Vec<IpAddr>>,
    #[serde(rename = "OS")]
    os: String,
    #[serde(rename = "Online")]
    online: bool,
    #[serde(rename = "Tags")]
    tags: Option<Vec<String>>,
}

#[derive(Deserialize)]
struct Status {
    #[serde(rename = "Self")]
    self_node: StatusNode,
    #[serde(rename = "Peer")]
    peers: Option<HashMap<String, Value>>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Machine {
    pub name: String,
    pub dns_name: String,
    pub ip: Option<String>,
    pub os: String,
    pub online: bool,
    pub is_self: bool,
    pub tags: Vec<String>,
}

fn machine_of(node: StatusNode, is_self: bool) -> Option<Machine> {
    let dns_name = node.dns_name.trim_end_matches('.').to_string();
    if dns_name.is_empty() {
        return None;
    }
    let ip = node.tailscale_ips.unwrap_or_default().into_iter().find(IpAddr::is_ipv4).map(|ip| ip.to_string());
    let tags = node.tags.unwrap_or_default();
    Some(Machine { name: node.host_name, dns_name, ip, os: node.os, online: node.online, is_self, tags })
}

pub(crate) fn machines_of(status_json: &str) -> serde_json::Result<Vec<Machine>> {
    let status: Status = serde_json::from_str(status_json)?;
    let peers = status.peers.unwrap_or_default().into_values().filter_map(|peer| serde_json::from_value(peer).ok());
    let mut others: Vec<Machine> = peers.filter_map(|peer| machine_of(peer, false)).collect();
    others.sort_by(|left, right| left.dns_name.cmp(&right.dns_name));
    Ok(machine_of(status.self_node, true).into_iter().chain(others).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    const STATUS: &str = r#"{
        "Self": {
            "HostName": "My MacBook", "DNSName": "my-macbook.tail.ts.net.",
            "TailscaleIPs": ["fd7a:115c:a1e0::1", "100.69.0.1"], "OS": "macOS", "Online": true, "Tags": null
        },
        "Peer": {
            "nodekey:b": {
                "HostName": "exarch", "DNSName": "exarch.tail.ts.net.", "TailscaleIPs": ["100.75.0.2"],
                "OS": "linux", "Online": true, "Tags": ["tag:agent"]
            },
            "nodekey:a": {
                "HostName": "Mac mini", "DNSName": "mac-mini.tail.ts.net.", "TailscaleIPs": ["fd7a:115c:a1e0::3"],
                "OS": "macOS", "Online": false
            },
            "nodekey:broken": {"HostName": "broken", "Online": "yes"},
            "nodekey:nameless": {"HostName": "x", "DNSName": "", "OS": "linux", "Online": true}
        }
    }"#;

    fn machine(name: &str, dns_name: &str, ip: Option<&str>, online: bool) -> Machine {
        Machine {
            name: name.into(),
            dns_name: dns_name.into(),
            ip: ip.map(str::to_string),
            os: "macOS".into(),
            online,
            is_self: false,
            tags: Vec::new(),
        }
    }

    #[test]
    fn lists_self_first_then_peers_skipping_malformed_ones() {
        let machines = machines_of(STATUS).unwrap();
        let mut me = machine("My MacBook", "my-macbook.tail.ts.net", Some("100.69.0.1"), true);
        me.is_self = true;
        let mini = machine("Mac mini", "mac-mini.tail.ts.net", None, false);
        let mut exarch = machine("exarch", "exarch.tail.ts.net", Some("100.75.0.2"), true);
        exarch.os = "linux".into();
        exarch.tags = vec!["tag:agent".into()];
        assert_eq!(machines, vec![me, exarch, mini]);
    }

    #[test]
    fn serializes_in_camel_case() {
        let json = serde_json::to_value(&machines_of(STATUS).unwrap()[0]).unwrap();
        assert_eq!(json["dnsName"], "my-macbook.tail.ts.net");
        assert_eq!(json["isSelf"], true);
    }

    #[test]
    fn rejects_a_status_without_self() {
        assert!(machines_of(r#"{"Peer": {}}"#).is_err());
        assert!(machines_of("not json").is_err());
    }
}
