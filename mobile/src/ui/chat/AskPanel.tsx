import { useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import type { Question, QuestionOption } from "@desktop/types";
import {
  allowChoices,
  DECLINE,
  isAskedByAgent,
  selectedIn,
  type ApprovalChoice,
  type ApprovalItem,
  type QuestionItem,
} from "@/hive/requestAnswers";
import { useQuestionPicks } from "@/hive/useRequestAnswers";
import { ActionSheet } from "../ActionSheet";
import { Icon } from "../Icon";
import { PressableScale } from "../PressableScale";
import { StatusGlyph } from "../StatusGlyph";
import { colors, radii, space, type } from "../theme";
import { exactMono, tones } from "./chatTheme";

export type AskItem = ApprovalItem | QuestionItem;

interface AskPanelProps {
  item: AskItem;
  agentName: string | null;
  isSlim: boolean;
  isTyping: boolean;
  isSending: boolean;
  canAnswer: boolean;
  onUnfold: () => void;
  onDecide: (item: ApprovalItem, choice: ApprovalChoice) => void;
  onAnswer: (item: QuestionItem, answers: Record<string, string>) => void;
}

const GLYPH_SIZE = 22;
const CHEVRON_SIZE = 22;
const CHEVRON_STROKE = 2.2;
const CHECK_SIZE = 16;
const CHECK_STROKE = 3;
const CHOICE_PRESSED_SCALE = 0.985;
const BODY_HEIGHT_RATIO = 0.36;
const TYPING_BODY_HEIGHT_RATIO = 0.12;
const APPROVAL_TITLE = "Needs your OK";
const QUESTIONS_TITLE = "A few questions";

function AskHeader({ title, isSlim, onUnfold }: { title: string; isSlim: boolean; onUnfold: () => void }) {
  const words = (
    <>
      <StatusGlyph status="question" size={GLYPH_SIZE} />
      <Text style={styles.title} numberOfLines={isSlim ? 1 : undefined} accessibilityRole="header">
        {title}
      </Text>
    </>
  );
  if (!isSlim) return <View style={styles.header}>{words}</View>;
  return (
    <PressableScale
      style={[styles.header, styles.slimHeader]}
      pressedColor={colors.floatPressed}
      onPress={onUnfold}
      accessibilityLabel={`${title}. Show it`}
    >
      {words}
      <Icon name="chevronDown" size={CHEVRON_SIZE} color={colors.soft} />
    </PressableScale>
  );
}

function ApprovalBody({ item, isTyping, isSending, canAnswer, onDecide }: Omit<AskPanelProps, "item"> & { item: ApprovalItem }) {
  const { height } = useWindowDimensions();
  const [isChoosing, setIsChoosing] = useState(false);
  const choices = allowChoices(item);
  const isBlocked = isSending || !canAnswer;
  const maxHeight = height * (isTyping ? TYPING_BODY_HEIGHT_RATIO : BODY_HEIGHT_RATIO);
  const lasting = choices.slice(1);
  return (
    <>
      {item.target !== "" && (
        <ScrollView style={[styles.command, { maxHeight }]} nestedScrollEnabled>
          <Text style={styles.commandText} selectable>
            {item.target}
          </Text>
        </ScrollView>
      )}
      {item.reason !== "" && !isTyping && <Text style={styles.reason}>{item.reason}</Text>}
      <View style={styles.actions}>
        <PressableScale
          style={styles.button}
          color={colors.floatPressed}
          pressedColor={colors.menuPressed}
          disabled={isBlocked}
          onPress={() => onDecide(item, DECLINE)}
        >
          <Text style={styles.buttonLabel}>Decline</Text>
        </PressableScale>
        <PressableScale
          style={[styles.button, styles.main, lasting.length > 0 && styles.mainLeft, isBlocked && styles.blocked]}
          color={colors.bright}
          pressedColor={colors.brightPressed}
          disabled={isBlocked}
          onPress={() => onDecide(item, choices[0])}
          accessibilityState={{ disabled: isBlocked, busy: isSending }}
        >
          {isSending ? (
            <ActivityIndicator size="small" color={colors.ink} />
          ) : (
            <Text style={[styles.buttonLabel, styles.mainLabel]}>Allow</Text>
          )}
        </PressableScale>
        {lasting.length > 0 && (
          <PressableScale
            style={[styles.button, styles.mainRight, isBlocked && styles.blocked]}
            color={colors.bright}
            pressedColor={colors.brightPressed}
            disabled={isBlocked}
            onPress={() => setIsChoosing(true)}
            accessibilityLabel="More ways to allow"
          >
            <Icon name="chevronDown" size={CHEVRON_SIZE} strokeWidth={CHEVRON_STROKE} color={colors.ink} />
          </PressableScale>
        )}
      </View>
      <ActionSheet
        title="Allow"
        isOpen={isChoosing}
        onClose={() => setIsChoosing(false)}
        actions={choices.map((choice) => ({ label: choice.label, onPress: () => onDecide(item, choice) }))}
      />
    </>
  );
}

interface ChoiceProps {
  option: QuestionOption;
  isPicked: boolean;
  isMulti: boolean;
  onPress: () => void;
}

function Choice({ option, isPicked, isMulti, onPress }: ChoiceProps) {
  return (
    <PressableScale
      style={styles.choice}
      color={isPicked ? colors.floatPressed : colors.raised}
      pressedColor={colors.floatPressed}
      pressedScale={CHOICE_PRESSED_SCALE}
      onPress={onPress}
      accessibilityRole={isMulti ? "checkbox" : "radio"}
      accessibilityState={{ checked: isPicked }}
    >
      <View style={styles.choiceWords}>
        <Text style={styles.choiceLabel}>{option.label}</Text>
        {option.description ? (
          <Text style={[styles.choiceDetail, isPicked && styles.pickedDetail]}>{option.description}</Text>
        ) : null}
      </View>
      <View style={[styles.mark, isMulti && styles.squareMark, isPicked && styles.pickedMark]}>
        {isPicked && <Icon name="check" size={CHECK_SIZE} strokeWidth={CHECK_STROKE} color={colors.ink} />}
      </View>
    </PressableScale>
  );
}

function QuestionBody({ item, isSending, canAnswer, onAnswer }: Omit<AskPanelProps, "item"> & { item: QuestionItem }) {
  const { height } = useWindowDimensions();
  const { picks, toggle, isComplete, answers } = useQuestionPicks(item);
  const isBlocked = !isComplete || isSending || !canAnswer;
  const isSingle = item.questions.length === 1;
  const pickIn = (question: Question, option: QuestionOption) => () => toggle(question, option.label);
  return (
    <>
      <ScrollView
        style={[styles.questions, { maxHeight: height * BODY_HEIGHT_RATIO }]}
        contentContainerStyle={styles.questionList}
        nestedScrollEnabled
        keyboardShouldPersistTaps="always"
      >
        {item.questions.map((question) => (
          <View
            key={question.question}
            style={styles.choices}
            accessibilityRole={question.multiSelect ? undefined : "radiogroup"}
          >
            {!isSingle && <Text style={styles.question}>{question.question}</Text>}
            {question.options.map((option) => (
              <Choice
                key={option.label}
                option={option}
                isPicked={selectedIn(picks, question).includes(option.label)}
                isMulti={question.multiSelect}
                onPress={pickIn(question, option)}
              />
            ))}
          </View>
        ))}
      </ScrollView>
      <View style={styles.actions}>
        <PressableScale
          style={[styles.button, styles.main]}
          color={isComplete ? colors.bright : colors.raisedPressed}
          pressedColor={colors.brightPressed}
          disabled={isBlocked}
          onPress={() => onAnswer(item, answers)}
          accessibilityState={{ disabled: isBlocked, busy: isSending }}
          accessibilityHint={isComplete ? undefined : "Pick an answer first"}
        >
          {isSending ? (
            <ActivityIndicator size="small" color={colors.ink} />
          ) : (
            <Text style={[styles.buttonLabel, isComplete ? styles.mainLabel : styles.idleLabel]}>Answer</Text>
          )}
        </PressableScale>
      </View>
    </>
  );
}

function titleOf(item: AskItem): string {
  if (item.kind === "permission") return APPROVAL_TITLE;
  return item.questions.length === 1 ? item.questions[0].question : QUESTIONS_TITLE;
}

export function AskPanel(props: AskPanelProps) {
  const { item, agentName, isSlim, isTyping, onUnfold } = props;
  const asker = item.kind === "permission" && isAskedByAgent(item) ? (agentName ?? item.requester) : null;
  return (
    <View style={[styles.panel, isSlim && styles.slimPanel]} accessibilityLiveRegion="polite">
      <AskHeader title={titleOf(item)} isSlim={isSlim} onUnfold={onUnfold} />
      {!isSlim && asker && (
        <Text style={styles.asker} numberOfLines={1}>
          {asker}
        </Text>
      )}
      {!isSlim && item.kind === "permission" && <ApprovalBody key={item.requestId} {...props} item={item} />}
      {!isSlim && item.kind === "question" && !isTyping && (
        <QuestionBody key={item.requestId} {...props} item={item} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { paddingTop: 20, paddingHorizontal: 16, paddingBottom: 6 },
  slimPanel: { paddingTop: 0, paddingHorizontal: 0, paddingBottom: 0 },
  header: { flexDirection: "row", alignItems: "center", gap: 11, paddingHorizontal: 4 },
  slimHeader: { minHeight: 58, paddingHorizontal: 20 },
  title: { flex: 1, ...type.subhead, color: colors.bright, fontWeight: "600" },
  asker: { ...type.body, lineHeight: 22, color: colors.text, paddingTop: 4, paddingLeft: 37, paddingRight: 4 },
  command: {
    flexGrow: 0,
    marginTop: 15,
    paddingHorizontal: 15,
    borderRadius: radii.control,
    backgroundColor: colors.well,
  },
  commandText: { ...type.command, ...exactMono, color: colors.bright, paddingVertical: 13 },
  reason: { ...type.body, lineHeight: 22, color: colors.text, paddingTop: 12, paddingHorizontal: 4 },
  actions: { flexDirection: "row", gap: space.sm, marginTop: 17 },
  button: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 22,
    borderRadius: 26,
  },
  buttonLabel: { ...type.rowTitle, color: colors.bright, fontWeight: "600" },
  main: { flex: 1 },
  mainLeft: { paddingLeft: 44, borderTopRightRadius: 9, borderBottomRightRadius: 9 },
  mainRight: {
    width: 50,
    marginLeft: -5,
    paddingHorizontal: 0,
    borderTopLeftRadius: 9,
    borderBottomLeftRadius: 9,
  },
  mainLabel: { color: colors.ink },
  idleLabel: { color: colors.dim },
  blocked: { opacity: 0.6 },
  questions: { flexGrow: 0, marginTop: 15 },
  questionList: { gap: space.lg },
  question: { ...type.body, color: colors.bright, fontWeight: "600", paddingHorizontal: 4 },
  choices: { gap: 6 },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingTop: 11,
    paddingRight: 14,
    paddingBottom: 12,
    paddingLeft: 16,
    borderRadius: 18,
  },
  choiceWords: { flex: 1, gap: 1 },
  choiceLabel: { ...type.rowTitle, color: colors.bright, fontWeight: "600" },
  choiceDetail: { ...type.label, color: colors.soft },
  pickedDetail: { color: colors.text },
  mark: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    borderWidth: 2,
    borderColor: tones.choiceOutline,
  },
  squareMark: { borderRadius: 8 },
  pickedMark: { borderColor: colors.bright, backgroundColor: colors.bright },
});
