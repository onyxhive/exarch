# Chat Media Implementation Plan

> **For agentic workers:** execute task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Images, videos and HTML pages an agent chooses to show appear rendered in the chat on desktop and phone.

**Architecture:** The agent writes `![caption](/absolute/path)`, taught by a system prompt note added at launch. A new hive-core command serves the file in pieces, only when an assistant message in that chat references the path. A shared TypeScript module classifies paths and assembles pieces; each client renders the result.

**Tech Stack:** Rust (hive-core, hive-server, src-tauri), React 19 + react-markdown, Expo SDK 58 with installed `expo-image`, `expo-file-system`, `react-native-webview`.

**Spec:** `docs/superpowers/specs/2026-12-26-chat-media-design.md`

## Global Constraints

- No code comments of any kind.
- No new dependency, on any side. The phone change must ship over the air.
- Commit on `main` as `TYPE(SCOPE): MESSAGE`, single line, no AI attribution. Never push.
- Limits: image 20 MB, video 50 MB, HTML 10 MB. Piece size 2 MiB of raw bytes.
- Types: png, jpg, jpeg, gif, webp, svg; mp4, m4v, mov, webm; html, htm.
- Only assistant text authorizes a path. User text and tool output never do.
- Never build an APK, deploy, publish an update, or restart a running Exarch.

## Review Focus

- A path with spaces, brackets or non-ASCII letters: still loads.
- The request arrives before claude has written the reply to its transcript: waits briefly, then loads.
- The file is rewritten between pieces: the client never joins two versions.
- A symlink named `x.png` that points at another kind of file or a secret: refused.
- An older remote machine without the command: short "update" message, chat still works.

---

### Task 1: Tell the agent, serve the file

**Files:**
- Create: `crates/hive-core/src/chat_media.rs`
- Modify: `crates/hive-core/src/{process,dispatch,lib,transcripts,hive}.rs`, `crates/hive-server/src/connection.rs`, `src-tauri/src/{commands,lib}.rs`
- Test: in-module tests, `crates/hive-server/tests/remote_access.rs`

**Interfaces:**
- Produces: command `load_chat_media`, args `{ chatId: string, path: string, offset: number }`, reply `{ mediaType: string, size: number, modified: number | null, dataBase64: string }`, as `Hive::load_chat_media(&self, query: &ChatMediaQuery) -> AppResult<MediaPiece>`.
- Produces: error text prefixes `media-missing:`, `media-too-big:`, `media-unsupported:`, `media-not-shown:`.

- [ ] **Step 1: Failing tests for the launch note** in `process.rs`: Start, Resume and Fork launches contain `--append-system-prompt` followed by `SHOW_MEDIA_NOTE`; ForkUnsaved and Discover do not.
- [ ] **Step 2: Add `SHOW_MEDIA_NOTE`** with this exact copy:

```text
This chat runs in Exarch, which renders media inside your reply. To show the user an image, a video or an HTML page, save it to a file and put ![short caption](/absolute/path) on its own line in your reply. Use an absolute path, and wrap it in angle brackets when it has spaces: ![caption](</path/with spaces.png>). Supported: png, jpg, gif, webp, svg, mp4, m4v, mov, webm, html. HTML must be one self-contained file. Do this whenever the user asks to see something or you made something visual for them. Do not show screenshots you took only to check your own work.
```

- [ ] **Step 3: Failing tests for `chat_media.rs`:**
  - `references(text, path)` is true for `![a](/x/b.png)`, `![a](</x/b c.png>)` and `![a](/x/b.png "title")`; false for bare `/x/b.png`, for a plain link `[a](/x/b.png)`, and for `/x/b.png` when the text shows `/x/b.png.html`.
  - A path only in `UserText` gives `media-not-shown:`.
  - Relative paths, `.env`, `.txt`, a directory, and a symlink `x.png` whose target is `notes.txt` or `id_rsa` are refused.
  - A 5 MiB file read at offsets 0, 2 MiB, 4 MiB joins to the original bytes; an offset at or past the end returns empty data; an empty file returns size 0.
  - A file over its kind's limit gives `media-too-big:`; a referenced file that is gone gives `media-missing:`.
- [ ] **Step 4: Implement.** Check order: absolute path, type by extension, referenced in assistant `Text` events of that chat, canonical path has the same allowed kind and is not `is_secret_path`, regular file, size, then read. Remember authorized `(chat_id, path)` pairs in memory so later pieces skip the transcript. When the reference is not found, look again for up to 2 seconds before refusing, without blocking the async runtime or holding the database lock.
- [ ] **Step 5: Register it** in `dispatch.rs`, `REMOTE_COMMANDS` (array length 65) and the Tauri command list. Add a `remote_access.rs` test that fetches a shown file over the WebSocket and is refused an unshown one.
- [ ] **Step 6: Verify:** `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` all pass. Commit.

### Task 2: Shared client logic and phone storage

**Files:**
- Create: `src/chatMedia.ts`, `mobile/src/hive/chatMedia.test.ts`, `mobile/src/hive/mediaStore.ts`
- Modify: `src/api.ts`, `mobile/src/ui/chat/markdown/inline.ts`, `mobile/src/ui/chat/markdown/markdown.test.ts`, `mobile/package.json` (test list)

**Interfaces:**
- Consumes: `load_chat_media` from Task 1.
- Produces, in `src/chatMedia.ts`:

```ts
export type MediaKind = "image" | "video" | "html";
export interface MediaPiece { mediaType: string; size: number; modified: number | null; dataBase64: string }
export function mediaPathOf(src: string): string | null;
export function mediaKindOf(path: string): MediaKind | null;
export function forEachMediaPiece(load: (offset: number) => Promise<MediaPiece>, take: (piece: MediaPiece, offset: number) => void | Promise<void>): Promise<void>;
export function mediaFailureText(error: unknown): string;
```

- Produces: `api.loadChatMedia(chatId: string, path: string, offset: number): Promise<MediaPiece>`.
- Produces, in `mediaStore.ts`: `loadChatMediaFile(client: HiveClient, chatId: string, path: string): Promise<string>`, resolving to a `file://` URI in the cache folder.

- [ ] **Step 1: Failing tests:** `mediaPathOf("/a/b%20c.png") === "/a/b c.png"`; `mediaPathOf` returns null for `https:`, `data:`, `file:` and relative input and does not throw on `/a/100%.png`; `mediaKindOf` for every allowed extension in either case, null otherwise; `forEachMediaPiece` asks for offsets in order, stops at `size`, handles size 0, and rejects when `size` or `modified` changes or an empty piece arrives early.
- [ ] **Step 2: Failure copy tests:** missing → `This file is gone`; too big → `This file is too big to show`; unsupported or not shown → `This file can't be shown`; `not allowed remotely` or unknown command → `Update Exarch on this machine to see this`; anything else → `Couldn't load this file`.
- [ ] **Step 3: Implement** `src/chatMedia.ts` and the API call.
- [ ] **Step 4: Phone markdown:** tests then support for `![a](</x/b c.png>)`, and an image alone in its paragraph still becomes an image block.
- [ ] **Step 5: Phone store:** write pieces straight to a temporary file and rename when complete, so a half download is never shown. Name files by a hash of machine, chat, path and `modified`, plus the original extension. Share one download between callers. Keep the folder under 200 MB, oldest removed first. Read the Expo SDK 58 `expo-file-system` docs first.
- [ ] **Step 6: Verify:** `npm run build` at the root; `npm run typecheck`, `npm test`, `npx expo lint` in `mobile/`. Commit.

### Task 3: Desktop chat rendering

**Files:**
- Create: `src/components/ChatMedia.tsx`, `src/useChatMedia.ts`
- Modify: `src/components/{Markdown,FeedItemView}.tsx` and the chat view that knows the chat id

**Interfaces:**
- Consumes: Task 2 exports and `api.loadChatMedia`.
- Produces: `ChatMediaContext` holding the chat id, null outside assistant messages, so other markdown is unchanged.

- [ ] **Step 1:** Override `img` in `Markdown.tsx`: a local media path inside the context renders `ChatMedia`, everything else renders as today. Nothing loads while the message is still streaming.
- [ ] **Step 2:** Image inline, natural ratio, capped height, click opens the existing `Dialog`. Video is a play card that loads on click, then plays inline with native controls. Blob URLs are revoked on unmount.
- [ ] **Step 3:** HTML is an `<iframe srcDoc sandbox="allow-scripts">` with no other sandbox permission, and a button that opens it large. Confirm that script inside it cannot read the parent, its storage or `__TAURI_INTERNALS__`.
- [ ] **Step 4:** Loading keeps a steady size so the chat does not jump. Failures show the text from `mediaFailureText` with the caption.
- [ ] **Step 5: Verify:** `npm run build`, then screenshots in light and dark with a stubbed backend. Commit.

### Task 4: Phone chat rendering

**Files:**
- Create: `mobile/src/ui/chat/MediaBlock.tsx`, `mobile/src/app/viewer/{video,page}.tsx`
- Modify: `mobile/src/ui/chat/{LeafView,InlineText}.tsx`, `mobile/src/ui/chat/viewerShelf.ts`, and the thread view that knows the client and chat id

**Interfaces:**
- Consumes: Task 2 exports and `loadChatMediaFile`.

- [ ] **Step 1:** Image blocks with a local media path in an assistant message render `MediaBlock`; `data:` and `https:` behave as today. Nothing loads while the message is still streaming.
- [ ] **Step 2:** Image inline, tap opens the existing zoomable photo viewer. Video is a play card; tap downloads, then opens a full-screen `WebView` playing the cached file.
- [ ] **Step 3:** HTML shows a non-interactive `WebView` preview; tap opens it full screen and interactive. That `WebView` gets no `onMessage`, no injected script, no file access, and cannot navigate to app links.
- [ ] **Step 4:** Loading, offline and failure states match Task 3. An offline machine loads the file once it is back online.
- [ ] **Step 5: Verify:** `npm run typecheck`, `npm test`, `npx expo lint`, and `npx expo export --platform android` to a temporary folder. The Android fingerprint is the same as before the change. Commit.

### Task 5: Independent check

- [ ] One verifier checks Tasks 1 to 4 against the spec and Review Focus. Fix loops stop after two rounds without progress.
