use std::fs::{self, OpenOptions, Permissions};
use std::io::{self, Write};
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};

pub(crate) use hive_core::secrets::secrets_match as tokens_match;
use hive_core::secrets::{is_hex_of_length, random_hex};

pub const TOKEN_FILE: &str = "remote-token";
const STAGED_TOKEN_FILE: &str = "remote-token.tmp";
const TOKEN_BYTES: usize = 32;
const TOKEN_LENGTH: usize = TOKEN_BYTES * 2;
const OWNER_ONLY: u32 = 0o600;

pub fn token_path(data_dir: &Path) -> PathBuf {
    data_dir.join(TOKEN_FILE)
}

pub fn remote_token(data_dir: &Path) -> io::Result<String> {
    let path = token_path(data_dir);
    let stored = match fs::read_to_string(&path) {
        Ok(stored) => stored,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return rotate_remote_token(data_dir),
        Err(error) => return Err(error),
    };
    let token = stored.trim();
    if !is_well_formed(token) {
        return rotate_remote_token(data_dir);
    }
    fs::set_permissions(&path, Permissions::from_mode(OWNER_ONLY))?;
    Ok(token.to_string())
}

pub fn rotate_remote_token(data_dir: &Path) -> io::Result<String> {
    let token = random_hex(TOKEN_BYTES)?;
    fs::create_dir_all(data_dir)?;
    let staged = data_dir.join(STAGED_TOKEN_FILE);
    let _ = fs::remove_file(&staged);
    let mut file = OpenOptions::new().write(true).create_new(true).mode(OWNER_ONLY).open(&staged)?;
    file.write_all(token.as_bytes())?;
    file.sync_all()?;
    fs::rename(&staged, token_path(data_dir))?;
    Ok(token)
}

pub(crate) fn stored_token(data_dir: &Path) -> Option<String> {
    let stored = fs::read_to_string(token_path(data_dir)).ok()?;
    let token = stored.trim();
    is_well_formed(token).then(|| token.to_string())
}

pub(crate) fn is_well_formed(token: &str) -> bool {
    is_hex_of_length(token, TOKEN_LENGTH)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch_dir(label: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("hive-server-token-{label}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        folder
    }

    #[test]
    fn creates_an_owner_only_token_once_and_replaces_it_on_rotation() {
        let folder = scratch_dir("rotate");
        let first = remote_token(&folder).unwrap();
        assert!(is_well_formed(&first));
        assert_eq!(remote_token(&folder).unwrap(), first);
        let mode = fs::metadata(token_path(&folder)).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, OWNER_ONLY);
        let rotated = rotate_remote_token(&folder).unwrap();
        assert_ne!(rotated, first);
        assert_eq!(remote_token(&folder).unwrap(), rotated);
    }

    #[test]
    fn replaces_a_damaged_token_file() {
        let folder = scratch_dir("damaged");
        fs::create_dir_all(&folder).unwrap();
        fs::write(token_path(&folder), "short").unwrap();
        assert!(is_well_formed(&remote_token(&folder).unwrap()));
    }
}
