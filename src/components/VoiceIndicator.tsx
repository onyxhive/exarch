import type { SpaceToTalk } from "../useSpaceToTalk";
import { elapsedLabel, voicePreparationLabel } from "../voice";
import { useNow } from "./useNow";

const TRANSCRIBING = "Transcribing";

interface RecordingLineProps {
  startedAt: number;
  preparation: string | null;
  releaseAction: string;
  hint?: string;
}

function RecordingLine({ startedAt, preparation, releaseAction, hint }: RecordingLineProps) {
  const now = useNow(true);
  return (
    <p className="flex items-center gap-2 text-xs text-secondary-label">
      <span aria-hidden="true" className="size-2 animate-status-pulse rounded-full bg-destructive" />
      <span className="font-medium text-foreground tabular-nums">{elapsedLabel(now - startedAt)}</span>
      <span>{preparation ?? hint ?? `Release Space to ${releaseAction}, Esc to cancel`}</span>
    </p>
  );
}

interface VoiceIndicatorProps {
  voice: SpaceToTalk;
  releaseAction: string;
  hint?: string;
}

export function VoiceIndicator({ voice, releaseAction, hint }: VoiceIndicatorProps) {
  const preparation = voicePreparationLabel(voice.status);
  const { phase } = voice;
  if (phase.kind === "idle") return null;
  return (
    <div role="status" aria-live="polite" className="px-3.5 pt-3">
      {phase.kind === "recording" && (
        <RecordingLine
          startedAt={phase.startedAt}
          preparation={preparation}
          releaseAction={releaseAction}
          hint={hint}
        />
      )}
      {phase.kind === "sending" && (
        <p className="text-xs text-secondary-label">{preparation ?? TRANSCRIBING}</p>
      )}
      {phase.kind === "failed" && (
        <p role="alert" className="text-xs text-warning-foreground">
          {phase.message}
        </p>
      )}
    </div>
  );
}
