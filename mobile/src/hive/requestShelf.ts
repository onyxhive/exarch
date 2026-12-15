import { forgetMemoryWithHive } from "./deviceCache";
import { isCurrentReading, UNREAD_REQUEST, type RequestReading } from "./pendingRequests";
import { knownChat } from "./savedChats";

const readings = new Map<string, RequestReading>();

forgetMemoryWithHive((isForgotten) => {
  [...readings.keys()].filter(isForgotten).forEach((key) => readings.delete(key));
});

export function requestKey(cacheKey: string, chatId: string): string {
  return `${cacheKey}:${chatId}`;
}

export function requestReading(key: string): RequestReading {
  return readings.get(key) ?? UNREAD_REQUEST;
}

export function keepRequestReading(key: string, reading: RequestReading): void {
  readings.set(key, reading);
}

export function forgetRequestReading(key: string): void {
  readings.delete(key);
}

export function confirmedRequestId(cacheKey: string, chatId: string): string | null {
  const chat = knownChat(cacheKey, chatId);
  const reading = requestReading(requestKey(cacheKey, chatId));
  return chat && isCurrentReading(reading, chat.updatedAt) ? (reading.request?.item.requestId ?? null) : null;
}
