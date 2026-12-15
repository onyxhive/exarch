import type { ReactNode } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { colors, space, type } from "@/ui/theme";
import { CardButton } from "./CardButton";

interface HomeEmptyProps {
  title: string;
  detail?: string;
  action?: { readonly label: string; readonly onPress: () => void } | null;
  icon?: ReactNode;
}

const LIFT = 120;

export function HomeEmpty({ title, detail, action, icon }: HomeEmptyProps) {
  return (
    <ScrollView contentContainerStyle={styles.empty} bounces={false}>
      {icon}
      <View style={styles.text}>
        <Text style={styles.title}>{title}</Text>
        {detail ? <Text style={styles.detail}>{detail}</Text> : null}
      </View>
      {action && <CardButton label={action.label} isMain onPress={action.onPress} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  empty: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 18,
    paddingHorizontal: space.xl * 2,
    paddingBottom: LIFT,
  },
  text: { gap: space.xs },
  title: { ...type.sheetTitle, fontSize: 20, lineHeight: 26, color: colors.text, fontWeight: "600", textAlign: "center" },
  detail: { ...type.body, color: colors.soft, textAlign: "center" },
});
