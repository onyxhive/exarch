import { useEffect, useState } from "react";
import { cn, OUTLINE_BUTTON } from "./ui";

const TICK_MS = 1000;
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const MARK_OUTLINE =
  "M8.4 12L18.4 12L23.4 22L28.4 12L38.4 12L58.4 52L48.4 52L33.4 22L28.4 32L38.4 52L28.4 52L23.4 42L18.4 52L8.4 52L18.4 32Z";

export function formatDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
  if (minutes === 0) return `${totalSeconds}s`;
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  if (hours === 0) return `${minutes}m ${String(totalSeconds % SECONDS_PER_MINUTE).padStart(2, "0")}s`;
  return `${hours}h ${String(minutes % MINUTES_PER_HOUR).padStart(2, "0")}m`;
}

function secondsSince(since: number): number {
  return Math.max(0, Math.floor((Date.now() - since) / MS_PER_SECOND));
}

export function LiveMark({ className }: { className?: string }) {
  return (
    <svg viewBox="8.4 12 50 40" fill="none" aria-hidden="true" className={cn("live-mark shrink-0", className)}>
      <path className="live-mark-trace" d={MARK_OUTLINE} />
      <path className="live-mark-x" d="M8.4 2L38.4 62" />
      <path className="live-mark-a" d="M8.4 62L33.4 12L58.4 62" />
    </svg>
  );
}

interface WorkingRowProps {
  since: number;
  activity: string;
  onStop: () => void;
}

export function WorkingRow({ since, activity, onStop }: WorkingRowProps) {
  const [seconds, setSeconds] = useState(secondsSince(since));

  useEffect(() => {
    setSeconds(secondsSince(since));
    const timer = window.setInterval(() => setSeconds(secondsSince(since)), TICK_MS);
    return () => window.clearInterval(timer);
  }, [since]);

  return (
    <div className="mt-5 flex min-h-7.5 min-w-0 items-center gap-[9px] text-sm text-text">
      <LiveMark className="h-[17.6px] w-[22px] text-bright" />
      <span role="status" className="min-w-0 truncate">
        {activity}
      </span>
      <span className="shrink-0 text-[13px] text-dim tabular-nums">{formatDuration(seconds)}</span>
      <button type="button" onClick={onStop} className={cn(OUTLINE_BUTTON, "h-7 px-3 text-[13px] [&_svg]:text-bright")}>
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-3.5!">
          <rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="currentColor" />
        </svg>
        Stop
      </button>
    </div>
  );
}

export function RestMark() {
  return (
    <svg viewBox="6 10 55 44" fill="currentColor" aria-hidden="true" className="mt-4.5 size-6.5 text-ghost">
      <path d={MARK_OUTLINE} />
    </svg>
  );
}
