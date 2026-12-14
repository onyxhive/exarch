import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChatOptions } from "@desktop/api";
import {
  describeLastRun,
  describeMoment,
  describeNextRun,
  describeTiming,
  draftOf,
  formOf,
  formProblem,
  NEW_SCHEDULE_FORM,
  toggledDay,
  upcomingFirst,
  type Schedule,
  type ScheduleForm,
  type ScheduleTiming,
} from "../../../src/schedules.ts";

const OPTIONS: ChatOptions = {
  command: "claude",
  model: "opus",
  effort: "high",
  permissionMode: "default",
  fastMode: false,
  ultracode: false,
  agent: "",
};

function local(year: number, month: number, day: number, hour: number, minute: number): number {
  return new Date(year, month - 1, day, hour, minute).getTime();
}

function scheduleWith(timing: ScheduleTiming, overrides: Partial<Schedule> = {}): Schedule {
  return {
    id: "s1",
    name: "Nightly",
    enabled: true,
    timing,
    projectId: "p1",
    workspaceId: "w1",
    options: OPTIONS,
    prompt: "Triage",
    skipIfRunning: true,
    nextRunAt: null,
    lastRun: null,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

function filled(change: Partial<ScheduleForm>): ScheduleForm {
  return { ...NEW_SCHEDULE_FORM, name: "Nightly", prompt: "Triage", ...change };
}

test("turns a saved schedule into a form and back into the same draft", () => {
  const timings: ScheduleTiming[] = [
    { kind: "every", amount: 30, unit: "minutes" },
    { kind: "daily", time: "09:30" },
    { kind: "weekly", days: ["mon", "fri"], time: "07:15" },
    { kind: "once", at: "2026-12-31T09:30" },
  ];
  for (const timing of timings) {
    const saved = scheduleWith(timing);
    const draft = draftOf(formOf(saved), "p1", OPTIONS);
    assert.deepEqual(draft.timing, timing);
    assert.equal(formProblem(formOf(saved)), null);
  }
});

test("trims the draft and orders weekly days and one-time moments the way the hive expects", () => {
  const weekly = filled({ name: "  Nightly ", kind: "weekly", days: ["fri", "mon"], time: " 07:15 " });
  assert.deepEqual(draftOf(weekly, "p1", OPTIONS).timing, { kind: "weekly", days: ["mon", "fri"], time: "07:15" });
  assert.equal(draftOf(weekly, "p1", OPTIONS).name, "Nightly");
  const once = filled({ kind: "once", onceAt: "2026-12-31 09:30" });
  assert.deepEqual(draftOf(once, "p1", OPTIONS).timing, { kind: "once", at: "2026-12-31T09:30" });
});

test("explains what is wrong with a form before it reaches the hive", () => {
  assert.equal(formProblem(filled({ name: " " })), "Give the schedule a name");
  assert.equal(formProblem(filled({ prompt: "" })), "Write the prompt each run starts with");
  assert.match(formProblem(filled({ kind: "every", amount: "2", unit: "minutes" })) ?? "", /5 to 1440 minutes/);
  assert.match(formProblem(filled({ kind: "every", amount: "1.5", unit: "hours" })) ?? "", /1 to 168 hours/);
  assert.equal(formProblem(filled({ kind: "every", amount: "168", unit: "hours" })), null);
  assert.match(formProblem(filled({ kind: "daily", time: "24:00" })) ?? "", /HH:MM/);
  assert.equal(formProblem(filled({ kind: "weekly", days: [] })), "Pick at least one day");
  assert.match(formProblem(filled({ kind: "once", onceAt: "tomorrow" })) ?? "", /2026-12-31 09:30/);
});

test("describes each timing in plain words", () => {
  assert.equal(describeTiming({ kind: "every", amount: 1, unit: "hours" }), "Every hour");
  assert.equal(describeTiming({ kind: "every", amount: 15, unit: "minutes" }), "Every 15 minutes");
  assert.equal(describeTiming({ kind: "daily", time: "09:30" }), "Daily at 09:30");
  assert.equal(describeTiming({ kind: "weekly", days: ["fri", "mon"], time: "07:15" }), "Mon, Fri at 07:15");
  const workWeek: ScheduleTiming = { kind: "weekly", days: ["mon", "tue", "wed", "thu", "fri"], time: "08:00" };
  assert.equal(describeTiming(workWeek), "Weekdays at 08:00");
  assert.equal(describeTiming({ kind: "once", at: "2026-12-31T09:30" }), "Once on 2026-12-31 at 09:30");
});

test("names run moments relative to today", () => {
  const now = local(2026, 12, 14, 8, 0);
  assert.equal(describeMoment(local(2026, 12, 14, 9, 30), now), "Today 09:30");
  assert.equal(describeMoment(local(2026, 12, 15, 0, 5), now), "Tomorrow 00:05");
  assert.equal(describeMoment(local(2026, 12, 18, 9, 30), now), "Fri 09:30");
  assert.equal(describeMoment(local(2027, 1, 2, 9, 30), now), "2 Jan 09:30");
  assert.equal(describeMoment(local(2026, 12, 13, 23, 0), now), "Yesterday 23:00");
});

test("shows the next run only for switched-on schedules and the last run's outcome", () => {
  const now = local(2026, 12, 14, 8, 0);
  const daily: ScheduleTiming = { kind: "daily", time: "09:30" };
  const planned = scheduleWith(daily, { nextRunAt: local(2026, 12, 14, 9, 30) });
  assert.equal(describeNextRun(planned, now), "Next Today 09:30");
  assert.equal(describeNextRun(scheduleWith(daily, { enabled: false }), now), "Off");
  const failed = { at: local(2026, 12, 14, 7, 0), outcome: "failed" as const, chatId: null, detail: "claude missing" };
  assert.equal(describeLastRun(failed, now), "Failed Today 07:00: claude missing");
  const skipped = { ...failed, outcome: "skipped" as const, detail: null };
  assert.equal(describeLastRun(skipped, now), "Skipped Today 07:00: the previous run was still going");
});

test("lists the soonest schedules first and switched-off ones last by name", () => {
  const daily: ScheduleTiming = { kind: "daily", time: "09:30" };
  const later = scheduleWith(daily, { id: "later", name: "B", nextRunAt: 20 });
  const sooner = scheduleWith(daily, { id: "sooner", name: "C", nextRunAt: 10 });
  const off = scheduleWith(daily, { id: "off", name: "A", enabled: false, nextRunAt: null });
  assert.deepEqual(upcomingFirst([off, later, sooner]).map((schedule) => schedule.id), ["sooner", "later", "off"]);
});

test("toggles days while keeping the week in order", () => {
  assert.deepEqual(toggledDay(["fri"], "mon"), ["mon", "fri"]);
  assert.deepEqual(toggledDay(["mon", "fri"], "mon"), ["fri"]);
});
