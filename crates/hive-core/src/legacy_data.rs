use std::fs::{self, Metadata};
use std::io;
use std::iter;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, params};

use crate::error::AppResult;
use crate::git::Git;
use crate::hive::DATABASE_FILE;
use crate::transcripts;
use crate::worktrees::worktrees_root;

pub const LEGACY_DATABASE_FILE: &str = "onyx-hive.sqlite3";
const DATABASE_COMPANION_SUFFIXES: [&str; 2] = ["-wal", "-shm"];
const AGENT_WORKTREES: &str = ".claude/worktrees";
const GIT_LINK: &str = ".git";
const STAGED_COPY_SUFFIX: &str = ".moving";
const CLAUDE_PATH_SEPARATOR: char = '-';
const CLAUDE_FOLDER_MAX_LENGTH: usize = 200;

pub struct LegacyData<'a> {
    pub legacy_dir: Option<&'a Path>,
    pub data_dir: &'a Path,
    pub home: Option<&'a Path>,
}

pub fn adopt(legacy: &LegacyData) -> AppResult<()> {
    if legacy.data_dir.join(DATABASE_FILE).exists() {
        return Ok(());
    }
    fs::create_dir_all(legacy.data_dir)?;
    if legacy.data_dir.join(LEGACY_DATABASE_FILE).exists() {
        return Ok(rename_database(legacy.data_dir, legacy.data_dir)?);
    }
    let Some(legacy_dir) = legacy.legacy_dir.filter(|folder| folder.is_dir()) else { return Ok(()) };
    move_legacy_dir(legacy_dir, legacy)
}

fn move_legacy_dir(legacy_dir: &Path, legacy: &LegacyData) -> AppResult<()> {
    let old_worktrees = worktrees_root(legacy_dir);
    let new_worktrees = worktrees_root(legacy.data_dir);
    let legacy_database = legacy_dir.join(LEGACY_DATABASE_FILE);
    if legacy_database.is_file() {
        rewrite_worktree_paths(&legacy_database, &old_worktrees, &new_worktrees)?;
    }
    for entry in fs::read_dir(legacy_dir)? {
        let name = entry?.file_name();
        if !is_legacy_database_part(&name.to_string_lossy()) {
            move_entry(&legacy_dir.join(&name), &legacy.data_dir.join(&name))?;
        }
    }
    repair_worktrees(&new_worktrees);
    if let Some(home) = legacy.home {
        move_claude_sessions(home, &old_worktrees, &new_worktrees);
    }
    rename_database(legacy_dir, legacy.data_dir)?;
    remove_if_empty(legacy_dir);
    Ok(())
}

fn database_parts(database_file: &str) -> impl Iterator<Item = String> + '_ {
    let companions = DATABASE_COMPANION_SUFFIXES.iter().map(move |suffix| format!("{database_file}{suffix}"));
    companions.chain(iter::once(database_file.to_string()))
}

fn is_legacy_database_part(file_name: &str) -> bool {
    database_parts(LEGACY_DATABASE_FILE).any(|part| part == file_name)
}

fn rename_database(from_dir: &Path, to_dir: &Path) -> io::Result<()> {
    for (old_part, new_part) in database_parts(LEGACY_DATABASE_FILE).zip(database_parts(DATABASE_FILE)) {
        move_entry(&from_dir.join(old_part), &to_dir.join(new_part))?;
    }
    Ok(())
}

fn rewrite_worktree_paths(database: &Path, old_root: &Path, new_root: &Path) -> AppResult<()> {
    let connection = Connection::open(database)?;
    if !has_worktree_column(&connection)? {
        return Ok(());
    }
    let old_prefix = format!("{}/", old_root.to_string_lossy());
    let new_prefix = format!("{}/", new_root.to_string_lossy());
    let transaction = connection.unchecked_transaction()?;
    let rewritten = transaction.execute(
        "UPDATE chats SET worktree_path = ?2 || substr(worktree_path, length(?1) + 1) \
         WHERE substr(worktree_path, 1, length(?1)) = ?1",
        params![old_prefix, new_prefix],
    )?;
    transaction.commit()?;
    if rewritten > 0 {
        eprintln!("pointed {rewritten} chat worktrees from {old_prefix} to {new_prefix}");
    }
    Ok(())
}

fn has_worktree_column(connection: &Connection) -> rusqlite::Result<bool> {
    let columns: i64 = connection.query_row(
        "SELECT COUNT(*) FROM pragma_table_info('chats') WHERE name = 'worktree_path'",
        [],
        |row| row.get(0),
    )?;
    Ok(columns > 0)
}

fn metadata_if_present(path: &Path) -> io::Result<Option<Metadata>> {
    match fs::symlink_metadata(path) {
        Ok(metadata) => Ok(Some(metadata)),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

fn move_entry(source: &Path, target: &Path) -> io::Result<()> {
    let Some(source_metadata) = metadata_if_present(source)? else { return Ok(()) };
    let Some(target_metadata) = metadata_if_present(target)? else { return relocate(source, target) };
    if source_metadata.is_dir() && target_metadata.is_dir() {
        return merge_dirs(source, target);
    }
    eprintln!("kept {} and left {} where it is", target.display(), source.display());
    Ok(())
}

fn merge_dirs(source: &Path, target: &Path) -> io::Result<()> {
    for entry in fs::read_dir(source)? {
        let name = entry?.file_name();
        move_entry(&source.join(&name), &target.join(&name))?;
    }
    remove_if_empty(source);
    Ok(())
}

fn relocate(source: &Path, target: &Path) -> io::Result<()> {
    match fs::rename(source, target) {
        Ok(()) => {}
        Err(error) if error.kind() == io::ErrorKind::CrossesDevices => copy_then_remove(source, target)?,
        Err(error) => return Err(error),
    }
    eprintln!("moved {} to {}", source.display(), target.display());
    Ok(())
}

fn staged_copy_path(target: &Path) -> PathBuf {
    let mut staged = target.as_os_str().to_owned();
    staged.push(STAGED_COPY_SUFFIX);
    PathBuf::from(staged)
}

fn copy_then_remove(source: &Path, target: &Path) -> io::Result<()> {
    let staged = staged_copy_path(target);
    if metadata_if_present(&staged)?.is_some() {
        remove_tree(&staged)?;
    }
    copy_tree(source, &staged)?;
    fs::rename(&staged, target)?;
    remove_tree(source)
}

fn copy_tree(source: &Path, target: &Path) -> io::Result<()> {
    let metadata = fs::symlink_metadata(source)?;
    if metadata.is_symlink() {
        return std::os::unix::fs::symlink(fs::read_link(source)?, target);
    }
    if !metadata.is_dir() {
        return fs::copy(source, target).map(drop);
    }
    fs::create_dir(target)?;
    for entry in fs::read_dir(source)? {
        let name = entry?.file_name();
        copy_tree(&source.join(&name), &target.join(&name))?;
    }
    fs::set_permissions(target, metadata.permissions())
}

fn remove_tree(path: &Path) -> io::Result<()> {
    if fs::symlink_metadata(path)?.is_dir() {
        return fs::remove_dir_all(path);
    }
    fs::remove_file(path)
}

fn remove_if_empty(folder: &Path) {
    let _ = fs::remove_dir(folder);
}

fn subfolders(folder: &Path) -> Vec<PathBuf> {
    let entries = fs::read_dir(folder).into_iter().flatten().flatten();
    entries.map(|entry| entry.path()).filter(|path| path.is_dir()).collect()
}

fn is_linked_worktree(folder: &Path) -> bool {
    folder.join(GIT_LINK).is_file()
}

fn linked_worktrees(worktrees_root: &Path) -> Vec<PathBuf> {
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

fn repair_worktrees(worktrees_root: &Path) {
    for worktree in linked_worktrees(worktrees_root) {
        match Git::at(&worktree).write(&["worktree", "repair"]) {
            Ok(_) => eprintln!("repaired the git worktree link of {}", worktree.display()),
            Err(error) => eprintln!("could not repair the git worktree {}: {error}", worktree.display()),
        }
    }
}

fn claude_project_folder(path: &Path) -> String {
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

fn move_claude_sessions(home: &Path, old_root: &Path, new_root: &Path) {
    let old_prefix = claude_project_folder(old_root);
    let new_prefix = claude_project_folder(new_root);
    for projects_dir in transcripts::projects_dirs(home) {
        for entry in fs::read_dir(&projects_dir).into_iter().flatten().flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Some(renamed) = renamed_claude_folder(&name, &old_prefix, &new_prefix) else { continue };
            if let Err(error) = move_entry(&entry.path(), &projects_dir.join(renamed)) {
                eprintln!("could not move the Claude sessions in {}: {error}", entry.path().display());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Db;
    use crate::git::testing::{scratch_repo, write};

    struct Layout {
        root: PathBuf,
        legacy_dir: PathBuf,
        data_dir: PathBuf,
        home: PathBuf,
    }

    impl Layout {
        fn new(name: &str) -> Layout {
            let root = std::env::temp_dir().join(format!("exarch-legacy-data-{name}-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&root).unwrap();
            let root = root.canonicalize().unwrap();
            let layout = Layout {
                legacy_dir: root.join("Application Support/ai.onyxhive.app"),
                data_dir: root.join("Application Support/dev.zbib.exarch"),
                home: root.join("home"),
                root,
            };
            fs::create_dir_all(&layout.legacy_dir).unwrap();
            layout
        }

        fn adopt(&self) {
            adopt(&LegacyData { legacy_dir: Some(&self.legacy_dir), data_dir: &self.data_dir, home: Some(&self.home) })
                .unwrap();
        }

        fn legacy(&self, path: &str, text: &str) {
            write(&self.legacy_dir, path, text);
        }

        fn legacy_database(&self, marker: &str) {
            marked_database(&self.legacy_dir.join(LEGACY_DATABASE_FILE), marker);
        }

        fn moved_database(&self) -> String {
            database_marker(&self.data_dir.join(DATABASE_FILE))
        }

        fn moved(&self, path: &str) -> String {
            fs::read_to_string(self.data_dir.join(path)).unwrap()
        }
    }

    impl Drop for Layout {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.root);
        }
    }

    fn marked_database(path: &Path, marker: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        let db = Db::open(path).unwrap();
        db.connection().execute("INSERT INTO settings (key, value) VALUES ('marker', ?1)", [marker]).unwrap();
    }

    fn database_marker(path: &Path) -> String {
        let db = Db::open(path).unwrap();
        db.connection().query_row("SELECT value FROM settings WHERE key = 'marker'", [], |row| row.get(0)).unwrap()
    }

    fn chat_with_worktree(database: &Path, chat_id: &str, worktree: &Path) {
        let db = Db::open(database).unwrap();
        db.connection()
            .execute_batch(
                "INSERT OR IGNORE INTO workspaces (id, name, position) VALUES ('w', 'W', 0); \
                 INSERT OR IGNORE INTO projects (id, workspace_id, path, name) VALUES ('p', 'w', '/p', 'p');",
            )
            .unwrap();
        db.connection()
            .execute(
                "INSERT INTO chats (id, workspace_id, project_id, provider, command, model, effort, session_id, \
                 title, state, created_at, updated_at, worktree_path) VALUES \
                 (?1, 'w', 'p', 'Claude Code', 'claude', 'default', '', 's', 't', 'done', 1, 1, ?2)",
                params![chat_id, worktree.to_string_lossy()],
            )
            .unwrap();
    }

    fn worktree_of(database: &Path, chat_id: &str) -> String {
        let db = Db::open(database).unwrap();
        db.connection().query_row("SELECT worktree_path FROM chats WHERE id = ?1", [chat_id], |row| row.get(0)).unwrap()
    }

    #[test]
    fn moves_every_legacy_file_and_renames_the_database() {
        let layout = Layout::new("move");
        layout.legacy_database("db");
        layout.legacy("remote-token", "token");
        layout.legacy("models/ggml-base.bin", "model");
        layout.legacy("worktrees/harbor/onyx-fix/a.txt", "work");
        layout.adopt();
        assert!(!layout.legacy_dir.exists());
        assert_eq!(layout.moved_database(), "db");
        assert_eq!(layout.moved("remote-token"), "token");
        assert_eq!(layout.moved("models/ggml-base.bin"), "model");
        assert_eq!(layout.moved("worktrees/harbor/onyx-fix/a.txt"), "work");
        assert!(!layout.data_dir.join(LEGACY_DATABASE_FILE).exists());
    }

    #[test]
    fn running_again_changes_nothing() {
        let layout = Layout::new("again");
        layout.legacy_database("db");
        layout.legacy("remote-token", "token");
        layout.adopt();
        layout.adopt();
        assert_eq!(layout.moved_database(), "db");
        assert_eq!(layout.moved("remote-token"), "token");
        let names = fs::read_dir(&layout.data_dir).unwrap().map(|entry| entry.unwrap().file_name());
        let mut names: Vec<String> = names.map(|name| name.into_string().unwrap()).collect();
        names.sort();
        assert_eq!(names, [DATABASE_FILE, "remote-token"]);
    }

    #[test]
    fn never_overwrites_files_already_in_the_new_dir() {
        let layout = Layout::new("keep");
        layout.legacy_database("db");
        layout.legacy("remote-token", "old token");
        layout.legacy("models/shared.bin", "old model");
        layout.legacy("models/only-old.bin", "only old");
        write(&layout.data_dir, "remote-token", "new token");
        write(&layout.data_dir, "models/shared.bin", "new model");
        layout.adopt();
        assert_eq!(layout.moved_database(), "db");
        assert_eq!(layout.moved("remote-token"), "new token");
        assert_eq!(layout.moved("models/shared.bin"), "new model");
        assert_eq!(layout.moved("models/only-old.bin"), "only old");
        assert_eq!(fs::read_to_string(layout.legacy_dir.join("remote-token")).unwrap(), "old token");
    }

    #[test]
    fn leaves_the_legacy_dir_alone_once_the_new_dir_has_a_database() {
        let layout = Layout::new("settled");
        layout.legacy(LEGACY_DATABASE_FILE, "old db");
        layout.legacy("remote-token", "old token");
        write(&layout.data_dir, DATABASE_FILE, "new db");
        layout.adopt();
        assert_eq!(layout.moved(DATABASE_FILE), "new db");
        assert!(!layout.data_dir.join("remote-token").exists());
        assert!(layout.legacy_dir.join(LEGACY_DATABASE_FILE).exists());
    }

    #[test]
    fn starts_fresh_when_there_is_no_legacy_dir() {
        let layout = Layout::new("fresh");
        fs::remove_dir_all(&layout.legacy_dir).unwrap();
        layout.adopt();
        assert!(layout.data_dir.is_dir());
        assert_eq!(fs::read_dir(&layout.data_dir).unwrap().count(), 0);
        adopt(&LegacyData { legacy_dir: None, data_dir: &layout.data_dir, home: None }).unwrap();
    }

    #[test]
    fn renames_a_legacy_database_already_in_the_new_dir() {
        let layout = Layout::new("in-place");
        write(&layout.data_dir, LEGACY_DATABASE_FILE, "db");
        write(&layout.data_dir, "onyx-hive.sqlite3-wal", "wal");
        layout.legacy("remote-token", "old token");
        layout.adopt();
        assert_eq!(layout.moved(DATABASE_FILE), "db");
        assert_eq!(layout.moved("exarch.sqlite3-wal"), "wal");
        assert!(!layout.data_dir.join(LEGACY_DATABASE_FILE).exists());
        assert!(layout.legacy_dir.join("remote-token").exists());
    }

    #[test]
    fn points_stored_worktree_paths_at_the_new_dir() {
        let layout = Layout::new("paths");
        let database = layout.legacy_dir.join(LEGACY_DATABASE_FILE);
        chat_with_worktree(&database, "inside", &layout.legacy_dir.join("worktrees/harbor/onyx-fix"));
        chat_with_worktree(&database, "outside", Path::new("/code/harbor-worktree"));
        chat_with_worktree(&database, "lookalike", &layout.legacy_dir.join("worktrees-other/harbor"));
        layout.adopt();
        let moved_database = layout.data_dir.join(DATABASE_FILE);
        let expected = layout.data_dir.join("worktrees/harbor/onyx-fix");
        assert_eq!(worktree_of(&moved_database, "inside"), expected.to_string_lossy());
        assert_eq!(worktree_of(&moved_database, "outside"), "/code/harbor-worktree");
        let lookalike = layout.legacy_dir.join("worktrees-other/harbor");
        assert_eq!(worktree_of(&moved_database, "lookalike"), lookalike.to_string_lossy());
    }

    #[test]
    fn repairs_the_git_links_of_moved_worktrees() {
        let layout = Layout::new("repair");
        let Some((repo, git)) = scratch_repo("legacy-repair") else { return };
        write(&repo, "a.txt", "one\n");
        git.output(&["add", "a.txt"]).unwrap();
        git.output(&["commit", "-q", "-m", "start"]).unwrap();
        let old_worktree = layout.legacy_dir.join("worktrees/repo/onyx-fix");
        fs::create_dir_all(old_worktree.parent().unwrap()).unwrap();
        git.output(&["worktree", "add", "-q", "-b", "onyx/fix", &old_worktree.to_string_lossy()]).unwrap();
        layout.adopt();
        let new_worktree = layout.data_dir.join("worktrees/repo/onyx-fix");
        let listing = git.output(&["worktree", "list", "--porcelain"]).unwrap();
        assert!(listing.contains(&format!("worktree {}\n", new_worktree.display())), "{listing}");
        assert!(!listing.contains("prunable"), "{listing}");
        assert_eq!(Git::at(&new_worktree).output(&["branch", "--show-current"]).unwrap().trim(), "onyx/fix");
        fs::remove_dir_all(repo).unwrap();
    }

    #[test]
    fn moves_claude_sessions_of_moved_worktrees_so_they_resume() {
        let layout = Layout::new("sessions");
        let projects = layout.home.join(".claude/projects");
        let old_folder = claude_project_folder(&layout.legacy_dir.join("worktrees/harbor/onyx-fix"));
        let new_folder = claude_project_folder(&layout.data_dir.join("worktrees/harbor/onyx-fix"));
        write(&projects, &format!("{old_folder}/session.jsonl"), "turns");
        write(&projects, "-code-harbor/other.jsonl", "untouched");
        layout.legacy_database("db");
        layout.adopt();
        assert_eq!(fs::read_to_string(projects.join(&new_folder).join("session.jsonl")).unwrap(), "turns");
        assert!(!projects.join(&old_folder).exists());
        assert!(projects.join("-code-harbor/other.jsonl").exists());
    }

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
    fn copies_across_devices_through_a_staged_folder() {
        let layout = Layout::new("copy");
        layout.legacy("worktrees/harbor/a.txt", "work");
        std::os::unix::fs::symlink("a.txt", layout.legacy_dir.join("worktrees/harbor/link")).unwrap();
        fs::create_dir_all(&layout.data_dir).unwrap();
        let target = layout.data_dir.join("worktrees");
        copy_then_remove(&layout.legacy_dir.join("worktrees"), &target).unwrap();
        assert_eq!(fs::read_to_string(target.join("harbor/link")).unwrap(), "work");
        assert!(fs::symlink_metadata(target.join("harbor/link")).unwrap().is_symlink());
        assert!(!layout.legacy_dir.join("worktrees").exists());
        assert!(!staged_copy_path(&target).exists());
    }
}
