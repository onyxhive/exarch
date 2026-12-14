export const TYPING_CARET = "▍";

const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

function closesFence(opening: string, marker: string, rest: string): boolean {
  return marker[0] === opening[0] && marker.length >= opening.length && rest.trim() === "";
}

export function openFence(markdown: string): string | null {
  let opening: string | null = null;
  for (const line of markdown.split("\n")) {
    const match = FENCE_LINE.exec(line);
    if (!match) continue;
    const [, marker, rest] = match;
    if (opening === null) opening = marker;
    else if (closesFence(opening, marker, rest)) opening = null;
  }
  return opening;
}

export function streamingMarkdown(markdown: string): string {
  const typed = `${markdown}${TYPING_CARET}`;
  const fence = openFence(markdown);
  return fence === null ? typed : `${typed}\n${fence}`;
}
