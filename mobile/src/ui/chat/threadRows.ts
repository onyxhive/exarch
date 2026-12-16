import type { FeedItem, ImageAttachment, Step, SubagentStatus } from "@desktop/types";
import { fileEditsOf, type FileEdits } from "../../../../src/editDiff.ts";
import { crewEnded, settledState } from "./crew.ts";
import type { Leaf } from "./markdown/leaves.ts";
import { LiveMarkdown } from "./markdown/liveMarkdown.ts";
import type { Outgoing } from "./outbox.ts";
import { turnReplies, type Reply } from "./turnReplies.ts";
import type { IconName } from "../Icon";
import { counted } from "./words.ts";

type ItemOf<K extends FeedItem["kind"]> = Extract<FeedItem, { kind: K }>;
export type SendState = "sent" | "sending" | "failed";

interface RowPlace {
  readonly key: string;
  readonly itemId: string;
  readonly gap: number;
}

export type ThreadRow = RowPlace &
  (
    | {
        readonly kind: "user";
        readonly text: string;
        readonly images: readonly ImageAttachment[];
        readonly happenedAt: number | null;
        readonly sendState: SendState;
      }
    | { readonly kind: "leaf"; readonly leaf: Leaf }
    | { readonly kind: "fold"; readonly steps: readonly Step[]; readonly files: number; readonly isOpen: boolean }
    | { readonly kind: "step"; readonly step: Step }
    | { readonly kind: "file"; readonly file: FileEdits; readonly isFirst: boolean; readonly isLast: boolean }
    | { readonly kind: "note"; readonly icon: IconName; readonly text: string; readonly detail: string | null }
    | { readonly kind: "problem"; readonly text: string }
    | { readonly kind: "crew"; readonly text: string }
    | { readonly kind: "copy"; readonly text: string; readonly happenedAt: number | null }
  );

type RowBody = ThreadRow extends infer Row ? (Row extends RowPlace ? Omit<Row, keyof RowPlace> : never) : never;

type Role = "user" | "reply" | "fold" | "note" | "problem" | "copy";

interface Section {
  readonly key: string;
  readonly itemId: string;
  readonly source: unknown;
  readonly isOpen?: boolean;
  readonly role: Role;
  readonly build: () => readonly Placed[];
}

interface Placed {
  readonly suffix: string;
  readonly gap: number;
  readonly body: RowBody;
}

interface BuiltSection {
  readonly source: unknown;
  readonly isOpen?: boolean;
  readonly gap: number;
  readonly rows: readonly ThreadRow[];
}

export interface ThreadInput {
  readonly items: readonly FeedItem[];
  readonly waiting: readonly Outgoing[];
  readonly rowKeys: ReadonlyMap<string, string>;
  readonly openFolds: ReadonlySet<string>;
  readonly agentStatuses: ReadonlyMap<string, SubagentStatus>;
  readonly isTurnActive: boolean;
  readonly hasOlder: boolean;
}

const GAP_BEFORE: Readonly<Record<Role, number>> = { user: 6, reply: 0, fold: 0, note: 8, problem: 20, copy: 10 };
const GAP_AFTER: Readonly<Record<Role, number>> = { user: 24, reply: 0, fold: 20, note: 8, problem: 20, copy: 20 };
const NEXT_TURN_GAP = 26;
const NEXT_REPLY_GAP = 22;
const NOTE_GAP = GAP_BEFORE.note;
const STEPS_GAP = 4;
const FILES_GAP = 10;
const FILE_LINE_GAP = 2;
const OLDER_GAP = 24;
const NO_GAP = 0;

const foldFiles = new WeakMap<readonly Step[], FileEdits[]>();

export function editedFilesOf(steps: readonly Step[]): FileEdits[] {
  const known = foldFiles.get(steps);
  if (known) return known;
  const files = fileEditsOf(steps);
  foldFiles.set(steps, files);
  return files;
}

function single(body: RowBody): readonly Placed[] {
  return [{ suffix: "", gap: NO_GAP, body }];
}

function noteOf(icon: IconName, text: string, detail: string | null): RowBody {
  return { kind: "note", icon, text, detail };
}

function decisionNotes(steps: readonly Step[]): RowBody[] {
  const declined = steps.filter((step) => step.decision === "deny");
  const allowed = steps.filter((step) => step.decision !== undefined && step.decision !== "deny");
  const notes: RowBody[] = [];
  if (allowed.length === 1) notes.push(noteOf("check", "Allowed", allowed[0].detail));
  if (allowed.length > 1) notes.push(noteOf("check", `Allowed ${counted(allowed.length, "request")}`, null));
  return [...notes, ...declined.map((step) => noteOf("close", "You declined", step.detail))];
}

function openedFold(steps: readonly Step[]): Placed[] {
  const files = editedFilesOf(steps);
  return [
    ...steps.map((step, index): Placed => ({
      suffix: `:step:${step.id}`,
      gap: index === 0 ? STEPS_GAP : NO_GAP,
      body: { kind: "step", step },
    })),
    ...files.map((file, index): Placed => ({
      suffix: `:file:${file.path}`,
      gap: index === 0 ? FILES_GAP : FILE_LINE_GAP,
      body: { kind: "file", file, isFirst: index === 0, isLast: index === files.length - 1 },
    })),
  ];
}

function foldRows(item: ItemOf<"steps">, isOpen: boolean): Placed[] {
  const { steps, files } = item;
  return [
    ...single({ kind: "fold", steps, files, isOpen }),
    ...(isOpen ? openedFold(steps) : []),
    ...decisionNotes(steps).map((body, index): Placed => ({ suffix: `:note:${index}`, gap: NOTE_GAP, body })),
  ];
}

function leafRows(leaves: readonly Leaf[]): Placed[] {
  return leaves.map((leaf, index) => ({ suffix: `:${index}`, gap: leaf.gap, body: { kind: "leaf", leaf } }));
}

function isSameBody(left: ThreadRow | undefined, right: ThreadRow): boolean {
  if (!left || left.key !== right.key || left.gap !== right.gap || left.kind !== right.kind) return false;
  if (left.kind === "leaf" && right.kind === "leaf") return left.leaf === right.leaf;
  if (left.kind === "copy" && right.kind === "copy") {
    return left.text === right.text && left.happenedAt === right.happenedAt;
  }
  return left.kind === "step" && right.kind === "step" && left.step === right.step;
}

function hasSameRows(left: readonly ThreadRow[], right: readonly ThreadRow[]): boolean {
  return left.length === right.length && left.every((row, index) => row === right[index]);
}

function crewNotes({ items, isTurnActive, agentStatuses }: ThreadInput): Map<string, string> {
  const notes = new Map<string, string>();
  let crew: ItemOf<"subagent">[] = [];
  const close = (isLive: boolean) => {
    const last = crew.at(-1);
    const isStillBusy = isLive && crew.some((agent) => agent.status === "running");
    if (last && !isStillBusy) {
      const statuses = crew.map((agent) => agentStatuses.get(agent.toolUseId) ?? agent.status);
      notes.set(last.id, crewEnded(statuses.map((status) => ({ state: settledState(status) }))));
    }
    crew = [];
  };
  for (const item of items) {
    if (item.kind === "user") close(false);
    if (item.kind === "subagent") crew.push(item);
  }
  close(isTurnActive);
  return notes;
}

function gapBetween(previous: Role, next: Role): number {
  const isText = previous === "reply" || previous === "note";
  if (previous === "reply" && next === "reply") return NEXT_REPLY_GAP;
  if (isText && (next === "user" || next === "fold")) return NEXT_TURN_GAP;
  return Math.max(GAP_AFTER[previous], GAP_BEFORE[next]);
}

function copySections(reply: Reply | null | undefined): Section[] {
  if (!reply) return [];
  const { itemId, text, happenedAt } = reply;
  const build = () => single({ kind: "copy", text, happenedAt });
  return [{ key: `${itemId}:copy`, itemId, source: reply, role: "copy", build }];
}

export class ThreadRows {
  private readonly documents = new Map<string, LiveMarkdown>();
  private built = new Map<string, BuiltSection>();
  private rows: readonly ThreadRow[] = [];

  rowsFor(input: ThreadInput): readonly ThreadRow[] {
    const built = new Map<string, BuiltSection>();
    const rows: ThreadRow[] = [];
    const firstGap = input.hasOlder ? OLDER_GAP : NO_GAP;
    let previous: Role | null = null;
    for (const section of this.sectionsOf(input)) {
      const gap = previous ? gapBetween(previous, section.role) : firstGap;
      const ready = this.build(section, gap);
      built.set(section.key, ready);
      rows.push(...ready.rows);
      previous = section.role;
    }
    this.built = built;
    this.rows = hasSameRows(this.rows, rows) ? this.rows : rows;
    return this.rows;
  }

  private build(section: Section, gap: number): BuiltSection {
    const known = this.built.get(section.key);
    const { source, isOpen } = section;
    if (known && known.source === source && known.isOpen === isOpen && known.gap === gap) return known;
    const rows = section.build().map(({ suffix, gap: ownGap, body }, index): ThreadRow => {
      const key = `${section.key}${suffix}`;
      const row = { ...body, key, itemId: section.itemId, gap: index === 0 ? gap : ownGap } as ThreadRow;
      const before = known?.rows[index];
      return before && isSameBody(before, row) ? before : row;
    });
    return { source, isOpen, gap, rows };
  }

  private sectionsOf(input: ThreadInput): Section[] {
    const notes = crewNotes(input);
    const replies = turnReplies(input.items, input.isTurnActive);
    const sections = input.items.flatMap((item) => {
      const section = this.sectionOf(item, input, notes);
      return [...copySections(replies.beforeItem.get(item.id)), ...(section ? [section] : [])];
    });
    const unsent = input.waiting.map((outgoing): Section => {
      const { id, text, images, isFailed } = outgoing;
      const sendState: SendState = isFailed ? "failed" : "sending";
      const body: RowBody = { kind: "user", text, images, happenedAt: null, sendState };
      return { key: id, itemId: id, source: outgoing, role: "user", build: () => single(body) };
    });
    return [...sections, ...(unsent.length > 0 ? copySections(replies.latest) : []), ...unsent];
  }

  private sectionOf(item: FeedItem, input: ThreadInput, crew: ReadonlyMap<string, string>): Section | null {
    const place = { key: item.id, itemId: item.id, source: item as unknown };
    switch (item.kind) {
      case "user": {
        const { text, images = [], happenedAt = null } = item;
        const body: RowBody = { kind: "user", text, images, happenedAt, sendState: "sent" };
        const key = input.rowKeys.get(item.id) ?? item.id;
        return { ...place, key, role: "user", build: () => single(body) };
      }
      case "agent": {
        const leaves = this.documentOf(item.id).leavesFor(item.markdown, item.isFinal || !input.isTurnActive);
        if (leaves.length === 0) return null;
        return { ...place, source: leaves, role: "reply", build: () => leafRows(leaves) };
      }
      case "steps": {
        const isOpen = input.openFolds.has(item.id);
        return { ...place, isOpen, role: "fold", build: () => foldRows(item, isOpen) };
      }
      case "interrupted":
        return { ...place, role: "note", build: () => single(noteOf("stop", "Stopped", null)) };
      case "note":
        return { ...place, role: "problem", build: () => single({ kind: "problem", text: item.text }) };
      case "subagent": {
        const text = crew.get(item.id);
        if (!text) return null;
        return { ...place, source: text, role: "note", build: () => single({ kind: "crew", text }) };
      }
      case "permission":
      case "question":
      case "turnEnd":
        return null;
    }
  }

  private documentOf(itemId: string): LiveMarkdown {
    const known = this.documents.get(itemId);
    if (known) return known;
    const created = new LiveMarkdown();
    this.documents.set(itemId, created);
    return created;
  }
}

export function rowIndexOf(rows: readonly ThreadRow[], items: readonly FeedItem[], itemId: string): number {
  const direct = rows.findIndex((row) => row.itemId === itemId);
  if (direct !== -1) return direct;
  const position = items.findIndex((item) => item.id === itemId);
  if (position === -1) return -1;
  const shown = new Map(rows.map((row, index) => [row.itemId, index]));
  for (let at = position - 1; at >= 0; at -= 1) {
    const index = shown.get(items[at].id);
    if (index !== undefined) return index;
  }
  return -1;
}
