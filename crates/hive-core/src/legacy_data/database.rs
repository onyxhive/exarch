use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::{Connection, ErrorCode, OpenFlags, params};

use super::moves::{metadata_if_present, remove_file_if_present};
use crate::error::{AppError, AppResult};

const COMPANION_SUFFIXES: [&str; 2] = ["-wal", "-shm"];
const WAL_SUFFIX: &str = "-wal";
const IN_USE_WAIT: Duration = Duration::from_millis(250);

struct WorktreeLink {
    chat_id: String,
    path: String,
}

pub(super) struct LegacyDatabase {
    connection: Connection,
    path: PathBuf,
}

impl LegacyDatabase {
    pub(super) fn claim(path: &Path) -> AppResult<LegacyDatabase> {
        let connection = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        connection.busy_timeout(IN_USE_WAIT)?;
        connection.pragma_update(None, "locking_mode", "EXCLUSIVE")?;
        connection.execute_batch("BEGIN EXCLUSIVE; COMMIT;").map_err(|error| in_use_or(error, path))?;
        let database = LegacyDatabase { connection, path: path.to_path_buf() };
        database.checkpoint()?;
        Ok(database)
    }

    pub(super) fn point_moved_worktrees(&self, old_root: &Path, new_root: &Path) -> AppResult<()> {
        if !has_worktree_column(&self.connection)? {
            return Ok(());
        }
        let old_prefix = format!("{}/", old_root.to_string_lossy());
        let moved: Vec<(WorktreeLink, PathBuf)> = worktree_links_under(&self.connection, &old_prefix)?
            .into_iter()
            .filter(is_gone)
            .filter_map(|link| relocated(&link.path, &old_prefix, new_root).map(|new_path| (link, new_path)))
            .collect();
        let transaction = self.connection.unchecked_transaction()?;
        for (link, new_path) in &moved {
            transaction.execute(
                "UPDATE chats SET worktree_path = ?2 WHERE id = ?1",
                params![link.chat_id, new_path.to_string_lossy()],
            )?;
        }
        transaction.commit()?;
        if !moved.is_empty() {
            eprintln!("pointed {} chat worktrees from {} to {}", moved.len(), old_root.display(), new_root.display());
        }
        Ok(())
    }

    pub(super) fn release(self) -> AppResult<()> {
        self.checkpoint()?;
        let path = self.path;
        self.connection.close().map_err(|(_, error)| error)?;
        let wal = companion(&path, WAL_SUFFIX);
        if metadata_if_present(&wal)?.is_some_and(|metadata| metadata.len() > 0) {
            return Err(in_use(&path));
        }
        for companion_file in companions(&path) {
            remove_file_if_present(&companion_file)?;
        }
        Ok(())
    }

    fn checkpoint(&self) -> AppResult<()> {
        let is_blocked: bool =
            self.connection.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |row| row.get::<_, i64>(0))? != 0;
        if is_blocked {
            return Err(in_use(&self.path));
        }
        Ok(())
    }
}

pub(super) fn companions(database: &Path) -> impl Iterator<Item = PathBuf> + '_ {
    COMPANION_SUFFIXES.iter().map(move |suffix| companion(database, suffix))
}

fn companion(database: &Path, suffix: &str) -> PathBuf {
    let mut name = database.as_os_str().to_owned();
    name.push(suffix);
    PathBuf::from(name)
}

fn in_use_or(error: rusqlite::Error, path: &Path) -> AppError {
    if error.sqlite_error_code() == Some(ErrorCode::DatabaseBusy) {
        return in_use(path);
    }
    error.into()
}

fn in_use(path: &Path) -> AppError {
    AppError::DataMove(format!(
        "Onyx Hive is still using {}. Quit the Onyx Hive app and stop any onyxhive server, then start Exarch again.",
        path.display()
    ))
}

fn has_worktree_column(connection: &Connection) -> rusqlite::Result<bool> {
    let columns: i64 = connection.query_row(
        "SELECT COUNT(*) FROM pragma_table_info('chats') WHERE name = 'worktree_path'",
        [],
        |row| row.get(0),
    )?;
    Ok(columns > 0)
}

fn worktree_links_under(connection: &Connection, prefix: &str) -> rusqlite::Result<Vec<WorktreeLink>> {
    let mut statement =
        connection.prepare("SELECT id, worktree_path FROM chats WHERE substr(worktree_path, 1, length(?1)) = ?1")?;
    let rows = statement.query_map([prefix], |row| Ok(WorktreeLink { chat_id: row.get(0)?, path: row.get(1)? }))?;
    rows.collect()
}

fn relocated(path: &str, old_prefix: &str, new_root: &Path) -> Option<PathBuf> {
    path.strip_prefix(old_prefix).map(|relative| new_root.join(relative))
}

fn is_gone(link: &WorktreeLink) -> bool {
    !Path::new(&link.path).exists()
}
