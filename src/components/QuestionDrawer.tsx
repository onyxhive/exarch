import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import type { FeedItem, Question } from "../types";
import { Markdown } from "./Markdown";
import { isSidebarKey } from "./sidebarKeys";
import { cn, FOCUS_RING } from "./ui";

export type QuestionRequest = Extract<FeedItem, { kind: "question" }>;

const SHORTCUT_OPTION_LIMIT = 9;
const MULTI_ANSWER_SEPARATOR = ", ";

interface QuestionAnswersState {
  requestId: string | null;
  index: number;
  answers: Record<string, string>;
  selections: Record<string, string[]>;
}

function freshState(requestId: string | null): QuestionAnswersState {
  return { requestId, index: 0, answers: {}, selections: {} };
}

export interface QuestionAnswers {
  question: Question | null;
  index: number;
  count: number;
  selected: string[];
  toggle: (label: string) => void;
  canSubmit: (text: string) => boolean;
  submit: (text: string) => Record<string, string> | null;
}

export function useQuestionAnswers(request: QuestionRequest | null): QuestionAnswers {
  const requestId = request?.requestId ?? null;
  const [state, setState] = useState<QuestionAnswersState>(() => freshState(requestId));
  const current = state.requestId === requestId ? state : freshState(requestId);
  const question = request?.questions[current.index] ?? null;
  const selected = question ? (current.selections[question.question] ?? []) : [];

  function answerFrom(text: string): string {
    return text.trim() || selected.join(MULTI_ANSWER_SEPARATOR);
  }

  function toggle(label: string) {
    if (!question) return;
    const nextSelected = question.multiSelect
      ? selected.includes(label)
        ? selected.filter((candidate) => candidate !== label)
        : [...selected, label]
      : [label];
    setState({ ...current, selections: { ...current.selections, [question.question]: nextSelected } });
  }

  function submit(text: string): Record<string, string> | null {
    if (!request || !question || !answerFrom(text)) return null;
    const answers = { ...current.answers, [question.question]: answerFrom(text) };
    const isLast = current.index === request.questions.length - 1;
    setState({ ...current, answers, index: isLast ? current.index : current.index + 1 });
    return isLast ? answers : null;
  }

  return {
    question,
    index: current.index,
    count: request?.questions.length ?? 0,
    selected,
    toggle,
    canSubmit: (text) => answerFrom(text).length > 0,
    submit,
  };
}

function isTypingText(target: EventTarget | null): boolean {
  if (target instanceof HTMLInputElement) return true;
  return target instanceof HTMLTextAreaElement && target.value.length > 0;
}

function OptionMark({ position, isChecked, isMulti }: { position: number; isChecked: boolean; isMulti: boolean }) {
  const hasNumber = position < SHORTCUT_OPTION_LIMIT;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums",
        "transition-colors duration-150",
        isChecked ? "bg-bright text-ink" : "bg-control text-bright",
      )}
    >
      {isChecked && (isMulti || !hasNumber) ? <Check className="size-3.5" strokeWidth={2.6} /> : hasNumber && position + 1}
    </span>
  );
}

export function QuestionDrawer({ answers }: { answers: QuestionAnswers }) {
  const { question, toggle } = answers;

  useEffect(() => {
    if (!question) return;
    function selectByNumber(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey || isTypingText(event.target) || isSidebarKey(event)) return;
      const option = question?.options[Number(event.key) - 1];
      if (!option) return;
      event.preventDefault();
      toggle(option.label);
    }
    window.addEventListener("keydown", selectByNumber);
    return () => window.removeEventListener("keydown", selectByNumber);
  }, [question, toggle]);

  if (!question) return null;

  return (
    <section aria-label="Question" className="px-3 pt-3.5">
      <div className="flex min-w-0 items-center gap-2 px-1.5 text-sm text-soft">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-call" />
        <span className="min-w-0 flex-1 truncate">
          Asked you a question
          {question.header && <span> · {question.header}</span>}
        </span>
        {answers.count > 1 && (
          <span className="shrink-0 text-[13px] text-soft tabular-nums">
            {answers.index + 1} of {answers.count}
          </span>
        )}
      </div>
      <div className="max-h-[min(24rem,40vh)] overflow-y-auto">
        <Markdown
          source={question.question}
          className="ask-question chat-markdown-flush px-1.5 pt-1.5"
        />
        <div className="grid gap-0.5 pt-[9px] pb-2.5" role={question.multiSelect ? "group" : "radiogroup"}>
          {question.options.map((option, position) => {
            const isChecked = answers.selected.includes(option.label);
            return (
              <button
                key={option.label}
                type="button"
                role={question.multiSelect ? "checkbox" : "radio"}
                aria-checked={isChecked}
                onClick={() => toggle(option.label)}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-3 rounded-[13px] py-[7px] pr-3 pb-2 pl-2 text-left",
                  "transition-colors duration-150 hover:bg-press",
                  isChecked && "bg-press",
                  FOCUS_RING,
                )}
              >
                <OptionMark position={position} isChecked={isChecked} isMulti={question.multiSelect} />
                <span className="grid min-w-0 flex-1">
                  <span className="font-semibold text-bright">{option.label}</span>
                  {option.description && option.description !== option.label && (
                    <span className="text-[13px] leading-[18px] text-soft">{option.description}</span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
