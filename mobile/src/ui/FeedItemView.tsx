import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { FeedItem, PermissionDecision, Question, RuleScope, Step } from "@desktop/types";
import { AgentMarkdown } from "./AgentMarkdown";
import { colors, fonts } from "./theme";

type ItemOf<K extends FeedItem["kind"]> = Extract<FeedItem, { kind: K }>;

export interface FeedActions {
  onDecide: (requestId: string, decision: PermissionDecision, suggestion?: RuleScope) => void;
  onAnswer: (requestId: string, answers: Record<string, string>) => void;
}

const MULTI_ANSWER_SEPARATOR = ", ";

function toggled(labels: string[], label: string): string[] {
  return labels.includes(label) ? labels.filter((candidate) => candidate !== label) : [...labels, label];
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function StepLine({ step }: { step: Step }) {
  const isDenied = step.decision === "deny";
  return (
    <Text
      style={[styles.step, step.isNested && styles.nested, (step.isFailed || isDenied) && styles.failed]}
      numberOfLines={2}
    >
      {step.verb} {step.detail}
      {isDenied ? " (denied)" : ""}
    </Text>
  );
}

function Collapsible({ title, children }: { title: string; children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <View>
      <Pressable
        onPress={() => setIsOpen(!isOpen)}
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
      >
        <Text style={styles.collapsibleTitle}>
          {isOpen ? "▾" : "▸"} {title}
        </Text>
      </Pressable>
      {isOpen && <View style={styles.collapsibleBody}>{children}</View>}
    </View>
  );
}

function StepsView({ item }: { item: ItemOf<"steps"> }) {
  const failedCount = item.steps.filter((step) => step.isFailed).length;
  const parts = [plural(item.steps.length, "step")];
  if (item.files > 0) parts.push(`${plural(item.files, "file")} changed`);
  if (failedCount > 0) parts.push(`${failedCount} failed`);
  return (
    <Collapsible title={parts.join(" · ")}>
      {item.steps.map((step) => (
        <StepLine key={step.id} step={step} />
      ))}
    </Collapsible>
  );
}

function SubagentView({ item }: { item: ItemOf<"subagent"> }) {
  const status = item.status === "running" ? (item.lastTool ?? "working") : item.status;
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>
        {item.agentType} · {item.description}
      </Text>
      <Text style={[styles.muted, item.status === "failed" && styles.failed]}>{status}</Text>
      {item.summary ? <Text style={styles.body}>{item.summary}</Text> : null}
      {item.steps.length > 0 && (
        <Collapsible title={plural(item.steps.length, "step")}>
          {item.steps.map((step) => (
            <StepLine key={step.id} step={step} />
          ))}
        </Collapsible>
      )}
    </View>
  );
}

interface ButtonProps {
  label: string;
  isPrimary?: boolean;
  isDisabled?: boolean;
  onPress: () => void;
}

function Button({ label, isPrimary, isDisabled, onPress }: ButtonProps) {
  return (
    <Pressable
      style={[styles.button, isPrimary && styles.primaryButton, isDisabled && styles.disabled]}
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
    >
      <Text style={[styles.buttonLabel, isPrimary && styles.primaryLabel]}>{label}</Text>
    </Pressable>
  );
}

function PermissionView({ item, onDecide }: { item: ItemOf<"permission">; onDecide: FeedActions["onDecide"] }) {
  return (
    <View style={[styles.card, { borderColor: colors.approval }]}>
      <Text style={styles.cardTitle}>
        {item.requester} wants to {item.action}
      </Text>
      <Text style={styles.target}>{item.target}</Text>
      {item.reason ? <Text style={styles.muted}>{item.reason}</Text> : null}
      <View style={styles.buttons}>
        <Button label="Deny" onPress={() => onDecide(item.requestId, "deny")} />
        <Button label="Allow" isPrimary onPress={() => onDecide(item.requestId, "once")} />
      </View>
      {item.suggestions.map((suggestion) => (
        <Button
          key={suggestion.value}
          label={suggestion.label}
          onPress={() => onDecide(item.requestId, "always", suggestion.value)}
        />
      ))}
    </View>
  );
}

interface QuestionFieldProps {
  question: Question;
  selected: string[];
  text: string;
  onToggle: (label: string) => void;
  onText: (text: string) => void;
}

function QuestionField({ question, selected, text, onToggle, onText }: QuestionFieldProps) {
  return (
    <View style={styles.question}>
      {question.header ? <Text style={styles.muted}>{question.header}</Text> : null}
      <Text style={styles.cardTitle}>{question.question}</Text>
      {question.options.map((option) => {
        const isChecked = selected.includes(option.label);
        return (
          <Pressable
            key={option.label}
            style={[styles.option, isChecked && styles.optionChecked]}
            onPress={() => onToggle(option.label)}
            accessibilityRole={question.multiSelect ? "checkbox" : "radio"}
            accessibilityState={{ checked: isChecked }}
          >
            <Text style={styles.body}>{option.label}</Text>
            {option.description ? <Text style={styles.muted}>{option.description}</Text> : null}
          </Pressable>
        );
      })}
      <TextInput
        style={styles.input}
        value={text}
        onChangeText={onText}
        placeholder="Or type an answer"
        placeholderTextColor={colors.placeholder}
      />
    </View>
  );
}

function QuestionView({ item, onAnswer }: { item: ItemOf<"question">; onAnswer: FeedActions["onAnswer"] }) {
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [texts, setTexts] = useState<Record<string, string>>({});

  function answerTo(question: Question): string {
    return texts[question.question]?.trim() || (selections[question.question] ?? []).join(MULTI_ANSWER_SEPARATOR);
  }

  function toggle(question: Question, label: string) {
    const current = selections[question.question] ?? [];
    const next = question.multiSelect ? toggled(current, label) : [label];
    setSelections({ ...selections, [question.question]: next });
  }

  const isComplete = item.questions.every((question) => answerTo(question) !== "");
  const answers = Object.fromEntries(item.questions.map((question) => [question.question, answerTo(question)]));

  return (
    <View style={[styles.card, { borderColor: colors.inputRequest }]}>
      {item.questions.map((question) => (
        <QuestionField
          key={question.question}
          question={question}
          selected={selections[question.question] ?? []}
          text={texts[question.question] ?? ""}
          onToggle={(label) => toggle(question, label)}
          onText={(text) => setTexts({ ...texts, [question.question]: text })}
        />
      ))}
      <Button label="Answer" isPrimary isDisabled={!isComplete} onPress={() => onAnswer(item.requestId, answers)} />
    </View>
  );
}

export function FeedItemView({ item, onDecide, onAnswer }: { item: FeedItem } & FeedActions) {
  switch (item.kind) {
    case "user":
      return (
        <View style={styles.userBubble}>
          <Text style={styles.body} selectable>
            {item.text}
          </Text>
        </View>
      );
    case "agent":
      return <AgentMarkdown markdown={item.markdown} />;
    case "steps":
      return <StepsView item={item} />;
    case "subagent":
      return <SubagentView item={item} />;
    case "permission":
      return <PermissionView item={item} onDecide={onDecide} />;
    case "question":
      return <QuestionView item={item} onAnswer={onAnswer} />;
    case "interrupted":
      return <Text style={styles.muted}>Interrupted</Text>;
    case "note":
      return <Text style={styles.muted}>{item.text}</Text>;
  }
}

const styles = StyleSheet.create({
  body: { color: colors.foreground, fontSize: 15, lineHeight: 21 },
  muted: { color: colors.mutedForeground, fontSize: 13 },
  failed: { color: colors.failed },
  userBubble: {
    alignSelf: "flex-end",
    maxWidth: "88%",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: colors.message,
  },
  collapsibleTitle: { color: colors.secondaryLabel, fontSize: 13, paddingVertical: 2 },
  collapsibleBody: { paddingLeft: 12, paddingTop: 4, gap: 4 },
  step: { color: colors.mutedForeground, fontFamily: fonts.mono, fontSize: 12 },
  nested: { paddingLeft: 12 },
  card: {
    gap: 8,
    padding: 12,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  cardTitle: { color: colors.foreground, fontSize: 15, fontWeight: "600" },
  target: { color: colors.foreground, fontFamily: fonts.mono, fontSize: 12 },
  buttons: { flexDirection: "row", gap: 8 },
  button: {
    flexGrow: 1,
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.input,
  },
  primaryButton: { backgroundColor: colors.primary, borderColor: colors.primary },
  disabled: { opacity: 0.4 },
  buttonLabel: { color: colors.foreground, fontSize: 14 },
  primaryLabel: { color: colors.primaryForeground, fontWeight: "600" },
  question: { gap: 6 },
  option: {
    padding: 10,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.input,
  },
  optionChecked: { borderColor: colors.primary, backgroundColor: colors.accent },
  input: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.input,
    color: colors.foreground,
    fontSize: 15,
  },
});
