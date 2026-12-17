use std::fmt;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use chacha20poly1305::aead::{Aead, KeyInit};
use chacha20poly1305::{Key, XChaCha20Poly1305, XNonce};
use rusqlite::{Connection, Row, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::db::now_millis;
use crate::error::{AppError, AppResult};
use crate::hive::Hive;

const TOKEN_PREFIX: &str = "ExponentPushToken[";
const TOKEN_SUFFIX: char = ']';
const MAX_TOKEN_LENGTH: usize = 256;
const MAX_HIVE_ID_LENGTH: usize = 64;
const KEY_BYTES: usize = 32;
const NONCE_BYTES: usize = 24;
const SEALED_VERSION: u8 = 1;
const EXPO_PUSH_URL: &str = "https://exp.host/--/api/v2/push/send";
const PUSH_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_MESSAGES_PER_REQUEST: usize = 100;
const HIGH_PRIORITY: &str = "high";
const ERROR_STATUS: &str = "error";
const DEVICE_NOT_REGISTERED: &str = "DeviceNotRegistered";
const INVALID_TOKEN: &str = "the push token must look like ExponentPushToken[...]";
const INVALID_KEY: &str = "the push key must be 32 bytes of base64";
const INVALID_HIVE_ID: &str = "the hive id must be 1 to 64 letters, digits, - or _";
const SEAL_FAILED: &str = "could not seal the phone alert";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PushRegistration {
    pub token: String,
    pub key: String,
    pub hive_id: String,
}

#[derive(Clone, PartialEq, Eq)]
pub struct PushDevice {
    token: String,
    key: [u8; KEY_BYTES],
    hive_id: String,
}

impl fmt::Debug for PushDevice {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("PushDevice")
            .field("token", &self.token)
            .field("hive_id", &self.hive_id)
            .finish_non_exhaustive()
    }
}

fn is_name_char(character: char) -> bool {
    character.is_ascii_alphanumeric() || matches!(character, '-' | '_')
}

fn is_expo_push_token(token: &str) -> bool {
    let inner = token.strip_prefix(TOKEN_PREFIX).and_then(|rest| rest.strip_suffix(TOKEN_SUFFIX));
    token.len() <= MAX_TOKEN_LENGTH && inner.is_some_and(|inner| !inner.is_empty() && inner.chars().all(is_name_char))
}

fn is_hive_id(hive_id: &str) -> bool {
    (1..=MAX_HIVE_ID_LENGTH).contains(&hive_id.len()) && hive_id.chars().all(is_name_char)
}

fn decoded_key(key: &str) -> AppResult<[u8; KEY_BYTES]> {
    let bytes = STANDARD.decode(key).map_err(|_| AppError::Invalid(INVALID_KEY.into()))?;
    bytes.try_into().map_err(|_| AppError::Invalid(INVALID_KEY.into()))
}

impl TryFrom<&PushRegistration> for PushDevice {
    type Error = AppError;

    fn try_from(registration: &PushRegistration) -> AppResult<PushDevice> {
        if !is_expo_push_token(&registration.token) {
            return Err(AppError::Invalid(INVALID_TOKEN.into()));
        }
        if !is_hive_id(&registration.hive_id) {
            return Err(AppError::Invalid(INVALID_HIVE_ID.into()));
        }
        Ok(PushDevice {
            token: registration.token.clone(),
            key: decoded_key(&registration.key)?,
            hive_id: registration.hive_id.clone(),
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SealedPayload {
    v: u8,
    n: String,
    c: String,
}

fn sealed_with(key: &[u8; KEY_BYTES], nonce: &[u8; NONCE_BYTES], plaintext: &[u8]) -> AppResult<SealedPayload> {
    let cipher = XChaCha20Poly1305::new(Key::from_slice(key));
    let ciphertext =
        cipher.encrypt(XNonce::from_slice(nonce), plaintext).map_err(|_| AppError::Agent(SEAL_FAILED.into()))?;
    Ok(SealedPayload { v: SEALED_VERSION, n: STANDARD.encode(nonce), c: STANDARD.encode(ciphertext) })
}

fn fresh_nonce() -> AppResult<[u8; NONCE_BYTES]> {
    let mut nonce = [0u8; NONCE_BYTES];
    getrandom::fill(&mut nonce).map_err(|error| AppError::Agent(format!("{SEAL_FAILED}: {error}")))?;
    Ok(nonce)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AddressedAlert<'a, T: Serialize> {
    hive_id: &'a str,
    #[serde(flatten)]
    alert: &'a T,
}

#[derive(Debug, Serialize)]
struct PushMessage<'a> {
    to: &'a str,
    data: SealedPayload,
    priority: &'static str,
}

impl PushDevice {
    fn message_for<T: Serialize>(&self, alert: &T) -> AppResult<PushMessage<'_>> {
        let addressed = AddressedAlert { hive_id: &self.hive_id, alert };
        let plaintext = serde_json::to_vec(&addressed).map_err(|error| AppError::Agent(error.to_string()))?;
        let data = sealed_with(&self.key, &fresh_nonce()?, &plaintext)?;
        Ok(PushMessage { to: &self.token, data, priority: HIGH_PRIORITY })
    }
}

pub trait PushTransport: Send + Sync {
    fn post(&self, messages: &Value) -> AppResult<Value>;
}

pub struct ExpoPushTransport {
    agent: ureq::Agent,
}

impl Default for ExpoPushTransport {
    fn default() -> Self {
        ExpoPushTransport { agent: ureq::AgentBuilder::new().timeout(PUSH_TIMEOUT).build() }
    }
}

fn push_failure(error: impl fmt::Display) -> AppError {
    AppError::Agent(format!("expo push: {error}"))
}

impl PushTransport for ExpoPushTransport {
    fn post(&self, messages: &Value) -> AppResult<Value> {
        let response = self
            .agent
            .post(EXPO_PUSH_URL)
            .set("Content-Type", "application/json")
            .set("Accept", "application/json")
            .send_string(&messages.to_string())
            .map_err(push_failure)?;
        let text = response.into_string().map_err(push_failure)?;
        serde_json::from_str(&text).map_err(push_failure)
    }
}

fn is_unregistered(ticket: &Value) -> bool {
    ticket["status"] == ERROR_STATUS && ticket["details"]["error"] == DEVICE_NOT_REGISTERED
}

fn unregistered_tokens(batch: &[PushDevice], reply: &Value) -> Vec<String> {
    let tickets = reply["data"].as_array().map(Vec::as_slice).unwrap_or_default();
    batch
        .iter()
        .zip(tickets)
        .filter(|(_, ticket)| is_unregistered(ticket))
        .map(|(device, _)| device.token.clone())
        .collect()
}

pub fn push_alert<T: Serialize>(
    transport: &dyn PushTransport,
    devices: &[PushDevice],
    alert: &T,
) -> AppResult<Vec<String>> {
    let mut unregistered = Vec::new();
    for batch in devices.chunks(MAX_MESSAGES_PER_REQUEST) {
        let messages = batch.iter().map(|device| device.message_for(alert)).collect::<AppResult<Vec<_>>>()?;
        let body = serde_json::to_value(&messages).map_err(push_failure)?;
        unregistered.extend(unregistered_tokens(batch, &transport.post(&body)?));
    }
    Ok(unregistered)
}

pub fn save_push_device(connection: &Connection, device: &PushDevice) -> AppResult<()> {
    connection.execute(
        "INSERT INTO push_devices (token, key, hive_id, updated_at) VALUES (?1, ?2, ?3, ?4) \
         ON CONFLICT(token) DO UPDATE SET key = excluded.key, hive_id = excluded.hive_id, \
         updated_at = excluded.updated_at",
        params![device.token, device.key.as_slice(), device.hive_id, now_millis()],
    )?;
    Ok(())
}

fn device_of(row: &Row<'_>) -> rusqlite::Result<Option<PushDevice>> {
    let key: Vec<u8> = row.get(1)?;
    let Ok(key) = key.try_into() else { return Ok(None) };
    Ok(Some(PushDevice { token: row.get(0)?, key, hive_id: row.get(2)? }))
}

pub fn push_devices(connection: &Connection) -> AppResult<Vec<PushDevice>> {
    let mut statement = connection.prepare("SELECT token, key, hive_id FROM push_devices ORDER BY updated_at")?;
    let devices = statement.query_map([], device_of)?.collect::<Result<Vec<_>, _>>()?;
    Ok(devices.into_iter().flatten().collect())
}

pub fn forget_push_devices(connection: &Connection, tokens: &[String]) -> AppResult<()> {
    for token in tokens {
        connection.execute("DELETE FROM push_devices WHERE token = ?1", [token])?;
    }
    Ok(())
}

impl Hive {
    pub fn register_push(&self, registration: &PushRegistration) -> AppResult<()> {
        save_push_device(&self.db().connection(), &PushDevice::try_from(registration)?)
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use std::sync::{Mutex, mpsc};

    use serde_json::json;

    use super::*;
    use crate::db::Db;

    pub(crate) const TOKEN: &str = "ExponentPushToken[abcDEF123-_xyz]";
    pub(crate) const KEY: [u8; KEY_BYTES] = [7; KEY_BYTES];
    const SEALED_VECTOR: &str = include_str!("fixtures/sealed_alert_vector.json");

    pub(crate) fn registration(token: &str, key: &[u8], hive_id: &str) -> PushRegistration {
        PushRegistration { token: token.into(), key: STANDARD.encode(key), hive_id: hive_id.into() }
    }

    pub(crate) fn opened(key: &[u8; KEY_BYTES], sealed: &Value) -> Value {
        let nonce = STANDARD.decode(sealed["n"].as_str().unwrap()).unwrap();
        let ciphertext = STANDARD.decode(sealed["c"].as_str().unwrap()).unwrap();
        let cipher = XChaCha20Poly1305::new(Key::from_slice(key));
        let plaintext = cipher.decrypt(XNonce::from_slice(&nonce), ciphertext.as_slice()).unwrap();
        serde_json::from_slice(&plaintext).unwrap()
    }

    pub(crate) struct FakeExpo {
        pub(crate) bodies: Mutex<mpsc::Sender<Value>>,
        pub(crate) unregistered: Vec<String>,
    }

    impl PushTransport for FakeExpo {
        fn post(&self, messages: &Value) -> AppResult<Value> {
            let _ = self.bodies.lock().unwrap().send(messages.clone());
            let tickets: Vec<Value> = messages
                .as_array()
                .unwrap()
                .iter()
                .map(|message| match self.unregistered.iter().any(|token| message["to"] == token.as_str()) {
                    true => json!({"status": "error", "details": {"error": DEVICE_NOT_REGISTERED}}),
                    false => json!({"status": "ok", "id": "ticket"}),
                })
                .collect();
            Ok(json!({"data": tickets}))
        }
    }

    pub(crate) fn fake_expo(unregistered: &[&str]) -> (FakeExpo, mpsc::Receiver<Value>) {
        let (sent, received) = mpsc::channel();
        let unregistered = unregistered.iter().map(|token| token.to_string()).collect();
        (FakeExpo { bodies: Mutex::new(sent), unregistered }, received)
    }

    fn bytes_of(vector: &Value, field: &str) -> Vec<u8> {
        STANDARD.decode(vector[field].as_str().unwrap()).unwrap()
    }

    #[test]
    fn accepts_only_expo_tokens_exact_keys_and_plain_hive_ids() {
        assert!(PushDevice::try_from(&registration(TOKEN, &KEY, "mj3k-x9a2b")).is_ok());
        let refused = [
            registration("ExpoPushToken[abc]", &KEY, "h1"),
            registration("ExponentPushToken[]", &KEY, "h1"),
            registration("ExponentPushToken[a b]", &KEY, "h1"),
            registration("ExponentPushToken[abc", &KEY, "h1"),
            registration(&format!("ExponentPushToken[{}]", "a".repeat(MAX_TOKEN_LENGTH)), &KEY, "h1"),
            registration(TOKEN, &[7; 31], "h1"),
            registration(TOKEN, &[7; 33], "h1"),
            registration(TOKEN, &KEY, ""),
            registration(TOKEN, &KEY, "h1/../x"),
            registration(TOKEN, &KEY, &"h".repeat(MAX_HIVE_ID_LENGTH + 1)),
        ];
        for refused in refused {
            assert!(matches!(PushDevice::try_from(&refused), Err(AppError::Invalid(_))), "{refused:?}");
        }
        let not_base64 = PushRegistration { token: TOKEN.into(), key: "not base64!".into(), hive_id: "h1".into() };
        assert!(PushDevice::try_from(&not_base64).is_err());
    }

    #[test]
    fn keeps_one_device_per_token_with_its_newest_key_and_hive_id() {
        let db = Db::open_in_memory().unwrap();
        let connection = db.connection();
        let first = PushDevice::try_from(&registration(TOKEN, &KEY, "h1")).unwrap();
        let renewed = PushDevice::try_from(&registration(TOKEN, &[9; KEY_BYTES], "h2")).unwrap();
        let other = PushDevice::try_from(&registration("ExponentPushToken[other]", &KEY, "h1")).unwrap();
        for device in [&first, &renewed, &other] {
            save_push_device(&connection, device).unwrap();
        }
        let mut stored = push_devices(&connection).unwrap();
        stored.sort_by(|left, right| left.token.cmp(&right.token));
        assert_eq!(stored, vec![renewed, other.clone()]);
        forget_push_devices(&connection, &[TOKEN.to_string()]).unwrap();
        assert_eq!(push_devices(&connection).unwrap(), vec![other]);
    }

    #[test]
    fn seals_the_shared_test_vector_byte_for_byte() {
        let vector: Value = serde_json::from_str(SEALED_VECTOR).unwrap();
        let key: [u8; KEY_BYTES] = bytes_of(&vector, "key").try_into().unwrap();
        let nonce: [u8; NONCE_BYTES] = bytes_of(&vector, "nonce").try_into().unwrap();
        let plaintext = vector["plaintext"].as_str().unwrap();
        let sealed = sealed_with(&key, &nonce, plaintext.as_bytes()).unwrap();
        assert_eq!(serde_json::to_value(&sealed).unwrap(), vector["sealed"]);
        assert_eq!(opened(&key, &vector["sealed"]), serde_json::from_str::<Value>(plaintext).unwrap());
    }

    #[test]
    fn posts_data_only_high_priority_messages_with_a_fresh_nonce_per_device() {
        let devices = [
            PushDevice::try_from(&registration(TOKEN, &KEY, "h1")).unwrap(),
            PushDevice::try_from(&registration("ExponentPushToken[second]", &[3; KEY_BYTES], "h9")).unwrap(),
        ];
        let (expo, bodies) = fake_expo(&[]);
        let alert = json!({"chatId": "c1", "kind": "finished"});
        assert_eq!(push_alert(&expo, &devices, &alert).unwrap(), Vec::<String>::new());
        let body = bodies.recv().unwrap();
        let messages = body.as_array().unwrap();
        assert_eq!(messages.len(), 2);
        for (message, device) in messages.iter().zip(&devices) {
            let mut fields: Vec<&str> = message.as_object().unwrap().keys().map(String::as_str).collect();
            fields.sort_unstable();
            assert_eq!(fields, ["data", "priority", "to"]);
            assert_eq!(
                (message["to"].as_str(), message["priority"].as_str()),
                (Some(device.token.as_str()), Some("high"))
            );
            assert_eq!(message["data"]["v"], 1);
            assert_eq!(STANDARD.decode(message["data"]["n"].as_str().unwrap()).unwrap().len(), NONCE_BYTES);
            let alert = opened(&device.key, &message["data"]);
            assert_eq!(alert, json!({"hiveId": device.hive_id, "chatId": "c1", "kind": "finished"}));
        }
        assert_ne!(messages[0]["data"]["n"], messages[1]["data"]["n"]);
    }

    #[test]
    fn reports_only_the_tokens_expo_says_are_no_longer_registered() {
        let devices = [
            PushDevice::try_from(&registration(TOKEN, &KEY, "h1")).unwrap(),
            PushDevice::try_from(&registration("ExponentPushToken[gone]", &KEY, "h1")).unwrap(),
        ];
        let (expo, _bodies) = fake_expo(&["ExponentPushToken[gone]"]);
        assert_eq!(push_alert(&expo, &devices, &json!({})).unwrap(), vec!["ExponentPushToken[gone]".to_string()]);
        let rate_limited = json!({"data": [{"status": "error", "details": {"error": "MessageRateExceeded"}}]});
        assert!(unregistered_tokens(&devices, &rate_limited).is_empty());
        assert!(unregistered_tokens(&devices, &json!({"errors": []})).is_empty());
    }
}
