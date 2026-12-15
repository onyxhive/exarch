import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { RoundButton } from "./RoundButton";
import { colors, space, type } from "./theme";

const MIN_HEIGHT = 62;

interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  trailing?: ReactNode;
  onBack?: () => void;
  onMore?: () => void;
}

export function ScreenHeader({ title, subtitle, trailing, onBack, onMore }: ScreenHeaderProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.header, { marginTop: insets.top }]}>
      <RoundButton icon="back" label="Back" onPress={onBack ?? router.back} />
      <View style={styles.titles}>
        <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
      {onMore && <RoundButton icon="more" label="More actions" onPress={onMore} />}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: MIN_HEIGHT,
    paddingTop: space.sm,
    paddingBottom: space.gutter,
    paddingHorizontal: space.md,
  },
  titles: { flex: 1 },
  title: { ...type.title, color: colors.bright, fontWeight: "600" },
  subtitle: { ...type.label, color: colors.soft },
});
