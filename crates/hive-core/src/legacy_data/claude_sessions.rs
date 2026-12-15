use std::path::{Path, PathBuf};

use super::moves::{Mover, entry_names};
use crate::transcripts;

const CLAUDE_PATH_SEPARATOR: char = '-';
const CLAUDE_FOLDER_MAX_LENGTH: usize = 200;

pub(super) struct SessionRoots {
    pub(super) old: PathBuf,
    pub(super) new: PathBuf,
}

pub(super) fn real_path(path: &Path) -> PathBuf {
    if let Ok(real) = path.canonicalize() {
        return real;
    }
    match (path.parent(), path.file_name()) {
        (Some(parent), Some(name)) => real_path(parent).join(name),
        _ => path.to_path_buf(),
    }
}

pub(super) fn move_claude_sessions(home: &Path, roots: &SessionRoots, mover: &Mover) {
    let old_prefix = claude_project_folder(&roots.old);
    let new_prefix = claude_project_folder(&roots.new);
    for projects_dir in transcripts::projects_dirs(home) {
        let names = match entry_names(&projects_dir) {
            Ok(names) => names,
            Err(error) => {
                eprintln!("could not list the Claude sessions in {}: {error}", projects_dir.display());
                continue;
            }
        };
        for name in names {
            let name = name.to_string_lossy();
            let Some(renamed) = renamed_claude_folder(&name, &old_prefix, &new_prefix) else { continue };
            let source = projects_dir.join(name.as_ref());
            if let Err(error) = mover.move_entry(&source, &projects_dir.join(renamed)) {
                eprintln!("could not move the Claude sessions in {}: {error}", source.display());
            }
        }
    }
}

pub(super) fn claude_project_folder(path: &Path) -> String {
    let encoded = path.to_string_lossy().encode_utf16().collect::<Vec<u16>>();
    encoded
        .into_iter()
        .map(|unit| char::from_u32(u32::from(unit)).filter(char::is_ascii_alphanumeric))
        .map(|kept| kept.unwrap_or(CLAUDE_PATH_SEPARATOR))
        .collect()
}

fn renamed_claude_folder(name: &str, old_prefix: &str, new_prefix: &str) -> Option<String> {
    let rest = name.strip_prefix(old_prefix).filter(|rest| rest.starts_with(CLAUDE_PATH_SEPARATOR))?;
    let renamed = format!("{new_prefix}{rest}");
    let fits = name.len() <= CLAUDE_FOLDER_MAX_LENGTH && renamed.len() <= CLAUDE_FOLDER_MAX_LENGTH;
    fits.then_some(renamed)
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::os::unix::fs::symlink;

    use super::*;

    #[test]
    fn encodes_folders_the_way_claude_names_its_project_dirs() {
        let path = Path::new("/Users/me/Library/Application Support/ai.onyxhive.app/worktrees/x/.claude/é");
        assert_eq!(
            claude_project_folder(path),
            "-Users-me-Library-Application-Support-ai-onyxhive-app-worktrees-x--claude--"
        );
        assert_eq!(renamed_claude_folder("-a-worktrees-x", "-a-worktrees", "-b-worktrees").unwrap(), "-b-worktrees-x");
        assert!(renamed_claude_folder("-a-worktreesx", "-a-worktrees", "-b-worktrees").is_none());
        assert!(renamed_claude_folder(&format!("-a-worktrees-{}", "x".repeat(200)), "-a-worktrees", "-b").is_none());
    }

    #[test]
    fn resolves_links_even_below_folders_that_do_not_exist_yet() {
        let root = std::env::temp_dir().join(format!("exarch-real-path-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(root.join("real")).unwrap();
        symlink(root.join("real"), root.join("link")).unwrap();
        let real_root = root.canonicalize().unwrap();
        assert_eq!(real_path(&root.join("link/worktrees/x")), real_root.join("real/worktrees/x"));
        fs::remove_dir_all(root).unwrap();
    }
}
