import { useState } from "react";
import { Pencil, Play, Plus, Trash2 } from "lucide-react";
import { api, type ChatOptions } from "../api";
import {
  DAY_LABELS,
  describeLastRun,
  describeNextRun,
  describeTiming,
  draftOf,
  formOf,
  formProblem,
  NEW_SCHEDULE_FORM,
  SCHEDULE_DAYS,
  TIMING_KIND_LABELS,
  TIMING_KINDS,
  toggledDay,
  upcomingFirst,
  type RepeatUnit,
  type Schedule,
  type ScheduleForm,
} from "../schedules";
import type { Project } from "../types";
import { useSchedules } from "../useSchedules";
import { Segmented } from "./Segmented";
import { type SelectOption, SettingsRow, SettingsSection, SettingsSelect, SMALL_BUTTON, Switch } from "./settingsControls";
import { cn, DANGER_BUTTON, GHOST_BUTTON, ICON_BUTTON, OUTLINE_BUTTON, PRIMARY_BUTTON, TEXT_INPUT } from "./ui";

const NEW_SCHEDULE = "new";
const KIND_OPTIONS = TIMING_KINDS.map((kind) => ({ value: kind, label: TIMING_KIND_LABELS[kind] }));
const UNIT_OPTIONS: SelectOption<RepeatUnit>[] = [
  { value: "minutes", label: "Minutes" },
  { value: "hours", label: "Hours" },
];
const SECTION_DESCRIPTION = "Chats that start on their own, in this Mac's time zone, while Exarch is open";
const FIELD_LABEL = "flex flex-col gap-1.5 font-medium text-text";

type Editing = Schedule | typeof NEW_SCHEDULE | null;

interface SchedulesSectionProps {
  projects: Project[];
  defaultOptions: ChatOptions;
}

interface EditorProps {
  saved: Schedule | null;
  projects: Project[];
  defaultOptions: ChatOptions;
  onDone: () => void;
  onError: (message: string) => void;
}

function TimingFields({ form, onChange }: { form: ScheduleForm; onChange: (change: Partial<ScheduleForm>) => void }) {
  const timeField = (
    <label className={FIELD_LABEL}>
      Time
      <input
        type="time"
        className={cn(TEXT_INPUT, "max-w-36")}
        value={form.time}
        onChange={(event) => onChange({ time: event.target.value })}
      />
    </label>
  );
  switch (form.kind) {
    case "every":
      return (
        <div className="flex items-end gap-2">
          <label className={FIELD_LABEL}>
            Every
            <input
              type="number"
              className={cn(TEXT_INPUT, "max-w-24")}
              value={form.amount}
              onChange={(event) => onChange({ amount: event.target.value })}
            />
          </label>
          <SettingsSelect
            label="Unit"
            options={UNIT_OPTIONS}
            value={form.unit}
            onChange={(unit) => onChange({ unit })}
          />
        </div>
      );
    case "daily":
      return timeField;
    case "weekly":
      return (
        <div className="flex flex-wrap items-end gap-3">
          <div role="group" aria-label="Days of the week" className="flex gap-1">
            {SCHEDULE_DAYS.map((day) => (
              <button
                key={day}
                type="button"
                aria-pressed={form.days.includes(day)}
                onClick={() => onChange({ days: toggledDay(form.days, day) })}
                className={cn(OUTLINE_BUTTON, "w-12 px-0 aria-pressed:bg-bright aria-pressed:text-ink")}
              >
                {DAY_LABELS[day]}
              </button>
            ))}
          </div>
          {timeField}
        </div>
      );
    case "once":
      return (
        <label className={FIELD_LABEL}>
          Date and time
          <input
            type="datetime-local"
            className={cn(TEXT_INPUT, "max-w-60")}
            value={form.onceAt.replace(" ", "T")}
            onChange={(event) => onChange({ onceAt: event.target.value })}
          />
        </label>
      );
  }
}

function ScheduleEditor({ saved, projects, defaultOptions, onDone, onError }: EditorProps) {
  const [form, setForm] = useState<ScheduleForm>(() => (saved ? formOf(saved) : NEW_SCHEDULE_FORM));
  const [projectId, setProjectId] = useState(saved?.projectId ?? projects[0]?.id);
  const [isSaving, setIsSaving] = useState(false);
  const problem = projectId ? formProblem(form) : "Add a project first";
  const projectOptions = projects.map((project) => ({ value: project.id, label: project.name }));

  function change(update: Partial<ScheduleForm>) {
    setForm((current) => ({ ...current, ...update }));
  }

  function save() {
    if (!projectId) return;
    const draft = draftOf(form, projectId, saved?.options ?? defaultOptions);
    setIsSaving(true);
    const call = saved ? api.updateSchedule(saved.id, draft) : api.createSchedule(draft);
    call.then(onDone, (failure) => onError(String(failure))).finally(() => setIsSaving(false));
  }

  return (
    <div className="flex flex-col gap-3.5 py-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className={cn(FIELD_LABEL, "min-w-48 flex-1")}>
          Name
          <input className={TEXT_INPUT} value={form.name} onChange={(event) => change({ name: event.target.value })} />
        </label>
        <SettingsSelect label="Project" options={projectOptions} value={projectId} onChange={setProjectId} />
      </div>
      <label className={FIELD_LABEL}>
        Prompt
        <textarea
          className={cn(TEXT_INPUT, "h-24 resize-y py-2")}
          value={form.prompt}
          onChange={(event) => change({ prompt: event.target.value })}
        />
      </label>
      <Segmented className="self-start" label="Repeats" options={KIND_OPTIONS} value={form.kind} onChange={(kind) => change({ kind })} />
      <TimingFields form={form} onChange={change} />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-text">
        <span className="flex items-center gap-2.5">
          <Switch label="On" isChecked={form.enabled} onChange={(enabled) => change({ enabled })} />
          On
        </span>
        <span className="flex items-center gap-2.5">
          <Switch
            label="Skip a run while the last one is still going"
            isChecked={form.skipIfRunning}
            onChange={(skipIfRunning) => change({ skipIfRunning })}
          />
          Skip a run while the last one is still going
        </span>
      </div>
      {problem && <p className="text-[13px] text-bad">{problem}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className={GHOST_BUTTON} onClick={onDone}>
          Cancel
        </button>
        <button type="button" className={PRIMARY_BUTTON} disabled={Boolean(problem) || isSaving} onClick={save}>
          {isSaving ? "Saving…" : "Save schedule"}
        </button>
      </div>
    </div>
  );
}

interface ScheduleRowProps {
  schedule: Schedule;
  projectName: string;
  onEdit: () => void;
  onError: (message: string) => void;
}

function ScheduleRow({ schedule, projectName, onEdit, onError }: ScheduleRowProps) {
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const now = Date.now();
  const report = (failure: unknown) => onError(String(failure));

  function runNow() {
    api.runSchedule(schedule.id).then((ran) => {
      if (ran.lastRun && ran.lastRun.outcome !== "started") onError(describeLastRun(ran.lastRun, Date.now()));
    }, report);
  }

  const description = (
    <>
      {`${projectName}, ${describeTiming(schedule.timing)}`}
      {schedule.lastRun && <span className="block text-dim">{describeLastRun(schedule.lastRun, now)}</span>}
    </>
  );
  return (
    <SettingsRow
      title={schedule.name}
      description={description}
      control={
        <>
          <span className="me-1 hidden text-soft tabular-nums md:inline">
            {schedule.enabled ? describeNextRun(schedule, now) : "Paused"}
          </span>
          <button type="button" className={ICON_BUTTON} aria-label={`Run ${schedule.name} now`} onClick={runNow}>
            <Play />
          </button>
          <button type="button" className={ICON_BUTTON} aria-label={`Edit ${schedule.name}`} onClick={onEdit}>
            <Pencil />
          </button>
          {isConfirmingDelete ? (
            <button
              type="button"
              className={cn(DANGER_BUTTON, SMALL_BUTTON)}
              onClick={() => void api.deleteSchedule(schedule.id).catch(report)}
            >
              Delete?
            </button>
          ) : (
            <button
              type="button"
              className={ICON_BUTTON}
              aria-label={`Delete ${schedule.name}`}
              onClick={() => setIsConfirmingDelete(true)}
            >
              <Trash2 />
            </button>
          )}
          <Switch
            label={`${schedule.name} on`}
            isChecked={schedule.enabled}
            onChange={(enabled) => void api.setScheduleEnabled(schedule.id, enabled).catch(report)}
          />
        </>
      }
    />
  );
}

export function SchedulesSection({ projects, defaultOptions }: SchedulesSectionProps) {
  const { schedules, error, setError } = useSchedules();
  const [editing, setEditing] = useState<Editing>(null);
  const projectNames = new Map(projects.map((project) => [project.id, project.name]));
  const editor = (saved: Schedule | null) => (
    <ScheduleEditor
      key={saved?.id ?? NEW_SCHEDULE}
      saved={saved}
      projects={projects}
      defaultOptions={defaultOptions}
      onDone={() => setEditing(null)}
      onError={setError}
    />
  );

  return (
    <SettingsSection
      description={SECTION_DESCRIPTION}
      action={
        <button type="button" className={OUTLINE_BUTTON} onClick={() => setEditing(NEW_SCHEDULE)}>
          <Plus />
          New schedule
        </button>
      }
    >
      {error && (
        <p role="alert" className="py-3 text-[13px] text-bad [overflow-wrap:anywhere]">
          {error}
        </p>
      )}
      {editing === NEW_SCHEDULE && editor(null)}
      {schedules.length === 0 && editing !== NEW_SCHEDULE && (
        <p className="py-6 text-center text-dim">No schedules yet</p>
      )}
      {upcomingFirst(schedules).map((schedule) =>
        editing !== NEW_SCHEDULE && editing?.id === schedule.id ? (
          editor(schedule)
        ) : (
          <ScheduleRow
            key={schedule.id}
            schedule={schedule}
            projectName={projectNames.get(schedule.projectId) ?? "Unknown project"}
            onEdit={() => setEditing(schedule)}
            onError={setError}
          />
        ),
      )}
    </SettingsSection>
  );
}
