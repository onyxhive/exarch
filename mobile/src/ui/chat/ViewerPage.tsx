import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ScreenHeader } from "../ScreenHeader";
import { colors, type } from "../theme";

interface ViewerPageProps {
  title: string;
  background?: string;
  trailing?: ReactNode;
  children: ReactNode;
}

export function ViewerPage({ title, background = colors.background, trailing, children }: ViewerPageProps) {
  return (
    <View style={[styles.page, { backgroundColor: background }]}>
      <ScreenHeader title={title} trailing={trailing} />
      {children}
    </View>
  );
}

export function NothingToShow() {
  return (
    <ViewerPage title="Nothing here">
      <View style={styles.empty}>
        <Text style={styles.emptyText}>Open it again from the chat.</Text>
      </View>
    </ViewerPage>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center" },
  emptyText: { ...type.rowTitle, color: colors.soft },
});
