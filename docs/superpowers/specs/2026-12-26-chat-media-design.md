# Agent media in chat

Status: approved 2026-12-26

## Intent

When an agent makes or is asked for an image, a video or an HTML page, it appears rendered in the chat on desktop and phone, including chats running on a remote machine.

## Goals

- The agent shows a file by writing `![caption](/absolute/path)` in its reply.
- Exarch tells every chat it starts that this works, through `--append-system-prompt`.
- Images show inline and open full screen.
- Videos show a play card and load only when tapped, up to 50 MB.
- HTML shows as a sandboxed preview and opens full screen.
- Media still shows after a reload while the file exists.

## Non-goals

- Showing screenshots or tool-result images the agent did not choose to show.
- Showing tool images that were never saved to a file.
- HTML that depends on sibling local files.
- Keeping copies of files.

## Constraints

- No new native module on the phone, so the change can ship over the air. Video and HTML use the installed `react-native-webview`.
- The phone and remote desktops receive files over the existing WebSocket, in pieces, so one file never blocks the link or passes its size limits.
- The Mac app, the onyx server and the phone update separately. A client talking to an older server shows a clear fallback instead of failing.

## Safety

- A file is served only when an assistant message in that chat references its path as media.
- Only allowlisted image, video and HTML types are served, checked on the machine that runs the chat.
- HTML runs in a sandbox with an opaque origin and no access to the app, its commands or its storage.

## Approaches

- **Markdown reference plus prompt note (picked):** already in the transcript, so history works, and both clients already parse markdown.
- **Skill:** needs installing on every machine and account, and may not be loaded.
- **Custom tool over MCP:** needs a server process and new event types for the same result.

## Left to the builder

- Command names, piece size, caching and card styling, matching the existing chat design on each client.
- Missing, oversized and unsupported files each show a short message in place of the media.
