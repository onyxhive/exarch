import type { AgentEvent } from "@desktop/agentEvents";
import type { FeedItem } from "@desktop/types";

type RequestItem = Extract<FeedItem, { kind: "permission" | "question" }>;

export interface PendingRequest {
  readonly item: RequestItem;
  readonly text: string;
  readonly isCommand: boolean;
  readonly reason: string;
  readonly count: number;
}

export interface RequestReading {
  readonly request: PendingRequest | null;
  readonly chatUpdatedAt: number | null;
  readonly isWatched: boolean;
}

export const UNREAD_REQUEST: RequestReading = { request: null, chatUpdatedAt: null, isWatched: false };

const MAX_READABLE_CHARS = 360;
const MAX_READABLE_LINES = 8;

const REQUEST_EVENT_KINDS: readonly string[] = [
  "permissionRequested",
  "permissionCancelled",
  "permissionDecided",
  "questionAsked",
  "questionAnswered",
  "turnEnded",
  "processExited",
];

export function changesRequests(eventKind: string): boolean {
  return REQUEST_EVENT_KINDS.includes(eventKind);
}

function isRequestItem(item: FeedItem): item is RequestItem {
  return item.kind === "permission" || item.kind === "question";
}

export function pendingRequestIn(items: readonly FeedItem[]): PendingRequest | null {
  const requests = items.filter(isRequestItem);
  const [item] = requests;
  if (!item) return null;
  if (item.kind === "question") {
    const text = item.questions[0]?.question ?? "";
    return { item, text, isCommand: false, reason: "", count: requests.length };
  }
  return { item, text: item.target, isCommand: item.isShell, reason: item.reason, count: requests.length };
}

export function isCurrentReading(reading: RequestReading, chatUpdatedAt: number): boolean {
  return reading.isWatched || reading.chatUpdatedAt === chatUpdatedAt;
}

export function unconfirmed(reading: RequestReading): RequestReading {
  return { request: reading.request, chatUpdatedAt: null, isWatched: false };
}

export function unwatched(reading: RequestReading): RequestReading {
  return { ...reading, isWatched: false };
}

function closesRequest(event: AgentEvent, requestId: string): boolean {
  switch (event.kind) {
    case "permissionCancelled":
    case "permissionDecided":
    case "questionAnswered":
      return event.requestId === requestId;
    case "turnEnded":
    case "processExited":
      return true;
    default:
      return false;
  }
}

export function afterEvent(reading: RequestReading, event: AgentEvent): RequestReading {
  const isClosed = reading.request !== null && closesRequest(event, reading.request.item.requestId);
  return isClosed ? unconfirmed(reading) : reading;
}

export function afterFailedLoad(reading: RequestReading, chatUpdatedAt: number): RequestReading {
  return isCurrentReading(reading, chatUpdatedAt) ? reading : UNREAD_REQUEST;
}

export function isTooLongToJudge(text: string): boolean {
  return text.length > MAX_READABLE_CHARS || text.split("\n").length > MAX_READABLE_LINES;
}
