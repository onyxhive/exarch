import { useMemo, useState } from "react";
import { ChevronDown, FolderPlus, TriangleAlert } from "lucide-react";
import { effortOptionsFor, modelChoices, pickOption } from "../agentChoices";
import { DEFAULT_EFFORT, DEFAULT_MODEL } from "../agentOptions";
import { MAIN_AGENT, pickAgent } from "../agentTypes";
import { newChatDraftKey } from "../composerDrafts";
import type { PermissionMode } from "../permissionModes";
import type { ImageAttachment, Project, Workspace } from "../types";
import { suggestionSources, useCapabilities, useUltracodeAvailability } from "../useCapabilities";
import { useProjectFiles } from "../useProjectFiles";
import { Composer, NEW_CHAT_PLACEHOLDER, type VoiceTarget } from "./Composer";
import { AgentPicker } from "./AgentPicker";
import { OptionCheck, POPUP_ENTER, type AgentChoice } from "./ComposerControls";
import { cn, FOCUS_RING, MENU_ITEM, MENU_POPUP, MenuSeparator, PRIMARY_BUTTON } from "./ui";
import { usePopup } from "./usePopup";

export interface ChatStart extends AgentChoice {
  text: string;
  attachments: ImageAttachment[];
  projectId: string;
  permissionMode: PermissionMode;
  fastMode: boolean;
  ultracode: boolean;
  agent: string;
}

interface NewChatProps {
  workspace: Workspace;
  initialChoice: AgentChoice;
  initialPermissionMode: PermissionMode;
  projectId: string | null;
  onStart: (start: ChatStart) => Promise<boolean>;
  onPickProject: (projectId: string) => void;
  onPickPermissionMode: (mode: PermissionMode) => void;
  onAddProject: () => void;
}

const PROMPT_VOICE: VoiceTarget = { kind: "prompt" };

interface ProjectPickerProps {
  project: Project;
  projects: Project[];
  onPick: (projectId: string) => void;
  onAddProject: () => void;
}

function ProjectPicker({ project, projects, onPick, onAddProject }: ProjectPickerProps) {
  const popup = usePopup<HTMLSpanElement>();

  function choose(action: () => void) {
    action();
    popup.close();
  }

  return (
    <span className="relative -ms-1 -me-1.5 inline-flex max-w-full min-w-0 align-top" ref={popup.rootRef}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={popup.isOpen}
        title={project.path}
        className={cn(
          "inline-flex max-w-full min-w-0 cursor-pointer items-center gap-[5px] rounded-xl ps-2 pe-1",
          "text-soft transition-colors duration-150 hover:bg-press hover:text-bright aria-expanded:bg-press",
          "aria-expanded:text-bright",
          FOCUS_RING,
        )}
        onClick={popup.toggle}
      >
        <span className="sr-only">Project:</span>
        <span className="truncate">{project.name}</span>
        <ChevronDown aria-hidden="true" className="size-5.5 shrink-0" strokeWidth={2} />
      </button>
      {popup.isOpen && (
        <div
          role="menu"
          aria-label="Projects"
          className={cn(
            MENU_POPUP,
            POPUP_ENTER,
            "absolute top-full left-0 mt-2 max-h-80 w-max max-w-[min(24rem,90vw)] min-w-52 origin-top-left",
            "overflow-y-auto text-left tracking-normal",
          )}
        >
          {projects.map((candidate) => (
            <button
              key={candidate.id}
              type="button"
              role="menuitemradio"
              aria-checked={candidate.id === project.id}
              title={candidate.path}
              className={MENU_ITEM}
              onClick={() => choose(() => onPick(candidate.id))}
            >
              <span className="min-w-0 flex-1 truncate">{candidate.name}</span>
              <OptionCheck isSelected={candidate.id === project.id} />
            </button>
          ))}
          <MenuSeparator />
          <button type="button" role="menuitem" className={MENU_ITEM} onClick={() => choose(onAddProject)}>
            <FolderPlus />
            Add project
          </button>
        </div>
      )}
    </span>
  );
}

function NoProject({ onAddProject }: { onAddProject: () => void }) {
  return (
    <div className="flex flex-col items-center text-center">
      <FolderPlus aria-hidden="true" className="mb-3.5 size-7.5 text-soft" strokeWidth={1.5} />
      <h1 className="text-xl font-bold tracking-[-0.018em] text-bright">Add a project to start</h1>
      <p className="mt-1 text-sm text-soft">Pick a folder. Chats work inside it.</p>
      <button type="button" className={cn(PRIMARY_BUTTON, "mt-5")} onClick={onAddProject}>
        Add project
      </button>
    </div>
  );
}

export function NewChat(props: NewChatProps) {
  const { workspace, initialChoice, projectId, onStart, onPickProject, onAddProject } = props;
  const [choice, setChoice] = useState<AgentChoice>(initialChoice);
  const [permissionMode, setPermissionMode] = useState<PermissionMode>(props.initialPermissionMode);
  const [fastMode, setFastMode] = useState(false);
  const [ultracode, setUltracode] = useState(false);
  const [preferredAgent, setPreferredAgent] = useState(MAIN_AGENT);

  const project = workspace.projects.find((candidate) => candidate.id === projectId) ?? workspace.projects[0];
  const { command } = choice;
  const { capabilities, problem } = useCapabilities(command, project?.id);
  const files = useProjectFiles(project ? { project: project.id } : undefined);
  const sources = useMemo(() => suggestionSources(capabilities, files), [capabilities, files]);
  const models = capabilities?.models ?? [];
  const choices = modelChoices(models);
  const model = pickOption(
    choices.map((candidate) => candidate.value),
    choice.model,
    DEFAULT_MODEL,
  );
  const isUltracodeAvailable = useUltracodeAvailability(command, project?.id, model);
  const effortOptions = effortOptionsFor(models.find((candidate) => candidate.value === model));
  const effort = pickOption(effortOptions, choice.effort, DEFAULT_EFFORT);
  const resolvedChoice: AgentChoice = { ...choice, model, effort };
  const agents = capabilities?.agents ?? [];
  const agent = pickAgent(agents, preferredAgent);

  function pickPermissionMode(mode: PermissionMode) {
    setPermissionMode(mode);
    props.onPickPermissionMode(mode);
  }

  function start(text: string, attachments: ImageAttachment[]): Promise<boolean> {
    if (!project) return Promise.resolve(false);
    const options = { permissionMode, fastMode, ultracode, agent };
    return onStart({ ...resolvedChoice, ...options, text, attachments, projectId: project.id });
  }

  if (!project) {
    return (
      <div className="flex min-h-0 flex-1 flex-col justify-center overflow-y-auto px-5 pt-(--topbar-height) pb-[7vh]">
        <NoProject onAddProject={onAddProject} />
      </div>
    );
  }

  const agentControls = (
    <AgentPicker
      choice={resolvedChoice}
      models={choices}
      efforts={effortOptions}
      permissionMode={permissionMode}
      side="top"
      align="end"
      onChange={(update) => setChoice({ ...choice, ...update })}
      onPermissionModeChange={pickPermissionMode}
      fastMode={{ isEnabled: fastMode, onChange: setFastMode }}
      ultracode={isUltracodeAvailable ? { isEnabled: ultracode, onChange: setUltracode } : undefined}
      agentType={{ agents, agent, onChange: setPreferredAgent }}
    />
  );

  const footnote = problem && (
    <p role="alert" className="flex min-w-0 items-center gap-1.5 px-4.5 pt-2.5 text-[12.5px] text-bad">
      <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="truncate">{problem}</span>
    </p>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col justify-center overflow-y-auto px-5 pt-(--topbar-height) pb-[7vh]">
      <div className="mx-auto w-full max-w-(--chat-content-max-width)">
        <h1 className="mb-6 text-center text-[27px] leading-9 font-bold tracking-[-0.025em] text-bright">
          What should we build in{" "}
          <ProjectPicker
            project={project}
            projects={workspace.projects}
            onPick={onPickProject}
            onAddProject={onAddProject}
          />
        </h1>
        <Composer
          key={workspace.id}
          draftKey={newChatDraftKey(workspace.id)}
          variant="hero"
          placeholder={NEW_CHAT_PLACEHOLDER}
          suggestionSources={sources}
          onSubmit={start}
          agentControls={agentControls}
          footnote={footnote}
          sendBlockedReason={problem ?? undefined}
          voice={PROMPT_VOICE}
        />
      </div>
    </div>
  );
}
