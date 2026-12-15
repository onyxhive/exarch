import { StyleSheet, View } from "react-native";
import { colors } from "@/ui/theme";

const TOP_HEIGHT = 12;
const BOTTOM_HEIGHT = 26;

export function ListFade({ clearance }: { clearance: number }) {
  return (
    <>
      <View style={[styles.top, styles.fadeDown]} pointerEvents="none" />
      <View style={[styles.bottom, styles.fadeUp, { bottom: clearance - styles.bottom.height / 4 }]} pointerEvents="none" />
      <View style={[styles.ground, { height: clearance - styles.bottom.height / 4 }]} pointerEvents="none" />
    </>
  );
}

const styles = StyleSheet.create({
  top: { position: "absolute", top: 0, left: 0, right: 0, height: TOP_HEIGHT },
  bottom: { position: "absolute", left: 0, right: 0, height: BOTTOM_HEIGHT },
  ground: { position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: colors.background },
  fadeDown: { backgroundImage: `linear-gradient(to bottom, ${colors.background}, ${colors.backgroundClear})` },
  fadeUp: { backgroundImage: `linear-gradient(to top, ${colors.background}, ${colors.backgroundClear})` },
});
