use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

const HELD_ALERT_LIFETIME: Duration = Duration::from_secs(24 * 60 * 60);

pub(crate) struct PendingAlert<T> {
    pub(crate) chat_id: String,
    pub(crate) change: u64,
    pub(crate) delivery: T,
}

struct HeldAlert<T> {
    pending: PendingAlert<T>,
    expires_at: Instant,
}

struct Ledger<T> {
    changes: u64,
    latest_changes: HashMap<String, u64>,
    held: HashMap<String, HeldAlert<T>>,
}

impl<T> Ledger<T> {
    fn latest_change(&self, chat_id: &str) -> u64 {
        self.latest_changes.get(chat_id).copied().unwrap_or_default()
    }
}

pub(crate) struct HeldAlerts<T>(Arc<Mutex<Ledger<T>>>);

impl<T> Default for HeldAlerts<T> {
    fn default() -> Self {
        HeldAlerts(Arc::new(Mutex::new(Ledger { changes: 0, latest_changes: HashMap::new(), held: HashMap::new() })))
    }
}

impl<T> Clone for HeldAlerts<T> {
    fn clone(&self) -> Self {
        HeldAlerts(Arc::clone(&self.0))
    }
}

impl<T> HeldAlerts<T> {
    fn locked(&self) -> MutexGuard<'_, Ledger<T>> {
        self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub(crate) fn supersede(&self, chat_id: &str) {
        let mut ledger = self.locked();
        ledger.changes += 1;
        let change = ledger.changes;
        ledger.latest_changes.insert(chat_id.to_string(), change);
        ledger.held.remove(chat_id);
    }

    pub(crate) fn latest_change(&self, chat_id: &str) -> u64 {
        self.locked().latest_change(chat_id)
    }

    pub(crate) fn cancel(&self, chat_id: &str) {
        self.locked().held.remove(chat_id);
    }

    pub(crate) fn hold(&self, pending: PendingAlert<T>, now: Instant) {
        let mut ledger = self.locked();
        if ledger.latest_change(&pending.chat_id) != pending.change {
            return;
        }
        let expires_at = now + HELD_ALERT_LIFETIME;
        ledger.held.insert(pending.chat_id.clone(), HeldAlert { pending, expires_at });
    }

    pub(crate) fn forget_expired(&self, now: Instant) {
        self.locked().held.retain(|_, held| held.expires_at > now);
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.locked().held.is_empty()
    }

    pub(crate) fn release(&self, now: Instant) -> Vec<PendingAlert<T>> {
        let held = std::mem::take(&mut self.locked().held);
        let mut released: Vec<PendingAlert<T>> =
            held.into_values().filter(|held| held.expires_at > now).map(|held| held.pending).collect();
        released.sort_by_key(|pending| pending.change);
        released
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pending(held: &HeldAlerts<&'static str>, chat_id: &str, delivery: &'static str) -> PendingAlert<&'static str> {
        PendingAlert { chat_id: chat_id.into(), change: held.latest_change(chat_id), delivery }
    }

    fn released(held: &HeldAlerts<&'static str>, now: Instant) -> Vec<&'static str> {
        held.release(now).into_iter().map(|pending| pending.delivery).collect()
    }

    #[test]
    fn keeps_the_newest_alert_per_chat_and_releases_them_in_the_order_they_happened() {
        let held = HeldAlerts::default();
        let now = Instant::now();
        held.supersede("c1");
        held.hold(pending(&held, "c1", "c1 approval"), now);
        held.supersede("c2");
        held.hold(pending(&held, "c2", "c2 finished"), now);
        held.supersede("c1");
        held.hold(pending(&held, "c1", "c1 question"), now);
        assert_eq!(released(&held, now), ["c2 finished", "c1 question"]);
        assert!(held.is_empty());
    }

    #[test]
    fn a_newer_state_drops_the_held_alert_and_any_alert_still_on_its_way() {
        let held = HeldAlerts::default();
        let now = Instant::now();
        held.supersede("c1");
        held.hold(pending(&held, "c1", "approval"), now);
        let in_flight = pending(&held, "c1", "finished");
        held.supersede("c1");
        held.hold(in_flight, now);
        assert!(held.is_empty());
    }

    #[test]
    fn cancelling_drops_only_that_chats_alert() {
        let held = HeldAlerts::default();
        let now = Instant::now();
        held.hold(pending(&held, "c1", "c1"), now);
        held.hold(pending(&held, "c2", "c2"), now);
        held.cancel("c1");
        assert_eq!(released(&held, now), ["c2"]);
    }

    #[test]
    fn every_held_alert_waits_a_day_before_it_expires() {
        let held = HeldAlerts::default();
        let now = Instant::now();
        let almost_a_day = now + HELD_ALERT_LIFETIME - Duration::from_secs(1);
        held.hold(pending(&held, "waiting", "approval"), now);
        held.hold(pending(&held, "settled", "finished"), now);
        held.forget_expired(almost_a_day);
        assert_eq!(released(&held, almost_a_day).len(), 2);
        held.hold(pending(&held, "waiting", "approval"), now);
        held.forget_expired(now + HELD_ALERT_LIFETIME);
        assert!(held.is_empty());
        held.hold(pending(&held, "settled", "finished"), now);
        assert!(released(&held, now + HELD_ALERT_LIFETIME).is_empty());
        assert!(held.is_empty());
    }
}
