use std::path::Path;
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::Connection;

use crate::error::AppResult;

const MIGRATIONS: &[&str] = &[
    r#"
CREATE TABLE workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    position INTEGER NOT NULL
);
CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    path TEXT NOT NULL,
    name TEXT NOT NULL,
    UNIQUE (workspace_id, path)
);
CREATE TABLE chats (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    command TEXT NOT NULL,
    model TEXT NOT NULL,
    effort TEXT NOT NULL,
    session_id TEXT NOT NULL,
    title TEXT NOT NULL,
    state TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE INDEX chats_by_workspace ON chats (workspace_id, updated_at);
CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"#,
    "ALTER TABLE chats ADD COLUMN branch TEXT;",
    r#"
CREATE TABLE project_scripts (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    command TEXT NOT NULL,
    position INTEGER NOT NULL
);
CREATE INDEX project_scripts_by_project ON project_scripts (project_id, position);
"#,
    "ALTER TABLE chats ADD COLUMN worktree_path TEXT;",
    "ALTER TABLE chats ADD COLUMN permission_mode TEXT NOT NULL DEFAULT 'default';",
    "ALTER TABLE chats ADD COLUMN fast_mode INTEGER NOT NULL DEFAULT 0; \
     ALTER TABLE chats ADD COLUMN ultracode INTEGER NOT NULL DEFAULT 0;",
    r#"
CREATE TABLE tags (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    color TEXT NOT NULL
);
CREATE TABLE workspace_tags (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (workspace_id, tag_id)
);
"#,
    "ALTER TABLE workspaces ADD COLUMN logo_media_type TEXT; \
     ALTER TABLE workspaces ADD COLUMN logo_data_base64 TEXT;",
    "ALTER TABLE chats ADD COLUMN last_user_message_at INTEGER NOT NULL DEFAULT 0; \
     UPDATE chats SET last_user_message_at = updated_at;",
    "CREATE INDEX IF NOT EXISTS chats_by_activity ON chats (updated_at, id);",
    "ALTER TABLE chats ADD COLUMN agent TEXT NOT NULL DEFAULT '';",
    "ALTER TABLE chats ADD COLUMN changed_at INTEGER NOT NULL DEFAULT 0; \
     UPDATE chats SET changed_at = MAX(updated_at, last_user_message_at);",
    r#"
CREATE TABLE chat_search_rows (
    id INTEGER PRIMARY KEY,
    chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    line_id TEXT,
    kind TEXT NOT NULL,
    body TEXT NOT NULL
);
CREATE INDEX chat_search_rows_by_chat ON chat_search_rows (chat_id, kind);
CREATE VIRTUAL TABLE chat_search USING fts5(
    body,
    content = 'chat_search_rows',
    content_rowid = 'id',
    tokenize = 'unicode61 remove_diacritics 2',
    prefix = '2 3'
);
CREATE TRIGGER chat_search_rows_added AFTER INSERT ON chat_search_rows BEGIN
    INSERT INTO chat_search (rowid, body) VALUES (new.id, new.body);
END;
CREATE TRIGGER chat_search_rows_removed AFTER DELETE ON chat_search_rows BEGIN
    INSERT INTO chat_search (chat_search, rowid, body) VALUES ('delete', old.id, old.body);
END;
CREATE TABLE chat_search_progress (
    chat_id TEXT PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL,
    transcript_path TEXT,
    indexed_bytes INTEGER NOT NULL,
    indexed_at INTEGER NOT NULL
);
"#,
    r#"
CREATE TABLE session_presets (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    command TEXT NOT NULL,
    model TEXT NOT NULL,
    effort TEXT NOT NULL,
    permission_mode TEXT NOT NULL,
    fast_mode INTEGER NOT NULL,
    ultracode INTEGER NOT NULL,
    agent TEXT NOT NULL,
    prompt TEXT
);
"#,
    r#"
CREATE TABLE schedules (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    enabled INTEGER NOT NULL,
    timing TEXT NOT NULL,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    command TEXT NOT NULL,
    model TEXT NOT NULL,
    effort TEXT NOT NULL,
    permission_mode TEXT NOT NULL,
    fast_mode INTEGER NOT NULL,
    ultracode INTEGER NOT NULL,
    agent TEXT NOT NULL,
    prompt TEXT NOT NULL,
    skip_if_running INTEGER NOT NULL,
    next_run_at INTEGER,
    run_requested INTEGER NOT NULL DEFAULT 0,
    last_run_at INTEGER,
    last_outcome TEXT,
    last_chat_id TEXT REFERENCES chats(id) ON DELETE SET NULL,
    last_detail TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE INDEX schedules_by_next_run ON schedules (enabled, next_run_at);
"#,
    "DELETE FROM chat_search_rows WHERE kind = 'user' AND body LIKE \
     'This session is being continued from a previous conversation that ran out of context.%';",
    "DELETE FROM chat_search_rows WHERE kind = 'user' \
     AND (body LIKE '<task-notification>%' OR body LIKE '<local-command-stdout>%');",
    r#"
CREATE TABLE push_devices (
    token TEXT PRIMARY KEY,
    key BLOB NOT NULL,
    hive_id TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
"#,
    "ALTER TABLE chats ADD COLUMN parent_chat_id TEXT REFERENCES chats(id) ON DELETE CASCADE; \
     CREATE INDEX chats_by_parent ON chats (parent_chat_id, created_at);",
    "ALTER TABLE chats ADD COLUMN fork_session_id TEXT; \
     ALTER TABLE chats ADD COLUMN opening_line_id TEXT;",
];

pub struct Db(Mutex<Connection>);

impl Db {
    pub fn open(path: &Path) -> AppResult<Self> {
        let connection = Connection::open(path)?;
        connection.pragma_update(None, "foreign_keys", true)?;
        connection.pragma_update(None, "journal_mode", "WAL")?;
        migrate(&connection)?;
        Ok(Db(Mutex::new(connection)))
    }

    #[cfg(test)]
    pub fn open_in_memory() -> AppResult<Self> {
        let connection = Connection::open_in_memory()?;
        connection.pragma_update(None, "foreign_keys", true)?;
        migrate(&connection)?;
        Ok(Db(Mutex::new(connection)))
    }

    pub fn connection(&self) -> MutexGuard<'_, Connection> {
        self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn data_version(&self) -> AppResult<i64> {
        Ok(self.connection().pragma_query_value(None, "data_version", |row| row.get(0))?)
    }
}

fn migrate(connection: &Connection) -> AppResult<()> {
    let applied: i64 = connection.pragma_query_value(None, "user_version", |row| row.get(0))?;
    for (index, migration) in MIGRATIONS.iter().enumerate().skip(applied as usize) {
        connection.execute_batch(&format!("BEGIN; {migration} PRAGMA user_version = {}; COMMIT;", index + 1))?;
    }
    Ok(())
}

pub fn now_millis() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|elapsed| elapsed.as_millis() as i64).unwrap_or_default()
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn migrated_until(next_migration: &str) -> Connection {
        let connection = Connection::open_in_memory().unwrap();
        let applied = MIGRATIONS.iter().position(|migration| migration.contains(next_migration)).unwrap();
        for (index, migration) in MIGRATIONS.iter().take(applied).enumerate() {
            connection.execute_batch(&format!("{migration} PRAGMA user_version = {};", index + 1)).unwrap();
        }
        connection
    }

    #[test]
    fn drops_automatic_text_that_was_already_searchable() {
        let connection = migrated_until("DELETE FROM chat_search_rows WHERE kind");
        connection
            .execute_batch(
                "INSERT INTO workspaces (id, name, position) VALUES ('w', 'W', 0); \
                 INSERT INTO projects (id, workspace_id, path, name) VALUES ('p', 'w', '/p', 'p'); \
                 INSERT INTO chats (id, workspace_id, project_id, provider, command, model, effort, session_id, \
                 title, state, created_at, updated_at) VALUES \
                 ('c', 'w', 'p', 'Claude Code', 'claude', 'default', '', 's', 't', 'done', 1, 10); \
                 INSERT INTO chat_search_rows (chat_id, line_id, kind, body) VALUES \
                 ('c', 'u1', 'user', 'This session is being continued from a previous conversation that ran out of \
                 context. The walrus summary'), \
                 ('c', 'u2', 'user', 'Why does it say This session is being continued from a previous conversation \
                 that ran out of context. Any walrus?'), \
                 ('c', 'u3', 'user', '<task-notification>The walrus finished</task-notification>'), \
                 ('c', 'u4', 'user', '<local-command-stdout>walrus</local-command-stdout>'), \
                 ('c', 'u5', 'user', 'What is <task-notification> about a walrus?'), \
                 ('c', 'a1', 'agent', '<task-notification> walrus');",
            )
            .unwrap();
        migrate(&connection).unwrap();
        let mut statement = connection
            .prepare(
                "SELECT line_id FROM chat_search_rows rows JOIN chat_search found ON found.rowid = rows.id \
                 WHERE chat_search MATCH 'walrus' ORDER BY rows.id",
            )
            .unwrap();
        let left = statement.query_map([], |row| row.get::<_, String>(0)).unwrap();
        assert_eq!(left.collect::<Result<Vec<_>, _>>().unwrap(), ["u2", "u5", "a1"]);
        let matched: i64 = connection
            .query_row("SELECT COUNT(*) FROM chat_search WHERE chat_search MATCH 'walrus'", [], |row| row.get(0))
            .unwrap();
        assert_eq!(matched, 3);
    }

    #[test]
    fn backfills_the_change_moment_of_existing_chats_from_their_latest_activity() {
        let connection = migrated_until("ADD COLUMN changed_at");
        connection
            .execute_batch(
                "INSERT INTO workspaces (id, name, position) VALUES ('w', 'W', 0); \
                 INSERT INTO projects (id, workspace_id, path, name) VALUES ('p', 'w', '/p', 'p'); \
                 INSERT INTO chats (id, workspace_id, project_id, provider, command, model, effort, session_id, \
                 title, state, created_at, updated_at, last_user_message_at) VALUES \
                 ('a', 'w', 'p', 'Claude Code', 'claude', 'default', '', 's', 't', 'done', 1, 10, 30), \
                 ('b', 'w', 'p', 'Claude Code', 'claude', 'default', '', 's', 't', 'done', 1, 50, 20);",
            )
            .unwrap();
        migrate(&connection).unwrap();
        let mut statement = connection.prepare("SELECT changed_at FROM chats ORDER BY id").unwrap();
        let backfilled = statement.query_map([], |row| row.get::<_, i64>(0)).unwrap();
        assert_eq!(backfilled.collect::<Result<Vec<_>, _>>().unwrap(), [30, 50]);
    }

    #[test]
    fn data_version_moves_only_when_another_connection_writes() {
        let folder = std::env::temp_dir().join(format!("exarch-db-{}", new_id()));
        std::fs::create_dir_all(&folder).unwrap();
        let path = folder.join("hive.sqlite3");
        let daemon = Db::open(&path).unwrap();
        let cli = Db::open(&path).unwrap();
        let before = daemon.data_version().unwrap();
        daemon.connection().execute("INSERT INTO settings (key, value) VALUES ('own', '1')", []).unwrap();
        assert_eq!(daemon.data_version().unwrap(), before);
        cli.connection().execute("INSERT INTO settings (key, value) VALUES ('outside', '1')", []).unwrap();
        assert_ne!(daemon.data_version().unwrap(), before);
        std::fs::remove_dir_all(folder).unwrap();
    }
}
