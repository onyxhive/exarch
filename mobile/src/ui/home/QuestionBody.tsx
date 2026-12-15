import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { FeedItem, Question } from "@desktop/types";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/PressableScale";
import { colors, radii, space, type } from "@/ui/theme";
import { CardButton } from "./CardButton";

type QuestionItem = Extract<FeedItem, { kind: "question" }>;

interface QuestionBodyProps {
  item: QuestionItem;
  isEnabled: boolean;
  onOpen: () => void;
  onAnswer: (answers: Record<string, string>) => void;
}

interface OptionProps {
  label: string;
  hint: string;
  isMulti: boolean;
  isPicked: boolean;
  isEnabled: boolean;
  onPress: () => void;
}

const ANSWER_SEPARATOR = ", ";
const OPTION_PRESSED_SCALE = 0.98;
const TICK_SIZE = 18;
const TICK_STROKE = 2.4;

function Option({ label, hint, isMulti, isPicked, isEnabled, onPress }: OptionProps) {
  return (
    <PressableScale
      style={[styles.option, !isEnabled && styles.disabled]}
      color={isPicked ? colors.floatPressed : colors.control}
      pressedColor={colors.menuPressed}
      pressedScale={OPTION_PRESSED_SCALE}
      disabled={!isEnabled}
      onPress={onPress}
      accessibilityRole={isMulti ? "checkbox" : "button"}
      accessibilityState={isMulti ? { checked: isPicked, disabled: !isEnabled } : { disabled: !isEnabled }}
      accessibilityHint={hint || undefined}
    >
      <Text style={styles.optionLabel}>{label}</Text>
      {isPicked && <Icon name="check" size={TICK_SIZE} strokeWidth={TICK_STROKE} color={colors.bright} />}
    </PressableScale>
  );
}

export function QuestionBody({ item, isEnabled, onOpen, onAnswer }: QuestionBodyProps) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<readonly string[]>([]);
  const step = Object.keys(answers).length;
  const question: Question | undefined = item.questions[step];
  if (!question) return null;
  const { question: asked, multiSelect: isMulti } = question;

  function settle(text: string) {
    const next = { ...answers, [asked]: text };
    if (Object.keys(next).length >= item.questions.length) return onAnswer(next);
    setAnswers(next);
    setPicked([]);
  }

  function press(label: string) {
    if (!isMulti) return settle(label);
    setPicked(picked.includes(label) ? picked.filter((other) => other !== label) : [...picked, label]);
  }

  return (
    <View>
      {item.questions.length > 1 && (
        <Text style={styles.step}>{`Question ${step + 1} of ${item.questions.length}`}</Text>
      )}
      <Text style={styles.question}>{asked}</Text>
      <View style={styles.options}>
        {question.options.map((option) => (
          <Option
            key={option.label}
            label={option.label}
            hint={option.description}
            isMulti={isMulti}
            isPicked={picked.includes(option.label)}
            isEnabled={isEnabled}
            onPress={() => press(option.label)}
          />
        ))}
      </View>
      {isMulti ? (
        <View style={styles.send}>
          <CardButton
            label="Send answer"
            isMain
            isWide
            isDisabled={!isEnabled || picked.length === 0}
            onPress={() => settle(picked.join(ANSWER_SEPARATOR))}
          />
        </View>
      ) : null}
      {question.options.length === 0 && (
        <View style={styles.send}>
          <CardButton label="Open chat to answer" isMain isWide onPress={onOpen} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  step: { ...type.label, color: colors.soft, paddingTop: space.md, paddingHorizontal: space.xs },
  question: {
    ...type.action,
    color: colors.bright,
    fontWeight: "500",
    paddingTop: space.md,
    paddingHorizontal: space.xs,
  },
  options: { gap: 6, marginTop: space.md },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: 46,
    paddingVertical: space.sm,
    paddingHorizontal: space.lg,
    borderRadius: radii.control,
  },
  optionLabel: { flex: 1, ...type.rowTitle, color: colors.bright, fontWeight: "500" },
  disabled: { opacity: 0.45 },
  send: { flexDirection: "row", marginTop: space.md },
});
