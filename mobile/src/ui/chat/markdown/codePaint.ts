export type CodeTone = "plain" | "keyword" | "string" | "number" | "comment";

export interface CodeToken {
  readonly text: string;
  readonly tone: CodeTone;
}

export type DiffLineTone = "added" | "removed" | "same";

const LANGUAGES: Readonly<Record<string, string>> = {
  ts: "TypeScript",
  tsx: "TypeScript",
  typescript: "TypeScript",
  js: "JavaScript",
  jsx: "JavaScript",
  javascript: "JavaScript",
  sh: "Shell",
  bash: "Shell",
  zsh: "Shell",
  shell: "Shell",
  json: "JSON",
  sql: "SQL",
  py: "Python",
  python: "Python",
  rust: "Rust",
  rs: "Rust",
  go: "Go",
  swift: "Swift",
  kotlin: "Kotlin",
  kt: "Kotlin",
  java: "Java",
  diff: "Diff",
  yaml: "YAML",
  yml: "YAML",
  toml: "TOML",
  html: "HTML",
  css: "CSS",
  prisma: "Prisma",
};

const GENERAL_WORDS =
  "const let var function return if else for while of in new await async import from export default class extends interface type enum switch case break continue try catch finally throw typeof instanceof void fn pub struct impl match use mod mut self def elif pass lambda with as not and or is raise yield model func package defer guard val fun public private static final override";
const WORDS: Readonly<Record<string, string>> = {
  SQL: "select from where insert into update delete set create table drop alter add column join left right inner outer on group by order limit values and or not null as distinct count primary key references default index",
  Shell: "if then else fi for do done while case esac function export sudo cd",
};
const HASH_COMMENT = "#[^\\n]*";
const DASH_COMMENT = "--[^\\n]*";
const SLASH_COMMENT = "\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/";
const NO_COMMENT = "(?!)";
const COMMENTS: Readonly<Record<string, string>> = {
  Shell: HASH_COMMENT,
  Python: HASH_COMMENT,
  YAML: HASH_COMMENT,
  TOML: HASH_COMMENT,
  SQL: DASH_COMMENT,
  HTML: NO_COMMENT,
  JSON: NO_COMMENT,
};
const STRING = "\"(?:\\\\.|[^\"\\\\\\n])*\"?|'(?:\\\\.|[^'\\\\\\n])*'?|`(?:\\\\.|[^`\\\\])*`?";
const NUMBER = "\\b(?:\\d[\\d_.]*|true|false|null|undefined)\\b";
const NAME = "[A-Za-z_$][\\w$]*";
const JSON_KEY_AHEAD = /\s*:/y;
const KNOWN = new Set(Object.values(LANGUAGES));

const keywordSets = new Map<string, ReadonlySet<string>>();
const patterns = new Map<string, RegExp>();

export function languageName(language: string): string {
  return LANGUAGES[language.toLowerCase()] ?? (language || "Text");
}

function keywordsOf(name: string): ReadonlySet<string> {
  const cached = keywordSets.get(name);
  if (cached) return cached;
  const words = new Set((WORDS[name] ?? GENERAL_WORDS).split(" "));
  keywordSets.set(name, words);
  return words;
}

function patternOf(name: string): RegExp {
  const cached = patterns.get(name);
  if (cached) return cached;
  const pattern = new RegExp(`(${COMMENTS[name] ?? SLASH_COMMENT})|(${STRING})|(${NUMBER})|(${NAME})`, "g");
  patterns.set(name, pattern);
  return pattern;
}

function isJsonKey(name: string, source: string, end: number): boolean {
  if (name !== "JSON") return false;
  JSON_KEY_AHEAD.lastIndex = end;
  return JSON_KEY_AHEAD.test(source);
}

function toneOf(name: string, source: string, found: RegExpExecArray): CodeTone {
  const [whole, comment, string, number, word] = found;
  if (comment) return "comment";
  if (string) return isJsonKey(name, source, found.index + whole.length) ? "keyword" : "string";
  if (number) return "number";
  return keywordsOf(name).has(name === "SQL" ? word.toLowerCase() : word) ? "keyword" : "plain";
}

export function paintCode(source: string, language: string): CodeToken[] {
  const name = languageName(language);
  if (!KNOWN.has(name)) return [{ text: source, tone: "plain" }];
  const tokens: CodeToken[] = [];
  let plain = "";
  let end = 0;
  for (const found of source.matchAll(patternOf(name))) {
    const tone = toneOf(name, source, found);
    plain += source.slice(end, found.index);
    end = found.index + found[0].length;
    if (tone === "plain") {
      plain += found[0];
      continue;
    }
    if (plain) tokens.push({ text: plain, tone: "plain" });
    plain = "";
    tokens.push({ text: found[0], tone });
  }
  plain += source.slice(end);
  return plain ? [...tokens, { text: plain, tone: "plain" }] : tokens;
}

export function isDiff(language: string): boolean {
  return languageName(language) === "Diff";
}

export function diffLineTone(line: string): DiffLineTone {
  if (line.startsWith("+")) return "added";
  return line.startsWith("-") ? "removed" : "same";
}
