use std::collections::BTreeMap;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

use crate::chats::{CHAT_COLUMNS, Chat, ChatState, MAIN_CHATS, chat_from_row};
use crate::db::now_millis;
use crate::error::{AppError, AppResult};
use crate::hive::Hive;

const DEFAULT_PAGE_LIMIT: i64 = 30;
const MIN_PAGE_LIMIT: i64 = 1;
const MAX_PAGE_LIMIT: i64 = 100;
const CURSOR_SEPARATOR: char = ':';
const DEFAULT_CHANGES_LIMIT: i64 = 200;
const MAX_CHANGES_LIMIT: i64 = 500;
const MAX_CHANGES_GAP_MS: i64 = 3 * 24 * 60 * 60 * 1000;
const ALL_STATES: [ChatState; 6] = [
    ChatState::Running,
    ChatState::Permission,
    ChatState::Question,
    ChatState::Review,
    ChatState::Failed,
    ChatState::Done,
];

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChatPageQuery {
    pub workspace_id: Option<String>,
    pub project_id: Option<String>,
    pub states: Option<Vec<ChatState>>,
    pub cursor: Option<String>,
    pub limit: Option<i64>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChatScope {
    pub workspace_id: Option<String>,
    pub project_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ChatPage {
    pub chats: Vec<Chat>,
    pub next_cursor: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChatChangesQuery {
    pub since: i64,
    pub workspace_id: Option<String>,
    pub project_id: Option<String>,
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ChatChanges {
    pub chats: Vec<Chat>,
    pub as_of: i64,
    pub is_complete: bool,
}

pub type ChatCounts = BTreeMap<ChatState, i64>;

#[derive(Debug, PartialEq)]
struct PageCursor {
    updated_at: i64,
    id: String,
}

impl PageCursor {
    fn after(chat: &Chat) -> PageCursor {
        PageCursor { updated_at: chat.updated_at, id: chat.id.clone() }
    }

    fn encoded(&self) -> String {
        URL_SAFE_NO_PAD.encode(format!("{}{CURSOR_SEPARATOR}{}", self.updated_at, self.id))
    }

    fn decoded(text: &str) -> AppResult<PageCursor> {
        let invalid = || AppError::Invalid("the cursor is not one this hive handed out".into());
        let bytes = URL_SAFE_NO_PAD.decode(text).map_err(|_| invalid())?;
        let plain = String::from_utf8(bytes).map_err(|_| invalid())?;
        let (updated_at, id) = plain.split_once(CURSOR_SEPARATOR).ok_or_else(invalid)?;
        let updated_at = updated_at.parse().map_err(|_| invalid())?;
        Ok(PageCursor { updated_at, id: id.to_string() })
    }
}

fn page_limit(requested: Option<i64>) -> i64 {
    requested.unwrap_or(DEFAULT_PAGE_LIMIT).clamp(MIN_PAGE_LIMIT, MAX_PAGE_LIMIT)
}

fn state_filter(states: Option<&[ChatState]>) -> AppResult<String> {
    let Some(states) = states else { return Ok("1 = 1".into()) };
    if states.is_empty() {
        return Err(AppError::Invalid("states must name at least one state".into()));
    }
    let quoted: Vec<String> = states.iter().map(|state| format!("'{}'", state.as_str())).collect();
    Ok(format!("state IN ({})", quoted.join(", ")))
}

pub fn chat_page(connection: &Connection, query: &ChatPageQuery) -> AppResult<ChatPage> {
    let cursor = query.cursor.as_deref().map(PageCursor::decoded).transpose()?;
    let limit = page_limit(query.limit);
    let sql = format!(
        "SELECT {CHAT_COLUMNS} FROM chats \
         WHERE (?1 IS NULL OR workspace_id = ?1) AND (?2 IS NULL OR project_id = ?2) \
         AND (?3 IS NULL OR updated_at < ?3 OR (updated_at = ?3 AND id < ?4)) AND {} AND {MAIN_CHATS} \
         ORDER BY updated_at DESC, id DESC LIMIT ?5",
        state_filter(query.states.as_deref())?
    );
    let mut statement = connection.prepare(&sql)?;
    let mut chats = statement
        .query_map(
            params![
                query.workspace_id,
                query.project_id,
                cursor.as_ref().map(|cursor| cursor.updated_at),
                cursor.as_ref().map(|cursor| cursor.id.as_str()),
                limit + 1
            ],
            chat_from_row,
        )?
        .collect::<Result<Vec<_>, _>>()?;
    let has_more = chats.len() as i64 > limit;
    chats.truncate(limit as usize);
    let next_cursor = chats.last().filter(|_| has_more).map(|last| PageCursor::after(last).encoded());
    Ok(ChatPage { chats, next_cursor })
}

fn is_too_old(since: i64, as_of: i64) -> bool {
    as_of - since > MAX_CHANGES_GAP_MS
}

pub fn chat_changes(connection: &Connection, query: &ChatChangesQuery, as_of: i64) -> AppResult<ChatChanges> {
    if is_too_old(query.since, as_of) {
        return Ok(ChatChanges { chats: Vec::new(), as_of, is_complete: false });
    }
    let limit = query.limit.unwrap_or(DEFAULT_CHANGES_LIMIT).clamp(MIN_PAGE_LIMIT, MAX_CHANGES_LIMIT);
    let mut statement = connection.prepare(&format!(
        "SELECT {CHAT_COLUMNS} FROM chats \
         WHERE (?1 IS NULL OR workspace_id = ?1) AND (?2 IS NULL OR project_id = ?2) \
         AND (updated_at >= ?3 OR last_user_message_at >= ?3 OR changed_at >= ?3) AND {MAIN_CHATS} \
         ORDER BY updated_at DESC, id DESC LIMIT ?4"
    ))?;
    let mut chats = statement
        .query_map(params![query.workspace_id, query.project_id, query.since, limit + 1], chat_from_row)?
        .collect::<Result<Vec<_>, _>>()?;
    let is_complete = chats.len() as i64 <= limit;
    chats.truncate(limit as usize);
    Ok(ChatChanges { chats, as_of, is_complete })
}

pub fn chat_counts(connection: &Connection, scope: &ChatScope) -> AppResult<ChatCounts> {
    let mut statement = connection.prepare(&format!(
        "SELECT state, COUNT(*) FROM chats \
         WHERE (?1 IS NULL OR workspace_id = ?1) AND (?2 IS NULL OR project_id = ?2) AND {MAIN_CHATS} GROUP BY state"
    ))?;
    let rows = statement
        .query_map(params![scope.workspace_id, scope.project_id], |row| {
            Ok((ChatState::parse(&row.get::<_, String>(0)?), row.get::<_, i64>(1)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let mut counts: ChatCounts = ALL_STATES.iter().map(|state| (*state, 0)).collect();
    for (state, count) in rows {
        *counts.entry(state).or_default() += count;
    }
    Ok(counts)
}

impl Hive {
    pub fn list_chats_page(&self, query: &ChatPageQuery) -> AppResult<ChatPage> {
        chat_page(&self.db().connection(), query)
    }

    pub fn chat_counts(&self, scope: &ChatScope) -> AppResult<ChatCounts> {
        chat_counts(&self.db().connection(), scope)
    }

    pub fn list_chats_changed(&self, query: &ChatChangesQuery) -> AppResult<ChatChanges> {
        chat_changes(&self.db().connection(), query, now_millis())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::chats::{AgentCommand, ChatOptions, PermissionMode, update_branch, update_options, update_title};
    use crate::db::Db;

    fn seeded() -> Db {
        let db = Db::open_in_memory().unwrap();
        db.connection()
            .execute_batch(
                "INSERT INTO workspaces (id, name, position) VALUES ('w1', 'One', 0), ('w2', 'Two', 1); \
                 INSERT INTO projects (id, workspace_id, path, name) VALUES ('p1', 'w1', '/p1', 'p1'), \
                 ('p2', 'w1', '/p2', 'p2'), ('p3', 'w2', '/p3', 'p3');",
            )
            .unwrap();
        db
    }

    fn insert(connection: &Connection, id: &str, project_id: &str, state: ChatState, updated_at: i64) {
        connection
            .execute(
                "INSERT INTO chats (id, workspace_id, project_id, provider, command, model, effort, session_id, \
                 title, state, created_at, updated_at) SELECT ?1, workspace_id, id, 'Claude Code', 'claude', \
                 'default', '', ?1, ?1, ?3, ?4, ?4 FROM projects WHERE id = ?2",
                params![id, project_id, state.as_str(), updated_at],
            )
            .unwrap();
    }

    fn ids(page: &ChatPage) -> Vec<&str> {
        page.chats.iter().map(|chat| chat.id.as_str()).collect()
    }

    fn page(connection: &Connection, cursor: Option<&String>, limit: i64) -> ChatPage {
        let query = ChatPageQuery { cursor: cursor.cloned(), limit: Some(limit), ..ChatPageQuery::default() };
        chat_page(connection, &query).unwrap()
    }

    #[test]
    fn pages_newest_activity_first_with_ties_broken_by_id_until_the_cursor_runs_out() {
        let db = seeded();
        let connection = db.connection();
        for (id, updated_at) in [("a", 10), ("b", 30), ("c", 20), ("d", 20), ("e", 5)] {
            insert(&connection, id, "p1", ChatState::Done, updated_at);
        }
        let first = page(&connection, None, 2);
        assert_eq!(ids(&first), ["b", "d"]);
        let second = page(&connection, first.next_cursor.as_ref(), 2);
        assert_eq!(ids(&second), ["c", "a"]);
        let last = page(&connection, second.next_cursor.as_ref(), 2);
        assert_eq!(ids(&last), ["e"]);
        assert_eq!(last.next_cursor, None);
    }

    #[test]
    fn keeps_the_next_page_stable_when_newer_chats_arrive_between_pages() {
        let db = seeded();
        let connection = db.connection();
        for (id, updated_at) in [("a", 1), ("b", 2), ("c", 3), ("d", 4)] {
            insert(&connection, id, "p1", ChatState::Done, updated_at);
        }
        let first = page(&connection, None, 2);
        insert(&connection, "fresh", "p1", ChatState::Done, 99);
        let second = page(&connection, first.next_cursor.as_ref(), 2);
        assert_eq!([ids(&first), ids(&second)].concat(), ["d", "c", "b", "a"]);
        assert_eq!(second.next_cursor, None);
    }

    #[test]
    fn clamps_the_limit_between_one_and_one_hundred_and_defaults_to_thirty() {
        let db = seeded();
        let connection = db.connection();
        for index in 0..120 {
            insert(&connection, &format!("chat-{index:03}"), "p1", ChatState::Review, index);
        }
        assert_eq!(page(&connection, None, 0).chats.len(), 1);
        assert_eq!(page(&connection, None, -5).chats.len(), 1);
        assert_eq!(page(&connection, None, 500).chats.len(), 100);
        assert_eq!(chat_page(&connection, &ChatPageQuery::default()).unwrap().chats.len(), 30);
    }

    #[test]
    fn filters_by_state_and_scope() {
        let db = seeded();
        let connection = db.connection();
        insert(&connection, "running-p1", "p1", ChatState::Running, 1);
        insert(&connection, "asking-p2", "p2", ChatState::Question, 2);
        insert(&connection, "done-p2", "p2", ChatState::Done, 3);
        insert(&connection, "running-p3", "p3", ChatState::Running, 4);
        let active = vec![ChatState::Running, ChatState::Question];
        let in_workspace =
            ChatPageQuery { workspace_id: Some("w1".into()), states: Some(active.clone()), ..ChatPageQuery::default() };
        assert_eq!(ids(&chat_page(&connection, &in_workspace).unwrap()), ["asking-p2", "running-p1"]);
        let in_project = ChatPageQuery { project_id: Some("p2".into()), ..ChatPageQuery::default() };
        assert_eq!(ids(&chat_page(&connection, &in_project).unwrap()), ["done-p2", "asking-p2"]);
        let everywhere = ChatPageQuery { states: Some(active), ..ChatPageQuery::default() };
        assert_eq!(ids(&chat_page(&connection, &everywhere).unwrap()), ["running-p3", "asking-p2", "running-p1"]);
        let nothing = ChatPageQuery { states: Some(Vec::new()), ..ChatPageQuery::default() };
        assert!(chat_page(&connection, &nothing).is_err());
    }

    #[test]
    fn rejects_cursors_it_did_not_hand_out() {
        let db = seeded();
        let connection = db.connection();
        for forged in ["not base64!", "bm8tc2VwYXJhdG9y", "eDpjaGF0"] {
            let query = ChatPageQuery { cursor: Some(forged.into()), ..ChatPageQuery::default() };
            assert!(chat_page(&connection, &query).is_err(), "{forged}");
        }
        let cursor = PageCursor { updated_at: 42, id: "a:b".into() };
        assert_eq!(PageCursor::decoded(&cursor.encoded()).unwrap(), cursor);
    }

    #[test]
    fn counts_every_state_in_scope_including_empty_ones() {
        let db = seeded();
        let connection = db.connection();
        insert(&connection, "a", "p1", ChatState::Done, 1);
        insert(&connection, "b", "p1", ChatState::Done, 2);
        insert(&connection, "c", "p2", ChatState::Permission, 3);
        insert(&connection, "d", "p3", ChatState::Failed, 4);
        let workspace = chat_counts(&connection, &ChatScope { workspace_id: Some("w1".into()), project_id: None });
        let expected = serde_json::json!({"running": 0, "permission": 1, "question": 0, "review": 0, "failed": 0,
            "done": 2});
        assert_eq!(serde_json::to_value(workspace.unwrap()).unwrap(), expected);
        let project = chat_counts(&connection, &ChatScope { workspace_id: None, project_id: Some("p3".into()) });
        assert_eq!(project.unwrap()[&ChatState::Failed], 1);
        let all = chat_counts(&connection, &ChatScope::default()).unwrap();
        assert_eq!(all.values().sum::<i64>(), 4);
    }

    fn changes(connection: &Connection, since: i64, limit: Option<i64>) -> ChatChanges {
        let query = ChatChangesQuery { since, limit, ..ChatChangesQuery::default() };
        chat_changes(connection, &query, 1_000).unwrap()
    }

    #[test]
    fn lists_chats_whose_state_or_user_messages_changed_since_a_moment_newest_first() {
        let db = seeded();
        let connection = db.connection();
        for (id, updated_at) in [("old", 100), ("moved", 500), ("edge", 400), ("fresh", 900)] {
            insert(&connection, id, "p1", ChatState::Done, updated_at);
        }
        connection.execute("UPDATE chats SET last_user_message_at = 700 WHERE id = 'old'", []).unwrap();
        let changed = changes(&connection, 400, None);
        assert_eq!(
            changed.chats.iter().map(|chat| chat.id.as_str()).collect::<Vec<_>>(),
            ["fresh", "moved", "edge", "old"]
        );
        assert_eq!((changed.as_of, changed.is_complete), (1_000, true));
        assert!(changes(&connection, 950, None).chats.is_empty());
    }

    #[test]
    fn marks_changes_incomplete_past_the_limit_or_when_the_gap_is_too_old() {
        let db = seeded();
        let connection = db.connection();
        for (id, updated_at) in [("a", 10), ("b", 20), ("c", 30)] {
            insert(&connection, id, "p1", ChatState::Review, updated_at);
        }
        let limited = changes(&connection, 0, Some(2));
        assert_eq!((limited.chats.len(), limited.is_complete), (2, false));
        let query = ChatChangesQuery { since: 0, ..ChatChangesQuery::default() };
        let stale = chat_changes(&connection, &query, MAX_CHANGES_GAP_MS + 1).unwrap();
        assert_eq!((stale.chats.len(), stale.is_complete, stale.as_of), (0, false, MAX_CHANGES_GAP_MS + 1));
    }

    #[test]
    fn scopes_changes_to_a_workspace_or_project() {
        let db = seeded();
        let connection = db.connection();
        insert(&connection, "here", "p2", ChatState::Running, 50);
        insert(&connection, "there", "p3", ChatState::Running, 60);
        let in_workspace =
            ChatChangesQuery { since: 0, workspace_id: Some("w1".into()), ..ChatChangesQuery::default() };
        let scoped = chat_changes(&connection, &in_workspace, 1_000).unwrap();
        assert_eq!(scoped.chats.iter().map(|chat| chat.id.as_str()).collect::<Vec<_>>(), ["here"]);
    }

    #[test]
    fn lists_chats_renamed_or_reconfigured_since_a_moment() {
        let db = seeded();
        let connection = db.connection();
        for id in ["renamed", "reconfigured", "rebranched", "untouched"] {
            insert(&connection, id, "p1", ChatState::Done, 100);
        }
        assert!(changes(&connection, 200, None).chats.is_empty());
        update_title(&connection, "renamed", "A better name").unwrap();
        update_branch(&connection, "rebranched", Some("exarch/new")).unwrap();
        let options = ChatOptions {
            command: AgentCommand::Claude,
            model: "opus".into(),
            effort: "max".into(),
            permission_mode: PermissionMode::Plan,
            is_fast_mode: false,
            is_ultracode: false,
            agent: String::new(),
        };
        update_options(&connection, "reconfigured", &options).unwrap();
        let mut changed: Vec<String> = changes(&connection, 200, None).chats.into_iter().map(|chat| chat.id).collect();
        changed.sort();
        assert_eq!(changed, ["rebranched", "reconfigured", "renamed"]);
    }
}
