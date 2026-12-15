use std::ffi::OsStr;
use std::fs;
use std::io;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};

use crate::git::Git;

const PENDING_REPAIRS_FILE: &str = "worktree-repairs-pending";
const UNSAVED_SUFFIX: &str = ".saving";
const PATH_SEPARATOR: u8 = b'\n';
const AGENT_WORKTREES: &str = ".claude/worktrees";
const GIT_LINK: &str = ".git";

pub(crate) fn are_pending(worktrees_root: &Path) -> bool {
    pending_file(worktrees_root).exists()
}

pub(crate) fn record(worktrees_root: &Path, worktrees: &[PathBuf]) -> io::Result<()> {
    let mut pending = pending(worktrees_root)?;
    for worktree in worktrees {
        if !pending.contains(worktree) {
            pending.push(worktree.clone());
        }
    }
    save(worktrees_root, &pending)
}

pub(crate) fn retry(worktrees_root: &Path) -> io::Result<()> {
    let pending = pending(worktrees_root)?;
    if pending.is_empty() {
        return Ok(());
    }
    let unrepaired: Vec<PathBuf> = pending.into_iter().filter(|worktree| !is_settled(worktree)).collect();
    save(worktrees_root, &unrepaired)
}

pub(crate) fn linked_worktrees(worktrees_root: &Path) -> Vec<PathBuf> {
    let chat_worktrees: Vec<PathBuf> = subfolders(worktrees_root)
        .iter()
        .flat_map(|repository| subfolders(repository))
        .filter(|folder| is_linked_worktree(folder))
        .collect();
    let agent_worktrees = chat_worktrees
        .iter()
        .flat_map(|worktree| subfolders(&worktree.join(AGENT_WORKTREES)))
        .filter(|folder| is_linked_worktree(folder));
    agent_worktrees.chain(chat_worktrees.iter().cloned()).collect()
}

fn is_settled(worktree: &Path) -> bool {
    if !worktree.is_dir() {
        eprintln!("dropped the git worktree repair of {}: the folder is gone", worktree.display());
        return true;
    }
    match Git::at(worktree).write(&["worktree", "repair"]) {
        Ok(_) => {
            eprintln!("repaired the git worktree link of {}", worktree.display());
            true
        }
        Err(error) => {
            eprintln!("could not repair the git worktree {}, retrying next start: {error}", worktree.display());
            false
        }
    }
}

fn pending_file(worktrees_root: &Path) -> PathBuf {
    worktrees_root.with_file_name(PENDING_REPAIRS_FILE)
}

fn pending(worktrees_root: &Path) -> io::Result<Vec<PathBuf>> {
    let bytes = match fs::read(pending_file(worktrees_root)) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    let lines = bytes.split(|byte| *byte == PATH_SEPARATOR).filter(|line| !line.is_empty());
    Ok(lines.map(|line| PathBuf::from(OsStr::from_bytes(line))).collect())
}

fn save(worktrees_root: &Path, pending: &[PathBuf]) -> io::Result<()> {
    let file = pending_file(worktrees_root);
    if pending.is_empty() {
        return match fs::remove_file(&file) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        };
    }
    let mut bytes = Vec::new();
    for worktree in pending {
        bytes.extend_from_slice(worktree.as_os_str().as_bytes());
        bytes.push(PATH_SEPARATOR);
    }
    let unsaved = file.with_file_name(format!("{PENDING_REPAIRS_FILE}{UNSAVED_SUFFIX}"));
    fs::write(&unsaved, bytes)?;
    fs::rename(unsaved, file)
}

fn subfolders(folder: &Path) -> Vec<PathBuf> {
    let entries = fs::read_dir(folder).into_iter().flatten().flatten();
    entries.map(|entry| entry.path()).filter(|path| path.is_dir()).collect()
}

fn is_linked_worktree(folder: &Path) -> bool {
    folder.join(GIT_LINK).is_file()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::testing::{scratch_repo, write};
    use crate::worktrees;

    struct MovedWorktree {
        repo: PathBuf,
        git: Git,
        scratch: PathBuf,
        worktrees_root: PathBuf,
        worktree: PathBuf,
    }

    impl MovedWorktree {
        fn new(name: &str) -> Option<MovedWorktree> {
            let (repo, git) = scratch_repo(name)?;
            write(&repo, "a.txt", "one\n");
            git.output(&["add", "a.txt"]).unwrap();
            git.output(&["commit", "-q", "-m", "start"]).unwrap();
            let scratch = std::env::temp_dir().join(format!("exarch-repairs-{name}-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&scratch).unwrap();
            let scratch = scratch.canonicalize().unwrap();
            let old_worktree = scratch.join("old/worktrees/repo/fix");
            fs::create_dir_all(old_worktree.parent().unwrap()).unwrap();
            git.output(&["worktree", "add", "-q", "-b", "fix", &old_worktree.to_string_lossy()]).unwrap();
            let worktrees_root = scratch.join("data/worktrees");
            let worktree = worktrees_root.join("repo/fix");
            fs::create_dir_all(worktree.parent().unwrap()).unwrap();
            fs::rename(&old_worktree, &worktree).unwrap();
            Some(MovedWorktree { repo, git, scratch, worktrees_root, worktree })
        }

        fn tracking_dir(&self) -> PathBuf {
            self.repo.join(".git/worktrees/fix")
        }

        fn listing(&self) -> String {
            self.git.output(&["worktree", "list", "--porcelain"]).unwrap()
        }
    }

    impl Drop for MovedWorktree {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.repo);
            let _ = fs::remove_dir_all(&self.scratch);
        }
    }

    #[test]
    fn retries_a_failed_repair_on_the_next_start_until_it_succeeds() {
        let Some(moved) = MovedWorktree::new("repair-retry") else { return };
        record(&moved.worktrees_root, std::slice::from_ref(&moved.worktree)).unwrap();
        let hidden = moved.repo.join(".git/worktrees-hidden");
        fs::rename(moved.tracking_dir(), &hidden).unwrap();
        retry(&moved.worktrees_root).unwrap();
        assert!(are_pending(&moved.worktrees_root));
        fs::rename(&hidden, moved.tracking_dir()).unwrap();
        retry(&moved.worktrees_root).unwrap();
        assert!(!are_pending(&moved.worktrees_root));
        let listing = moved.listing();
        assert!(listing.contains(&format!("worktree {}\n", moved.worktree.display())), "{listing}");
        assert!(!listing.contains("prunable"), "{listing}");
    }

    #[test]
    fn deleting_a_chat_worktree_does_not_prune_worktrees_waiting_for_repair() {
        let Some(moved) = MovedWorktree::new("repair-prune") else { return };
        record(&moved.worktrees_root, std::slice::from_ref(&moved.worktree)).unwrap();
        let deleted = moved.worktrees_root.join("repo/deleted");
        worktrees::remove(&moved.repo, &moved.worktrees_root, &deleted).unwrap();
        assert!(moved.tracking_dir().is_dir());
        retry(&moved.worktrees_root).unwrap();
        worktrees::remove(&moved.repo, &moved.worktrees_root, &deleted).unwrap();
        assert!(moved.tracking_dir().is_dir());
        assert!(moved.listing().contains(&format!("worktree {}\n", moved.worktree.display())));
    }

    #[test]
    fn drops_repairs_of_folders_that_are_gone_and_keeps_order_without_duplicates() {
        let root = std::env::temp_dir().join(format!("exarch-repairs-gone-{}", uuid::Uuid::new_v4())).join("worktrees");
        fs::create_dir_all(root.parent().unwrap()).unwrap();
        let first = root.join("repo/agent");
        let second = root.join("repo/chat");
        record(&root, &[first.clone(), second.clone()]).unwrap();
        record(&root, std::slice::from_ref(&first)).unwrap();
        assert_eq!(pending(&root).unwrap(), [first, second]);
        retry(&root).unwrap();
        assert!(!are_pending(&root));
        fs::remove_dir_all(root.parent().unwrap()).unwrap();
    }
}
