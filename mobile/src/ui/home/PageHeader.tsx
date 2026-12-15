import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { RoundButton } from "@/ui/RoundButton";
import { space } from "@/ui/theme";
import { ButtonGroup, type GroupButton } from "./ButtonGroup";

export function PageHeader({ buttons }: { buttons: readonly GroupButton[] }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { marginTop: insets.top }]}>
      <RoundButton icon="back" label="Back" onPress={router.back} />
      <ButtonGroup buttons={buttons} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingTop: space.sm,
    paddingBottom: space.gutter,
    paddingHorizontal: space.md,
  },
});
