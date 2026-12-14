import { useState, type FormEvent } from "react";
import { Bookmark, ChevronDown, Play } from "lucide-react";
import type { SessionPreset } from "../presets";
import { CONTROL_CLASS } from "./ComposerControls";
import { cn, ICON_BUTTON, MENU_ITEM, MENU_POPUP, MenuLabel, MenuSeparator, PRIMARY_BUTTON, TEXT_INPUT } from "./ui";
import { usePopup } from "./usePopup";

interface PresetPickerProps {
  presets: SessionPreset[];
  problem: string | null;
  onApply: (preset: SessionPreset) => void;
  onStart: (preset: SessionPreset) => void;
  onSave: (name: string) => Promise<void>;
}

function SavePresetForm({ onSave }: { onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setIsBusy(true);
    try {
      await onSave(name.trim());
      setName("");
      setProblem(null);
    } catch (failure) {
      setProblem(String(failure));
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-1 p-1.5" aria-label="Save these picks as a preset">
      <div className="flex items-center gap-1.5">
        <input
          className={cn(TEXT_INPUT, "h-7 text-xs")}
          placeholder="Save these picks as…"
          aria-label="Preset name"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit" className={cn(PRIMARY_BUTTON, "h-7 px-2.5 text-xs")} disabled={!name.trim() || isBusy}>
          Save
        </button>
      </div>
      {problem && <span className="px-0.5 text-xs text-error-foreground">{problem}</span>}
    </form>
  );
}

export function PresetPicker({ presets, problem, onApply, onStart, onSave }: PresetPickerProps) {
  const popup = usePopup();

  function choose(action: () => void) {
    action();
    popup.close();
  }

  return (
    <div className="relative min-w-0" ref={popup.rootRef}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={popup.isOpen}
        aria-label="Presets"
        className={CONTROL_CLASS}
        onClick={popup.toggle}
      >
        <Bookmark />
        <span>Presets</span>
        <ChevronDown className="-me-1 size-3.5" />
      </button>
      {popup.isOpen && (
        <div
          role="menu"
          aria-label="Presets"
          className={cn(MENU_POPUP, "absolute top-full left-0 mt-2 w-max max-w-[min(24rem,90vw)] min-w-64")}
        >
          <MenuLabel>Presets</MenuLabel>
          {presets.length === 0 && <div className="px-2 py-1 text-xs text-muted-foreground">No presets yet</div>}
          {problem && <div className="px-2 py-1 text-xs text-error-foreground">{problem}</div>}
          {presets.map((preset) => (
            <div key={preset.id} className="flex items-center gap-1">
              <button
                type="button"
                role="menuitem"
                title={preset.prompt ?? undefined}
                className={MENU_ITEM}
                onClick={() => choose(() => onApply(preset))}
              >
                <Bookmark />
                <span className="min-w-0 flex-1 truncate">{preset.name}</span>
              </button>
              {preset.prompt && (
                <button
                  type="button"
                  role="menuitem"
                  aria-label={`Start ${preset.name} with its prompt`}
                  title="Start with its prompt"
                  className={ICON_BUTTON}
                  onClick={() => choose(() => onStart(preset))}
                >
                  <Play />
                </button>
              )}
            </div>
          ))}
          <MenuSeparator />
          <SavePresetForm onSave={onSave} />
        </div>
      )}
    </div>
  );
}
