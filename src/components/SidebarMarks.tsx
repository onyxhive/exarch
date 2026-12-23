import { useEffect, useRef } from "react";
import { cn } from "./ui";

const MARK_OUTLINE =
  "M8.4 12L18.4 12L23.4 22L28.4 12L38.4 12L58.4 52L48.4 52L33.4 22L28.4 32L38.4 52L28.4 52L23.4 42L18.4 52L8.4 52L18.4 32Z";
const QUIET_LOOP_MS = 5200;
const PEN_EASING = "cubic-bezier(.5,.06,.36,1)";
const STROKE_LAG = 0.16;

interface PenStroke {
  length: number;
  drawn: number;
  leaves: number;
  gone: number;
  lag: number;
}

const CROSS_STROKE: PenStroke = { length: 67.1, drawn: 0.22, leaves: 0.56, gone: 0.8, lag: 0 };
const ARCH_STROKE: PenStroke = { length: 111.8, drawn: 0.32, leaves: 0.6, gone: 0.99, lag: STROKE_LAG };

function penFrames({ length, drawn, leaves, gone }: PenStroke): Keyframe[] {
  return [
    { strokeDashoffset: length, easing: PEN_EASING },
    { strokeDashoffset: 0, offset: drawn },
    { strokeDashoffset: 0, offset: leaves, easing: PEN_EASING },
    { strokeDashoffset: -length, offset: gone },
    { strokeDashoffset: -length },
  ];
}

function drawStroke(path: SVGPathElement | null, stroke: PenStroke): Animation | null {
  if (!path?.animate) return null;
  const animation = path.animate(penFrames(stroke), {
    duration: QUIET_LOOP_MS,
    iterations: Infinity,
    delay: stroke.lag * QUIET_LOOP_MS,
    fill: "both",
  });
  animation.startTime = 0;
  return animation;
}

export function LiveMark({ className }: { className?: string }) {
  const crossRef = useRef<SVGPathElement>(null);
  const archRef = useRef<SVGPathElement>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animations = [drawStroke(crossRef.current, CROSS_STROKE), drawStroke(archRef.current, ARCH_STROKE)];
    return () => animations.forEach((animation) => animation?.cancel());
  }, []);

  return (
    <svg
      aria-hidden="true"
      viewBox="8.4 12 50 40"
      width="15"
      height="12"
      fill="none"
      className={cn("shrink-0 overflow-hidden text-soft", className)}
    >
      <path d={MARK_OUTLINE} fill="currentColor" opacity={0.22} />
      <path
        ref={crossRef}
        d="M8.4 2L38.4 62"
        stroke="currentColor"
        strokeWidth={8.944}
        strokeDasharray={`${CROSS_STROKE.length} ${CROSS_STROKE.length}`}
      />
      <path
        ref={archRef}
        d="M8.4 62L33.4 12L58.4 62"
        stroke="currentColor"
        strokeWidth={8.944}
        strokeDasharray={`${ARCH_STROKE.length} ${ARCH_STROKE.length}`}
      />
    </svg>
  );
}

export function projectInitial(name: string): string {
  const parts = name.split(/[-_ ./]+/).filter(Boolean);
  return (parts.at(-1) ?? name).charAt(0).toUpperCase() || "?";
}

export function ProjectMark({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-4 shrink-0 place-items-center rounded-[5px] bg-tile text-[10px] leading-none font-semibold",
        "text-tile-text",
        className,
      )}
    >
      {projectInitial(name)}
    </span>
  );
}
