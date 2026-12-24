use std::fmt;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};

use hive_core::secrets::{is_hex_of_length, random_hex};
use serde::{Deserialize, Serialize};

use super::address::socket_url_of;

const MACHINES_FILE: &str = "machines.json";
const STAGED_MACHINES_FILE: &str = "machines.json.tmp";
const OWNER_ONLY: u32 = 0o600;
const ID_BYTES: usize = 8;
const TOKEN_LENGTH: usize = 64;
const MAX_NAME_LENGTH: usize = 64;
const MISSING_NAME: &str = "Give the machine a name";
const LONG_NAME: &str = "Keep the machine name under 64 characters";
const MALFORMED_TOKEN: &str = "The token should be the 64-character code shown on that machine";

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedMachine {
    pub id: String,
    pub name: String,
    pub address: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub token: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MachineDraft {
    pub name: String,
    pub address: String,
    #[serde(default)]
    pub token: Option<String>,
}

const HIDDEN_TOKEN: &str = "<hidden>";

fn hidden(token: Option<&str>) -> Option<&'static str> {
    token.map(|_| HIDDEN_TOKEN)
}

impl fmt::Debug for SavedMachine {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("SavedMachine")
            .field("id", &self.id)
            .field("name", &self.name)
            .field("address", &self.address)
            .field("token", &hidden(self.token.as_deref()))
            .finish()
    }
}

impl fmt::Debug for MachineDraft {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("MachineDraft")
            .field("name", &self.name)
            .field("address", &self.address)
            .field("token", &hidden(self.token.as_deref()))
            .finish()
    }
}

impl SavedMachine {
    pub fn socket_url(&self) -> Result<String, String> {
        socket_url_of(&self.address)
    }

    fn is_valid(&self) -> bool {
        validated_parts(&self.name, &self.address, self.token.as_deref()).is_ok()
    }
}

fn validated_token(token: Option<&str>) -> Result<Option<String>, String> {
    let Some(token) = token.map(str::trim).filter(|token| !token.is_empty()) else { return Ok(None) };
    if !is_hex_of_length(token, TOKEN_LENGTH) {
        return Err(MALFORMED_TOKEN.to_string());
    }
    Ok(Some(token.to_string()))
}

fn validated_parts(name: &str, address: &str, token: Option<&str>) -> Result<(String, String, Option<String>), String> {
    let name = name.trim();
    if name.is_empty() {
        return Err(MISSING_NAME.to_string());
    }
    if name.chars().count() > MAX_NAME_LENGTH {
        return Err(LONG_NAME.to_string());
    }
    socket_url_of(address)?;
    Ok((name.to_string(), address.trim().to_string(), validated_token(token)?))
}

pub fn saved_machine_of(draft: MachineDraft) -> Result<SavedMachine, String> {
    let (name, address, token) = validated_parts(&draft.name, &draft.address, draft.token.as_deref())?;
    let id = random_hex(ID_BYTES).map_err(|error| error.to_string())?;
    Ok(SavedMachine { id, name, address, token })
}

fn machines_path(data_dir: &Path) -> PathBuf {
    data_dir.join(MACHINES_FILE)
}

pub fn load_machines(data_dir: &Path) -> Vec<SavedMachine> {
    let Ok(stored) = fs::read_to_string(machines_path(data_dir)) else { return Vec::new() };
    let machines: Vec<SavedMachine> = serde_json::from_str(&stored).unwrap_or_default();
    machines.into_iter().filter(SavedMachine::is_valid).collect()
}

pub fn store_machines(data_dir: &Path, machines: &[SavedMachine]) -> io::Result<()> {
    let json = serde_json::to_vec_pretty(machines)?;
    fs::create_dir_all(data_dir)?;
    let staged = data_dir.join(STAGED_MACHINES_FILE);
    let _ = fs::remove_file(&staged);
    let mut file = OpenOptions::new().write(true).create_new(true).mode(OWNER_ONLY).open(&staged)?;
    file.write_all(&json)?;
    file.sync_all()?;
    fs::rename(&staged, machines_path(data_dir))
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::PermissionsExt;

    use super::*;

    const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    fn scratch_dir(label: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("exarch-machines-{label}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        folder
    }

    fn draft(name: &str, address: &str, token: Option<&str>) -> MachineDraft {
        MachineDraft { name: name.into(), address: address.into(), token: token.map(str::to_string) }
    }

    #[test]
    fn a_draft_becomes_a_trimmed_machine_with_a_fresh_id() {
        let saved = saved_machine_of(draft(" onyx ", " onyx ", Some(""))).unwrap();
        assert_eq!((saved.name.as_str(), saved.address.as_str(), saved.token), ("onyx", "onyx", None));
        assert_eq!(saved.id.len(), ID_BYTES * 2);
    }

    #[test]
    fn rejects_nameless_unreachable_or_badly_tokened_drafts() {
        assert!(saved_machine_of(draft(" ", "onyx", None)).is_err());
        assert!(saved_machine_of(draft("onyx", "on yx", None)).is_err());
        assert!(saved_machine_of(draft("onyx", "onyx", Some("short"))).is_err());
        assert!(saved_machine_of(draft(&"n".repeat(65), "onyx", None)).is_err());
        assert!(saved_machine_of(draft("onyx", "onyx", Some(TOKEN))).is_ok());
    }

    #[test]
    fn debug_output_never_shows_the_token() {
        let saved = saved_machine_of(draft("onyx", "onyx", Some(TOKEN))).unwrap();
        let shown = format!("{saved:?} {:?}", draft("onyx", "onyx", Some(TOKEN)));
        assert!(!shown.contains(TOKEN));
        assert!(shown.contains(HIDDEN_TOKEN));
    }

    #[test]
    fn stores_machines_for_the_owner_only_and_reads_them_back() {
        let folder = scratch_dir("round-trip");
        let saved = vec![saved_machine_of(draft("onyx", "onyx", Some(TOKEN))).unwrap()];
        store_machines(&folder, &saved).unwrap();
        assert_eq!(load_machines(&folder), saved);
        let mode = fs::metadata(machines_path(&folder)).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, OWNER_ONLY);
        let _ = fs::remove_dir_all(folder);
    }

    #[test]
    fn a_missing_or_damaged_file_reads_as_no_machines_and_bad_entries_are_dropped() {
        let folder = scratch_dir("damaged");
        assert!(load_machines(&folder).is_empty());
        fs::create_dir_all(&folder).unwrap();
        fs::write(machines_path(&folder), "{oops").unwrap();
        assert!(load_machines(&folder).is_empty());
        let mixed = r#"[{"id":"a","name":"onyx","address":"onyx"},{"id":"b","name":"","address":"x"}]"#;
        fs::write(machines_path(&folder), mixed).unwrap();
        assert_eq!(load_machines(&folder).len(), 1);
        let _ = fs::remove_dir_all(folder);
    }
}
