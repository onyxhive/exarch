use std::collections::{BTreeSet, HashMap};
use std::net::IpAddr;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Deserialize;
use tokio::sync::OnceCell;

use crate::host::InstalledTailscale;

const VERDICT_LIFETIME: Duration = Duration::from_secs(60);

pub(crate) trait Tailnet: Send + Sync {
    fn whois_json(&self, peer: IpAddr) -> Option<String>;
    fn self_status_json(&self) -> Option<String>;
}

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
    #[serde(rename = "StableID")]
    stable_id: String,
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

#[derive(Deserialize)]
struct ThisNode {
    #[serde(rename = "ID")]
    stable_id: String,
    #[serde(rename = "TailscaleIPs")]
    addresses: Option<Vec<IpAddr>>,
}

#[derive(Deserialize)]
struct ThisNodeStatus {
    #[serde(rename = "Self")]
    this_node: ThisNode,
}

impl ThisNode {
    fn is(&self, node: &PeerNode) -> bool {
        node.stable_id == self.stable_id
    }

    fn has_address(&self, peer: IpAddr) -> bool {
        self.addresses.iter().flatten().any(|address| address.to_canonical() == peer)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Decision {
    Admit,
    Refuse,
    Unknown,
}

fn is_tagged(tags: &Option<Vec<String>>) -> bool {
    tags.as_ref().is_some_and(|tags| !tags.is_empty())
}

fn this_node_of(status_json: &str) -> Option<ThisNode> {
    serde_json::from_str::<ThisNodeStatus>(status_json).ok().map(|status| status.this_node)
}

fn whois_decision(allowed_logins: &BTreeSet<String>, this_node: &ThisNode, whois_json: &str) -> Decision {
    let Ok(whois) = serde_json::from_str::<Whois>(whois_json) else { return Decision::Unknown };
    let is_allowed = !this_node.is(&whois.node)
        && !is_tagged(&whois.node.tags)
        && allowed_logins.contains(&whois.user_profile.login_name);
    if is_allowed { Decision::Admit } else { Decision::Refuse }
}

fn decision_for(allowed_logins: &BTreeSet<String>, tailnet: &dyn Tailnet, peer: IpAddr) -> Decision {
    let Some(this_node) = tailnet.self_status_json().as_deref().and_then(this_node_of) else {
        return Decision::Unknown;
    };
    if this_node.has_address(peer) {
        return Decision::Refuse;
    }
    tailnet.whois_json(peer).map_or(Decision::Unknown, |whois| whois_decision(allowed_logins, &this_node, &whois))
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
    decision: Decision,
    decided_at: Instant,
}

type Lookup = Arc<OnceCell<Verdict>>;

#[derive(Clone)]
pub(crate) struct IdentityGate {
    allowed_logins: Arc<BTreeSet<String>>,
    tailnet: Arc<dyn Tailnet>,
    verdict_lifetime: Duration,
    lookups: Arc<Mutex<HashMap<IpAddr, Lookup>>>,
}

impl IdentityGate {
    pub fn new(allowed_logins: BTreeSet<String>) -> Self {
        Self::with_tailnet(allowed_logins, Arc::new(InstalledTailscale), VERDICT_LIFETIME)
    }

    pub fn with_tailnet(
        allowed_logins: BTreeSet<String>,
        tailnet: Arc<dyn Tailnet>,
        verdict_lifetime: Duration,
    ) -> Self {
        let allowed_logins = allowed_logins.into_iter().filter(|login| !login.trim().is_empty()).collect();
        IdentityGate { allowed_logins: Arc::new(allowed_logins), tailnet, verdict_lifetime, lookups: Arc::default() }
    }

    pub async fn admits(&self, peer: IpAddr) -> bool {
        if self.allowed_logins.is_empty() {
            return false;
        }
        let peer = peer.to_canonical();
        let lookup = self.lookup_for(peer);
        let verdict = lookup.get_or_init(|| self.looked_up(peer)).await;
        verdict.decision == Decision::Admit
    }

    fn lookup_for(&self, peer: IpAddr) -> Lookup {
        let mut lookups = self.locked_lookups();
        lookups.retain(|_, lookup| self.is_reusable(lookup));
        Arc::clone(lookups.entry(peer).or_default())
    }

    fn is_reusable(&self, lookup: &Lookup) -> bool {
        lookup.get().is_none_or(|verdict| {
            verdict.decision != Decision::Unknown && verdict.decided_at.elapsed() < self.verdict_lifetime
        })
    }

    async fn looked_up(&self, peer: IpAddr) -> Verdict {
        let allowed_logins = Arc::clone(&self.allowed_logins);
        let tailnet = Arc::clone(&self.tailnet);
        let decide = move || decision_for(&allowed_logins, tailnet.as_ref(), peer);
        let decision = tokio::task::spawn_blocking(decide).await.unwrap_or(Decision::Unknown);
        Verdict { decision, decided_at: Instant::now() }
    }

    fn locked_lookups(&self) -> MutexGuard<'_, HashMap<IpAddr, Lookup>> {
        self.lookups.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use std::thread;

    use super::*;

    pub(crate) const OWNER_WHOIS: &str = r#"{
        "Node": {"ID": 1, "StableID": "nPhone", "Name": "phone.tail.ts.net.", "User": 7},
        "UserProfile": {"ID": 7, "LoginName": "owner@example.com", "DisplayName": "Owner"},
        "CapMap": null
    }"#;
    pub(crate) const STRANGER_WHOIS: &str = r#"{
        "Node": {"ID": 2, "StableID": "nStranger", "User": 8},
        "UserProfile": {"ID": 8, "LoginName": "stranger@example.com"}
    }"#;
    const OWNER: &str = "owner@example.com";
    const TAGGED_WHOIS: &str = r#"{
        "Node": {"ID": 3, "StableID": "nServer", "User": 9, "Tags": ["tag:server"]},
        "UserProfile": {"ID": 9, "LoginName": "owner@example.com"}
    }"#;
    const HIVE_WHOIS: &str = r#"{
        "Node": {"ID": 4, "StableID": "nHive", "User": 7},
        "UserProfile": {"ID": 7, "LoginName": "owner@example.com"}
    }"#;
    const OWNED_STATUS: &str = r#"{
        "Self": {
            "ID": "nHive",
            "DNSName": "my-macbook.tail.ts.net.",
            "UserID": 7,
            "Tags": null,
            "TailscaleIPs": ["100.64.0.1", "fd7a:115c:a1e0::1"]
        },
        "User": {"7": {"ID": 7, "LoginName": "owner@example.com"}}
    }"#;
    const TAGGED_STATUS: &str = r#"{
        "Self": {"DNSName": "exarch.tail.ts.net.", "UserID": 9, "Tags": ["tag:agent"]},
        "User": {"9": {"ID": 9, "LoginName": "tagged-devices"}}
    }"#;
    const HIVE_ADDRESS: [u8; 4] = [100, 64, 0, 1];
    const PHONE_ADDRESS: [u8; 4] = [100, 64, 0, 2];
    const LOOKUP_DELAY: Duration = Duration::from_millis(50);
    const CONCURRENT_CONNECTIONS: usize = 8;

    pub(crate) struct FakeTailnet {
        whois: Mutex<Option<&'static str>>,
        asked: Mutex<Vec<IpAddr>>,
    }

    impl FakeTailnet {
        pub(crate) fn answering(whois: Option<&'static str>) -> Arc<Self> {
            Arc::new(FakeTailnet { whois: Mutex::new(whois), asked: Mutex::default() })
        }

        pub(crate) fn answer(&self, whois: Option<&'static str>) {
            *self.whois.lock().unwrap() = whois;
        }

        fn asked(&self) -> Vec<IpAddr> {
            self.asked.lock().unwrap().clone()
        }
    }

    impl Tailnet for FakeTailnet {
        fn whois_json(&self, peer: IpAddr) -> Option<String> {
            self.asked.lock().unwrap().push(peer);
            thread::sleep(LOOKUP_DELAY);
            self.whois.lock().unwrap().map(str::to_string)
        }

        fn self_status_json(&self) -> Option<String> {
            Some(OWNED_STATUS.to_string())
        }
    }

    pub(crate) fn owner_only() -> BTreeSet<String> {
        BTreeSet::from([OWNER.to_string()])
    }

    fn this_node() -> ThisNode {
        this_node_of(OWNED_STATUS).unwrap()
    }

    fn remembering_gate(tailnet: &Arc<FakeTailnet>) -> IdentityGate {
        IdentityGate::with_tailnet(owner_only(), Arc::clone(tailnet) as Arc<dyn Tailnet>, VERDICT_LIFETIME)
    }

    #[test]
    fn admits_an_untagged_device_of_an_allowed_login() {
        assert_eq!(whois_decision(&owner_only(), &this_node(), OWNER_WHOIS), Decision::Admit);
    }

    #[test]
    fn refuses_another_users_device() {
        assert_eq!(whois_decision(&owner_only(), &this_node(), STRANGER_WHOIS), Decision::Refuse);
    }

    #[test]
    fn refuses_a_tagged_device_even_with_an_allowed_login() {
        assert_eq!(whois_decision(&owner_only(), &this_node(), TAGGED_WHOIS), Decision::Refuse);
    }

    #[test]
    fn refuses_the_hive_machine_itself_even_with_the_owner_login() {
        assert_eq!(whois_decision(&owner_only(), &this_node(), HIVE_WHOIS), Decision::Refuse);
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
            r#"{"Node": {"ID": 1}, "UserProfile": {"LoginName": "owner@example.com"}}"#,
            r#"{"Node": {"ID": 1}, "UserProfile": {"LoginName": null}}"#,
            r#"{"Node": null, "UserProfile": {"LoginName": "owner@example.com"}}"#,
        ];
        for answer in answers {
            assert_ne!(whois_decision(&owner_only(), &this_node(), answer), Decision::Admit, "{answer}");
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
        assert_eq!(node.magic_dns_name.as_deref(), Some("exarch.tail.ts.net"));
        assert_eq!(node.owner_login, None);
    }

    #[test]
    fn a_status_without_self_is_rejected() {
        assert!(tailnet_node_of(r#"{"User": {}}"#).is_err());
        assert!(tailnet_node_of(r#"{"Self": {"DNSName": "a."}}"#).is_err());
    }

    #[tokio::test]
    async fn an_empty_allowed_set_refuses_without_asking_tailscale() {
        let tailnet = FakeTailnet::answering(Some(OWNER_WHOIS));
        let blank = BTreeSet::from([String::from("  ")]);
        let gate = IdentityGate::with_tailnet(blank, Arc::clone(&tailnet) as Arc<dyn Tailnet>, VERDICT_LIFETIME);
        assert!(!gate.admits(IpAddr::from(PHONE_ADDRESS)).await);
        assert!(tailnet.asked().is_empty());
    }

    #[tokio::test]
    async fn refuses_a_connection_from_the_hive_machines_own_address_without_asking_whois() {
        let tailnet = FakeTailnet::answering(Some(OWNER_WHOIS));
        let gate = remembering_gate(&tailnet);
        assert!(!gate.admits(IpAddr::from(HIVE_ADDRESS)).await);
        assert!(!gate.admits("fd7a:115c:a1e0::1".parse().unwrap()).await);
        assert!(tailnet.asked().is_empty());
    }

    #[tokio::test]
    async fn concurrent_connections_from_one_peer_share_a_single_lookup() {
        let tailnet = FakeTailnet::answering(Some(OWNER_WHOIS));
        let gate = IdentityGate::with_tailnet(owner_only(), Arc::clone(&tailnet) as Arc<dyn Tailnet>, Duration::ZERO);
        let connections: Vec<_> = (0..CONCURRENT_CONNECTIONS)
            .map(|_| {
                let gate = gate.clone();
                tokio::spawn(async move { gate.admits(IpAddr::from(PHONE_ADDRESS)).await })
            })
            .collect();
        for connection in connections {
            assert!(connection.await.unwrap());
        }
        assert_eq!(tailnet.asked().len(), 1);
    }

    #[tokio::test]
    async fn a_failed_lookup_is_not_remembered_as_a_refusal() {
        let tailnet = FakeTailnet::answering(None);
        let gate = remembering_gate(&tailnet);
        assert!(!gate.admits(IpAddr::from(PHONE_ADDRESS)).await);
        tailnet.answer(Some(OWNER_WHOIS));
        assert!(gate.admits(IpAddr::from(PHONE_ADDRESS)).await);
        assert_eq!(tailnet.asked().len(), 2);
    }

    #[tokio::test]
    async fn a_definitive_answer_is_remembered() {
        let tailnet = FakeTailnet::answering(Some(STRANGER_WHOIS));
        let gate = remembering_gate(&tailnet);
        assert!(!gate.admits(IpAddr::from(PHONE_ADDRESS)).await);
        tailnet.answer(Some(OWNER_WHOIS));
        assert!(!gate.admits(IpAddr::from(PHONE_ADDRESS)).await);
        assert_eq!(tailnet.asked().len(), 1);
    }

    #[tokio::test]
    async fn an_ipv4_mapped_peer_is_looked_up_and_remembered_as_plain_ipv4() {
        let tailnet = FakeTailnet::answering(Some(OWNER_WHOIS));
        let gate = remembering_gate(&tailnet);
        assert!(gate.admits("::ffff:100.64.0.2".parse().unwrap()).await);
        assert!(gate.admits(IpAddr::from(PHONE_ADDRESS)).await);
        assert_eq!(tailnet.asked(), vec![IpAddr::from(PHONE_ADDRESS)]);
    }
}
