import { COLOR_TONES, type ColorTone } from "../colorTones";
import { cn, FOCUS_RING } from "./ui";

export const TONE_DOT: Record<ColorTone, string> = {
  sky: "bg-sky-500",
  violet: "bg-violet-500",
  emerald: "bg-emerald-500",
  amber: "bg-amber-500",
  rose: "bg-rose-500",
  teal: "bg-teal-500",
  indigo: "bg-indigo-500",
  orange: "bg-orange-500",
};

interface TonePickerProps {
  selected: ColorTone;
  label: string;
  onPick: (tone: ColorTone) => void;
}

export function TonePicker({ selected, label, onPick }: TonePickerProps) {
  return (
    <div role="radiogroup" aria-label={label} className="flex shrink-0 items-center gap-0.5">
      {COLOR_TONES.map((tone) => (
        <button
          key={tone}
          type="button"
          role="radio"
          aria-checked={tone === selected}
          aria-label={tone}
          title={tone}
          onClick={() => onPick(tone)}
          className={cn(
            "flex size-5 cursor-pointer items-center justify-center rounded-full transition-colors duration-150",
            "hover:bg-press aria-checked:bg-control aria-checked:shadow-[inset_0_0_0_1.5px_var(--soft)]",
            FOCUS_RING,
          )}
        >
          <span aria-hidden className={cn("size-1.5 rounded-full opacity-80", TONE_DOT[tone])} />
        </button>
      ))}
    </div>
  );
}
