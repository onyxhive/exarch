use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

use crate::chats::{self, Chat};
use crate::error::{AppError, AppResult};
use crate::hive::Hive;

const DEFAULT_SEARCH_LIMIT: i64 = 20;
const MIN_SEARCH_LIMIT: i64 = 1;
const MAX_SEARCH_LIMIT: i64 = 50;
const MAX_QUERY_CHARS: usize = 200;
const MAX_QUERY_TERMS: usize = 12;
const MIN_PREFIX_CHARS: usize = 2;
const MAX_CURSOR_OFFSET: i64 = 10_000;
const SNIPPET_WORDS_BEFORE: usize = 6;
const SNIPPET_WORDS: usize = 20;
const SNIPPET_ELLIPSIS: &str = "…";
const TITLE_WEIGHT: f64 = 2.0;

const BEST_ROW_PER_CHAT: &str = "\
    WITH matched AS MATERIALIZED ( \
        SELECT rowid AS row_id, bm25(chat_search) AS relevance FROM chat_search WHERE chat_search MATCH ?1 \
    ), best AS ( \
        SELECT rows.id AS row_id, rows.chat_id, \
        MIN(matched.relevance * CASE rows.kind WHEN 'title' THEN ?2 ELSE 1.0 END) AS score \
        FROM matched JOIN chat_search_rows rows ON rows.id = matched.row_id GROUP BY rows.chat_id \
    ) \
    SELECT best.row_id FROM best JOIN chats ON chats.id = best.chat_id \
    WHERE ?5 IS NULL OR chats.workspace_id = ?5 \
    ORDER BY best.score, chats.updated_at DESC, chats.id LIMIT ?3 OFFSET ?4";

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChatSearchQuery {
    pub query: String,
    pub workspace_id: Option<String>,
    pub limit: Option<i64>,
    pub cursor: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum MatchedIn {
    Title,
    User,
    Agent,
}

impl MatchedIn {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            MatchedIn::Title => "title",
            MatchedIn::User => "user",
            MatchedIn::Agent => "agent",
        }
    }

    fn parse(text: &str) -> MatchedIn {
        match text {
            "title" => MatchedIn::Title,
            "user" => MatchedIn::User,
            _ => MatchedIn::Agent,
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ChatSearchHit {
    pub chat: Chat,
    pub matched_in: MatchedIn,
    pub line_id: Option<String>,
    pub snippet: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ChatSearchPage {
    pub hits: Vec<ChatSearchHit>,
    pub next_cursor: Option<String>,
}

fn quoted_term(term: &str) -> String {
    let quoted = format!("\"{}\"", term.replace('"', "\"\""));
    if term.chars().count() < MIN_PREFIX_CHARS {
        return quoted;
    }
    format!("{quoted}*")
}

fn match_expression(query: &str) -> AppResult<Option<String>> {
    if query.chars().count() > MAX_QUERY_CHARS {
        return Err(AppError::Invalid(format!("search text is longer than {MAX_QUERY_CHARS} characters")));
    }
    let phrases: Vec<String> = query
        .split_whitespace()
        .filter(|term| term.chars().any(char::is_alphanumeric))
        .take(MAX_QUERY_TERMS)
        .map(quoted_term)
        .collect();
    Ok((!phrases.is_empty()).then(|| phrases.join(" ")))
}

fn search_limit(requested: Option<i64>) -> i64 {
    requested.unwrap_or(DEFAULT_SEARCH_LIMIT).clamp(MIN_SEARCH_LIMIT, MAX_SEARCH_LIMIT)
}

fn decoded_offset(cursor: &str) -> AppResult<i64> {
    cursor
        .parse()
        .ok()
        .filter(|offset| (0..=MAX_CURSOR_OFFSET).contains(offset))
        .ok_or_else(|| AppError::Invalid("the cursor is not one this hive handed out".into()))
}

struct SearchWindow<'a> {
    expression: &'a str,
    workspace_id: Option<&'a str>,
    limit: i64,
    offset: i64,
}

fn best_rows(connection: &Connection, window: &SearchWindow<'_>) -> AppResult<Vec<i64>> {
    let mut statement = connection.prepare(BEST_ROW_PER_CHAT)?;
    let bound = params![window.expression, TITLE_WEIGHT, window.limit, window.offset, window.workspace_id];
    let row_ids = statement.query_map(bound, |row| row.get(0))?.collect::<Result<Vec<i64>, _>>()?;
    Ok(row_ids)
}

fn tokens_of(text: &str) -> impl Iterator<Item = String> + '_ {
    text.split(|character: char| !character.is_alphanumeric()).filter(|token| !token.is_empty()).map(str::to_lowercase)
}

fn snippet_of(body: &str, query: &str) -> String {
    let terms: Vec<String> = tokens_of(query).collect();
    let words: Vec<&str> = body.split_whitespace().collect();
    let is_match = |word: &&str| tokens_of(word).any(|token| terms.iter().any(|term| token.starts_with(term.as_str())));
    let first_match = words.iter().position(is_match).unwrap_or(0);
    let start = first_match.saturating_sub(SNIPPET_WORDS_BEFORE);
    let end = (start + SNIPPET_WORDS).min(words.len());
    let lead = if start > 0 { SNIPPET_ELLIPSIS } else { "" };
    let tail = if end < words.len() { SNIPPET_ELLIPSIS } else { "" };
    format!("{lead}{}{tail}", words[start..end].join(" "))
}

fn hit(connection: &Connection, query: &str, row_id: i64) -> AppResult<ChatSearchHit> {
    let (chat_id, kind, line_id, body): (String, String, Option<String>, String) = connection.query_row(
        "SELECT chat_id, kind, line_id, body FROM chat_search_rows WHERE id = ?1",
        [row_id],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
    )?;
    let chat = chats::chat(connection, &chat_id)?;
    Ok(ChatSearchHit { chat, matched_in: MatchedIn::parse(&kind), line_id, snippet: snippet_of(&body, query) })
}

pub fn search_chats(connection: &Connection, query: &ChatSearchQuery) -> AppResult<ChatSearchPage> {
    let offset = query.cursor.as_deref().map(decoded_offset).transpose()?.unwrap_or(0);
    let limit = search_limit(query.limit);
    let Some(expression) = match_expression(&query.query)? else {
        return Ok(ChatSearchPage { hits: Vec::new(), next_cursor: None });
    };
    let window =
        SearchWindow { expression: &expression, workspace_id: query.workspace_id.as_deref(), limit: limit + 1, offset };
    let mut row_ids = best_rows(connection, &window)?;
    let has_more = row_ids.len() as i64 > limit;
    row_ids.truncate(limit as usize);
    let hits = row_ids.iter().map(|row_id| hit(connection, &query.query, *row_id)).collect::<AppResult<Vec<_>>>()?;
    Ok(ChatSearchPage { hits, next_cursor: has_more.then(|| (offset + limit).to_string()) })
}

impl Hive {
    pub fn search_chats(&self, query: &ChatSearchQuery) -> AppResult<ChatSearchPage> {
        search_chats(&self.db().connection(), query)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Db;

    fn seeded() -> Db {
        let db = Db::open_in_memory().unwrap();
        db.connection()
            .execute_batch(
                "INSERT INTO workspaces (id, name, position) VALUES ('w', 'W', 0); \
                 INSERT INTO projects (id, workspace_id, path, name) VALUES ('p', 'w', '/p', 'p');",
            )
            .unwrap();
        db
    }

    fn add_chat(connection: &Connection, id: &str, title: &str, updated_at: i64) {
        connection
            .execute(
                "INSERT INTO chats (id, workspace_id, project_id, provider, command, model, effort, session_id, \
                 title, state, created_at, updated_at) VALUES (?1, 'w', 'p', 'Claude Code', 'claude', 'default', '', \
                 ?1, ?2, 'done', ?3, ?3)",
                params![id, title, updated_at],
            )
            .unwrap();
        add_row(connection, id, None, MatchedIn::Title, title);
    }

    fn add_row(connection: &Connection, chat_id: &str, line_id: Option<&str>, kind: MatchedIn, body: &str) {
        connection
            .execute(
                "INSERT INTO chat_search_rows (chat_id, line_id, kind, body) VALUES (?1, ?2, ?3, ?4)",
                params![chat_id, line_id, kind.as_str(), body],
            )
            .unwrap();
    }

    fn search(connection: &Connection, text: &str) -> ChatSearchPage {
        search_chats(connection, &ChatSearchQuery { query: text.into(), ..ChatSearchQuery::default() }).unwrap()
    }

    fn chat_ids(page: &ChatSearchPage) -> Vec<&str> {
        page.hits.iter().map(|hit| hit.chat.id.as_str()).collect()
    }

    #[test]
    fn finds_one_best_message_per_chat_with_its_line_and_a_snippet() {
        let db = seeded();
        let connection = db.connection();
        add_chat(&connection, "a", "Refactor billing", 1);
        add_row(&connection, "a", Some("u1"), MatchedIn::User, "please look at the invoice rounding");
        add_row(&connection, "a", Some("a1"), MatchedIn::Agent, "The invoice rounding bug lives in totals.rs");
        add_chat(&connection, "b", "Unrelated", 2);
        add_row(&connection, "b", Some("u2"), MatchedIn::User, "fix the login form");
        let page = search(&connection, "invoice rounding");
        assert_eq!(chat_ids(&page), ["a"]);
        let hit = &page.hits[0];
        assert!(matches!(hit.line_id.as_deref(), Some("u1" | "a1")), "{hit:?}");
        assert!(hit.snippet.contains("invoice rounding"), "{}", hit.snippet);
        assert_eq!(page.next_cursor, None);
    }

    #[test]
    fn cuts_a_one_line_snippet_around_the_first_matching_word() {
        let words: Vec<String> = (0..40).map(|index| format!("w{index}")).collect();
        let mut body = words.join(" ");
        body = body.replace("w20", "Deploy_Script,\n");
        let snippet = snippet_of(&body, "script");
        assert!(snippet.starts_with("…w14 w15"), "{snippet}");
        assert!(snippet.contains("Deploy_Script,"), "{snippet}");
        assert!(snippet.ends_with("w33…"), "{snippet}");
        assert_eq!(snippet_of("short reply", "nothing"), "short reply");
    }

    #[test]
    fn ranks_a_title_match_above_a_passing_mention() {
        let db = seeded();
        let connection = db.connection();
        add_chat(&connection, "mention", "Misc cleanup", 5);
        add_row(&connection, "mention", Some("m1"), MatchedIn::Agent, "also touched the websocket retry code a bit");
        add_chat(&connection, "titled", "Websocket retry", 1);
        let page = search(&connection, "websocket");
        assert_eq!(chat_ids(&page), ["titled", "mention"]);
        assert_eq!((page.hits[0].matched_in, page.hits[0].line_id.as_deref()), (MatchedIn::Title, None));
    }

    #[test]
    fn matches_words_by_their_start_and_ignores_case_and_accents() {
        let db = seeded();
        let connection = db.connection();
        add_chat(&connection, "a", "Café ordering", 1);
        add_row(&connection, "a", Some("u1"), MatchedIn::User, "load_chat_history_page is slow");
        assert_eq!(chat_ids(&search(&connection, "CAFE")), ["a"]);
        assert_eq!(chat_ids(&search(&connection, "load_chat_hist")), ["a"]);
        assert_eq!(chat_ids(&search(&connection, "ord")), ["a"]);
        assert!(search(&connection, "orders").hits.is_empty());
    }

    #[test]
    fn treats_search_syntax_as_plain_words() {
        let db = seeded();
        let connection = db.connection();
        add_chat(&connection, "a", "Quote \"handling\" AND NOT (near) stuff*", 1);
        for text in ["\"", "AND", "NOT near", "(", "stuff*", "a:b", "NEAR(a b)", "-", "^x", "\"\"\"", "{col}: x"] {
            let query = ChatSearchQuery { query: text.into(), ..ChatSearchQuery::default() };
            assert!(search_chats(&connection, &query).is_ok(), "{text}");
        }
        assert_eq!(chat_ids(&search(&connection, "\"handling\"")), ["a"]);
        assert_eq!(chat_ids(&search(&connection, "AND NOT")), ["a"]);
        assert!(search(&connection, "  ").hits.is_empty());
        assert!(search(&connection, "?!").hits.is_empty());
    }

    #[test]
    fn pages_through_hits_until_the_cursor_runs_out() {
        let db = seeded();
        let connection = db.connection();
        for index in 0..5 {
            add_chat(&connection, &format!("chat-{index}"), "deploy notes", index);
        }
        let first = search_chats(
            &connection,
            &ChatSearchQuery { query: "deploy".into(), limit: Some(2), ..ChatSearchQuery::default() },
        )
        .unwrap();
        let mut seen = chat_ids(&first).into_iter().map(String::from).collect::<Vec<_>>();
        let mut cursor = first.next_cursor;
        while let Some(next) = cursor {
            let page = search_chats(
                &connection,
                &ChatSearchQuery {
                    query: "deploy".into(),
                    limit: Some(2),
                    cursor: Some(next),
                    ..ChatSearchQuery::default()
                },
            )
            .unwrap();
            seen.extend(chat_ids(&page).into_iter().map(String::from));
            cursor = page.next_cursor;
        }
        assert_eq!(seen, ["chat-4", "chat-3", "chat-2", "chat-1", "chat-0"]);
    }

    #[test]
    fn narrows_hits_to_one_workspace_when_asked() {
        let db = seeded();
        let connection = db.connection();
        connection
            .execute_batch(
                "INSERT INTO workspaces (id, name, position) VALUES ('w2', 'W2', 1); \
                 INSERT INTO projects (id, workspace_id, path, name) VALUES ('p2', 'w2', '/p2', 'p2');",
            )
            .unwrap();
        add_chat(&connection, "here", "Release checklist", 1);
        add_chat(&connection, "there", "Release notes", 2);
        connection.execute("UPDATE chats SET workspace_id = 'w2', project_id = 'p2' WHERE id = 'there'", []).unwrap();
        let scoped =
            ChatSearchQuery { query: "release".into(), workspace_id: Some("w".into()), ..ChatSearchQuery::default() };
        assert_eq!(chat_ids(&search_chats(&connection, &scoped).unwrap()), ["here"]);
        assert_eq!(chat_ids(&search(&connection, "release")), ["there", "here"]);
    }

    #[test]
    fn rejects_overlong_text_and_cursors_it_did_not_hand_out() {
        let db = seeded();
        let connection = db.connection();
        let long = ChatSearchQuery { query: "x".repeat(MAX_QUERY_CHARS + 1), ..ChatSearchQuery::default() };
        assert!(search_chats(&connection, &long).is_err());
        for cursor in ["-1", "later", "999999999"] {
            let query =
                ChatSearchQuery { query: "x".into(), cursor: Some(cursor.into()), ..ChatSearchQuery::default() };
            assert!(search_chats(&connection, &query).is_err(), "{cursor}");
        }
    }

    #[test]
    fn answers_search_calls_over_the_wire_and_refuses_unknown_arguments() {
        let hive = Hive::in_memory(&std::env::temp_dir()).unwrap();
        let empty = hive.dispatch("search_chats", &serde_json::json!({"query": "x"})).unwrap();
        assert_eq!(empty, serde_json::json!({"hits": [], "nextCursor": null}));
        for args in [serde_json::json!({}), serde_json::json!({"query": "x", "scope": "w"})] {
            assert!(hive.dispatch("search_chats", &args).unwrap_err().starts_with("invalid arguments"), "{args}");
        }
    }

    #[test]
    fn forgets_the_messages_of_chats_that_are_removed() {
        let db = seeded();
        let connection = db.connection();
        add_chat(&connection, "a", "Gone soon", 1);
        add_row(&connection, "a", Some("u1"), MatchedIn::User, "ephemeral words");
        connection.execute("DELETE FROM projects WHERE id = 'p'", []).unwrap();
        assert!(search(&connection, "ephemeral").hits.is_empty());
        let indexed: i64 = connection.query_row("SELECT COUNT(*) FROM chat_search", [], |row| row.get(0)).unwrap();
        assert_eq!(indexed, 0);
    }
}
