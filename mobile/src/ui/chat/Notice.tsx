import { StyleSheet, Text, View } from "react-native";
import { Icon } from "../Icon";
import { PressableScale } from "../PressableScale";
import { colors, radii, type } from "../theme";

const CLOSE_SIZE = 18;
const BUTTON_SIDE = 44;

export function Notice({ text, onDismiss }: { text: string; onDismiss?: () => void }) {
  return (
    <View style={styles.notice} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Text style={styles.text}>{text}</Text>
      {onDismiss && (
        <PressableScale
          style={styles.close}
          pressedColor={colors.floatPressed}
          onPress={onDismiss}
          accessibilityLabel="Hide this message"
        >
          <Icon name="close" size={CLOSE_SIZE} color={colors.soft} />
        </PressableScale>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 21,
    paddingRight: 7,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  text: { flex: 1, ...type.body, color: colors.text, paddingVertical: 11 },
  close: {
    width: BUTTON_SIDE,
    height: BUTTON_SIDE,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
  },
});
