use std::path::Path;

use serde::Serialize;

use crate::error::{AppError, AppResult};
use crate::explorer::{SECRET_FILE, is_secret_path};
use crate::git::{
    self, DIFF_LIMITS, Diff, Git, GitTarget, has_head, head_base, literal_pathspec, validated_path, workdir,
};
use crate::hive::Hive;

const DEFAULT_LOG_LENGTH: usize = 30;
const MAX_LOG_LENGTH: usize = 100;
const FIELD_SEPARATOR: char = '\u{1f}';
const RECORD_SEPARATOR: char = '\u{1e}';
const LOG_FORMAT: &str = "--format=%H%x1f%h%x1f%an%x1f%ct%x1f%s%x1e";
const EMPTY_FILE: &str = "/dev/null";

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Commit {
    pub oid: String,
    pub short_oid: String,
    pub author: String,
    pub committed_at: i64,
    pub summary: String,
}

fn commit_of(record: &str) -> Option<Commit> {
    let fields: Vec<&str> = record.trim_start_matches('\n').split(FIELD_SEPARATOR).collect();
    let [oid, short_oid, author, committed_at, summary] = fields[..] else { return None };
    Some(Commit {
        oid: oid.into(),
        short_oid: short_oid.into(),
        author: author.into(),
        committed_at: committed_at.parse().ok()?,
        summary: summary.into(),
    })
}

pub fn parse_log(log: &str) -> Vec<Commit> {
    log.split(RECORD_SEPARATOR).filter_map(commit_of).collect()
}

pub fn recent_commits(git: &Git, count: Option<usize>) -> AppResult<Vec<Commit>> {
    if !has_head(git)? {
        return Ok(Vec::new());
    }
    let count = count.unwrap_or(DEFAULT_LOG_LENGTH).clamp(1, MAX_LOG_LENGTH).to_string();
    Ok(parse_log(&git.output(&["log", "-n", &count, "--no-color", LOG_FORMAT])?))
}

fn is_untracked(git: &Git, file: &str) -> AppResult<bool> {
    let listed = git.output(&["ls-files", "--others", "--exclude-standard", "-z", "--", &literal_pathspec(file)])?;
    Ok(!listed.is_empty())
}

fn untracked_diff(git: &Git, file: &str) -> AppResult<Diff> {
    let arguments = ["diff", "--no-color", "--no-ext-diff", "--no-index", "--", EMPTY_FILE, file];
    let output = git.run(&arguments, DIFF_LIMITS)?;
    if output.stdout.is_empty() && !output.is_success {
        return Err(AppError::Git(output.stderr.trim().to_string()));
    }
    Ok(Diff { text: output.stdout, is_truncated: output.is_truncated })
}

pub fn file_diff(git: &Git, file: &str) -> AppResult<Diff> {
    let file = validated_path(file)?;
    if is_secret_path(Path::new(&file)) {
        return Err(AppError::Invalid(SECRET_FILE.into()));
    }
    if is_untracked(git, &file)? {
        return untracked_diff(git, &file);
    }
    git::diff_against(git, &head_base(git)?, Some(&file))
}

impl Hive {
    pub fn git_file_diff(&self, target: &GitTarget, file: &str) -> AppResult<Diff> {
        file_diff(&workdir(self.db(), target)?.git(), file)
    }

    pub fn git_log(&self, target: &GitTarget, count: Option<usize>) -> AppResult<Vec<Commit>> {
        recent_commits(&workdir(self.db(), target)?.git(), count)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::testing::{scratch_repo, write};

    #[test]
    fn parses_log_records_and_skips_broken_ones() {
        let log =
            "aaa\u{1f}a\u{1f}Ada\u{1f}1700000000\u{1f}fix: sort\u{1e}\nbbb\u{1f}b\u{1f}Bo\u{1f}soon\u{1f}x\u{1e}\n";
        let commits = parse_log(log);
        assert_eq!(commits.len(), 1);
        assert_eq!((commits[0].short_oid.as_str(), commits[0].committed_at), ("a", 1_700_000_000));
        assert_eq!(commits[0].summary, "fix: sort");
    }

    #[test]
    fn lists_recent_commits_newest_first_within_the_cap() {
        let Some((root, git)) = scratch_repo("log") else { return };
        assert!(recent_commits(&git, None).unwrap().is_empty());
        for number in 0..3 {
            write(&root, "a.txt", &number.to_string());
            git.output(&["add", "-A"]).unwrap();
            git.output(&["commit", "-q", "-m", &format!("change {number}")]).unwrap();
        }
        let summaries: Vec<_> =
            recent_commits(&git, Some(2)).unwrap().into_iter().map(|commit| commit.summary).collect();
        assert_eq!(summaries, vec!["change 2", "change 1"]);
        assert_eq!(recent_commits(&git, Some(0)).unwrap().len(), 1);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn diffs_tracked_and_untracked_files_and_refuses_escapes_and_secrets() {
        let Some((root, git)) = scratch_repo("file-diff") else { return };
        write(&root, "tracked.txt", "one\n");
        git.output(&["add", "-A"]).unwrap();
        git.output(&["commit", "-q", "-m", "first"]).unwrap();
        write(&root, "tracked.txt", "one\ntwo\n");
        write(&root, "fresh.txt", "new\n");
        write(&root, ".env", "TOKEN=1\n");
        assert!(file_diff(&git, "tracked.txt").unwrap().text.contains("+two"));
        let fresh = file_diff(&git, "fresh.txt").unwrap().text;
        assert!(fresh.contains("+new") && fresh.contains("b/fresh.txt"), "{fresh}");
        assert!(file_diff(&git, "../outside.txt").is_err());
        assert!(file_diff(&git, "/etc/passwd").is_err());
        assert!(file_diff(&git, "--output=/tmp/x").unwrap().text.is_empty());
        assert!(file_diff(&git, ".env").unwrap_err().to_string().contains(SECRET_FILE));
        std::fs::remove_dir_all(root).unwrap();
    }
}
