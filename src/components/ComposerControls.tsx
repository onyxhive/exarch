import type { ReactNode } from "react";
import type { Provider } from "../types";
import { Check, ChevronDown, FolderGit2 } from "lucide-react";
import { CLAUDE_COMMANDS, DEFAULT_MODEL } from "../agentOptions";
import { ProviderLogo } from "./ProviderLogo";
import { cn, FOCUS_RING, MENU_ITEM, MENU_POPUP, MenuLabel } from "./ui";
import { usePopup } from "./usePopup";

export interface ModelChoice {
  value: string;
  label: string;
  description: string;
}

export interface AgentChoice {
  provider: Provider;
  command: string;
  model: string;
  effort: string;
}

const RESOLVED_NAME_SEPARATOR = " · ";
const EFFORT_LABELS: Record<string, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra High",
  max: "Max",
};
const SHORTEST_BAR_PX = 3;
const TALLEST_BAR_PX = 11;

export const CONTROL_CLASS = cn(
  "relative inline-flex h-8 min-w-0 shrink cursor-pointer items-center gap-1.5 rounded-full ps-3 pe-2",
  "text-[13.5px] font-medium whitespace-nowrap text-soft transition-colors duration-150",
  "hover:bg-press aria-expanded:bg-press disabled:pointer-events-none disabled:opacity-45",
  "[&_svg]:shrink-0",
  FOCUS_RING,
);

const STATIC_CONTROL_CLASS = cn(
  "inline-flex h-8 shrink-0 items-center gap-1.5 px-2 text-[12.5px] whitespace-nowrap text-soft",
  "[&_svg]:size-3.5 [&_svg]:shrink-0",
);

export function commandNameOf(command: string): string {
  return command.replace(/^claude-?/, "") || "claude";
}

export function modelNameOf(model: ModelChoice | undefined, fallback: string): string {
  if (!model) return fallback;
  const [resolved] = model.description.split(RESOLVED_NAME_SEPARATOR);
  const hasResolvedName = model.description.includes(RESOLVED_NAME_SEPARATOR) && resolved.trim().length > 0;
  return hasResolvedName ? resolved.trim() : model.label;
}

export function isDefaultModel(model: ModelChoice): boolean {
  return model.value === DEFAULT_MODEL;
}

export function effortLabelOf(effort: string): string {
  return EFFORT_LABELS[effort] ?? effort.charAt(0).toUpperCase() + effort.slice(1);
}

function barHeight(position: number, count: number): number {
  if (count < 2) return TALLEST_BAR_PX;
  return SHORTEST_BAR_PX + ((TALLEST_BAR_PX - SHORTEST_BAR_PX) * position) / (count - 1);
}

export function ReasoningBars({ count, filled }: { count: number; filled: number }) {
  return (
    <span aria-hidden="true" className="flex h-2.75 shrink-0 items-end gap-[1.5px]">
      {Array.from({ length: count }, (_, position) => (
        <i
          key={position}
          className={cn("w-0.5 rounded-full", position < filled ? "bg-current" : "bg-ghost")}
          style={{ height: barHeight(position, count) }}
        />
      ))}
    </span>
  );
}

export type PopupSide = "top" | "bottom";

export const POPUP_SIDE_CLASS: Record<PopupSide, string> = {
  top: "bottom-full mb-3.5",
  bottom: "top-full mt-2",
};

export type PopupAlign = "start" | "end";

export const POPUP_ALIGN_CLASS: Record<PopupAlign, string> = {
  start: "left-0",
  end: "right-0",
};

export const POPUP_ENTER = cn(
  "transition-[opacity,scale] duration-[140ms,240ms] ease-fluid starting:opacity-0 starting:scale-94",
  "motion-reduce:transition-none",
);

interface PickerPlacement {
  side?: PopupSide;
  align?: PopupAlign;
  disabledReason?: string;
}

interface ModelPickerProps extends PickerPlacement {
  choice: AgentChoice;
  models: ModelChoice[];
  onChange: (update: Partial<AgentChoice>) => void;
}

export function OptionCheck({ isSelected }: { isSelected: boolean }) {
  return <Check className={cn("ms-auto size-3.5 text-bright", !isSelected && "invisible")} />;
}

const MODEL_ROW = cn(MENU_ITEM, "items-start py-[5px]");

interface ChoiceOptionsProps {
  choice: AgentChoice;
  onChoose: (update: Partial<AgentChoice>) => void;
}

export function CommandOptions({ choice, onChoose }: ChoiceOptionsProps) {
  return (
    <div className="flex flex-col gap-px">
      <MenuLabel>Account</MenuLabel>
      {CLAUDE_COMMANDS.map((command) => {
        const isSelected = choice.command === command;
        return (
          <button
            key={command}
            type="button"
            role="menuitemradio"
            aria-checked={isSelected}
            className={MENU_ITEM}
            onClick={() => onChoose({ provider: "Claude Code", command })}
          >
            <ProviderLogo provider="Claude Code" size={15} className="text-soft" />
            <span className="truncate">{command}</span>
            <OptionCheck isSelected={isSelected} />
          </button>
        );
      })}
    </div>
  );
}

export function ModelOptions({ choice, models, onChoose }: ChoiceOptionsProps & { models: ModelChoice[] }) {
  return (
    <>
      <MenuLabel>Model</MenuLabel>
      <div className="flex max-h-60 flex-col gap-px overflow-y-auto">
        {models.map((model) => (
          <button
            key={model.value}
            type="button"
            role="menuitemradio"
            aria-checked={model.value === choice.model}
            className={MODEL_ROW}
            onClick={() => onChoose({ model: model.value })}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">
                {modelNameOf(model, model.value)}
                {isDefaultModel(model) && <span className="ms-1.5 font-normal text-soft">Default</span>}
              </span>
              {model.description && (
                <span className="line-clamp-2 text-[12.5px] leading-4 font-normal text-soft">{model.description}</span>
              )}
            </span>
            <OptionCheck isSelected={model.value === choice.model} />
          </button>
        ))}
      </div>
    </>
  );
}

export function ModelPicker(props: ModelPickerProps) {
  const { choice, models, onChange, side = "bottom", align = "start", disabledReason } = props;
  const popup = usePopup();
  const modelName = modelNameOf(
    models.find((model) => model.value === choice.model),
    choice.model,
  );

  function choose(update: Partial<AgentChoice>) {
    onChange(update);
    if (update.model) popup.close();
  }

  return (
    <div className="relative" ref={popup.rootRef} title={disabledReason}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={popup.isOpen}
        className={CONTROL_CLASS}
        disabled={disabledReason !== undefined}
        onClick={popup.toggle}
      >
        <span className="sr-only">Model</span>
        <ProviderLogo provider={choice.provider} size={14} className="text-soft" />
        <span className="max-w-40 truncate font-semibold text-text">{modelName}</span>
        <span className="truncate">{commandNameOf(choice.command)}</span>
        <ChevronDown className="size-3.5" strokeWidth={2.2} />
      </button>
      {popup.isOpen && (
        <div
          role="dialog"
          aria-label="Choose the account and model"
          className={cn(
            MENU_POPUP,
            POPUP_ENTER,
            "absolute grid w-[32rem] grid-cols-[12rem_minmax(0,1fr)] overflow-hidden p-0",
            POPUP_SIDE_CLASS[side],
            POPUP_ALIGN_CLASS[align],
          )}
        >
          <div className="border-r border-line-2 p-1.5">
            <CommandOptions choice={choice} onChoose={choose} />
          </div>
          <div className="flex min-w-0 flex-col p-1.5">
            <ModelOptions choice={choice} models={models} onChoose={choose} />
          </div>
        </div>
      )}
    </div>
  );
}

interface EffortPickerProps extends PickerPlacement {
  effort: string;
  levels: string[];
  onChange: (effort: string) => void;
}

export function EffortPicker(props: EffortPickerProps) {
  const { effort, levels, onChange, side = "bottom", align = "start", disabledReason } = props;
  const popup = usePopup();
  return (
    <div className="relative" ref={popup.rootRef} title={disabledReason}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={popup.isOpen}
        className={CONTROL_CLASS}
        disabled={disabledReason !== undefined}
        onClick={popup.toggle}
      >
        <span className="sr-only">Reasoning</span>
        <ReasoningBars count={levels.length} filled={levels.indexOf(effort) + 1} />
        <span className="text-text">{effortLabelOf(effort)}</span>
        <ChevronDown className="size-3.5" strokeWidth={2.2} />
      </button>
      {popup.isOpen && (
        <div
          role="menu"
          aria-label="Reasoning"
          className={cn(MENU_POPUP, POPUP_ENTER, "absolute w-48", POPUP_SIDE_CLASS[side], POPUP_ALIGN_CLASS[align])}
        >
          <MenuLabel>Reasoning</MenuLabel>
          {levels.map((level, position) => (
            <button
              key={level}
              type="button"
              role="menuitemradio"
              aria-checked={level === effort}
              className={MENU_ITEM}
              onClick={() => {
                onChange(level);
                popup.close();
              }}
            >
              <ReasoningBars count={levels.length} filled={position + 1} />
              {effortLabelOf(level)}
              <OptionCheck isSelected={level === effort} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ChatWorkspaceControls({ worktreePath }: { worktreePath: string | null }) {
  if (!worktreePath) return null;
  return (
    <StaticControl icon={<FolderGit2 />} title={`Worktree: ${worktreePath}`}>
      Worktree
    </StaticControl>
  );
}

export function StaticControl({ icon, children, title }: { icon: ReactNode; children: ReactNode; title: string }) {
  return (
    <span className={STATIC_CONTROL_CLASS} title={title}>
      {icon}
      <span className="flex min-w-0 @max-[44rem]:hidden">{children}</span>
    </span>
  );
}
