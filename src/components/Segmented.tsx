import { cn, FOCUS_RING } from "./ui";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedProps<T extends string> {
  label: string;
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

export function Segmented<T extends string>({ label, options, value, onChange, className }: SegmentedProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("inline-flex shrink-0 items-center rounded-full bg-well p-[3px]", className)}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            "inline-flex h-6.5 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[13px] font-medium",
            "whitespace-nowrap text-soft transition-[background-color,color] duration-150 hover:text-bright",
            "aria-checked:bg-raised aria-checked:text-bright aria-checked:shadow-lift-btn",
            FOCUS_RING,
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
