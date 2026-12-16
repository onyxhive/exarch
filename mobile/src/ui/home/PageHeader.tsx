import { StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { RoundButton } from "@/ui/RoundButton";
import { space } from "@/ui/theme";

export function PageHeader() {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { marginTop: insets.top }]}>
      <RoundButton icon="back" label="Back" onPress={router.back} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    paddingTop: space.sm,
    paddingBottom: space.gutter,
    paddingHorizontal: space.md,
  },
});
