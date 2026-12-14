import { useRef } from "react";
import { ActivityIndicator, PanResponder, Pressable, StyleSheet, Text, View } from "react-native";
import { elapsedLabel, voicePreparationLabel } from "@desktop/voice";
import type { MicInput } from "@/hive/micHold";
import type { VoiceMessage } from "@/hive/voiceMessage";
import { Icon } from "./Icon";
import { colors, radii, space, TOUCH_TARGET, type } from "./theme";

const SLIDE_HINT = "Slide left to cancel";
const RELEASE_TO_CANCEL = "Release to cancel";
const TRANSCRIBING = "Transcribing";

function useMicGestures(apply: (input: MicInput) => void) {
  const latest = useRef(apply);
  latest.current = apply;
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => latest.current({ kind: "press", at: Date.now() }),
      onPanResponderMove: (_, gesture) => latest.current({ kind: "slide", dx: gesture.dx }),
      onPanResponderRelease: () => latest.current({ kind: "release", at: Date.now() }),
      onPanResponderTerminate: () => latest.current({ kind: "cancel" }),
    }),
  );
  return responder.current.panHandlers;
}

const SEND_LABEL = "Hold to record a voice message";

interface MicButtonProps {
  voice: VoiceMessage;
  isEnabled: boolean;
  label?: string;
}

export function MicButton({ voice, isEnabled, label = SEND_LABEL }: MicButtonProps) {
  const gestures = useMicGestures(voice.apply);
  const isRecording = voice.hold.phase === "recording";
  const acceptsTouches = isEnabled || isRecording;
  return (
    <View
      {...(acceptsTouches ? gestures : {})}
      style={[styles.mic, isRecording && styles.micRecording, !isEnabled && styles.micDisabled]}
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !isEnabled }}
    >
      <Icon name="mic" color={isRecording ? colors.window : colors.foreground} />
    </View>
  );
}

export function RecordingBar({ voice }: { voice: VoiceMessage }) {
  const preparation = voicePreparationLabel(voice.status);
  if (voice.hold.phase === "sending") {
    return (
      <View style={styles.bar} accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" color={colors.secondaryLabel} />
        <Text style={styles.hint}>{preparation ?? TRANSCRIBING}</Text>
      </View>
    );
  }
  if (voice.hold.phase !== "recording") return null;
  const { isCancelArmed } = voice.hold;
  return (
    <View style={styles.bar} accessibilityLiveRegion="polite">
      <Pressable
        style={({ pressed }) => [styles.cancel, pressed && styles.cancelPressed]}
        onPress={() => voice.apply({ kind: "cancel" })}
        accessibilityRole="button"
        accessibilityLabel="Cancel voice message"
        hitSlop={space.sm}
      >
        <Icon name="close" color={colors.secondaryLabel} />
      </Pressable>
      <View style={styles.dot} />
      <Text style={styles.elapsed}>{elapsedLabel(voice.elapsedMs)}</Text>
      <Text style={[styles.hint, isCancelArmed && styles.hintArmed]} numberOfLines={1}>
        {isCancelArmed ? RELEASE_TO_CANCEL : (preparation ?? SLIDE_HINT)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  mic: {
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    backgroundColor: colors.message,
  },
  micRecording: { backgroundColor: colors.error, transform: [{ scale: 1.15 }] },
  micDisabled: { opacity: 0.4 },
  bar: {
    flex: 1,
    minHeight: TOUCH_TARGET,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.md,
    borderRadius: TOUCH_TARGET / 2,
    borderWidth: 1,
    borderColor: colors.input,
    backgroundColor: colors.card,
  },
  cancel: { padding: space.xs, borderRadius: radii.pill },
  cancelPressed: { backgroundColor: colors.pressed },
  dot: { width: space.sm, height: space.sm, borderRadius: radii.pill, backgroundColor: colors.error },
  elapsed: { ...type.label, color: colors.foreground, fontWeight: "600", fontVariant: ["tabular-nums"] },
  hint: { flex: 1, ...type.label, color: colors.secondaryLabel },
  hintArmed: { color: colors.error },
});
