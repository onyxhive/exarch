import type { ReactNode } from "react";
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from "react-native";
import type { PhotoAttachments } from "@/hive/photoAttachments";
import type { VoiceMessage } from "@/hive/voiceMessage";
import type { MenuAction } from "../ActionSheet";
import { Icon } from "../Icon";
import { useMenu } from "../Menu";
import { PressableScale } from "../PressableScale";
import { colors, radii, type } from "../theme";
import { chatSizes, chatType } from "./chatTheme";
import { PhotoRow } from "./PhotoRow";
import { MicButton, RecordingBar } from "./VoiceControls";

export type ComposerLayout = "closed" | "open" | "asking" | "new";
export type MainAction = "send" | "stop" | "busy";

interface ComposerProps {
  layout: ComposerLayout;
  text: string;
  placeholder: string;
  setupLabel: string;
  attachments: PhotoAttachments;
  voice: VoiceMessage;
  mainAction: MainAction;
  canSend: boolean;
  isOnline: boolean;
  moreActions?: readonly MenuAction[];
  header?: ReactNode;
  autoFocus?: boolean;
  onText: (text: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onSetup: () => void;
  onSend: () => void;
  onStop?: () => void;
}

const PLUS_SIZE = 24;
const SEND_SIZE = 23;
const SEND_STROKE = 2.2;
const STOP_SIZE = 26;
const CHIP_CHEVRON_SIZE = 18;
const BUTTON_PRESSED_SCALE = 0.94;
const { composerButton } = chatSizes;

function AddButton({ attachments, actions }: { attachments: PhotoAttachments; actions: readonly MenuAction[] }) {
  const { anchor, open } = useMenu([
    ...(attachments.canAddMore
      ? ([
          { label: "Take photo", icon: "camera", onPress: () => void attachments.addFromCamera() },
          { label: "Choose photo", icon: "image", onPress: () => void attachments.addFromLibrary() },
        ] satisfies MenuAction[])
      : []),
    ...actions,
  ]);
  return (
    <PressableScale
      ref={anchor}
      style={styles.button}
      pressedColor={colors.floatPressed}
      pressedScale={BUTTON_PRESSED_SCALE}
      disabled={attachments.isPreparing || (!attachments.canAddMore && actions.length === 0)}
      onPress={open}
      accessibilityLabel="Add"
      accessibilityState={{ busy: attachments.isPreparing }}
    >
      {attachments.isPreparing ? (
        <ActivityIndicator size="small" color={colors.soft} />
      ) : (
        <Icon name="plus" size={PLUS_SIZE} color={colors.bright} />
      )}
    </PressableScale>
  );
}

function SetupChip({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <PressableScale
      style={styles.chip}
      pressedColor={colors.floatPressed}
      onPress={onPress}
      accessibilityLabel={`Agent, ${label}`}
      accessibilityHint="Changes the model, account and permissions"
    >
      <Text style={styles.chipLabel} numberOfLines={1}>
        {label}
      </Text>
      <Icon name="chevronDown" size={CHIP_CHEVRON_SIZE} color={colors.soft} />
    </PressableScale>
  );
}

function MainButton({ action, canSend, onSend, onStop }: Pick<ComposerProps, "canSend" | "onSend" | "onStop"> & { action: MainAction }) {
  if (action === "stop") {
    return (
      <PressableScale
        style={styles.button}
        color={colors.bright}
        pressedColor={colors.brightPressed}
        pressedScale={BUTTON_PRESSED_SCALE}
        onPress={onStop}
        accessibilityLabel="Stop"
      >
        <Icon name="stop" size={STOP_SIZE} color={colors.ink} />
      </PressableScale>
    );
  }
  const isBusy = action === "busy";
  return (
    <PressableScale
      style={styles.button}
      color={canSend ? colors.bright : colors.floatPressed}
      pressedColor={canSend ? colors.brightPressed : colors.floatPressed}
      pressedScale={BUTTON_PRESSED_SCALE}
      disabled={!canSend}
      onPress={onSend}
      accessibilityLabel="Send"
      accessibilityState={{ disabled: !canSend, busy: isBusy }}
    >
      {isBusy ? (
        <ActivityIndicator size="small" color={colors.soft} />
      ) : (
        <Icon name="arrowUp" size={SEND_SIZE} strokeWidth={SEND_STROKE} color={canSend ? colors.ink : colors.soft} />
      )}
    </PressableScale>
  );
}

export function Composer({
  layout,
  text,
  placeholder,
  setupLabel,
  attachments,
  voice,
  mainAction,
  canSend,
  isOnline,
  moreActions = [],
  header,
  autoFocus,
  onText,
  onFocus,
  onBlur,
  onSetup,
  onSend,
  onStop,
}: ComposerProps) {
  const isRow = layout === "closed" || layout === "asking";
  const isAsking = layout === "asking";
  const isVoiceActive = voice.hold.phase !== "idle";
  const hasText = text.trim() !== "";
  const isMainShown = !isVoiceActive && (!isRow || mainAction === "stop" || canSend || hasText);
  const buttonsAtEnd = (voice.isSupported ? 1 : 0) + (isMainShown ? 1 : 0);
  const rowRoom = {
    marginLeft: isAsking ? 0 : composerButton,
    marginRight: buttonsAtEnd * composerButton,
  };

  return (
    <View style={styles[layout]}>
      {header}
      {!isRow && <PhotoRow attachments={attachments} />}
      <View style={[styles.field, styles[`${layout}Field`], isRow && rowRoom]}>
        <TextInput
          autoFocus={autoFocus}
          style={[layout === "new" ? styles.largeInput : styles.input]}
          value={text}
          onChangeText={onText}
          placeholder={placeholder}
          placeholderTextColor={colors.soft}
          selectionColor={colors.selection}
          cursorColor={colors.bright}
          onFocus={onFocus}
          onBlur={onBlur}
          multiline
          scrollEnabled
          textAlignVertical={layout === "new" ? "top" : "center"}
          accessibilityLabel={placeholder}
        />
      </View>
      <View style={isRow ? [styles.floatingButtons, isAsking && styles.askingButtons] : styles.buttons} pointerEvents="box-none">
        {!isAsking && !isVoiceActive && <AddButton attachments={attachments} actions={moreActions} />}
        {!isRow && !isVoiceActive && <SetupChip label={setupLabel} onPress={onSetup} />}
        <View style={styles.spacer} pointerEvents="none" />
        {voice.isSupported && (
          <MicButton
            voice={voice}
            isEnabled={isOnline}
            isProminent={layout === "closed" && !isMainShown}
          />
        )}
        {isMainShown && <MainButton action={mainAction} canSend={canSend} onSend={onSend} onStop={onStop} />}
        <RecordingBar voice={voice} background={isAsking ? colors.raised : colors.float} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  closed: { padding: 7 },
  open: { padding: 8 },
  new: { padding: 8 },
  asking: {
    marginTop: 8,
    marginHorizontal: 9,
    marginBottom: 9,
    padding: 3,
    borderRadius: radii.request,
    backgroundColor: colors.raised,
  },
  field: { justifyContent: "center" },
  closedField: { minHeight: composerButton, paddingLeft: 4, paddingRight: 8 },
  askingField: { minHeight: composerButton, paddingLeft: 16, paddingRight: 8 },
  openField: { paddingTop: 14, paddingHorizontal: 14, paddingBottom: 16 },
  newField: { paddingTop: 16, paddingHorizontal: 18, paddingBottom: 20 },
  input: { ...chatType.compose, maxHeight: 144, padding: 0, paddingVertical: 0 },
  largeInput: { ...chatType.composeLarge, minHeight: 112, maxHeight: 168, padding: 0, paddingVertical: 0 },
  buttons: { flexDirection: "row", alignItems: "center", minHeight: composerButton },
  floatingButtons: {
    position: "absolute",
    left: 7,
    right: 7,
    bottom: 7,
    flexDirection: "row",
    alignItems: "center",
    minHeight: composerButton,
  },
  askingButtons: { left: 3, right: 3, bottom: 3 },
  spacer: { flex: 1 },
  button: {
    width: composerButton,
    height: composerButton,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },
  chip: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radii.pill,
  },
  chipLabel: { flexShrink: 1, ...type.body, color: colors.bright, fontWeight: "500" },
});
