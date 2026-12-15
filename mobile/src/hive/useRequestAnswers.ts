import { useCallback, useState } from "react";
import type { Question } from "@desktop/types";
import type { HiveClient } from "./client";
import { errorMessage } from "./connections";
import {
  answersOf,
  isAnswered,
  NO_PICKS,
  withOptionToggled,
  withTypedAnswer,
  type ApprovalChoice,
  type ApprovalItem,
  type QuestionItem,
} from "./requestAnswers";

export function useQuestionPicks(item: QuestionItem) {
  const [held, setHeld] = useState({ requestId: item.requestId, picks: NO_PICKS });
  const picks = held.requestId === item.requestId ? held.picks : NO_PICKS;

  return {
    picks,
    toggle: (question: Question, label: string) =>
      setHeld({ requestId: item.requestId, picks: withOptionToggled(picks, question, label) }),
    type: (question: Question, text: string) =>
      setHeld({ requestId: item.requestId, picks: withTypedAnswer(picks, question, text) }),
    isComplete: isAnswered(picks, item.questions),
    answers: answersOf(picks, item.questions),
  };
}

export function useAnswerRequest(client: HiveClient, chatId: string) {
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const perform = useCallback(
    async (requestId: string, command: string, args: Record<string, unknown>): Promise<boolean> => {
      setSendingId(requestId);
      setProblem(null);
      try {
        await client.call(command, { chatId, requestId, ...args });
        return true;
      } catch (failure) {
        setProblem(errorMessage(failure));
        return false;
      } finally {
        setSendingId(null);
      }
    },
    [client, chatId],
  );

  const decide = useCallback(
    (item: ApprovalItem, { decision, suggestion }: ApprovalChoice) =>
      perform(item.requestId, "answer_permission", { decision, suggestion }),
    [perform],
  );

  const answer = useCallback(
    (item: QuestionItem, answers: Record<string, string>) =>
      perform(item.requestId, "answer_question", { answers }),
    [perform],
  );

  const clearProblem = useCallback(() => setProblem(null), []);

  return { decide, answer, sendingId, problem, clearProblem };
}
