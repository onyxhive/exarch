use std::fmt;
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use crate::error::{AppError, AppResult};
use crate::hive::Hive;
use crate::runtime::{PermissionAnswer, PermissionDecision};
use crate::secrets::{is_hex_of_length, random_hex, secrets_match};

const TOKEN_BYTES: usize = 32;
const TOKEN_LENGTH: usize = TOKEN_BYTES * 2;
const GRANT_LIFETIME: Duration = Duration::from_secs(30 * 60);
const MALFORMED_TOKEN: &str = "malformed approval token";
const UNKNOWN_GRANT: &str = "approval";

#[derive(Clone, PartialEq, Eq)]
pub struct ApprovalToken(String);

impl ApprovalToken {
    fn fresh() -> AppResult<ApprovalToken> {
        Ok(ApprovalToken(random_hex(TOKEN_BYTES)?))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for ApprovalToken {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("ApprovalToken(..)")
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApprovalTokens {
    pub approve: ApprovalToken,
    pub deny: ApprovalToken,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PhoneDecision {
    pub chat_id: String,
    pub request_id: String,
    pub decision: PermissionDecision,
}

impl PhoneDecision {
    fn is_for(&self, chat_id: &str, request_id: &str) -> bool {
        self.chat_id == chat_id && self.request_id == request_id
    }
}

struct Grant {
    token: ApprovalToken,
    decision: PhoneDecision,
    expires_at: Instant,
}

pub struct PhoneApprovals {
    grants: Mutex<Vec<Grant>>,
    lifetime: Duration,
}

impl Default for PhoneApprovals {
    fn default() -> Self {
        PhoneApprovals::with_lifetime(GRANT_LIFETIME)
    }
}

impl PhoneApprovals {
    pub fn with_lifetime(lifetime: Duration) -> PhoneApprovals {
        PhoneApprovals { grants: Mutex::new(Vec::new()), lifetime }
    }

    pub fn issue(&self, chat_id: &str, request_id: &str) -> AppResult<ApprovalTokens> {
        let tokens = ApprovalTokens { approve: ApprovalToken::fresh()?, deny: ApprovalToken::fresh()? };
        let expires_at = Instant::now() + self.lifetime;
        let grant = |token: &ApprovalToken, decision| Grant {
            token: token.clone(),
            decision: PhoneDecision { chat_id: chat_id.into(), request_id: request_id.into(), decision },
            expires_at,
        };
        let mut grants = self.locked();
        grants.retain(|grant| grant.expires_at > Instant::now() && !grant.decision.is_for(chat_id, request_id));
        grants.push(grant(&tokens.approve, PermissionDecision::Once));
        grants.push(grant(&tokens.deny, PermissionDecision::Deny));
        Ok(tokens)
    }

    pub fn redeem(&self, presented: &str) -> AppResult<PhoneDecision> {
        if !is_hex_of_length(presented, TOKEN_LENGTH) {
            return Err(AppError::Invalid(MALFORMED_TOKEN.into()));
        }
        let mut grants = self.locked();
        let now = Instant::now();
        grants.retain(|grant| grant.expires_at > now);
        let matched = grants.iter().fold(None, |found, grant| {
            if secrets_match(presented, grant.token.as_str()) { Some(grant.decision.clone()) } else { found }
        });
        let decision = matched.ok_or(AppError::NotFound(UNKNOWN_GRANT))?;
        grants.retain(|grant| !grant.decision.is_for(&decision.chat_id, &decision.request_id));
        Ok(decision)
    }

    pub fn revoke(&self, chat_id: &str, request_id: &str) {
        self.locked().retain(|grant| !grant.decision.is_for(chat_id, request_id));
    }

    pub fn revoke_chat(&self, chat_id: &str) {
        self.locked().retain(|grant| grant.decision.chat_id != chat_id);
    }

    pub fn revoke_all(&self) {
        self.locked().clear();
    }

    fn locked(&self) -> MutexGuard<'_, Vec<Grant>> {
        self.grants.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

impl Hive {
    pub fn answer_permission_from_phone(&self, presented: &str) -> AppResult<()> {
        let decided = self.notifier().redeem_approval(presented)?;
        let answer = PermissionAnswer { request_id: decided.request_id, decision: decided.decision, suggestion: None };
        self.answer_permission(&decided.chat_id, &answer)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const CHAT: &str = "c1";
    const REQUEST: &str = "r1";

    fn decision(decision: PermissionDecision) -> PhoneDecision {
        PhoneDecision { chat_id: CHAT.into(), request_id: REQUEST.into(), decision }
    }

    fn is_unknown(outcome: AppResult<PhoneDecision>) -> bool {
        matches!(outcome, Err(AppError::NotFound(UNKNOWN_GRANT)))
    }

    #[test]
    fn issues_two_distinct_unguessable_tokens_per_request() {
        let tokens = PhoneApprovals::default().issue(CHAT, REQUEST).unwrap();
        assert!(is_hex_of_length(tokens.approve.as_str(), TOKEN_LENGTH));
        assert!(is_hex_of_length(tokens.deny.as_str(), TOKEN_LENGTH));
        assert_ne!(tokens.approve, tokens.deny);
    }

    #[test]
    fn a_token_answers_once_and_spends_its_sibling() {
        let approvals = PhoneApprovals::default();
        let tokens = approvals.issue(CHAT, REQUEST).unwrap();
        assert_eq!(approvals.redeem(tokens.deny.as_str()).unwrap(), decision(PermissionDecision::Deny));
        assert!(is_unknown(approvals.redeem(tokens.deny.as_str())));
        assert!(is_unknown(approvals.redeem(tokens.approve.as_str())));
    }

    #[test]
    fn approve_allows_the_request_once() {
        let approvals = PhoneApprovals::default();
        let tokens = approvals.issue(CHAT, REQUEST).unwrap();
        assert_eq!(approvals.redeem(tokens.approve.as_str()).unwrap(), decision(PermissionDecision::Once));
    }

    #[test]
    fn an_expired_token_is_refused() {
        let approvals = PhoneApprovals::with_lifetime(Duration::ZERO);
        let tokens = approvals.issue(CHAT, REQUEST).unwrap();
        assert!(is_unknown(approvals.redeem(tokens.approve.as_str())));
    }

    #[test]
    fn answering_the_request_another_way_revokes_its_tokens() {
        let approvals = PhoneApprovals::default();
        let first = approvals.issue(CHAT, REQUEST).unwrap();
        let other = approvals.issue(CHAT, "r2").unwrap();
        approvals.revoke(CHAT, REQUEST);
        assert!(is_unknown(approvals.redeem(first.approve.as_str())));
        approvals.revoke_chat(CHAT);
        assert!(is_unknown(approvals.redeem(other.approve.as_str())));
        let later = approvals.issue(CHAT, REQUEST).unwrap();
        approvals.revoke_all();
        assert!(is_unknown(approvals.redeem(later.deny.as_str())));
    }

    #[test]
    fn a_fresh_alert_for_the_same_request_replaces_the_old_tokens() {
        let approvals = PhoneApprovals::default();
        let stale = approvals.issue(CHAT, REQUEST).unwrap();
        let fresh = approvals.issue(CHAT, REQUEST).unwrap();
        assert!(is_unknown(approvals.redeem(stale.approve.as_str())));
        assert!(approvals.redeem(fresh.approve.as_str()).is_ok());
    }

    #[test]
    fn refuses_malformed_and_unknown_tokens() {
        let approvals = PhoneApprovals::default();
        let tokens = approvals.issue(CHAT, REQUEST).unwrap();
        for malformed in ["", "short", &"z".repeat(TOKEN_LENGTH), &format!("{} ", tokens.approve.as_str())] {
            assert!(matches!(approvals.redeem(malformed), Err(AppError::Invalid(_))), "{malformed:?}");
        }
        assert!(is_unknown(approvals.redeem(&"f".repeat(TOKEN_LENGTH))));
        assert!(approvals.redeem(tokens.approve.as_str()).is_ok());
    }

    #[test]
    fn debug_output_never_shows_the_token() {
        let tokens = PhoneApprovals::default().issue(CHAT, REQUEST).unwrap();
        let shown = format!("{tokens:?}");
        assert!(!shown.contains(tokens.approve.as_str()) && !shown.contains(tokens.deny.as_str()));
    }
}
