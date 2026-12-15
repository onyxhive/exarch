import type { FeedItem, PermissionDecision, Question, RuleScope } from "@desktop/types";

export type ApprovalItem = Extract<FeedItem, { kind: "permission" }>;
export type QuestionItem = Extract<FeedItem, { kind: "question" }>;

export interface ApprovalChoice {
  readonly label: string;
  readonly decision: PermissionDecision;
  readonly suggestion?: RuleScope;
}

export interface QuestionPicks {
  readonly selected: Readonly<Record<string, readonly string[]>>;
  readonly typed: Readonly<Record<string, string>>;
}

export const NO_PICKS: QuestionPicks = { selected: {}, typed: {} };
export const ALLOW_ONCE: ApprovalChoice = { label: "Allow once", decision: "once" };
export const DECLINE: ApprovalChoice = { label: "Decline", decision: "deny" };

const MULTI_ANSWER_SEPARATOR = ", ";
const MAIN_AGENT_REQUESTER = "main agent";

export function allowChoices(item: ApprovalItem): ApprovalChoice[] {
  const lasting = item.suggestions.map(
    ({ label, value }): ApprovalChoice => ({ label, decision: "always", suggestion: value }),
  );
  return [ALLOW_ONCE, ...lasting];
}

export function isAskedByAgent(item: ApprovalItem): boolean {
  return item.requester !== MAIN_AGENT_REQUESTER;
}

export function selectedIn(picks: QuestionPicks, question: Question): readonly string[] {
  return picks.selected[question.question] ?? [];
}

export function withOptionToggled(picks: QuestionPicks, question: Question, label: string): QuestionPicks {
  const current = selectedIn(picks, question);
  const toggled = current.includes(label) ? current.filter((picked) => picked !== label) : [...current, label];
  const next = question.multiSelect ? toggled : [label];
  return { ...picks, selected: { ...picks.selected, [question.question]: next } };
}

export function withTypedAnswer(picks: QuestionPicks, question: Question, text: string): QuestionPicks {
  return { ...picks, typed: { ...picks.typed, [question.question]: text } };
}

function answerTo(picks: QuestionPicks, question: Question): string {
  return picks.typed[question.question]?.trim() || selectedIn(picks, question).join(MULTI_ANSWER_SEPARATOR);
}

export function isAnswered(picks: QuestionPicks, questions: readonly Question[]): boolean {
  return questions.every((question) => answerTo(picks, question) !== "");
}

export function answersOf(picks: QuestionPicks, questions: readonly Question[]): Record<string, string> {
  return Object.fromEntries(questions.map((question) => [question.question, answerTo(picks, question)]));
}

export function answersInOwnWords(
  picks: QuestionPicks,
  questions: readonly Question[],
  text: string,
): Record<string, string> {
  if (questions.length === 1) return { [questions[0].question]: text };
  return Object.fromEntries(questions.map((question) => [question.question, answerTo(picks, question) || text]));
}
