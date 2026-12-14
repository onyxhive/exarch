import { useState, type FormEvent } from "react";
import { Bookmark, ChevronDown, Pencil, Play, Trash2 } from "lucide-react";
import type { SessionPreset } from "../presets";
import { CONTROL_CLASS } from "./ComposerControls";
import {
  cn,
  GHOST_BUTTON,
  ICON_BUTTON,
  MENU_ITEM,
  MENU_POPUP,
  MenuLabel,
  MenuSeparator,
  PRIMARY_BUTTON,
  TEXT_INPUT,
} from "./ui";
import { usePopup } from "./usePopup";

interface PresetPickerProps {
  presets: SessionPreset[];
  problem: string | null;
  onApply: (preset: SessionPreset) => void;
  onStart: (preset: SessionPreset) => void;
  onSave: (name: string) => Promise<void>;
  onRename: (preset: SessionPreset, name: string) => Promise<void>;
  onDelete: (preset: SessionPreset) => Promise<void>;
}

interface PresetNameFormProps {
  label: string;
  placeholder: string;
  submitLabel: string;
  initialName?: string;
  onSubmit: (name: string) => Promise<void>;
}

function PresetNameForm({ label, placeholder, submitLabel, initialName = "", onSubmit }: PresetNameFormProps) {
  const [name, setName] = useState(initialName);
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setIsBusy(true);
    try {
      await onSubmit(name.trim());
      setName("");
      setProblem(null);
    } catch (failure) {
      setProblem(String(failure));
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-1 p-1.5" aria-label={label}>
      <div className="flex items-center gap-1.5">
        <input
          className={cn(TEXT_INPUT, "h-7 text-xs")}
          placeholder={placeholder}
          aria-label="Preset name"
          autoFocus={initialName !== ""}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit" className={cn(PRIMARY_BUTTON, "h-7 px-2.5 text-xs")} disabled={!name.trim() || isBusy}>
          {submitLabel}
        </button>
      </div>
      {problem && <span className="px-0.5 text-xs text-error-foreground">{problem}</span>}
    </form>
  );
}

interface PresetRowProps {
  preset: SessionPreset;
  onApply: () => void;
  onStart: () => void;
  onRename: () => void;
  onDelete: () => Promise<void>;
}

function PresetRow({ preset, onApply, onStart, onRename, onDelete }: PresetRowProps) {
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  function remove() {
    onDelete().catch((failure: unknown) => setProblem(String(failure)));
  }

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-1">
        <button
          type="button"
          role="menuitem"
          title={preset.prompt ?? undefined}
          className={MENU_ITEM}
          onClick={onApply}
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
            onClick={onStart}
          >
            <Play />
          </button>
        )}
        <button
          type="button"
          role="menuitem"
          aria-label={`Rename ${preset.name}`}
          title="Rename"
          className={ICON_BUTTON}
          onClick={onRename}
        >
          <Pencil />
        </button>
        {isConfirmingDelete ? (
          <button
            type="button"
            role="menuitem"
            className={cn(GHOST_BUTTON, "h-7 px-2 text-xs text-error-foreground")}
            onClick={remove}
          >
            Delete?
          </button>
        ) : (
          <button
            type="button"
            role="menuitem"
            aria-label={`Delete ${preset.name}`}
            title="Delete"
            className={ICON_BUTTON}
            onClick={() => setIsConfirmingDelete(true)}
          >
            <Trash2 />
          </button>
        )}
      </div>
      {problem && <span className="px-2 pb-1 text-xs text-error-foreground">{problem}</span>}
    </div>
  );
}

export function PresetPicker({ presets, problem, onApply, onStart, onSave, onRename, onDelete }: PresetPickerProps) {
  const popup = usePopup();
  const [renamingId, setRenamingId] = useState<string | null>(null);

  function toggleMenu() {
    setRenamingId(null);
    popup.toggle();
  }

  async function rename(preset: SessionPreset, name: string) {
    await onRename(preset, name);
    setRenamingId(null);
  }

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
        onClick={toggleMenu}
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
          {presets.map((preset) =>
            preset.id === renamingId ? (
              <PresetNameForm
                key={preset.id}
                label={`Rename ${preset.name}`}
                placeholder="Preset name"
                submitLabel="Rename"
                initialName={preset.name}
                onSubmit={(name) => rename(preset, name)}
              />
            ) : (
              <PresetRow
                key={preset.id}
                preset={preset}
                onApply={() => choose(() => onApply(preset))}
                onStart={() => choose(() => onStart(preset))}
                onRename={() => setRenamingId(preset.id)}
                onDelete={() => onDelete(preset)}
              />
            ),
          )}
          <MenuSeparator />
          <PresetNameForm
            label="Save these picks as a preset"
            placeholder="Save these picks as…"
            submitLabel="Save"
            onSubmit={onSave}
          />
        </div>
      )}
    </div>
  );
}
