import { useState, type ReactNode } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { Bell, Bot, Clock, Contrast, GitBranch, Info, Keyboard, Smartphone, type LucideIcon } from "lucide-react";
import { effortOptionsFor, modelChoices } from "../agentChoices";
import { CLAUDE_COMMANDS, DEFAULT_EFFORT } from "../agentOptions";
import { MAIN_AGENT } from "../agentTypes";
import type { ChatOptions, Settings } from "../api";
import { GH_NOT_INSTALLED, ghProblemOf, PREFERRED_EDITOR_SETTING, prApi, WORK_IN_WORKTREES_SETTING } from "../gitApi";
import { comboKeys, KEYBINDINGS, SHORTCUT_COMMAND_TITLES, type ShortcutCommand } from "../keybindings";
import {
  BRANCH_PREFIX_SETTING,
  CHAT_WIDTH_SETTING,
  type ChatWidth,
  choiceOf,
  COLOR_SCHEME_SETTING,
  COLOR_SCHEMES,
  DEFAULT_BRANCH_PREFIX,
  DIFF_COLOR_SCHEME_SETTING,
  type DiffColorScheme,
  IN_APP_NOTIFICATIONS_SETTING,
  isToggleOn,
  isValidBranchPrefix,
  SEND_SHORTCUT_SETTING,
  type SendShortcut,
  START_FROM_REMOTE_SETTING,
  SYSTEM_NOTIFICATIONS_SETTING,
  TIMESTAMP_FORMAT_SETTING,
  type TimestampFormat,
} from "../preferences";
import {
  DEFAULT_PERMISSION_MODE,
  defaultPermissionModeOf,
  PERMISSION_MODE_INFO,
  PERMISSION_MODE_SETTING,
  PERMISSION_MODES,
  type PermissionMode,
} from "../permissionModes";
import type { Project } from "../types";
import { useCapabilities } from "../useCapabilities";
import { useLoaded } from "../useLoaded";
import { MERGE_METHOD_LABELS, MERGE_METHODS, useMergeMethod } from "../useMergeMethod";
import { useEditors } from "../useProjectTools";
import { canSendSystemNotifications } from "../systemNotifications";
import { EffortPicker, ModelPicker, type AgentChoice } from "./ComposerControls";
import { ExarchMark } from "./ExarchMark";
import { RemoteAccessSection } from "./RemoteAccessSection";
import { SchedulesSection } from "./SchedulesSection";
import { ThemePicker } from "./ThemePicker";
import { type SelectOption, SettingsRow, SettingsSection, SettingsSelect, Switch } from "./settingsControls";
import { cn, FOCUS_RING, Kbd, TEXT_INPUT } from "./ui";

interface SettingsPageProps {
  settings: Settings;
  projects: Project[];
  defaultChoice: AgentChoice;
  onDefaultChoiceChange: (choice: AgentChoice) => void;
  onRemember: (key: string, value: string) => void;
}

interface SettingsGroupProps {
  settings: Settings;
  onRemember: (key: string, value: string) => void;
}

type SettingsPane = "appearance" | "notifications" | "providers" | "schedules" | "devices" | "git" | "shortcuts" | "about";

interface PaneInfo {
  id: SettingsPane;
  title: string;
  icon: LucideIcon;
}

const PANES: PaneInfo[] = [
  { id: "appearance", title: "Appearance", icon: Contrast },
  { id: "notifications", title: "Notifications", icon: Bell },
  { id: "providers", title: "Providers", icon: Bot },
  { id: "schedules", title: "Schedules", icon: Clock },
  { id: "devices", title: "Connected devices", icon: Smartphone },
  { id: "git", title: "Source control", icon: GitBranch },
  { id: "shortcuts", title: "Shortcuts", icon: Keyboard },
  { id: "about", title: "About", icon: Info },
];

const CHAT_WIDTH_OPTIONS: SelectOption<ChatWidth>[] = [
  { value: "comfortable", label: "Comfortable" },
  { value: "wide", label: "Wide" },
  { value: "full", label: "Full" },
];

const DIFF_COLOR_OPTIONS: SelectOption<DiffColorScheme>[] = [
  { value: "red-green", label: "Red and green" },
  { value: "blue-orange", label: "Blue and orange" },
];

const TIMESTAMP_FORMAT_OPTIONS: SelectOption<TimestampFormat>[] = [
  { value: "locale", label: "System default" },
  { value: "12-hour", label: "12-hour" },
  { value: "24-hour", label: "24-hour" },
];

const SEND_SHORTCUT_OPTIONS: SelectOption<SendShortcut>[] = [
  { value: "enter", label: "Send" },
  { value: "mod-enter-multiline", label: "New line in long prompts" },
  { value: "mod-enter", label: "New line" },
];

const PERMISSION_MODE_OPTIONS: SelectOption<PermissionMode>[] = PERMISSION_MODES.map((mode) => ({
  value: mode,
  label: mode === DEFAULT_PERMISSION_MODE ? `${PERMISSION_MODE_INFO[mode].label} (default)` : PERMISSION_MODE_INFO[mode].label,
}));

const MERGE_METHOD_OPTIONS = MERGE_METHODS.map((method) => ({ value: method, label: MERGE_METHOD_LABELS[method] }));

const SYSTEM_NOTIFICATIONS_DESCRIPTION = "A macOS alert when a chat finishes, fails or needs you while Exarch is in the background";
const SYSTEM_NOTIFICATIONS_BLOCKED = "macOS blocked notifications from Exarch. Allow them in System Settings, Notifications";

const BRANCH_PREFIX_RULE = "Use up to 32 letters, digits, dashes, underscores, dots or slashes";
const BRANCH_PREFIX_HINT = "exarch/ makes exarch/add-search. Leave empty for no prefix";

const NAV_ITEM = cn(
  "flex h-8.5 w-full cursor-pointer items-center gap-2.5 rounded-row px-2.5 text-left text-[13.5px] font-medium",
  "text-text transition-[background-color,color] duration-150 hover:bg-hover [&_svg]:size-4 [&_svg]:text-soft",
  "aria-[current=page]:bg-sel aria-[current=page]:text-bright aria-[current=page]:shadow-lift-sel",
  FOCUS_RING,
);

const SHORTCUT_KEY = "h-6 min-w-6 rounded-lg bg-control px-1.5 text-[12.5px] text-text";

interface DefaultAgentRowProps {
  choice: AgentChoice;
  projectId: string | undefined;
  onChange: (choice: AgentChoice) => void;
}

function DefaultAgentRow({ choice, projectId, onChange }: DefaultAgentRowProps) {
  const { capabilities } = useCapabilities(choice.command, projectId);
  const models = capabilities?.models ?? [];
  const efforts = effortOptionsFor(models.find((model) => model.value === choice.model));
  return (
    <SettingsRow
      title="Default agent"
      description="New chats start with this command, model and effort. Starting a chat updates it"
      control={
        <>
          <ModelPicker
            choice={choice}
            models={modelChoices(models)}
            onChange={(update) => onChange({ ...choice, ...update })}
          />
          {efforts.length > 0 && (
            <EffortPicker
              effort={efforts.includes(choice.effort) ? choice.effort : DEFAULT_EFFORT}
              levels={efforts}
              onChange={(effort) => onChange({ ...choice, effort })}
            />
          )}
        </>
      }
    />
  );
}

function EditorRow({ settings, onRemember }: SettingsGroupProps) {
  const editors = useEditors().data ?? [];
  return (
    <SettingsRow
      title="Open files in"
      description="The files panel opens files in this editor"
      control={
        <SettingsSelect
          label="Preferred editor"
          options={editors.map((editor) => ({ value: editor.id, label: editor.name }))}
          value={settings[PREFERRED_EDITOR_SETTING]}
          emptyLabel="No editor found"
          onChange={(editorId) => onRemember(PREFERRED_EDITOR_SETTING, editorId)}
        />
      }
    />
  );
}

function ghStatusLine(projectId: string | undefined, error: string | null, isLoading: boolean): string {
  if (!projectId) return "Add a project to check the GitHub CLI";
  if (isLoading) return "Checking the GitHub CLI";
  if (!error) return "Signed in and ready";
  const problem = ghProblemOf(error);
  if (problem === GH_NOT_INSTALLED) return "Not installed. Install gh to see pull requests";
  if (problem) return "Not signed in. Run gh auth login in a terminal";
  return error;
}

function GhStatusRow({ projectId }: { projectId: string | undefined }) {
  const check = useLoaded(projectId ? `gh:${projectId}` : null, () => prApi.list(projectId ?? ""));
  const isReady = Boolean(projectId) && !check.isLoading && !check.error;
  const hasProblem = Boolean(projectId) && !check.isLoading && Boolean(check.error);
  return (
    <SettingsRow
      title="GitHub CLI"
      description={
        <span className="flex items-center gap-1.5">
          {check.isLoading ? (
            <span aria-hidden className="spinner-ring" />
          ) : (
            <span
              aria-hidden
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                isReady && "bg-good",
                hasProblem && "bg-bad",
                !isReady && !hasProblem && "shadow-[inset_0_0_0_1.5px_var(--dim)]",
              )}
            />
          )}
          <span className="min-w-0 [overflow-wrap:anywhere]">{ghStatusLine(projectId, check.error, check.isLoading)}</span>
        </span>
      }
    />
  );
}

function BranchPrefixRow({ settings, onRemember }: SettingsGroupProps) {
  const saved = settings[BRANCH_PREFIX_SETTING] ?? DEFAULT_BRANCH_PREFIX;
  const [draft, setDraft] = useState(saved);
  const isValid = isValidBranchPrefix(draft.trim());

  function save() {
    const prefix = draft.trim();
    if (isValid && prefix !== saved) onRemember(BRANCH_PREFIX_SETTING, prefix);
  }

  return (
    <SettingsRow
      title="New branch names start with"
      description={isValid ? BRANCH_PREFIX_HINT : <span className="text-bad">{BRANCH_PREFIX_RULE}</span>}
      control={
        <input
          type="text"
          aria-label="Branch prefix"
          aria-invalid={!isValid}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="No prefix"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={save}
          onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
          className={cn(TEXT_INPUT, "w-40 max-w-40 font-mono text-[13px]")}
        />
      }
    />
  );
}

const SHORTCUT_COMMANDS = Object.keys(SHORTCUT_COMMAND_TITLES) as ShortcutCommand[];

function ComboKeys({ combo }: { combo: string }) {
  return (
    <span className="flex items-center gap-1">
      {comboKeys(combo).map((key) => (
        <Kbd key={key} className={SHORTCUT_KEY}>
          {key}
        </Kbd>
      ))}
    </span>
  );
}

function ShortcutsPane() {
  return (
    <SettingsSection>
      {SHORTCUT_COMMANDS.map((command) => (
        <SettingsRow
          key={command}
          isCompact
          title={SHORTCUT_COMMAND_TITLES[command]}
          control={
            <span className="flex items-center gap-3">
              {KEYBINDINGS.filter((binding) => binding.command === command).map(({ combo }) => (
                <ComboKeys key={combo} combo={combo} />
              ))}
            </span>
          }
        />
      ))}
    </SettingsSection>
  );
}

function AboutPane() {
  const version = useLoaded("app-version", getVersion);
  return (
    <div className="flex items-center gap-4 pt-1">
      <ExarchMark className="size-11.5" />
      <div className="min-w-0">
        <p className="text-lg font-bold text-bright">Exarch</p>
        <p className="text-soft tabular-nums">Version {version.data ?? "unknown"}</p>
      </div>
    </div>
  );
}

function SystemNotificationsRow({ settings, onRemember }: SettingsGroupProps) {
  const [isBlocked, setIsBlocked] = useState(false);

  async function turnOn() {
    const isAllowed = await canSendSystemNotifications();
    setIsBlocked(!isAllowed);
    onRemember(SYSTEM_NOTIFICATIONS_SETTING, String(isAllowed));
  }

  return (
    <SettingsRow
      title="System notifications"
      description={isBlocked ? <span className="text-bad">{SYSTEM_NOTIFICATIONS_BLOCKED}</span> : SYSTEM_NOTIFICATIONS_DESCRIPTION}
      control={
        <Switch
          label="System notifications"
          isChecked={isToggleOn(settings, SYSTEM_NOTIFICATIONS_SETTING, false)}
          onChange={(isChecked) =>
            isChecked ? void turnOn() : onRemember(SYSTEM_NOTIFICATIONS_SETTING, String(isChecked))
          }
        />
      }
    />
  );
}

function NotificationsPane({ settings, onRemember }: SettingsGroupProps) {
  return (
    <SettingsSection>
      <SettingsRow
        title="In-app notifications"
        description="A note in the corner when another chat finishes, fails or needs you"
        control={
          <Switch
            label="In-app notifications"
            isChecked={isToggleOn(settings, IN_APP_NOTIFICATIONS_SETTING, true)}
            onChange={(isChecked) => onRemember(IN_APP_NOTIFICATIONS_SETTING, String(isChecked))}
          />
        }
      />
      <SystemNotificationsRow settings={settings} onRemember={onRemember} />
    </SettingsSection>
  );
}

function AppearancePane({ settings, onRemember }: SettingsGroupProps) {
  return (
    <>
      <ThemePicker
        value={choiceOf(COLOR_SCHEMES, settings[COLOR_SCHEME_SETTING])}
        onChange={(scheme) => onRemember(COLOR_SCHEME_SETTING, scheme)}
      />
      <SettingsSection title="Reading">
        <SettingsRow
          title="Chat width"
          description="How wide messages and the message box grow on large screens"
          control={
            <SettingsSelect
              label="Chat width"
              options={CHAT_WIDTH_OPTIONS}
              value={settings[CHAT_WIDTH_SETTING]}
              onChange={(width) => onRemember(CHAT_WIDTH_SETTING, width)}
            />
          }
        />
        <SettingsRow
          title="Enter key"
          description="What Enter does in the message box"
          control={
            <SettingsSelect
              label="Enter key"
              options={SEND_SHORTCUT_OPTIONS}
              value={settings[SEND_SHORTCUT_SETTING]}
              onChange={(shortcut) => onRemember(SEND_SHORTCUT_SETTING, shortcut)}
            />
          }
        />
        <SettingsRow
          title="Diff colors"
          description="Colors for added and removed lines, and change counts"
          control={
            <SettingsSelect
              label="Diff colors"
              options={DIFF_COLOR_OPTIONS}
              value={settings[DIFF_COLOR_SCHEME_SETTING]}
              onChange={(scheme) => onRemember(DIFF_COLOR_SCHEME_SETTING, scheme)}
            />
          }
        />
        <SettingsRow
          title="Time format"
          description="System default follows your Mac's clock"
          control={
            <SettingsSelect
              label="Time format"
              options={TIMESTAMP_FORMAT_OPTIONS}
              value={settings[TIMESTAMP_FORMAT_SETTING]}
              onChange={(format) => onRemember(TIMESTAMP_FORMAT_SETTING, format)}
            />
          }
        />
      </SettingsSection>
    </>
  );
}

interface ProvidersPaneProps extends SettingsGroupProps {
  defaultChoice: AgentChoice;
  projectId: string | undefined;
  onDefaultChoiceChange: (choice: AgentChoice) => void;
}

function ProvidersPane({ settings, onRemember, defaultChoice, projectId, onDefaultChoiceChange }: ProvidersPaneProps) {
  return (
    <>
      <SettingsSection title="New chats">
        <DefaultAgentRow choice={defaultChoice} projectId={projectId} onChange={onDefaultChoiceChange} />
        <SettingsRow
          title="Permission mode"
          description="New chats start in this mode. Change it per chat from the message box"
          control={
            <SettingsSelect
              label="Permission mode"
              options={PERMISSION_MODE_OPTIONS}
              value={defaultPermissionModeOf(settings)}
              onChange={(mode) => onRemember(PERMISSION_MODE_SETTING, mode)}
            />
          }
        />
      </SettingsSection>
      <SettingsSection title="Claude commands">
        {CLAUDE_COMMANDS.map((command) => (
          <SettingsRow
            key={command}
            isCompact
            title={<span className="font-mono text-[13px]">{command}</span>}
            description="Pick it per chat in the agent menu"
          />
        ))}
      </SettingsSection>
    </>
  );
}

interface GitPaneProps extends SettingsGroupProps {
  projectId: string | undefined;
}

function GitPane({ settings, onRemember, projectId }: GitPaneProps) {
  const [mergeMethod, chooseMergeMethod] = useMergeMethod();
  return (
    <>
      <SettingsSection>
        <BranchPrefixRow settings={settings} onRemember={onRemember} />
        <SettingsRow
          title="Start chats in their own worktree"
          description="A separate copy of the project on a new branch, so chats do not touch each other. A worktree with uncommitted work is never removed"
          control={
            <Switch
              label="Start chats in their own worktree"
              isChecked={isToggleOn(settings, WORK_IN_WORKTREES_SETTING, false)}
              onChange={(isChecked) => onRemember(WORK_IN_WORKTREES_SETTING, String(isChecked))}
            />
          }
        />
        <SettingsRow
          title="Start worktrees from the remote"
          description="Branch from the latest commit on the remote. Falls back to your local branch when the remote one is missing"
          control={
            <Switch
              label="Start new worktrees from remote by default"
              isChecked={isToggleOn(settings, START_FROM_REMOTE_SETTING, false)}
              onChange={(isChecked) => onRemember(START_FROM_REMOTE_SETTING, String(isChecked))}
            />
          }
        />
        <SettingsRow
          title="How to merge"
          description="Picking another method when merging changes it too"
          control={
            <SettingsSelect
              label="How to merge"
              options={MERGE_METHOD_OPTIONS}
              value={mergeMethod}
              onChange={chooseMergeMethod}
            />
          }
        />
        <EditorRow settings={settings} onRemember={onRemember} />
      </SettingsSection>
      <SettingsSection title="GitHub">
        <GhStatusRow projectId={projectId} />
      </SettingsSection>
    </>
  );
}

function defaultOptionsOf(choice: AgentChoice, settings: Settings): ChatOptions {
  const { command, model, effort } = choice;
  const permissionMode = defaultPermissionModeOf(settings);
  return { command, model, effort, permissionMode, fastMode: false, ultracode: false, agent: MAIN_AGENT };
}

function SettingsNav({ current, onSelect }: { current: SettingsPane; onSelect: (pane: SettingsPane) => void }) {
  return (
    <nav aria-label="Settings sections" className="w-56 shrink-0 overflow-y-auto px-2 pt-2 pb-4">
      <ul className="flex flex-col gap-px">
        {PANES.map(({ id, title, icon: Icon }) => (
          <li key={id}>
            <button
              type="button"
              aria-current={id === current ? "page" : undefined}
              onClick={() => onSelect(id)}
              className={NAV_ITEM}
            >
              <Icon aria-hidden />
              {title}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function SettingsPage(props: SettingsPageProps) {
  const { settings, projects, defaultChoice, onDefaultChoiceChange, onRemember } = props;
  const [pane, setPane] = useState<SettingsPane>("appearance");
  const firstProjectId = projects[0]?.id;
  const group = { settings, onRemember };
  const panes: Record<SettingsPane, () => ReactNode> = {
    appearance: () => <AppearancePane {...group} />,
    notifications: () => <NotificationsPane {...group} />,
    providers: () => (
      <ProvidersPane
        {...group}
        defaultChoice={defaultChoice}
        projectId={firstProjectId}
        onDefaultChoiceChange={onDefaultChoiceChange}
      />
    ),
    schedules: () => (
      <SchedulesSection projects={projects} defaultOptions={defaultOptionsOf(defaultChoice, settings)} />
    ),
    devices: () => <RemoteAccessSection />,
    git: () => <GitPane {...group} projectId={firstProjectId} />,
    shortcuts: () => <ShortcutsPane />,
    about: () => <AboutPane />,
  };
  const title = PANES.find((candidate) => candidate.id === pane)?.title;
  return (
    <div className="flex min-h-0 flex-1">
      <SettingsNav current={pane} onSelect={setPane} />
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <section aria-labelledby="settings-pane-title" className="mx-auto flex w-full max-w-190 flex-col gap-7 px-5 pt-2 pb-12">
          <h2 id="settings-pane-title" className="sr-only">
            {title}
          </h2>
          {panes[pane]()}
        </section>
      </div>
    </div>
  );
}
