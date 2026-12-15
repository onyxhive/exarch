import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, PanResponder, StyleSheet, Text, View } from "react-native";
import { useAudioRecorderState } from "expo-audio";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { elapsedLabel, voicePreparationLabel } from "@desktop/voice";
import type { MicInput } from "@/hive/micHold";
import type { VoiceMessage } from "@/hive/voiceMessage";
import { lightHaptic } from "../haptics";
import { Icon } from "../Icon";
import { PressableScale } from "../PressableScale";
import { colors, fonts, motion, radii, space, type } from "../theme";
import { chatSizes } from "./chatTheme";

interface MicButtonProps {
  voice: VoiceMessage;
  isEnabled: boolean;
  isProminent: boolean;
}

const LEVEL_REFRESH_MS = 100;
const BAR_COUNT = 26;
const QUIET_DECIBELS = -50;
const QUIET_BAR = 0.12;
const BAR_HEIGHT = 30;
const MIC_SIZE = 23;
const SLIDE_HINT = "Slide to cancel";
const RELEASE_TO_CANCEL = "Let go to cancel";
const WRITING_DOWN = "Writing it down";
const ACTIVATE = [{ name: "activate" }] as const;

const appearing = FadeIn.duration(motion.durations.press);
const leaving = FadeOut.duration(motion.durations.menuClose);

function useMicGestures(apply: (input: MicInput) => void) {
  const latest = useRef(apply);
  useEffect(() => {
    latest.current = apply;
  }, [apply]);
  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        lightHaptic();
        latest.current({ kind: "press", at: Date.now() });
      },
      onPanResponderMove: (_, gesture) => latest.current({ kind: "slide", dx: gesture.dx }),
      onPanResponderRelease: () => latest.current({ kind: "release", at: Date.now() }),
      onPanResponderTerminate: () => latest.current({ kind: "cancel" }),
    }),
  );
  return responder.panHandlers;
}

export function MicButton({ voice, isEnabled, isProminent }: MicButtonProps) {
  const gestures = useMicGestures(voice.apply);
  const isRecording = voice.hold.phase === "recording";
  const isBright = isProminent || isRecording;

  function tap() {
    const at = Date.now();
    voice.apply({ kind: "press", at });
    voice.apply({ kind: "release", at });
  }

  return (
    <View
      {...(isEnabled || isRecording ? gestures : undefined)}
      style={[styles.mic, isBright && styles.bright, !isEnabled && !isRecording && styles.disabled]}
      accessible
      accessibilityRole="button"
      accessibilityLabel={isRecording ? "Finish recording" : "Record a voice message"}
      accessibilityHint={isRecording ? undefined : "Hold to talk, or tap once to start and again to finish"}
      accessibilityState={{ disabled: !isEnabled && !isRecording }}
      accessibilityActions={ACTIVATE}
      onAccessibilityAction={tap}
    >
      <Icon name="mic" size={MIC_SIZE} color={isBright ? colors.ink : colors.bright} />
    </View>
  );
}

function levelOf(decibels: number | undefined): number {
  if (decibels === undefined) return QUIET_BAR;
  return Math.max(QUIET_BAR, Math.min(1, 1 - decibels / QUIET_DECIBELS));
}

function Recording({ voice, isCancelArmed, isHandsFree }: { voice: VoiceMessage } & RecordingPhase) {
  const { durationMillis, metering } = useAudioRecorderState(voice.recorder, LEVEL_REFRESH_MS);
  const [levels, setLevels] = useState<readonly number[]>(() => new Array<number>(BAR_COUNT).fill(QUIET_BAR));
  const [heardAt, setHeardAt] = useState(durationMillis);
  if (heardAt !== durationMillis) {
    setHeardAt(durationMillis);
    setLevels([...levels.slice(1), levelOf(metering)]);
  }
  const preparation = voicePreparationLabel(voice.status);
  return (
    <>
      <Text style={styles.time}>{elapsedLabel(durationMillis)}</Text>
      <View style={styles.wave} aria-hidden>
        {levels.map((level, index) => (
          <View key={index} style={[styles.level, { transform: [{ scaleY: level }] }]} />
        ))}
      </View>
      {isHandsFree ? (
        <PressableScale
          style={styles.cancel}
          pressedColor={colors.floatPressed}
          onPress={() => voice.apply({ kind: "cancel" })}
          accessibilityLabel="Cancel recording"
        >
          <Text style={styles.cancelLabel}>Cancel</Text>
        </PressableScale>
      ) : (
        <Text style={[styles.hint, isCancelArmed && styles.armed]} numberOfLines={1} accessibilityLiveRegion="polite">
          {isCancelArmed ? RELEASE_TO_CANCEL : (preparation ?? SLIDE_HINT)}
        </Text>
      )}
    </>
  );
}

interface RecordingPhase {
  isCancelArmed: boolean;
  isHandsFree: boolean;
}

export function RecordingBar({ voice, background }: { voice: VoiceMessage; background: string }) {
  const { hold, status } = voice;
  if (hold.phase === "idle") return null;
  return (
    <Animated.View style={[styles.bar, { backgroundColor: background }]} entering={appearing} exiting={leaving}>
      {hold.phase === "recording" ? (
        <Recording voice={voice} isCancelArmed={hold.isCancelArmed} isHandsFree={hold.isHandsFree} />
      ) : (
        <View style={styles.writing} accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" color={colors.soft} />
          <Text style={styles.cancelLabel}>{voicePreparationLabel(status) ?? WRITING_DOWN}</Text>
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  mic: {
    width: chatSizes.composerButton,
    height: chatSizes.composerButton,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },
  bright: { backgroundColor: colors.bright },
  disabled: { opacity: 0.4 },
  bar: {
    position: "absolute",
    left: 0,
    right: chatSizes.composerButton,
    bottom: 0,
    minHeight: chatSizes.composerButton,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingLeft: 14,
    paddingRight: 6,
  },
  time: { ...type.body, fontFamily: fonts.mono, color: colors.bright },
  wave: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 3,
    height: BAR_HEIGHT,
    overflow: "hidden",
  },
  level: { width: 3, height: BAR_HEIGHT, borderRadius: 2, backgroundColor: colors.bright },
  hint: { ...type.label, color: colors.soft },
  armed: { color: colors.destructive },
  cancel: {
    height: chatSizes.composerButton,
    justifyContent: "center",
    paddingHorizontal: space.gutter,
    borderRadius: radii.card,
  },
  cancelLabel: { ...type.body, color: colors.text },
  writing: { flexDirection: "row", alignItems: "center", gap: space.gutter },
});
