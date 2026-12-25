use std::fs::File;
use std::io::{BufRead, BufReader, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;

use rusqlite::{Connection, Row, params};

use crate::chat_search::MatchedIn;
use crate::chats::ChatState;
use crate::db::now_millis;
use crate::error::AppResult;
use crate::hive::Hive;
use crate::protocol::{AgentEvent, LineEvent, Source, StreamParser};
use crate::transcripts;

const INDEX_POLL: Duration = Duration::from_secs(5);
const MID_TURN_STATES: [ChatState; 3] = [ChatState::Running, ChatState::Permission, ChatState::Question];

struct Progress {
    session_id: String,
    transcript_path: Option<String>,
    indexed_bytes: u64,
}

struct StaleChat {
    id: String,
    session_id: String,
    title: String,
    progress: Option<Progress>,
}

struct SearchRow {
    line_id: Option<String>,
    kind: MatchedIn,
    body: String,
}

#[derive(Default)]
struct TranscriptUpdate {
    path: Option<PathBuf>,
    start: u64,
    end: u64,
    rows: Vec<SearchRow>,
}

fn stale_chats_sql() -> String {
    let mid_turn: Vec<String> = MID_TURN_STATES.iter().map(|state| format!("'{}'", state.as_str())).collect();
    format!(
        "SELECT chats.id, chats.session_id, chats.title, progress.session_id, progress.transcript_path, \
         progress.indexed_bytes FROM chats LEFT JOIN chat_search_progress progress ON progress.chat_id = chats.id \
         WHERE chats.parent_chat_id IS NULL AND (progress.chat_id IS NULL OR chats.state IN ({}) \
         OR MAX(chats.updated_at, chats.changed_at, chats.last_user_message_at) >= progress.indexed_at)",
        mid_turn.join(", ")
    )
}

fn stale_chat_from_row(row: &Row<'_>) -> rusqlite::Result<StaleChat> {
    let progress_session: Option<String> = row.get(3)?;
    let progress = match progress_session {
        Some(session_id) => {
            Some(Progress { session_id, transcript_path: row.get(4)?, indexed_bytes: row.get::<_, i64>(5)? as u64 })
        }
        None => None,
    };
    Ok(StaleChat { id: row.get(0)?, session_id: row.get(1)?, title: row.get(2)?, progress })
}

fn stale_chats(connection: &Connection) -> AppResult<Vec<StaleChat>> {
    let mut statement = connection.prepare(&stale_chats_sql())?;
    let stale = statement.query_map([], stale_chat_from_row)?.collect::<Result<Vec<_>, _>>()?;
    Ok(stale)
}

fn file_length(path: &Path) -> Option<u64> {
    std::fs::metadata(path).ok().filter(|metadata| metadata.is_file()).map(|metadata| metadata.len())
}

fn resumed_transcript(chat: &StaleChat) -> Option<(PathBuf, u64)> {
    let progress = chat.progress.as_ref().filter(|progress| progress.session_id == chat.session_id)?;
    let path = PathBuf::from(progress.transcript_path.as_ref()?);
    let has_shrunk = file_length(&path)? < progress.indexed_bytes;
    Some((path, if has_shrunk { 0 } else { progress.indexed_bytes }))
}

fn searchable_rows(parser: &mut StreamParser, line: &str) -> Vec<SearchRow> {
    parser.parse_line_events(line).into_iter().filter_map(searchable_row).collect()
}

fn searchable_row(line_event: LineEvent) -> Option<SearchRow> {
    let (kind, body) = match line_event.event {
        AgentEvent::UserText { text, .. } => (MatchedIn::User, text),
        AgentEvent::Text { text, .. } => (MatchedIn::Agent, text),
        _ => return None,
    };
    let has_words = !body.trim().is_empty();
    has_words.then_some(SearchRow { line_id: line_event.line_id, kind, body })
}

fn rows_after(path: &Path, start: u64) -> AppResult<(Vec<SearchRow>, u64)> {
    let mut file = File::open(path)?;
    file.seek(SeekFrom::Start(start))?;
    let mut reader = BufReader::new(file);
    let mut parser = StreamParser::new(Source::Transcript);
    let mut rows = Vec::new();
    let mut end = start;
    let mut line = Vec::new();
    while reader.read_until(b'\n', &mut line)? > 0 && line.ends_with(b"\n") {
        end += line.len() as u64;
        rows.extend(searchable_rows(&mut parser, String::from_utf8_lossy(&line).trim_end()));
        line.clear();
    }
    Ok((rows, end))
}

fn transcript_update(chat: &StaleChat) -> AppResult<TranscriptUpdate> {
    let located = resumed_transcript(chat).or_else(|| transcripts::find(&chat.session_id).map(|path| (path, 0)));
    let Some((path, start)) = located else {
        return Ok(TranscriptUpdate::default());
    };
    let (rows, end) = rows_after(&path, start)?;
    Ok(TranscriptUpdate { path: Some(path), start, end, rows })
}

fn insert_row(connection: &Connection, chat_id: &str, row: &SearchRow) -> AppResult<()> {
    connection.execute(
        "INSERT INTO chat_search_rows (chat_id, line_id, kind, body) VALUES (?1, ?2, ?3, ?4)",
        params![chat_id, row.line_id, row.kind.as_str(), row.body],
    )?;
    Ok(())
}

fn store_update(
    connection: &Connection,
    chat: &StaleChat,
    update: &TranscriptUpdate,
    indexed_at: i64,
) -> AppResult<()> {
    let transaction = connection.unchecked_transaction()?;
    transaction.execute(
        "DELETE FROM chat_search_rows WHERE chat_id = ?1 AND (?2 OR kind = ?3)",
        params![chat.id, update.start == 0, MatchedIn::Title.as_str()],
    )?;
    let title = SearchRow { line_id: None, kind: MatchedIn::Title, body: chat.title.clone() };
    for row in std::iter::once(&title).chain(&update.rows) {
        insert_row(&transaction, &chat.id, row)?;
    }
    transaction.execute(
        "INSERT INTO chat_search_progress (chat_id, session_id, transcript_path, indexed_bytes, indexed_at) \
         VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (chat_id) DO UPDATE SET session_id = excluded.session_id, \
         transcript_path = excluded.transcript_path, indexed_bytes = excluded.indexed_bytes, \
         indexed_at = excluded.indexed_at",
        params![
            chat.id,
            chat.session_id,
            update.path.as_ref().map(|path| path.to_string_lossy().into_owned()),
            update.end as i64,
            indexed_at
        ],
    )?;
    transaction.commit()?;
    Ok(())
}

fn index_chat(hive: &Hive, chat: &StaleChat) -> AppResult<()> {
    let indexed_at = now_millis();
    let update = transcript_update(chat)?;
    store_update(&hive.db().connection(), chat, &update, indexed_at)
}

impl Hive {
    pub fn start_search_indexer(&self) {
        let hive = self.clone();
        thread::spawn(move || {
            loop {
                hive.index_stale_chats();
                thread::sleep(INDEX_POLL);
            }
        });
    }

    pub(crate) fn index_stale_chats(&self) {
        let Ok(stale) = stale_chats(&self.db().connection()) else { return };
        for chat in &stale {
            let _ = index_chat(self, chat);
        }
    }
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use super::*;
    use crate::chat_search::{ChatSearchPage, ChatSearchQuery};
    use crate::chats::update_title;
    use crate::db::new_id;

    const USER_LINE: &str =
        r#"{"type":"user","uuid":"u1","message":{"role":"user","content":"find the flaky checkout test"}}"#;
    const AGENT_LINE: &str = r#"{"type":"assistant","uuid":"a1","message":{"id":"m1","content":[{"type":"text","text":"The checkout test races the payment mock"}]}}"#;
    const TOOL_LINE: &str = r#"{"type":"assistant","uuid":"a2","message":{"id":"m1","content":[{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"grep zanzibar"}}]}}"#;
    const RESULT_LINE: &str = r#"{"type":"user","uuid":"u2","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":"zanzibar output"}]}}"#;
    const SUMMARY_LINE: &str = r#"{"type":"user","uuid":"u4","isCompactSummary":true,"message":{"role":"user","content":"The walrus work so far"}}"#;
    const NOTE_LINE: &str = r#"{"type":"user","uuid":"u5","origin":{"kind":"task-notification"},"message":{"role":"user","content":"<task-notification>walrus</task-notification>"}}"#;
    const LATER_LINE: &str =
        r#"{"type":"user","uuid":"u3","message":{"role":"user","content":"now retry the quokka migration"}}"#;

    struct Scratch {
        hive: Hive,
        transcript: PathBuf,
    }

    fn scratch(lines: &[&str]) -> Scratch {
        let folder = std::env::temp_dir().join(format!("exarch-search-{}", new_id()));
        std::fs::create_dir_all(&folder).unwrap();
        let transcript = folder.join("session.jsonl");
        std::fs::write(&transcript, lines.iter().map(|line| format!("{line}\n")).collect::<String>()).unwrap();
        let hive = Hive::in_memory(&folder).unwrap();
        hive.db()
            .connection()
            .execute_batch(&format!(
                "INSERT INTO projects (id, workspace_id, path, name) SELECT 'p', id, '/p', 'p' FROM workspaces; \
                 INSERT INTO chats (id, workspace_id, project_id, provider, command, model, effort, session_id, \
                 title, state, created_at, updated_at) SELECT 'c', workspace_id, id, 'Claude Code', 'claude', \
                 'default', '', 's', 'Checkout flake', 'review', 1, 1 FROM projects WHERE id = 'p'; \
                 INSERT INTO chat_search_progress (chat_id, session_id, transcript_path, indexed_bytes, indexed_at) \
                 VALUES ('c', 's', '{}', 0, 0);",
                transcript.display()
            ))
            .unwrap();
        Scratch { hive, transcript }
    }

    fn search(hive: &Hive, text: &str) -> ChatSearchPage {
        hive.search_chats(&ChatSearchQuery { query: text.into(), ..ChatSearchQuery::default() }).unwrap()
    }

    fn line_ids(hive: &Hive, text: &str) -> Vec<Option<String>> {
        search(hive, text).hits.into_iter().map(|hit| hit.line_id).collect()
    }

    fn indexed_rows(hive: &Hive) -> i64 {
        hive.db().connection().query_row("SELECT COUNT(*) FROM chat_search_rows", [], |row| row.get(0)).unwrap()
    }

    fn append(transcript: &Path, text: &str) {
        std::fs::OpenOptions::new().append(true).open(transcript).unwrap().write_all(text.as_bytes()).unwrap();
    }

    fn mark_active(hive: &Hive) {
        hive.db().connection().execute("UPDATE chats SET updated_at = ?1", [now_millis() + 1]).unwrap();
    }

    #[test]
    fn indexes_prompts_and_replies_but_not_tool_calls_their_output_or_automatic_text() {
        let Scratch { hive, .. } = scratch(&[USER_LINE, AGENT_LINE, TOOL_LINE, RESULT_LINE, SUMMARY_LINE, NOTE_LINE]);
        hive.index_stale_chats();
        assert_eq!(line_ids(&hive, "flaky"), [Some("u1".to_string())]);
        assert_eq!(line_ids(&hive, "payment mock"), [Some("a1".to_string())]);
        assert!(search(&hive, "zanzibar").hits.is_empty());
        assert!(search(&hive, "walrus").hits.is_empty());
        assert_eq!(indexed_rows(&hive), 3);
    }

    #[test]
    fn reads_only_whole_lines_appended_since_the_last_pass() {
        let Scratch { hive, transcript } = scratch(&[USER_LINE]);
        hive.index_stale_chats();
        let (head, tail) = LATER_LINE.split_at(40);
        append(&transcript, head);
        mark_active(&hive);
        hive.index_stale_chats();
        assert!(search(&hive, "quokka").hits.is_empty());
        append(&transcript, &format!("{tail}\n"));
        mark_active(&hive);
        hive.index_stale_chats();
        assert_eq!(line_ids(&hive, "quokka"), [Some("u3".to_string())]);
        assert_eq!(indexed_rows(&hive), 3);
    }

    #[test]
    fn skips_chats_with_no_activity_since_their_last_pass() {
        let Scratch { hive, transcript } = scratch(&[USER_LINE]);
        hive.index_stale_chats();
        append(&transcript, &format!("{LATER_LINE}\n"));
        hive.index_stale_chats();
        assert!(search(&hive, "quokka").hits.is_empty());
        hive.db().connection().execute("UPDATE chats SET state = 'running'", []).unwrap();
        hive.index_stale_chats();
        assert_eq!(line_ids(&hive, "quokka"), [Some("u3".to_string())]);
    }

    #[test]
    fn follows_renames_and_starts_over_when_the_transcript_shrinks() {
        let Scratch { hive, transcript } = scratch(&[USER_LINE, AGENT_LINE]);
        hive.index_stale_chats();
        update_title(&hive.db().connection(), "c", "Payments triage").unwrap();
        mark_active(&hive);
        hive.index_stale_chats();
        assert_eq!(line_ids(&hive, "triage"), [None]);
        assert!(search(&hive, "checkout flake").hits.iter().all(|hit| hit.line_id.is_some()));
        std::fs::write(&transcript, format!("{LATER_LINE}\n")).unwrap();
        mark_active(&hive);
        hive.index_stale_chats();
        assert!(search(&hive, "flaky").hits.is_empty());
        assert_eq!(line_ids(&hive, "quokka"), [Some("u3".to_string())]);
        assert_eq!(indexed_rows(&hive), 2);
    }
}
