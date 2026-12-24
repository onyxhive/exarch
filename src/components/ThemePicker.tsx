import { COLOR_SCHEMES, type ColorScheme } from "../preferences";
import { cn, FOCUS_RING } from "./ui";

type PreviewTone = "light" | "dark";

const COLOR_SCHEME_LABELS: Record<ColorScheme, string> = { system: "System", light: "Light", dark: "Dark" };

const PREVIEW_TONES: Record<ColorScheme, PreviewTone[]> = {
  system: ["light", "dark"],
  light: ["light"],
  dark: ["dark"],
};

const PREVIEW_WINDOW: Record<PreviewTone, string> = {
  light: "bg-[#fcfcfc] [--preview-line:#e4e4e7] [--preview-box:#ffffff] [--preview-side:#f3f3f4]",
  dark: "bg-[#1a1b1e] [--preview-line:#33363b] [--preview-box:#27292d] [--preview-side:#222326]",
};

interface ThemePickerProps {
  value: ColorScheme;
  onChange: (scheme: ColorScheme) => void;
}

function PreviewHalf({ tone }: { tone: PreviewTone }) {
  return (
    <span className={cn("flex flex-1", PREVIEW_WINDOW[tone])}>
      <span className="w-[30%] border-r border-(--preview-line) bg-(--preview-side)" />
      <span className="m-2.5 h-6.5 flex-1 self-end rounded-menu-item bg-(--preview-box) shadow-[0_0_0_1px_var(--preview-line)]" />
    </span>
  );
}

export function ThemePicker({ value, onChange }: ThemePickerProps) {
  return (
    <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-3">
      {COLOR_SCHEMES.map((scheme) => (
        <button
          key={scheme}
          type="button"
          role="radio"
          aria-checked={scheme === value}
          onClick={() => onChange(scheme)}
          className={cn(
            "cursor-pointer rounded-sidebar px-1.5 pt-1.5 pb-2.5 text-center font-medium text-soft",
            "transition-[background-color,color,box-shadow] duration-150 hover:bg-hover",
            "aria-checked:bg-sheet aria-checked:text-bright aria-checked:shadow-lift-1",
            FOCUS_RING,
          )}
        >
          <span aria-hidden className="mb-2 flex h-26 overflow-hidden rounded-row shadow-[0_0_0_1px_var(--line)]">
            {PREVIEW_TONES[scheme].map((tone) => (
              <PreviewHalf key={tone} tone={tone} />
            ))}
          </span>
          {COLOR_SCHEME_LABELS[scheme]}
        </button>
      ))}
    </div>
  );
}
