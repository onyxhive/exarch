import { useId, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Search, Star, Zap } from "lucide-react";
import { CLAUDE_COMMANDS } from "../agentOptions";
import { agentLabelOf, MAIN_AGENT } from "../agentTypes";
import type { OptionLock } from "../liveOptions";
import { PERMISSION_MODE_INFO, type PermissionMode } from "../permissionModes";
import type { UsageReport } from "../planUsage";
import { formatCost, type WindowSpend } from "../usageCosts";
import { usePlanUsage, type AccountUsage } from "../usePlanUsage";
import { useUsageCosts } from "../useUsageCosts";
import {
  CONTROL_CLASS,
  effortLabelOf,
  isDefaultModel,
  modelNameOf,
  POPUP_ALIGN_CLASS,
  POPUP_ENTER,
  POPUP_SIDE_CLASS,
  ReasoningBars,
  type AgentChoice,
  type ModelChoice,
  type PopupAlign,
  type PopupSide,
} from "./ComposerControls";
import { AgentTypeMenu, type AgentTypeChoice } from "./AgentTypeMenu";
import { PermissionModeMenu } from "./PermissionModeMenu";
import { ProviderLogo } from "./ProviderLogo";
import { cn, FOCUS_RING, MENU_POPUP } from "./ui";
import { useFavoriteModels, type FavoriteModel } from "./useFavoriteModels";
import { usePopup } from "./usePopup";

interface Toggle {
  isEnabled: boolean;
  onChange: (isEnabled: boolean) => void;
}

interface AgentPickerProps {
  choice: AgentChoice;
  models: ModelChoice[];
  efforts: string[];
  permissionMode: PermissionMode;
  onChange: (update: Partial<AgentChoice>) => void;
  onPermissionModeChange: (mode: PermissionMode) => void;
  fastMode?: Toggle;
  ultracode?: Toggle;
  agentType?: AgentTypeChoice;
  side?: PopupSide;
  align?: PopupAlign;
  lockReasonFor?: OptionLock;
}

interface ModelRowData extends FavoriteModel {
  isDefault: boolean;
}

const CLAUDE_PROVIDER = "Claude Code";
const POPUP_ORIGIN_CLASS: Record<PopupSide, Record<PopupAlign, string>> = {
  top: { start: "origin-bottom-left", end: "origin-bottom-right" },
  bottom: { start: "origin-top-left", end: "origin-top-right" },
};
const MAX_JUMP_SHORTCUTS = 9;
const ULTRACODE_LABEL = "Ultracode";
const RAIL_BUTTON = cn(
  "flex w-full cursor-pointer items-start gap-[9px] rounded-[13px] px-[9px] py-[7px] text-left font-medium text-text",
  "transition-colors duration-150 enabled:hover:bg-hover aria-pressed:bg-pop-on aria-pressed:text-bright",
  "disabled:cursor-not-allowed disabled:opacity-60 [&>svg]:mt-px [&>svg]:text-soft",
  FOCUS_RING,
);
const MODEL_ROW = cn(
  "group flex h-8 cursor-pointer items-center gap-[7px] rounded-xl ps-[7px] pe-[9px] font-medium text-text",
  "data-[active=true]:bg-pop-on data-[active=true]:text-bright aria-disabled:cursor-not-allowed",
  "aria-disabled:opacity-60",
);
const REASONING_ROW = cn(
  "flex h-8 w-full cursor-pointer items-center gap-[9px] rounded-xl px-[9px] font-medium text-text",
  "transition-colors duration-150 enabled:hover:bg-hover aria-checked:bg-pop-on aria-checked:text-bright",
  "disabled:cursor-not-allowed disabled:opacity-60",
  FOCUS_RING,
);
const SPEED_SEGMENT = cn(
  "flex h-6.5 cursor-pointer items-center gap-[5px] rounded-full px-3 font-medium text-soft transition-colors",
  "duration-150 hover:text-bright aria-pressed:bg-control aria-pressed:text-bright aria-pressed:shadow-lift-btn",
  "disabled:cursor-not-allowed disabled:opacity-60",
  FOCUS_RING,
);

function usageLineOf(usage: AccountUsage, spend: WindowSpend | undefined): string {
  const { report, problem, isLoading } = usage;
  if (report) return planLineOf(report, spend);
  if (problem) return "Usage unavailable";
  return isLoading ? "Checking usage" : "";
}

function planLineOf(report: UsageReport, spend: WindowSpend | undefined): string {
  const { week, hasPlanLimits } = report.usage;
  if (hasPlanLimits && week) return `${Math.round(week.utilization)}% of week`;
  return `${formatCost(spend?.today.costUsd ?? 0)} today`;
}

function cycle(index: number, step: number, length: number): number {
  return (index + step + length) % length;
}

function jumpIndexOf(event: KeyboardEvent): number | null {
  if (!event.metaKey && !event.ctrlKey) return null;
  const digit = Number(event.key);
  return Number.isInteger(digit) && digit >= 1 && digit <= MAX_JUMP_SHORTCUTS ? digit - 1 : null;
}

function optionIdOf(listId: string, index: number): string {
  return `${listId}-${index}`;
}

interface AccountRailProps {
  choice: AgentChoice;
  isShowingFavorites: boolean;
  lockReasonFor?: OptionLock;
  onFavorites: () => void;
  onAccount: (command: string) => void;
}

function AccountRail({ choice, isShowingFavorites, lockReasonFor, onFavorites, onAccount }: AccountRailProps) {
  const usage = usePlanUsage(CLAUDE_COMMANDS, true);
  const spend = useUsageCosts(true);
  return (
    <div
      role="group"
      aria-label="Account"
      className="flex flex-col gap-px overflow-y-auto border-r border-line-2 p-1.5"
    >
      <button type="button" aria-pressed={isShowingFavorites} className={RAIL_BUTTON} onClick={onFavorites}>
        <Star className={cn("size-4", isShowingFavorites && "fill-current")} strokeWidth={1.7} />
        <span>Favorites</span>
      </button>
      <hr className="mx-[9px] my-[5px] h-px border-0 bg-line" />
      {usage.accounts.map(({ command, account }) => {
        const lockReason = lockReasonFor?.({ command });
        return (
          <button
            key={command}
            type="button"
            aria-pressed={!isShowingFavorites && choice.command === command}
            title={lockReason}
            disabled={lockReason !== undefined}
            className={RAIL_BUTTON}
            onClick={() => onAccount(command)}
          >
            <ProviderLogo provider={CLAUDE_PROVIDER} size={16} />
            <span className="grid min-w-0">
              <span className="truncate">{command}</span>
              <span className="truncate text-[12.5px] leading-[17px] font-normal text-soft">
                {usageLineOf(account, spend.get(command))}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

interface ModelRowProps {
  row: ModelRowData;
  optionId: string;
  index: number;
  isActive: boolean;
  isSelected: boolean;
  isFavorite: boolean;
  lockReason?: string;
  onPick: () => void;
  onHighlight: () => void;
  onToggleFavorite: () => void;
}

function ModelRow(props: ModelRowProps) {
  const { row, optionId, index, isActive, isSelected, isFavorite, lockReason } = props;
  return (
    <div
      id={optionId}
      role="option"
      aria-selected={isSelected}
      aria-disabled={lockReason !== undefined}
      data-active={isActive}
      title={lockReason}
      className={MODEL_ROW}
      onPointerMove={() => !isActive && props.onHighlight()}
      onMouseDown={(event) => event.preventDefault()}
      onClick={props.onPick}
    >
      <span className="flex w-4 shrink-0 justify-center text-bright">
        {isSelected && <Check aria-hidden="true" className="size-3.75" strokeWidth={2.4} />}
      </span>
      <span className="min-w-0 flex-1 truncate">
        {row.label}
        {row.isDefault && <span className="ms-1.5 text-[12.5px] font-normal text-soft">Default</span>}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "flex size-5 shrink-0 items-center justify-center text-soft hover:text-bright",
          !isFavorite && !isActive && "opacity-0",
        )}
        onClick={(event) => {
          event.stopPropagation();
          props.onToggleFavorite();
        }}
      >
        <Star className={cn("size-3.5", isFavorite && "fill-current")} strokeWidth={1.7} />
      </span>
      <kbd aria-hidden="true" className="min-w-6 text-right font-sans text-[12.5px] text-soft">
        {index < MAX_JUMP_SHORTCUTS ? `⌘${index + 1}` : ""}
      </kbd>
    </div>
  );
}

interface ReasoningColumnProps {
  modelName: string;
  efforts: string[];
  effort: string;
  ultracode?: Toggle;
  lockReasonFor?: OptionLock;
  onPick: (effort: string) => void;
}

function ReasoningColumn({ modelName, efforts, effort, ultracode, lockReasonFor, onPick }: ReasoningColumnProps) {
  const isUltracode = ultracode?.isEnabled ?? false;
  const levelCount = efforts.length + (ultracode ? 1 : 0);
  return (
    <div role="radiogroup" aria-label="Reasoning" className="flex flex-col gap-px overflow-y-auto p-1.5">
      <div aria-hidden="true" className="h-7.5 shrink-0 px-[9px] pt-1.5 text-[12.5px] text-soft">
        Reasoning
      </div>
      {efforts.length === 0 && (
        <p className="px-[9px] py-1 text-[12.5px] text-soft">{`Not adjustable on ${modelName}`}</p>
      )}
      {efforts.map((level, position) => {
        const isSelected = !isUltracode && level === effort;
        const lockReason = lockReasonFor?.({ effort: level });
        return (
          <button
            key={level}
            type="button"
            role="radio"
            aria-checked={isSelected}
            title={lockReason}
            disabled={lockReason !== undefined}
            className={REASONING_ROW}
            onClick={() => onPick(level)}
          >
            <ReasoningBars count={levelCount} filled={position + 1} />
            <span className="min-w-0 flex-1 truncate text-left">{effortLabelOf(level)}</span>
            {isSelected && <Check aria-hidden="true" className="size-3.75 shrink-0" strokeWidth={2.4} />}
          </button>
        );
      })}
      {ultracode && (
        <button
          type="button"
          role="radio"
          aria-checked={isUltracode}
          className={REASONING_ROW}
          onClick={() => ultracode.onChange(true)}
        >
          <ReasoningBars count={levelCount} filled={levelCount} />
          <span className="min-w-0 flex-1 truncate text-left">{ULTRACODE_LABEL}</span>
          {isUltracode && <Check aria-hidden="true" className="size-3.75 shrink-0" strokeWidth={2.4} />}
        </button>
      )}
    </div>
  );
}

function SpeedToggle({ isEnabled, onChange }: Toggle) {
  return (
    <div role="group" aria-label="Speed" className="flex shrink-0 rounded-full bg-well p-[3px]">
      <button type="button" aria-pressed={!isEnabled} className={SPEED_SEGMENT} onClick={() => onChange(false)}>
        Standard
      </button>
      <button type="button" aria-pressed={isEnabled} className={SPEED_SEGMENT} onClick={() => onChange(true)}>
        <Zap className="size-3.5" strokeWidth={1.7} />
        Fast
      </button>
    </div>
  );
}

interface PickerPanelProps extends AgentPickerProps {
  onClose: () => void;
}

function PickerPanel(props: PickerPanelProps) {
  const { choice, models, efforts, permissionMode, onChange, onPermissionModeChange, fastMode, ultracode } = props;
  const { agentType, lockReasonFor } = props;
  const listId = useId();
  const [isShowingFavorites, setIsShowingFavorites] = useState(false);
  const [query, setQuery] = useState("");
  const favorites = useFavoriteModels();
  const modelRows: ModelRowData[] = models.map((model) => ({
    command: choice.command,
    model: model.value,
    label: modelNameOf(model, model.value),
    isDefault: isDefaultModel(model),
  }));
  const favoriteRows: ModelRowData[] = favorites.favorites.map((favorite) => ({ ...favorite, isDefault: false }));
  const needle = query.trim().toLowerCase();
  const rows = (isShowingFavorites ? favoriteRows : modelRows).filter((row) =>
    row.label.toLowerCase().includes(needle),
  );
  const selectedIndex = rows.findIndex((row) => row.command === choice.command && row.model === choice.model);
  const [activeIndex, setActiveIndex] = useState(Math.max(0, selectedIndex));
  const active = Math.min(activeIndex, rows.length - 1);
  const modelName = modelNameOf(
    models.find((model) => model.value === choice.model),
    choice.model,
  );

  function rowLockReason(row: FavoriteModel): string | undefined {
    return lockReasonFor?.({ command: row.command });
  }

  function pick(row: ModelRowData | undefined): boolean {
    if (!row || rowLockReason(row)) return false;
    onChange({ provider: CLAUDE_PROVIDER, command: row.command, model: row.model });
    return true;
  }

  function pickEffort(effort: string) {
    onChange({ effort });
    if (ultracode?.isEnabled) ultracode.onChange(false);
  }

  function showFavorites() {
    setIsShowingFavorites(!isShowingFavorites);
    setActiveIndex(0);
  }

  function chooseAccount(command: string) {
    setIsShowingFavorites(false);
    setActiveIndex(0);
    onChange({ provider: CLAUDE_PROVIDER, command });
  }

  function navigate(event: KeyboardEvent) {
    const jump = jumpIndexOf(event);
    if (jump !== null) {
      event.preventDefault();
      if (pick(rows[jump])) setActiveIndex(jump);
      return;
    }
    if (rows.length === 0 || !(event.target instanceof HTMLInputElement)) return;
    const moves: Record<string, () => void> = {
      ArrowDown: () => setActiveIndex(cycle(active, 1, rows.length)),
      ArrowUp: () => setActiveIndex(cycle(active, -1, rows.length)),
      Enter: () => pick(rows[active]) && props.onClose(),
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    move();
  }

  return (
    <div
      className="grid h-full grid-cols-[166px_226px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)_auto]"
      onKeyDown={navigate}
    >
      <AccountRail
        choice={choice}
        isShowingFavorites={isShowingFavorites}
        lockReasonFor={lockReasonFor}
        onFavorites={showFavorites}
        onAccount={chooseAccount}
      />
      <div className="flex min-h-0 flex-col border-r border-line-2">
        <div className="flex h-10.5 shrink-0 items-center gap-2 border-b border-line-2 px-3.5 text-soft">
          <Search aria-hidden="true" className="size-3.75 shrink-0" strokeWidth={1.9} />
          <input
            role="combobox"
            aria-expanded={rows.length > 0}
            aria-controls={rows.length > 0 ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={rows.length > 0 ? optionIdOf(listId, active) : undefined}
            aria-label="Search models"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            autoFocus
            value={query}
            placeholder="Search models"
            className="min-w-0 flex-1 bg-transparent text-bright outline-none placeholder:text-soft"
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
          />
        </div>
        {rows.length === 0 && (
          <p role="status" className="px-[15px] py-3.5 text-[12.5px] text-soft">
            {isShowingFavorites && !needle ? "Star a model to keep it here" : "No models match"}
          </p>
        )}
        <div
          id={listId}
          role="listbox"
          aria-label="Models"
          hidden={rows.length === 0}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto p-1.5"
        >
          {rows.map((row, index) => (
            <ModelRow
              key={`${row.command}:${row.model}`}
              row={row}
              optionId={optionIdOf(listId, index)}
              index={index}
              isActive={index === active}
              isSelected={row.command === choice.command && row.model === choice.model}
              isFavorite={favorites.isFavorite(row)}
              lockReason={rowLockReason(row)}
              onPick={() => pick(row) && setActiveIndex(index)}
              onHighlight={() => setActiveIndex(index)}
              onToggleFavorite={() => favorites.toggle({ command: row.command, model: row.model, label: row.label })}
            />
          ))}
        </div>
      </div>
      <ReasoningColumn
        modelName={modelName}
        efforts={efforts}
        effort={choice.effort}
        ultracode={ultracode}
        lockReasonFor={lockReasonFor}
        onPick={pickEffort}
      />
      <div className="col-span-full flex items-center gap-1 border-t border-line-2 p-2">
        {fastMode && <SpeedToggle {...fastMode} />}
        <span className="grow" />
        <div className="relative flex items-center gap-1">
          {agentType && <AgentTypeMenu {...agentType} lockReasonFor={lockReasonFor} />}
          <PermissionModeMenu mode={permissionMode} onPick={onPermissionModeChange} lockReasonFor={lockReasonFor} />
        </div>
      </div>
    </div>
  );
}

export function AgentPicker(props: AgentPickerProps) {
  const { choice, models, efforts, permissionMode, agentType, fastMode, ultracode } = props;
  const { side = "bottom", align = "start" } = props;
  const popup = usePopup();
  const modelName = modelNameOf(
    models.find((model) => model.value === choice.model),
    choice.model,
  );
  const reasoning = ultracode?.isEnabled ? ULTRACODE_LABEL : efforts.length > 0 ? effortLabelOf(choice.effort) : null;
  const agent = agentType?.agent ?? MAIN_AGENT;
  const details = [choice.command, agentLabelOf(agent), PERMISSION_MODE_INFO[permissionMode].shortLabel];

  return (
    <div className="relative min-w-0" ref={popup.rootRef}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={popup.isOpen}
        title={details.join(" · ")}
        className={CONTROL_CLASS}
        onClick={popup.toggle}
      >
        <span className="sr-only">Agent</span>
        <ProviderLogo provider={choice.provider} size={14} />
        <span className="min-w-0 truncate font-semibold text-text">{modelName}</span>
        {reasoning && <span className="@max-[28rem]:hidden">{reasoning}</span>}
        {fastMode?.isEnabled && (
          <>
            <span className="sr-only">Fast</span>
            <Zap aria-hidden="true" className="size-3.5" strokeWidth={1.8} />
          </>
        )}
        <ChevronDown aria-hidden="true" className="size-3.5" strokeWidth={2.2} />
      </button>
      {popup.isOpen && (
        <div
          role="dialog"
          aria-label="Agent"
          className={cn(
            MENU_POPUP,
            POPUP_ENTER,
            "absolute h-[376px] w-[560px] max-w-[calc(100vw-1rem)] overflow-visible p-0",
            POPUP_SIDE_CLASS[side],
            POPUP_ALIGN_CLASS[align],
            POPUP_ORIGIN_CLASS[side][align],
          )}
        >
          <PickerPanel {...props} onClose={popup.close} />
        </div>
      )}
    </div>
  );
}
