export type Inline =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "code"; readonly text: string }
  | { readonly kind: "strong" | "em" | "del"; readonly children: readonly Inline[] }
  | { readonly kind: "link"; readonly url: string; readonly children: readonly Inline[] }
  | { readonly kind: "image"; readonly src: string; readonly alt: string };

type Emphasis = "strong" | "em" | "del";

interface Match {
  readonly nodes: readonly Inline[];
  readonly end: number;
}

const SAFE_URL = /^(https?:\/\/|mailto:)/i;
const UNPRINTABLE = /[\u0000- \u007f-\u009f]/g;
const WORD = /[\p{L}\p{N}_]/u;
const PUNCTUATION = /[!-/:-@[-`{-~]/;
const TICKS = /`+/y;
const PLAIN_RUN = /(?:[^\\`![<h*_~\n]|h(?!ttps?:\/\/))+/y;
const WRAPPED_SRC = /<((?:\\.|[^<>\\\n])+)>/.source;
const BARE_SRC = /((?:\\[()]|\\(?![()])|[^\s()\\]|\([^\s()]*\))+)/.source;
const IMAGE_TARGET = new RegExp(String.raw`\(\s*(?:${WRAPPED_SRC}|${BARE_SRC})(?:\s+"[^"]*")?\s*\)`, "y");
const ESCAPED_PUNCTUATION = /\\([!-/:-@[-`{-~])/g;
const LINK_TARGET = /\(\s*<?([^\s<>()]*(?:\([^\s()]*\)[^\s<>()]*)*)>?(?:\s+"[^"]*")?\s*\)/y;
const ANGLE_LINK = /<((?:https?:\/\/|mailto:)[^\s<>]+)>/iy;
const BARE_LINK = /https?:\/\/[^\s<]+/y;
const TRAILING_PUNCTUATION = /[.,;:!?'"*_~]+$/;
const PADDED_CODE = /^ (.*\S.*) $/;
const DELIMITERS = ["**", "__", "~~", "*", "_"] as const;

function matchAt(pattern: RegExp, text: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at;
  return pattern.exec(text);
}

export function safeUrl(url: string): string | null {
  const cleaned = url.replace(UNPRINTABLE, "");
  return SAFE_URL.test(cleaned) ? cleaned : null;
}

export function isWordy(character: string | undefined): boolean {
  return character !== undefined && character !== "" && WORD.test(character);
}

function isBlank(character: string | undefined): boolean {
  return character === undefined || /\s/.test(character);
}

export function delimiterAt(text: string, at: number): (typeof DELIMITERS)[number] | undefined {
  return DELIMITERS.find((delimiter) => text.startsWith(delimiter, at));
}

function ticksAt(text: string, at: number): string {
  return matchAt(TICKS, text, at)?.[0] ?? "";
}

function closingOf(text: string, from: number, delimiter: string): number {
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === "\\") {
      at += 1;
      continue;
    }
    if (text[at] === "`") {
      const ticks = ticksAt(text, at);
      const end = text.indexOf(ticks, at + ticks.length);
      at = (end > 0 ? end : at) + ticks.length - 1;
      continue;
    }
    if (!text.startsWith(delimiter, at)) continue;
    if (delimiter.length === 1 && text[at + 1] === delimiter) {
      const end = closingOf(text, at + 2, delimiter + delimiter);
      at = end > 0 ? end + 1 : at + 1;
      continue;
    }
    if (at === from || isBlank(text[at - 1])) continue;
    if (delimiter.length === 2 && text[at + 2] === delimiter[0] && text[at + 3] !== delimiter[0]) at += 1;
    if (delimiter[0] === "_" && isWordy(text[at + delimiter.length])) continue;
    return at;
  }
  return -1;
}

function closingBracket(text: string, from: number): number {
  let depth = 0;
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === "\\") at += 1;
    else if (text[at] === "[") depth += 1;
    else if (text[at] === "]" && --depth === 0) return at;
  }
  return -1;
}

function withoutEscapes(text: string): string {
  return text.replace(ESCAPED_PUNCTUATION, "$1");
}

function linkTo(url: string, children: readonly Inline[]): readonly Inline[] {
  const safe = safeUrl(url);
  return safe ? [{ kind: "link", url: safe, children }] : children;
}

function codeMatch(text: string, at: number): Match {
  const ticks = ticksAt(text, at);
  const contentStart = at + ticks.length;
  const end = text.indexOf(ticks, contentStart);
  if (end < 0) return { nodes: [{ kind: "text", text: ticks }], end: contentStart };
  const code = text.slice(contentStart, end).replace(/\n/g, " ").replace(PADDED_CODE, "$1");
  return { nodes: [{ kind: "code", text: code }], end: end + ticks.length };
}

function imageMatch(text: string, at: number): Match | null {
  const captionStart = at + 2;
  if (text[captionStart - 1] !== "[") return null;
  const captionEnd = closingBracket(text, captionStart - 1);
  const target = captionEnd > 0 ? matchAt(IMAGE_TARGET, text, captionEnd + 1) : null;
  if (!target) return null;
  const src = withoutEscapes(target[1] ?? target[2]);
  const alt = withoutEscapes(text.slice(captionStart, captionEnd));
  return { nodes: [{ kind: "image", src, alt }], end: captionEnd + 1 + target[0].length };
}

function linkMatch(text: string, at: number): Match | null {
  const labelEnd = closingBracket(text, at);
  const target = labelEnd > 0 ? matchAt(LINK_TARGET, text, labelEnd + 1) : null;
  if (!target) return null;
  return {
    nodes: linkTo(target[1], parseInline(text.slice(at + 1, labelEnd))),
    end: labelEnd + 1 + target[0].length,
  };
}

function angleLinkMatch(text: string, at: number): Match | null {
  const found = matchAt(ANGLE_LINK, text, at);
  if (!found) return null;
  const label = found[1].replace(/^mailto:/i, "");
  return { nodes: linkTo(found[1], [{ kind: "text", text: label }]), end: at + found[0].length };
}

function bareLinkMatch(text: string, at: number): Match | null {
  if (isWordy(text[at - 1])) return null;
  const found = matchAt(BARE_LINK, text, at);
  if (!found) return null;
  let url = found[0].replace(TRAILING_PUNCTUATION, "");
  while (url.endsWith(")") && url.split(")").length > url.split("(").length) url = url.slice(0, -1);
  return { nodes: linkTo(url, [{ kind: "text", text: url }]), end: at + url.length };
}

function emphasisOf(delimiter: string): Emphasis {
  if (delimiter === "~~") return "del";
  return delimiter.length === 2 ? "strong" : "em";
}

function emphasisMatch(text: string, at: number): Match | null {
  const delimiter = delimiterAt(text, at);
  if (!delimiter) return null;
  const contentStart = at + delimiter.length;
  const isInsideWord = delimiter[0] === "_" && isWordy(text[at - 1]);
  const end = isBlank(text[contentStart]) || isInsideWord ? -1 : closingOf(text, contentStart, delimiter);
  if (end < 0) return { nodes: [{ kind: "text", text: delimiter }], end: contentStart };
  return {
    nodes: [{ kind: emphasisOf(delimiter), children: parseInline(text.slice(contentStart, end)) }],
    end: end + delimiter.length,
  };
}

function escapeMatch(text: string, at: number): Match | null {
  const next = text[at + 1];
  if (next === "\n") return { nodes: [{ kind: "text", text: "\n" }], end: at + 2 };
  return next && PUNCTUATION.test(next) ? { nodes: [{ kind: "text", text: next }], end: at + 2 } : null;
}

const MATCHERS: Readonly<Record<string, (text: string, at: number) => Match | null>> = {
  "\\": escapeMatch,
  "`": codeMatch,
  "!": imageMatch,
  "[": linkMatch,
  "<": angleLinkMatch,
  h: bareLinkMatch,
  "*": emphasisMatch,
  _: emphasisMatch,
  "~": emphasisMatch,
};

class InlineBuilder {
  readonly nodes: Inline[] = [];
  private pending = "";

  text(text: string): void {
    this.pending += text;
  }

  lineEnd(): void {
    const isHardBreak = this.pending.endsWith("  ");
    this.pending = `${this.pending.trimEnd()}${isHardBreak ? "\n" : " "}`;
  }

  add(node: Inline): void {
    if (node.kind === "text") {
      this.text(node.text);
      return;
    }
    this.flush();
    this.nodes.push(node);
  }

  flush(): void {
    if (this.pending) this.nodes.push({ kind: "text", text: this.pending });
    this.pending = "";
  }
}

export function parseInline(text: string): readonly Inline[] {
  const builder = new InlineBuilder();
  let at = 0;
  while (at < text.length) {
    const run = matchAt(PLAIN_RUN, text, at);
    if (run) {
      builder.text(run[0]);
      at += run[0].length;
      continue;
    }
    if (text[at] === "\n") {
      builder.lineEnd();
      at += 1;
      continue;
    }
    const found = MATCHERS[text[at]]?.(text, at) ?? null;
    if (!found) {
      builder.text(text[at]);
      at += 1;
      continue;
    }
    found.nodes.forEach((node) => builder.add(node));
    at = found.end;
  }
  builder.flush();
  return builder.nodes;
}

export function plainText(nodes: readonly Inline[]): string {
  return nodes
    .map((node) => {
      if (node.kind === "text" || node.kind === "code") return node.text;
      return node.kind === "image" ? node.alt : plainText(node.children);
    })
    .join("");
}
