import type { Chat } from "@desktop/types";
import type { HiveStatus } from "@/hive/client";

const STATE_WORDS: Readonly<Record<Chat["state"], string>> = {
  permission: "Needs your OK",
  question: "Asked you a question",
  review: "Finished",
  running: "Running",
  failed: "Failed",
  done: "Done",
};
const CONNECTION_WORDS: Readonly<Record<Exclude<HiveStatus, "online">, string>> = {
  connecting: "Connecting",
  offline: "Offline",
  restarting: "Reconnecting",
  unauthorized: "Not allowed in",
  notAllowed: "Not allowed in",
};

export function chatSubtitle(chat: Chat | null, projectName: string | null, connection: HiveStatus): string {
  const state = connection === "online" ? chat && STATE_WORDS[chat.state] : CONNECTION_WORDS[connection];
  return [state, projectName].filter(Boolean).join(" · ");
}
