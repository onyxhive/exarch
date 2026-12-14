export const VOICE_STATUS_EVENT = "voice-status";

const MILLIS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const FULL_PERCENT = 100;

export type VoiceStatus =
  | { state: "notDownloaded"; model: string }
  | { state: "downloading"; model: string; receivedBytes: number; totalBytes: number }
  | { state: "ready"; model: string }
  | { state: "failed"; model: string; error: string };

export interface Transcript {
  text: string;
}

export function voicePreparationLabel(status: VoiceStatus | null): string | null {
  if (status?.state !== "downloading") return null;
  const fraction = status.totalBytes > 0 ? status.receivedBytes / status.totalBytes : 0;
  const percent = Math.min(FULL_PERCENT, Math.floor(fraction * FULL_PERCENT));
  return `Preparing voice ${percent}%`;
}

export function elapsedLabel(millis: number): string {
  const seconds = Math.max(0, Math.floor(millis / MILLIS_PER_SECOND));
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  return `${minutes}:${String(seconds % SECONDS_PER_MINUTE).padStart(2, "0")}`;
}
