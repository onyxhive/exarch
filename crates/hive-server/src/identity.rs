use std::collections::{BTreeSet, HashMap};
use std::net::IpAddr;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Deserialize;

use crate::host;

const VERDICT_LIFETIME: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TailnetNode {
    pub magic_dns_name: Option<String>,
    pub owner_login: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct UserProfile {
    login_name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct PeerNode {
    tags: Option<Vec<String>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Whois {
    node: PeerNode,
    user_profile: UserProfile,
}

#[derive(Deserialize)]
struct SelfNode {
    #[serde(rename = "DNSName")]
    dns_name: String,
    #[serde(rename = "UserID")]
    user_id: u64,
    #[serde(rename = "Tags")]
    tags: Option<Vec<String>>,
}

#[derive(Deserialize)]
struct Status {
    #[serde(rename = "Self")]
    self_node: SelfNode,
    #[serde(rename = "User")]
    users: Option<HashMap<String, UserProfile>>,
}

fn is_tagged(tags: &Option<Vec<String>>) -> bool {
    tags.as_ref().is_some_and(|tags| !tags.is_empty())
}

pub(crate) fn admits(allowed_logins: &BTreeSet<String>, whois_json: &str) -> bool {
    let Ok(whois) = serde_json::from_str::<Whois>(whois_json) else { return false };
    !is_tagged(&whois.node.tags) && allowed_logins.contains(&whois.user_profile.login_name)
}

pub(crate) fn tailnet_node_of(status_json: &str) -> serde_json::Result<TailnetNode> {
    let status: Status = serde_json::from_str(status_json)?;
    let magic_dns_name =
        Some(status.self_node.dns_name.trim_end_matches('.').to_string()).filter(|name| !name.is_empty());
    let owner_login = if is_tagged(&status.self_node.tags) {
        None
    } else {
        status
            .users
            .and_then(|mut users| users.remove(&status.self_node.user_id.to_string()))
            .map(|user| user.login_name)
            .filter(|login| !login.is_empty())
    };
    Ok(TailnetNode { magic_dns_name, owner_login })
}

struct Verdict {
    is_admitted: bool,
    decided_at: Instant,
}

#[derive(Clone)]
pub(crate) struct IdentityGate {
    allowed_logins: Arc<BTreeSet<String>>,
    verdicts: Arc<Mutex<HashMap<IpAddr, Verdict>>>,
}

impl IdentityGate {
    pub fn new(allowed_logins: BTreeSet<String>) -> Self {
        let allowed_logins = allowed_logins.into_iter().filter(|login| !login.trim().is_empty()).collect();
        IdentityGate { allowed_logins: Arc::new(allowed_logins), verdicts: Arc::default() }
    }

    pub async fn admits(&self, peer: IpAddr) -> bool {
        if self.allowed_logins.is_empty() {
            return false;
        }
        if let Some(is_admitted) = self.remembered(peer) {
            return is_admitted;
        }
        let allowed_logins = Arc::clone(&self.allowed_logins);
        let lookup = move || host::whois_json(peer).is_some_and(|whois| admits(&allowed_logins, &whois));
        let is_admitted = tokio::task::spawn_blocking(lookup).await.unwrap_or(false);
        self.remember(peer, is_admitted);
        is_admitted
    }

    fn remembered(&self, peer: IpAddr) -> Option<bool> {
        let verdicts = self.verdicts.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let verdict = verdicts.get(&peer).filter(|verdict| verdict.decided_at.elapsed() < VERDICT_LIFETIME)?;
        Some(verdict.is_admitted)
    }

    fn remember(&self, peer: IpAddr, is_admitted: bool) {
        let mut verdicts = self.verdicts.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        verdicts.retain(|_, verdict| verdict.decided_at.elapsed() < VERDICT_LIFETIME);
        verdicts.insert(peer, Verdict { is_admitted, decided_at: Instant::now() });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const OWNER: &str = "owner@example.com";
    const OWNER_WHOIS: &str = r#"{
        "Node": {"ID": 1, "Name": "phone.tail.ts.net.", "User": 7},
        "UserProfile": {"ID": 7, "LoginName": "owner@example.com", "DisplayName": "Owner"},
        "CapMap": null
    }"#;
    const STRANGER_WHOIS: &str = r#"{
        "Node": {"ID": 2, "User": 8},
        "UserProfile": {"ID": 8, "LoginName": "stranger@example.com"}
    }"#;
    const TAGGED_WHOIS: &str = r#"{
        "Node": {"ID": 3, "User": 9, "Tags": ["tag:server"]},
        "UserProfile": {"ID": 9, "LoginName": "owner@example.com"}
    }"#;
    const OWNED_STATUS: &str = r#"{
        "Self": {"DNSName": "my-macbook.tail.ts.net.", "UserID": 7, "Tags": null},
        "User": {"7": {"ID": 7, "LoginName": "owner@example.com"}}
    }"#;
    const TAGGED_STATUS: &str = r#"{
        "Self": {"DNSName": "onyx.tail.ts.net.", "UserID": 9, "Tags": ["tag:agent"]},
        "User": {"9": {"ID": 9, "LoginName": "tagged-devices"}}
    }"#;

    fn owner_only() -> BTreeSet<String> {
        BTreeSet::from([OWNER.to_string()])
    }

    #[test]
    fn admits_an_untagged_device_of_an_allowed_login() {
        assert!(admits(&owner_only(), OWNER_WHOIS));
    }

    #[test]
    fn refuses_another_users_device() {
        assert!(!admits(&owner_only(), STRANGER_WHOIS));
    }

    #[test]
    fn refuses_a_tagged_device_even_with_an_allowed_login() {
        assert!(!admits(&owner_only(), TAGGED_WHOIS));
    }

    #[test]
    fn refuses_whois_answers_with_missing_fields() {
        let answers = [
            "",
            "peer not found",
            "{}",
            r#"{"Node": {"ID": 1}}"#,
            r#"{"UserProfile": {"LoginName": "owner@example.com"}}"#,
            r#"{"Node": {"ID": 1}, "UserProfile": {"ID": 7}}"#,
            r#"{"Node": {"ID": 1}, "UserProfile": {"LoginName": null}}"#,
            r#"{"Node": null, "UserProfile": {"LoginName": "owner@example.com"}}"#,
        ];
        for answer in answers {
            assert!(!admits(&owner_only(), answer), "{answer}");
        }
    }

    #[test]
    fn reads_the_owner_and_magic_dns_name_of_a_user_owned_machine() {
        let node = tailnet_node_of(OWNED_STATUS).unwrap();
        assert_eq!(node.magic_dns_name.as_deref(), Some("my-macbook.tail.ts.net"));
        assert_eq!(node.owner_login.as_deref(), Some(OWNER));
    }

    #[test]
    fn a_tagged_machine_has_no_owner() {
        let node = tailnet_node_of(TAGGED_STATUS).unwrap();
        assert_eq!(node.magic_dns_name.as_deref(), Some("onyx.tail.ts.net"));
        assert_eq!(node.owner_login, None);
    }

    #[test]
    fn a_status_without_self_is_rejected() {
        assert!(tailnet_node_of(r#"{"User": {}}"#).is_err());
        assert!(tailnet_node_of(r#"{"Self": {"DNSName": "a."}}"#).is_err());
    }

    #[tokio::test]
    async fn an_empty_allowed_set_refuses_without_asking_tailscale() {
        let gate = IdentityGate::new(BTreeSet::from([String::from("  ")]));
        assert!(!gate.admits(IpAddr::from([100, 64, 0, 1])).await);
    }
}
