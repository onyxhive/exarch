import { useCallback, useState } from "react";
import { BackHandler, Keyboard, StyleSheet, View } from "react-native";
import { useFocusEffect } from "expo-router";
import type { Chat, ImageAttachment } from "@desktop/types";
import type { HiveClient } from "@/hive/client";
import {
  answersInOwnWords,
  DECLINE,
  NO_PICKS,
  type ApprovalChoice,
  type ApprovalItem,
  type QuestionItem,
} from "@/hive/requestAnswers";
import { useAnswerRequest } from "@/hive/useRequestAnswers";
import { setupLabel } from "./agentSetup";
import { AskPanel, type AskItem } from "./AskPanel";
import { ChatComposer } from "./ChatComposer";
import { busyCount, type CrewMate } from "./crew";
import { CrewStrip } from "./CrewStrip";
import { DockFrame } from "./DockFrame";
import type { DockMotion } from "./dockMotion";
import { LatestButton } from "./LatestButton";
import { Notice } from "./Notice";
import { SetupSheet } from "./SetupSheet";
import { useBlurWithKeyboard } from "./useBlurWithKeyboard";
import { useChatSetup } from "./useChatSetup";

interface ChatDockProps {
  client: HiveClient;
  chatId: string;
  chat: Chat | null;
  ask: AskItem | null;
  isAskCurrent: boolean;
  crew: readonly CrewMate[];
  motion: DockMotion;
  isOnline: boolean;
  isAtLatest: boolean;
  isReadingBack: boolean;
  problem: string | null;
  onChatChanged: (chat: Chat) => void;
  onSend: (text: string, photos: readonly ImageAttachment[]) => void;
  onStop: () => void;
  onLatest: () => void;
  onOpenAgent: (agentId: string) => void;
  onDismissProblem: () => void;
}

const NO_PHOTOS: readonly ImageAttachment[] = [];

function askerOf(ask: AskItem | null, crew: readonly CrewMate[]): string | null {
  if (ask?.kind !== "permission") return null;
  const owner = crew.find(({ agent }) => agent.steps.some((step) => step.id === ask.toolUseId));
  return owner?.agent.title ?? null;
}

export function ChatDock({
  client,
  chatId,
  chat,
  ask,
  isAskCurrent,
  crew,
  motion,
  isOnline,
  isAtLatest,
  isReadingBack,
  problem,
  onChatChanged,
  onSend,
  onStop,
  onLatest,
  onOpenAgent,
  onDismissProblem,
}: ChatDockProps) {
  const [isFocused, setIsFocused] = useState(false);
  const [isCrewOpen, setIsCrewOpen] = useState(false);
  const [isSetupOpen, setIsSetupOpen] = useState(false);
  const [ownProblem, setOwnProblem] = useState<string | null>(null);
  const request = useAnswerRequest(client, chatId);
  const setup = useChatSetup({ client, chat, onChanged: onChatChanged, onProblem: setOwnProblem });
  useBlurWithKeyboard();
  const isRunning = chat?.state === "running";
  const hasCrew = busyCount(crew) > 0;
  const isCrewShown = isCrewOpen && hasCrew && !isFocused;
  const canPost = isOnline && (ask === null || isAskCurrent);
  const isSlim = ask !== null && isReadingBack && !isFocused;
  const shownProblem = ownProblem ?? request.problem ?? problem;

  useFocusEffect(
    useCallback(() => {
      if (!isCrewShown) return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        setIsCrewOpen(false);
        return true;
      });
      return () => subscription.remove();
    }, [isCrewShown]),
  );

  function changeFocus(next: boolean) {
    setIsFocused(next);
    if (next) setIsCrewOpen(false);
  }

  function toggleCrew() {
    if (!isCrewOpen) Keyboard.dismiss();
    setIsCrewOpen(!isCrewOpen);
  }

  function openSetup() {
    Keyboard.dismiss();
    setIsSetupOpen(true);
  }

  function decide(item: ApprovalItem, choice: ApprovalChoice) {
    onLatest();
    void request.decide(item, choice);
  }

  function answer(item: QuestionItem, answers: Record<string, string>): Promise<boolean> {
    onLatest();
    return request.answer(item, answers);
  }

  async function submit(text: string, photos: readonly ImageAttachment[]): Promise<boolean> {
    if (ask?.kind === "question") return answer(ask, answersInOwnWords(NO_PICKS, ask.questions, text));
    if (ask && !(await request.decide(ask, DECLINE))) return false;
    onSend(text, ask ? NO_PHOTOS : photos);
    return true;
  }

  function dismissProblem() {
    setOwnProblem(null);
    request.clearProblem();
    onDismissProblem();
  }

  return (
    <>
      <DockFrame
        motion={motion}
        keepsRoom={isSlim}
        above={<LatestButton isShown={!isAtLatest} onPress={onLatest} />}
      >
        {shownProblem && <Notice text={shownProblem} onDismiss={dismissProblem} />}
        {hasCrew && (
          <CrewStrip
            crew={crew}
            isOpen={isCrewShown}
            isAsking={ask !== null}
            onToggle={toggleCrew}
            onOpenAgent={onOpenAgent}
          />
        )}
        {ask && (
          <AskPanel
            item={ask}
            agentName={askerOf(ask, crew)}
            isSlim={isSlim}
            isTyping={isFocused}
            isSending={request.sendingId === ask.requestId}
            canAnswer={canPost}
            onUnfold={onLatest}
            onDecide={decide}
            onAnswer={(item, answers) => void answer(item, answers)}
          />
        )}
        <View style={isSlim && styles.hidden}>
          <ChatComposer
            client={client}
            chatId={chatId}
            ask={ask}
            isFocused={isFocused}
            isOnline={isOnline}
            canPost={canPost}
            isRunning={isRunning}
            setupLabel={setup.options ? setupLabel(setup.options, setup.lists) : "Agent"}
            onFocusChange={changeFocus}
            onSend={submit}
            onStop={onStop}
            onSetup={openSetup}
            onProblem={setOwnProblem}
          />
        </View>
      </DockFrame>
      {setup.options && (
        <SetupSheet
          options={setup.options}
          lists={setup.lists}
          isBusy={isRunning}
          isOpen={isSetupOpen}
          onChange={(change) => void setup.change(change)}
          onClose={() => setIsSetupOpen(false)}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  hidden: { display: "none" },
});
