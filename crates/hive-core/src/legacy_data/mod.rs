mod claude_sessions;
mod database;
mod moves;

use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};

use claude_sessions::{SessionRoots, move_claude_sessions, real_path};
use database::{LegacyDatabase, companions};
use moves::{Mover, entry_names, metadata_if_present, remove_if_empty};

use crate::error::{AppError, AppResult};
use crate::hive::DATABASE_FILE;
use crate::worktree_repairs;
use crate::worktrees::worktrees_root;

const LEGACY_DATABASE_FILE: &str = "onyx-hive.sqlite3";

pub struct LegacyData<'a> {
    pub legacy_dir: Option<&'a Path>,
    pub data_dir: &'a Path,
    pub home: Option<&'a Path>,
}

struct WorktreeRoots {
    old: PathBuf,
    new: PathBuf,
}

pub fn adopt(legacy: &LegacyData) -> AppResult<()> {
    let mover = Mover::staging_in(legacy.data_dir);
    mover.clear_stale_copies()?;
    retry_pending_repairs(legacy.data_dir);
    if legacy.data_dir.join(DATABASE_FILE).exists() {
        return Ok(());
    }
    fs::create_dir_all(legacy.data_dir)?;
    if legacy.data_dir.join(LEGACY_DATABASE_FILE).exists() {
        return rename_database_in_place(legacy.data_dir, &mover);
    }
    let Some(legacy_dir) = legacy.legacy_dir.filter(|folder| folder.is_dir()) else { return Ok(()) };
    move_legacy_dir(legacy_dir, legacy, &mover)
}

fn retry_pending_repairs(data_dir: &Path) {
    if let Err(error) = worktree_repairs::retry(&worktrees_root(data_dir)) {
        eprintln!("could not retry the pending git worktree repairs: {error}");
    }
}

fn rename_database_in_place(data_dir: &Path, mover: &Mover) -> AppResult<()> {
    ensure_database_target_is_free(data_dir)?;
    let legacy_database = data_dir.join(LEGACY_DATABASE_FILE);
    LegacyDatabase::claim(&legacy_database)?.release()?;
    move_database_file(&legacy_database, data_dir, mover)
}

fn move_legacy_dir(legacy_dir: &Path, legacy: &LegacyData, mover: &Mover) -> AppResult<()> {
    ensure_database_target_is_free(legacy.data_dir)?;
    let legacy_database = legacy_dir.join(LEGACY_DATABASE_FILE);
    let database = claim_if_present(&legacy_database)?;
    let roots = WorktreeRoots { old: worktrees_root(legacy_dir), new: worktrees_root(legacy.data_dir) };
    let old_session_root = real_path(&roots.old);
    record_planned_repairs(&roots)?;
    move_worktrees(&roots, mover, database.as_ref())?;
    retry_pending_repairs(legacy.data_dir);
    move_remaining_entries(legacy_dir, legacy.data_dir, mover)?;
    if let Some(home) = legacy.home {
        move_claude_sessions(home, &SessionRoots { old: old_session_root, new: real_path(&roots.new) }, mover);
    }
    if let Some(database) = database {
        database.release()?;
        move_database_file(&legacy_database, legacy.data_dir, mover)?;
    }
    remove_if_empty(legacy_dir);
    Ok(())
}

fn ensure_database_target_is_free(data_dir: &Path) -> AppResult<()> {
    for leftover in companions(&data_dir.join(DATABASE_FILE)) {
        if metadata_if_present(&leftover)?.is_some() {
            return Err(AppError::DataMove(format!(
                "{} is left over without its database. Move it out of the way, then start Exarch again.",
                leftover.display()
            )));
        }
    }
    Ok(())
}

fn claim_if_present(database: &Path) -> AppResult<Option<LegacyDatabase>> {
    if !database.is_file() {
        return Ok(None);
    }
    Ok(Some(LegacyDatabase::claim(database)?))
}

fn record_planned_repairs(roots: &WorktreeRoots) -> AppResult<()> {
    let planned: Vec<PathBuf> = worktree_repairs::linked_worktrees(&roots.old)
        .iter()
        .filter_map(|worktree| worktree.strip_prefix(&roots.old).ok())
        .map(|relative| roots.new.join(relative))
        .collect();
    Ok(worktree_repairs::record(&roots.new, &planned)?)
}

fn move_worktrees(roots: &WorktreeRoots, mover: &Mover, database: Option<&LegacyDatabase>) -> AppResult<()> {
    let moved = mover.move_entry(&roots.old, &roots.new);
    let Some(database) = database else { return Ok(moved?) };
    if let Err(error) = database.point_moved_worktrees(&roots.old, &roots.new) {
        undo_worktree_move(roots, mover);
        return Err(error);
    }
    Ok(moved?)
}

fn undo_worktree_move(roots: &WorktreeRoots, mover: &Mover) {
    if let Err(error) = mover.move_entry(&roots.new, &roots.old) {
        eprintln!("could not move the worktrees back to {}: {error}", roots.old.display());
    }
}

fn move_remaining_entries(legacy_dir: &Path, data_dir: &Path, mover: &Mover) -> AppResult<()> {
    for name in entry_names(legacy_dir)? {
        if !is_legacy_database_part(&name) {
            mover.move_entry(&legacy_dir.join(&name), &data_dir.join(&name))?;
        }
    }
    Ok(())
}

fn is_legacy_database_part(name: &OsStr) -> bool {
    let database = Path::new(LEGACY_DATABASE_FILE);
    name == database.as_os_str() || companions(database).any(|part| part.as_os_str() == name)
}

fn move_database_file(legacy_database: &Path, data_dir: &Path, mover: &Mover) -> AppResult<()> {
    Ok(mover.move_to_free_target(legacy_database, &data_dir.join(DATABASE_FILE))?)
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::{PermissionsExt, symlink};

    use rusqlite::{Connection, config::DbConfig, params};

    use super::claude_sessions::claude_project_folder;
    use super::*;
    use crate::db::Db;
    use crate::git::Git;
    use crate::git::testing::{scratch_repo, write};

    const READ_ONLY: u32 = 0o555;
    const WRITABLE: u32 = 0o755;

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

        fn try_adopt(&self) -> AppResult<()> {
            adopt(&LegacyData { legacy_dir: Some(&self.legacy_dir), data_dir: &self.data_dir, home: Some(&self.home) })
        }

        fn adopt(&self) {
            self.try_adopt().unwrap();
        }

        fn legacy(&self, path: &str, text: &str) {
            write(&self.legacy_dir, path, text);
        }

        fn legacy_database_path(&self) -> PathBuf {
            self.legacy_dir.join(LEGACY_DATABASE_FILE)
        }

        fn legacy_database(&self, marker: &str) {
            marked_database(&self.legacy_database_path(), marker);
        }

        fn moved_database_path(&self) -> PathBuf {
            self.data_dir.join(DATABASE_FILE)
        }

        fn moved_database(&self) -> String {
            database_marker(&self.moved_database_path())
        }

        fn moved(&self, path: &str) -> String {
            fs::read_to_string(self.data_dir.join(path)).unwrap()
        }

        fn assert_nothing_moved(&self) {
            assert_eq!(fs::read_to_string(self.legacy_dir.join("remote-token")).unwrap(), "token");
            assert!(self.legacy_database_path().is_file());
            assert!(!self.data_dir.join("remote-token").exists());
            assert!(!self.moved_database_path().exists());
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

    fn mark_without_checkpoint(path: &Path, marker: &str) {
        let connection = Connection::open(path).unwrap();
        connection.set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, true).unwrap();
        connection.pragma_update(None, "wal_autocheckpoint", 0).unwrap();
        connection.execute("UPDATE settings SET value = ?1 WHERE key = 'marker'", [marker]).unwrap();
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

    fn set_mode(path: &Path, mode: u32) {
        fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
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
        assert!(layout.legacy_database_path().exists());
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
        marked_database(&layout.data_dir.join(LEGACY_DATABASE_FILE), "db");
        layout.legacy("remote-token", "old token");
        layout.adopt();
        assert_eq!(layout.moved_database(), "db");
        assert!(!layout.data_dir.join(LEGACY_DATABASE_FILE).exists());
        assert!(companions(&layout.data_dir.join(LEGACY_DATABASE_FILE)).all(|part| !part.exists()));
        assert!(layout.legacy_dir.join("remote-token").exists());
    }

    #[test]
    fn folds_the_wal_into_the_database_and_drops_the_companions() {
        let layout = Layout::new("checkpoint");
        layout.legacy_database("before");
        mark_without_checkpoint(&layout.legacy_database_path(), "only in the wal");
        let legacy_wal = companions(&layout.legacy_database_path()).next().unwrap();
        assert!(fs::metadata(&legacy_wal).unwrap().len() > 0);
        layout.adopt();
        assert!(companions(&layout.moved_database_path()).all(|part| !part.exists()));
        assert!(!legacy_wal.exists());
        let moved =
            Connection::open_with_flags(layout.moved_database_path(), rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY);
        let marker: String =
            moved.unwrap().query_row("SELECT value FROM settings WHERE key = 'marker'", [], |row| row.get(0)).unwrap();
        assert_eq!(marker, "only in the wal");
    }

    #[test]
    fn stops_without_touching_anything_while_onyx_hive_is_running() {
        let layout = Layout::new("in-use");
        layout.legacy_database("db");
        layout.legacy("remote-token", "token");
        layout.legacy("worktrees/harbor/fix/a.txt", "work");
        let running = Db::open(&layout.legacy_database_path()).unwrap();
        let problem = layout.try_adopt().unwrap_err().to_string();
        assert!(problem.contains("Onyx Hive is still using"), "{problem}");
        layout.assert_nothing_moved();
        assert!(layout.legacy_dir.join("worktrees/harbor/fix/a.txt").exists());
        drop(running);
        layout.adopt();
        assert_eq!(layout.moved_database(), "db");
    }

    #[test]
    fn refuses_to_pair_the_database_with_a_wal_already_in_the_new_dir() {
        let layout = Layout::new("stale-wal");
        layout.legacy_database("db");
        layout.legacy("remote-token", "token");
        let stale_wal = companions(&layout.moved_database_path()).next().unwrap();
        write(&layout.data_dir, &stale_wal.file_name().unwrap().to_string_lossy(), "stale");
        let problem = layout.try_adopt().unwrap_err().to_string();
        assert!(problem.contains("left over without its database"), "{problem}");
        layout.assert_nothing_moved();
        assert_eq!(fs::read_to_string(&stale_wal).unwrap(), "stale");
    }

    #[test]
    fn a_failed_move_leaves_the_old_database_pointing_at_real_folders() {
        let layout = Layout::new("partial");
        let database = layout.legacy_database_path();
        let old_worktree = layout.legacy_dir.join("worktrees/harbor/fix");
        layout.legacy("worktrees/harbor/fix/a.txt", "work");
        chat_with_worktree(&database, "chat", &old_worktree);
        layout.legacy("models/a.bin", "model");
        write(&layout.data_dir, "models/b.bin", "other");
        set_mode(&layout.legacy_dir.join("models"), READ_ONLY);
        let failed = layout.try_adopt();
        set_mode(&layout.legacy_dir.join("models"), WRITABLE);
        assert!(failed.is_err());
        let pointed = PathBuf::from(worktree_of(&database, "chat"));
        assert!(pointed.join("a.txt").is_file(), "{}", pointed.display());
        assert!(!layout.moved_database_path().exists());
        layout.adopt();
        let new_worktree = layout.data_dir.join("worktrees/harbor/fix");
        assert_eq!(worktree_of(&layout.moved_database_path(), "chat"), new_worktree.to_string_lossy());
        assert_eq!(layout.moved("models/a.bin"), "model");
        assert!(!layout.legacy_dir.exists());
    }

    #[test]
    fn clears_unfinished_copies_and_settles_repairs_on_every_start() {
        let layout = Layout::new("every-start");
        write(&layout.data_dir, DATABASE_FILE, "db");
        write(&layout.data_dir, ".moving/half-copied/a.txt", "partial");
        let worktrees = worktrees_root(&layout.data_dir);
        worktree_repairs::record(&worktrees, &[worktrees.join("repo/gone")]).unwrap();
        layout.adopt();
        assert!(!layout.data_dir.join(".moving").exists());
        assert!(!worktree_repairs::are_pending(&worktrees));
    }

    #[test]
    fn points_stored_worktree_paths_at_the_new_dir() {
        let layout = Layout::new("paths");
        let database = layout.legacy_database_path();
        chat_with_worktree(&database, "inside", &layout.legacy_dir.join("worktrees/harbor/onyx-fix"));
        chat_with_worktree(&database, "outside", Path::new("/code/harbor-worktree"));
        chat_with_worktree(&database, "lookalike", &layout.legacy_dir.join("worktrees-other/harbor"));
        layout.adopt();
        let moved_database = layout.moved_database_path();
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
        assert!(!worktree_repairs::are_pending(&worktrees_root(&layout.data_dir)));
        fs::remove_dir_all(repo).unwrap();
    }

    #[test]
    fn moves_claude_sessions_named_after_the_real_folders() {
        let layout = Layout::new("sessions");
        let linked_root = layout.root.join("linked");
        symlink(&layout.root, &linked_root).unwrap();
        let linked = |path: &Path| linked_root.join(path.strip_prefix(&layout.root).unwrap());
        let projects = layout.home.join(".claude/projects");
        let old_folder = claude_project_folder(&layout.legacy_dir.join("worktrees/harbor/onyx-fix"));
        let new_folder = claude_project_folder(&layout.data_dir.join("worktrees/harbor/onyx-fix"));
        write(&projects, &format!("{old_folder}/session.jsonl"), "turns");
        write(&projects, "-code-harbor/other.jsonl", "untouched");
        layout.legacy_database("db");
        let (legacy_dir, data_dir) = (linked(&layout.legacy_dir), linked(&layout.data_dir));
        adopt(&LegacyData { legacy_dir: Some(&legacy_dir), data_dir: &data_dir, home: Some(&layout.home) }).unwrap();
        assert_eq!(fs::read_to_string(projects.join(&new_folder).join("session.jsonl")).unwrap(), "turns");
        assert!(!projects.join(&old_folder).exists());
        assert!(projects.join("-code-harbor/other.jsonl").exists());
    }
}
