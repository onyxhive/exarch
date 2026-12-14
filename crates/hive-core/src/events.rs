use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use serde::Serialize;
use serde_json::value::RawValue;

#[derive(Debug, Clone, Serialize)]
pub struct HiveEvent {
    pub name: &'static str,
    pub payload: Box<RawValue>,
}

impl HiveEvent {
    pub fn new(name: &'static str, payload: &impl Serialize) -> serde_json::Result<Self> {
        Ok(HiveEvent { name, payload: serde_json::value::to_raw_value(payload)? })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct SubscriptionId(u64);

type Subscriber = Arc<dyn Fn(&HiveEvent) + Send + Sync>;

#[derive(Default)]
pub struct EventBus {
    next_id: AtomicU64,
    subscribers: Mutex<HashMap<SubscriptionId, Subscriber>>,
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl EventBus {
    pub fn subscribe(&self, subscriber: impl Fn(&HiveEvent) + Send + Sync + 'static) -> SubscriptionId {
        let id = SubscriptionId(self.next_id.fetch_add(1, Ordering::Relaxed));
        locked(&self.subscribers).insert(id, Arc::new(subscriber));
        id
    }

    pub fn unsubscribe(&self, id: SubscriptionId) {
        locked(&self.subscribers).remove(&id);
    }

    pub fn publish(&self, name: &'static str, payload: &impl Serialize) {
        let Ok(event) = HiveEvent::new(name, payload) else { return };
        let subscribers: Vec<Subscriber> = locked(&self.subscribers).values().cloned().collect();
        for subscriber in subscribers {
            subscriber(&event);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct Sample {
        chat_id: &'static str,
        zebra: u8,
        apple: Option<u8>,
    }

    fn recorder(bus: &EventBus) -> (SubscriptionId, Arc<Mutex<Vec<String>>>) {
        let seen = Arc::new(Mutex::new(Vec::new()));
        let sink = seen.clone();
        let id = bus.subscribe(move |event| locked(&sink).push(format!("{}={}", event.name, event.payload.get())));
        (id, seen)
    }

    #[test]
    fn keeps_the_payload_bytes_a_direct_serialization_produces() {
        let sample = Sample { chat_id: "c1", zebra: 2, apple: None };
        let event = HiveEvent::new("chat-updated", &sample).unwrap();
        assert_eq!(event.payload.get(), serde_json::to_string(&sample).unwrap());
        assert_eq!(event.payload.get(), r#"{"chatId":"c1","zebra":2,"apple":null}"#);
        assert_eq!(
            serde_json::to_string(&event).unwrap(),
            r#"{"name":"chat-updated","payload":{"chatId":"c1","zebra":2,"apple":null}}"#
        );
    }

    #[test]
    fn delivers_each_event_to_every_subscriber_until_it_unsubscribes() {
        let bus = EventBus::default();
        let (first, first_seen) = recorder(&bus);
        let (_, second_seen) = recorder(&bus);
        bus.publish("usage-updated", &1);
        bus.unsubscribe(first);
        bus.publish("usage-updated", &2);
        assert_eq!(*locked(&first_seen), vec!["usage-updated=1"]);
        assert_eq!(*locked(&second_seen), vec!["usage-updated=1", "usage-updated=2"]);
    }
}
