import { memo, useMemo, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { FeedItem, PermissionDecision, Question, RuleScope, Step } from "@desktop/types";
import { fileEditsOf } from "@/hive/editDiff";
import { AgentMessage } from "./AgentMarkdown";
import { Button } from "./Button";
import { FileEditRow } from "./DiffView";
import { Dot } from "./Dot";
import { Icon } from "./Icon";
import { TextField } from "./TextField";
import { UserImages } from "./UserImages";
import { colors, fonts, radii, SMALL_ICON_SIZE, space, TOUCH_TARGET, type } from "./theme";

type ItemOf<K extends FeedItem["kind"]> = Extract<FeedItem, { kind: K }>;

export interface FeedActions {
  onDecide: (requestId: string, decision: PermissionDecision, suggestion?: RuleScope) => void;
  onAnswer: (requestId: string, answers: Record<string, string>) => void;
}

const MULTI_ANSWER_SEPARATOR = ", ";
const TOGGLE_HIT_SLOP = { top: 6, bottom: 6 };

function toggled(labels: string[], label: string): string[] {
  return labels.includes(label) ? labels.filter((candidate) => candidate !== label) : [...labels, label];
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function StepLine({ step }: { step: Step }) {
  const isDenied = step.decision === "deny";
  const isFailed = step.isFailed || isDenied;
  return (
    <Text style={[styles.step, step.isNested && styles.nested]} numberOfLines={3} selectable>
      <Text style={[styles.stepVerb, isFailed && styles.failed]}>{step.verb}</Text>
      <Text style={isFailed && styles.failed}>{` ${step.detail}`}</Text>
      {isDenied ? <Text style={styles.failed}> denied</Text> : null}
    </Text>
  );
}

function Collapsible({ title, isAlert, children }: { title: string; isAlert?: boolean; children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <View>
      <Pressable
        style={({ pressed }) => [styles.toggle, pressed && styles.togglePressed]}
        hitSlop={TOGGLE_HIT_SLOP}
        onPress={() => setIsOpen(!isOpen)}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: isOpen }}
      >
        <Icon name="steps" size={SMALL_ICON_SIZE} color={colors.secondaryLabel} />
        <Text style={[styles.toggleTitle, isAlert && styles.failed]}>{title}</Text>
        <Icon name={isOpen ? "chevronDown" : "chevronRight"} size={SMALL_ICON_SIZE} color={colors.secondaryLabel} />
      </Pressable>
      {isOpen && <View style={styles.collapsibleBody}>{children}</View>}
    </View>
  );
}

function StepsView({ item }: { item: ItemOf<"steps"> }) {
  const failedCount = item.steps.filter((step) => step.isFailed).length;
  const parts = [`Did ${plural(item.steps.length, "step")}`];
  if (item.files > 0) parts.push(`${plural(item.files, "file")} changed`);
  if (failedCount > 0) parts.push(`${failedCount} failed`);
  const editedFiles = useMemo(() => fileEditsOf(item.steps), [item.steps]);
  return (
    <View>
      <Collapsible title={parts.join(", ")} isAlert={failedCount > 0}>
        {item.steps.map((step) => (
          <StepLine key={step.id} step={step} />
        ))}
      </Collapsible>
      {editedFiles.map((file) => (
        <FileEditRow key={file.path} file={file} />
      ))}
    </View>
  );
}

function SubagentView({ item }: { item: ItemOf<"subagent"> }) {
  const status = item.status === "running" ? (item.lastTool ?? "Working") : item.status;
  const statusColor =
    item.status === "failed" ? colors.failed : item.status === "running" ? colors.working : colors.mutedForeground;
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Dot color={statusColor} />
        <Text style={[styles.cardStatus, { color: statusColor }]} numberOfLines={1}>
          {item.agentType}
        </Text>
        <Text style={styles.cardMeta} numberOfLines={1}>
          {status}
        </Text>
      </View>
      <Text style={styles.cardTitle}>{item.description}</Text>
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

function RequestHeader({ color, label, detail }: { color: string; label: string; detail?: string }) {
  return (
    <View style={styles.cardHeader}>
      <Dot color={color} />
      <Text style={[styles.cardStatus, { color }]}>{label}</Text>
      {detail ? (
        <Text style={styles.cardMeta} numberOfLines={1}>
          {detail}
        </Text>
      ) : null}
    </View>
  );
}

function PermissionView({ item, onDecide }: { item: ItemOf<"permission">; onDecide: FeedActions["onDecide"] }) {
  return (
    <View style={[styles.card, styles.requestCard, { borderColor: colors.approval }]} accessibilityLabel="Permission request">
      <RequestHeader color={colors.approval} label="Needs approval" />
      <Text style={styles.cardTitle}>
        {capitalized(item.requester)} wants to {item.action}
      </Text>
      {item.reason ? <Text style={styles.body}>{item.reason}</Text> : null}
      {item.target ? (
        <View style={styles.command}>
          <Text style={styles.commandText} selectable>
            {item.isShell ? <Text style={styles.commandPrompt}>$ </Text> : null}
            {item.target}
          </Text>
        </View>
      ) : null}
      <View style={styles.actions}>
        <Button label="Decline" style={styles.action} onPress={() => onDecide(item.requestId, "deny")} />
        <Button label="Approve" tone="primary" style={styles.action} onPress={() => onDecide(item.requestId, "once")} />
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
  isHeaderShown: boolean;
  selected: string[];
  text: string;
  onToggle: (label: string) => void;
  onText: (text: string) => void;
}

function ChoiceMark({ isChecked, isMulti }: { isChecked: boolean; isMulti: boolean }) {
  return (
    <View style={[styles.mark, isMulti ? styles.markSquare : styles.markRound, isChecked && styles.markChecked]}>
      {isChecked && <Icon name="check" size={SMALL_ICON_SIZE} color={colors.primaryForeground} />}
    </View>
  );
}

function QuestionField({ question, isHeaderShown, selected, text, onToggle, onText }: QuestionFieldProps) {
  return (
    <View style={styles.question}>
      {isHeaderShown && question.header ? <Text style={styles.muted}>{question.header}</Text> : null}
      <Text style={styles.cardTitle}>{question.question}</Text>
      <View style={styles.choices} accessibilityRole={question.multiSelect ? undefined : "radiogroup"}>
        {question.options.map((option) => {
          const isChecked = selected.includes(option.label);
          return (
            <Pressable
              key={option.label}
              style={({ pressed }) => [styles.choice, isChecked && styles.choiceChecked, pressed && styles.togglePressed]}
              onPress={() => onToggle(option.label)}
              role={question.multiSelect ? "checkbox" : "radio"}
              aria-checked={isChecked}
            >
              <ChoiceMark isChecked={isChecked} isMulti={question.multiSelect} />
              <View style={styles.choiceText}>
                <Text style={styles.body}>{option.label}</Text>
                {option.description ? <Text style={styles.muted}>{option.description}</Text> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      <TextField
        value={text}
        onChangeText={onText}
        placeholder="Or type your own answer"
        accessibilityLabel={`Your own answer to: ${question.question}`}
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

  const isSingle = item.questions.length === 1;
  const isComplete = item.questions.every((question) => answerTo(question) !== "");
  const answers = Object.fromEntries(item.questions.map((question) => [question.question, answerTo(question)]));

  return (
    <View style={[styles.card, styles.requestCard, { borderColor: colors.inputRequest }]} accessibilityLabel="Question">
      <RequestHeader color={colors.inputRequest} label="Asked you" detail={isSingle ? item.questions[0].header : undefined} />
      {item.questions.map((question) => (
        <QuestionField
          key={question.question}
          question={question}
          isHeaderShown={!isSingle}
          selected={selections[question.question] ?? []}
          text={texts[question.question] ?? ""}
          onToggle={(label) => toggle(question, label)}
          onText={(text) => setTexts({ ...texts, [question.question]: text })}
        />
      ))}
      <Button
        label="Send answer"
        tone="primary"
        isDisabled={!isComplete}
        accessibilityHint={isComplete ? undefined : "Pick or type an answer to every question first"}
        onPress={() => onAnswer(item.requestId, answers)}
      />
    </View>
  );
}

interface FeedItemViewProps extends FeedActions {
  item: FeedItem;
  isStreaming: boolean;
}

export const FeedItemView = memo(function FeedItemView({ item, isStreaming, onDecide, onAnswer }: FeedItemViewProps) {
  switch (item.kind) {
    case "user":
      return (
        <View style={styles.userTurn}>
          <UserImages images={item.images ?? []} />
          {item.text ? (
            <View style={styles.userBubble}>
              <Text style={styles.reading} selectable>
                {item.text}
              </Text>
            </View>
          ) : null}
        </View>
      );
    case "agent":
      return <AgentMessage markdown={item.markdown} isStreaming={isStreaming} />;
    case "steps":
      return <StepsView item={item} />;
    case "subagent":
      return <SubagentView item={item} />;
    case "permission":
      return <PermissionView item={item} onDecide={onDecide} />;
    case "question":
      return <QuestionView item={item} onAnswer={onAnswer} />;
    case "interrupted":
      return <Text style={styles.note}>Interrupted</Text>;
    case "note":
      return (
        <Text style={styles.note} selectable>
          {item.text}
        </Text>
      );
  }
});

const styles = StyleSheet.create({
  body: { ...type.body, color: colors.foreground },
  reading: { ...type.reading, color: colors.foreground },
  muted: { ...type.label, color: colors.mutedForeground },
  note: { ...type.label, color: colors.secondaryLabel, textAlign: "center" },
  failed: { color: colors.failed },
  userTurn: { gap: space.xs },
  userBubble: {
    alignSelf: "flex-end",
    maxWidth: "88%",
    paddingHorizontal: space.md + space.xs,
    paddingVertical: space.sm + space.xs,
    borderRadius: radii.bubble,
    borderBottomRightRadius: space.xs,
    backgroundColor: colors.message,
  },
  toggle: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: TOUCH_TARGET - space.md,
    paddingHorizontal: space.sm,
    marginHorizontal: -space.sm,
    borderRadius: radii.control,
  },
  togglePressed: { backgroundColor: colors.pressed },
  toggleTitle: { ...type.label, color: colors.secondaryLabel },
  collapsibleBody: {
    gap: space.xs,
    marginTop: space.xs,
    marginLeft: space.xs,
    paddingLeft: space.md,
    borderLeftWidth: 1,
    borderLeftColor: colors.border,
  },
  step: { ...type.caption, fontFamily: fonts.mono, color: colors.mutedForeground },
  stepVerb: { color: colors.foreground },
  nested: { paddingLeft: space.md },
  card: {
    gap: space.sm,
    padding: space.md,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  requestCard: { gap: space.md, padding: space.lg, borderWidth: 1 },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: space.sm },
  cardStatus: { ...type.label, fontWeight: "600" },
  cardMeta: { flex: 1, ...type.label, color: colors.secondaryLabel, textAlign: "right" },
  cardTitle: { ...type.body, fontSize: 16, color: colors.foreground, fontWeight: "600" },
  command: {
    padding: space.md,
    borderRadius: radii.control,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.codeBackground,
  },
  commandText: { ...type.label, fontFamily: fonts.mono, color: colors.foreground },
  commandPrompt: { color: colors.mutedForeground },
  actions: { flexDirection: "row", gap: space.sm },
  action: { flex: 1 },
  question: { gap: space.sm },
  choices: { gap: space.sm },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: TOUCH_TARGET,
    paddingHorizontal: space.md,
    paddingVertical: space.sm + space.xs,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.input,
  },
  choiceChecked: { borderColor: colors.primary, backgroundColor: colors.accent },
  choiceText: { flex: 1, gap: 2 },
  mark: {
    width: space.lg + space.xs,
    height: space.lg + space.xs,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: colors.mutedForeground,
  },
  markRound: { borderRadius: radii.pill },
  markSquare: { borderRadius: space.xs },
  markChecked: { borderColor: colors.primary, backgroundColor: colors.primary },
});
