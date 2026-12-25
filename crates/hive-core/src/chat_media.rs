use std::collections::HashSet;
use std::fs::{File, Metadata};
use std::io::{ErrorKind, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::explorer::{is_secret_path, modified_millis};
use crate::hive::Hive;
use crate::protocol::{AgentEvent, LineEvent};

pub const MEDIA_MISSING: &str = "media-missing: this file is gone";
pub const MEDIA_TOO_BIG: &str = "media-too-big: this file is too big to show";
pub const MEDIA_UNSUPPORTED: &str = "media-unsupported: only image, video and HTML files can be shown";
pub const MEDIA_NOT_SHOWN: &str = "media-not-shown: no reply in this chat shows this file";
const MEDIA_CHANGED: &str = "the file changed while it was being read";
const MEBIBYTE: u64 = 1024 * 1024;
const PIECE_BYTES: u64 = 2 * MEBIBYTE;
const TRANSCRIPT_WAIT: Duration = Duration::from_secs(2);
const TRANSCRIPT_POLL_INTERVAL: Duration = Duration::from_millis(200);
const IMAGE_OPENING: &str = "![";
const HEX_DIGITS_PER_BYTE: usize = 2;

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChatMediaQuery {
    pub chat_id: String,
    pub path: String,
    pub offset: u64,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MediaPiece {
    pub media_type: &'static str,
    pub size: u64,
    pub modified: Option<i64>,
    pub data_base64: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum MediaKind {
    Image,
    Video,
    Html,
}

impl MediaKind {
    fn max_bytes(self) -> u64 {
        match self {
            MediaKind::Image => 20 * MEBIBYTE,
            MediaKind::Video => 50 * MEBIBYTE,
            MediaKind::Html => 10 * MEBIBYTE,
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct MediaFormat {
    kind: MediaKind,
    media_type: &'static str,
}

struct MediaFile {
    path: PathBuf,
    format: MediaFormat,
}

#[derive(Default)]
pub struct ShownMedia(Mutex<HashSet<(String, String)>>);

impl ShownMedia {
    fn locked(&self) -> MutexGuard<'_, HashSet<(String, String)>> {
        self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn contains(&self, query: &ChatMediaQuery) -> bool {
        self.locked().contains(&(query.chat_id.clone(), query.path.clone()))
    }

    fn remember(&self, query: &ChatMediaQuery) {
        self.locked().insert((query.chat_id.clone(), query.path.clone()));
    }
}

fn format_of(path: &Path) -> AppResult<MediaFormat> {
    let extension = path.extension().and_then(|extension| extension.to_str()).unwrap_or_default().to_ascii_lowercase();
    let (kind, media_type) = match extension.as_str() {
        "png" => (MediaKind::Image, "image/png"),
        "jpg" | "jpeg" => (MediaKind::Image, "image/jpeg"),
        "gif" => (MediaKind::Image, "image/gif"),
        "webp" => (MediaKind::Image, "image/webp"),
        "svg" => (MediaKind::Image, "image/svg+xml"),
        "mp4" | "m4v" => (MediaKind::Video, "video/mp4"),
        "mov" => (MediaKind::Video, "video/quicktime"),
        "webm" => (MediaKind::Video, "video/webm"),
        "html" | "htm" => (MediaKind::Html, "text/html"),
        _ => return Err(AppError::ChatMedia(MEDIA_UNSUPPORTED)),
    };
    Ok(MediaFormat { kind, media_type })
}

fn unescaped_characters(text: &str) -> impl Iterator<Item = (usize, char)> {
    let mut is_escaped = false;
    text.char_indices().filter(move |(_, character)| {
        let was_escaped = std::mem::replace(&mut is_escaped, false);
        is_escaped = !was_escaped && *character == '\\';
        !was_escaped && !is_escaped
    })
}

fn caption_end(text: &str) -> Option<usize> {
    let mut depth = 0;
    for (at, character) in unescaped_characters(text) {
        match character {
            '[' => depth += 1,
            ']' if depth == 0 => return Some(at),
            ']' => depth -= 1,
            _ => {}
        }
    }
    None
}

fn bare_target(text: &str) -> Option<&str> {
    let mut depth = 0;
    for (at, character) in unescaped_characters(text) {
        match character {
            '(' => depth += 1,
            ')' if depth == 0 => return Some(&text[..at]),
            ')' => depth -= 1,
            blank if blank.is_whitespace() => return Some(&text[..at]),
            _ => {}
        }
    }
    None
}

fn wrapped_target(text: &str) -> Option<&str> {
    unescaped_characters(text).find(|(_, character)| *character == '>').map(|(at, _)| &text[..at])
}

fn image_target(after_opening: &str) -> Option<&str> {
    let after_caption = &after_opening[caption_end(after_opening)? + 1..];
    let target = after_caption.strip_prefix('(')?.trim_start();
    target.strip_prefix('<').map_or_else(|| bare_target(target), wrapped_target)
}

fn without_escapes(target: &str) -> String {
    let mut characters = target.chars().peekable();
    let mut plain = String::with_capacity(target.len());
    while let Some(character) = characters.next() {
        let escaped = characters.next_if(|next| character == '\\' && next.is_ascii_punctuation());
        plain.push(escaped.unwrap_or(character));
    }
    plain
}

fn percent_encoded_byte(text: &[u8]) -> Option<u8> {
    let digits = text.strip_prefix(b"%")?.get(..HEX_DIGITS_PER_BYTE)?;
    let digits =
        std::str::from_utf8(digits).ok().filter(|digits| digits.bytes().all(|digit| digit.is_ascii_hexdigit()));
    u8::from_str_radix(digits?, 16).ok()
}

fn percent_decoded(text: &str) -> String {
    let mut rest = text.as_bytes();
    let mut decoded = Vec::with_capacity(rest.len());
    while let Some(&first) = rest.first() {
        let encoded = percent_encoded_byte(rest);
        decoded.push(encoded.unwrap_or(first));
        rest = &rest[encoded.map_or(1, |_| 1 + HEX_DIGITS_PER_BYTE)..];
    }
    String::from_utf8_lossy(&decoded).into_owned()
}

fn points_at(target: &str, path: &str) -> bool {
    let target = without_escapes(target);
    target == path || percent_decoded(&target) == path
}

pub fn references(text: &str, path: &str) -> bool {
    text.match_indices(IMAGE_OPENING)
        .filter_map(|(at, opening)| image_target(&text[at + opening.len()..]))
        .any(|target| points_at(target, path))
}

fn is_shown_in(events: &[LineEvent], path: &str) -> bool {
    events.iter().any(|event| matches!(&event.event, AgentEvent::Text { text, .. } if references(text, path)))
}

fn wait_until_shown(patience: Duration, mut is_shown: impl FnMut() -> AppResult<bool>) -> AppResult<()> {
    let deadline = Instant::now() + patience;
    while !is_shown()? {
        if Instant::now() >= deadline {
            return Err(AppError::ChatMedia(MEDIA_NOT_SHOWN));
        }
        thread::sleep(TRANSCRIPT_POLL_INTERVAL);
    }
    Ok(())
}

fn missing_or_io(error: std::io::Error) -> AppError {
    match error.kind() {
        ErrorKind::NotFound => AppError::ChatMedia(MEDIA_MISSING),
        _ => AppError::Io(error),
    }
}

fn resolved(path: &Path, kind: MediaKind) -> AppResult<MediaFile> {
    let path = path.canonicalize().map_err(missing_or_io)?;
    let format = format_of(&path)?;
    let is_regular_file = std::fs::metadata(&path).map_err(missing_or_io)?.is_file();
    if format.kind != kind || is_secret_path(&path) || !is_regular_file {
        return Err(AppError::ChatMedia(MEDIA_UNSUPPORTED));
    }
    Ok(MediaFile { path, format })
}

fn is_same_version(before: &Metadata, after: &Metadata) -> bool {
    before.len() == after.len() && before.modified().ok() == after.modified().ok()
}

fn read_piece(media: &MediaFile, offset: u64) -> AppResult<MediaPiece> {
    let mut file = File::open(&media.path).map_err(missing_or_io)?;
    let metadata = file.metadata()?;
    let size = metadata.len();
    if size > media.format.kind.max_bytes() {
        return Err(AppError::ChatMedia(MEDIA_TOO_BIG));
    }
    let mut bytes = Vec::new();
    file.seek(SeekFrom::Start(offset.min(size)))?;
    file.by_ref().take(PIECE_BYTES).read_to_end(&mut bytes)?;
    if !is_same_version(&metadata, &file.metadata()?) {
        return Err(AppError::ChatMedia(MEDIA_CHANGED));
    }
    Ok(MediaPiece {
        media_type: media.format.media_type,
        size,
        modified: modified_millis(&metadata),
        data_base64: STANDARD.encode(bytes),
    })
}

impl Hive {
    pub fn load_chat_media(&self, query: &ChatMediaQuery) -> AppResult<MediaPiece> {
        let path = Path::new(&query.path);
        if !path.is_absolute() {
            return Err(AppError::ChatMedia(MEDIA_UNSUPPORTED));
        }
        let kind = format_of(path)?.kind;
        self.require_shown(query)?;
        read_piece(&resolved(path, kind)?, query.offset)
    }

    fn require_shown(&self, query: &ChatMediaQuery) -> AppResult<()> {
        if self.shown_media().contains(query) {
            return Ok(());
        }
        wait_until_shown(TRANSCRIPT_WAIT, || Ok(is_shown_in(&self.transcript_history(&query.chat_id)?, &query.path)))?;
        self.shown_media().remember(query);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::symlink;

    use super::*;

    fn scratch_folder() -> PathBuf {
        let folder = std::env::temp_dir().join(format!("exarch-media-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&folder).unwrap();
        folder.canonicalize().unwrap()
    }

    fn event(event: AgentEvent) -> LineEvent {
        LineEvent { event, line_id: None, happened_at: None }
    }

    fn piece_of(path: &Path, offset: u64) -> AppResult<MediaPiece> {
        read_piece(&resolved(path, format_of(path)?.kind)?, offset)
    }

    fn refusal(path: &Path) -> String {
        piece_of(path, 0).unwrap_err().to_string()
    }

    fn bytes_of(piece: &MediaPiece) -> Vec<u8> {
        STANDARD.decode(&piece.data_base64).unwrap()
    }

    #[test]
    fn finds_a_file_shown_as_an_image_however_its_path_is_written() {
        assert!(references("Here:\n\n![a](/x/b.png)\n", "/x/b.png"));
        assert!(references("![a](</x/b c.png>)", "/x/b c.png"));
        assert!(references("![a](/x/b.png \"title\")", "/x/b.png"));
        assert!(references("![a](/x/b%20c.png)", "/x/b c.png"));
        assert!(references("![a [1]](/x/b(1).png)", "/x/b(1).png"));
        assert!(references(r"![a \] b](/x/b\(1\)\_c.png)", "/x/b(1)_c.png"));
        assert!(references("![قطة](/x/صورة é.png) ![b](</x/صورة é.png>)", "/x/صورة é.png"));
        assert!(references("![a](/x/100%.png)", "/x/100%.png"));
        assert!(references("![broken ![a](/x/b.png)", "/x/b.png"));
    }

    #[test]
    fn ignores_a_path_that_is_not_shown_as_an_image() {
        assert!(!references("/x/b.png", "/x/b.png"));
        assert!(!references("[a](/x/b.png)", "/x/b.png"));
        assert!(!references("![a](/x/b.png.html)", "/x/b.png"));
        assert!(!references("![a](/x/b.png", "/x/b.png"));
        assert!(!references("![a] (/x/b.png)", "/x/b.png"));
        assert!(!references("![a](/y/x/b.png)", "/x/b.png"));
        assert!(!references("![a](/x/b%+1.png)", "/x/b\u{1}.png"));
    }

    #[test]
    fn only_a_reply_shows_a_file() {
        let shown = "![a](/x/b.png)".to_string();
        let asked = event(AgentEvent::UserText { text: shown.clone(), images: Vec::new() });
        let replied = event(AgentEvent::Text { message_id: "m1".into(), text: shown });
        let refused = wait_until_shown(Duration::ZERO, || Ok(is_shown_in(std::slice::from_ref(&asked), "/x/b.png")));
        assert!(refused.unwrap_err().to_string().starts_with("media-not-shown:"));
        assert!(is_shown_in(&[asked, replied], "/x/b.png"));
    }

    #[test]
    fn waits_for_a_reply_that_reaches_the_transcript_late() {
        let mut looks = 0;
        let shown = wait_until_shown(TRANSCRIPT_WAIT, || {
            looks += 1;
            Ok(looks == 3)
        });
        assert!(shown.is_ok());
        assert_eq!(looks, 3);
    }

    #[test]
    fn refuses_relative_and_unsupported_paths_before_looking_at_the_chat() {
        let hive = Hive::in_memory(&scratch_folder()).unwrap();
        for path in ["b.png", "./b.png", "/x/.env", "/x/notes.txt", "/x/folder", "/x/id_rsa"] {
            let query = ChatMediaQuery { chat_id: "missing".into(), path: path.into(), offset: 0 };
            let refused = hive.load_chat_media(&query).unwrap_err().to_string();
            assert!(refused.starts_with("media-unsupported:"), "{path}: {refused}");
        }
    }

    #[test]
    fn refuses_folders_and_links_that_lead_to_other_kinds_or_secrets() {
        let folder = scratch_folder();
        std::fs::create_dir_all(folder.join("folder.png")).unwrap();
        std::fs::create_dir_all(folder.join(".ssh")).unwrap();
        for target in ["notes.txt", "id_rsa", "page.html", ".env.png", ".ssh/key.png"] {
            std::fs::write(folder.join(target), "x").unwrap();
            let link = folder.join(format!("{}.png", uuid::Uuid::new_v4()));
            symlink(folder.join(target), &link).unwrap();
            assert!(refusal(&link).starts_with("media-unsupported:"), "{target}");
        }
        assert!(refusal(&folder.join("folder.png")).starts_with("media-unsupported:"));
    }

    #[test]
    fn follows_a_link_to_the_same_kind_and_names_the_real_type() {
        let folder = scratch_folder();
        std::fs::write(folder.join("real.JPG"), "x").unwrap();
        symlink(folder.join("real.JPG"), folder.join("link.png")).unwrap();
        assert_eq!(piece_of(&folder.join("link.png"), 0).unwrap().media_type, "image/jpeg");
    }

    #[test]
    fn hands_out_a_file_in_pieces_that_join_to_the_original() {
        let path = scratch_folder().join("clip.mp4");
        let original: Vec<u8> = (0..5 * MEBIBYTE).map(|index| (index % 251) as u8).collect();
        std::fs::write(&path, &original).unwrap();
        let pieces: Vec<MediaPiece> =
            [0, 2, 4].iter().map(|start| piece_of(&path, start * MEBIBYTE).unwrap()).collect();
        assert_eq!(pieces.iter().flat_map(bytes_of).collect::<Vec<u8>>(), original);
        assert!(pieces.iter().all(|piece| piece.size == 5 * MEBIBYTE && piece.modified == pieces[0].modified));
        assert_eq!(pieces[0].media_type, "video/mp4");
        for past_the_end in [5 * MEBIBYTE, u64::MAX] {
            assert_eq!(piece_of(&path, past_the_end).unwrap().data_base64, "");
        }
    }

    #[test]
    fn answers_an_empty_file_with_no_bytes() {
        let path = scratch_folder().join("empty.png");
        std::fs::write(&path, "").unwrap();
        let piece = piece_of(&path, 0).unwrap();
        assert_eq!((piece.size, piece.data_base64.as_str()), (0, ""));
    }

    #[test]
    fn refuses_a_file_over_the_limit_of_its_kind_and_one_that_is_gone() {
        let folder = scratch_folder();
        for (name, limit) in [("a.png", 20), ("a.mp4", 50), ("a.html", 10)] {
            let path = folder.join(name);
            let file = File::create(&path).unwrap();
            file.set_len(limit * MEBIBYTE).unwrap();
            assert!(piece_of(&path, limit * MEBIBYTE).is_ok(), "{name}");
            file.set_len(limit * MEBIBYTE + 1).unwrap();
            assert!(refusal(&path).starts_with("media-too-big:"), "{name}");
        }
        assert!(refusal(&folder.join("gone.png")).starts_with("media-missing:"));
    }
}
