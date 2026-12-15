import { Platform } from "react-native";
import {
  AndroidHaptics,
  impactAsync,
  ImpactFeedbackStyle,
  performAndroidHapticsAsync,
} from "expo-haptics";

function perform(androidType: AndroidHaptics): void {
  const feedback =
    Platform.OS === "android" ? performAndroidHapticsAsync(androidType) : impactAsync(ImpactFeedbackStyle.Light);
  feedback.catch(() => undefined);
}

export function lightHaptic(): void {
  perform(AndroidHaptics.Segment_Tick);
}

export function longPressHaptic(): void {
  perform(AndroidHaptics.Long_Press);
}
