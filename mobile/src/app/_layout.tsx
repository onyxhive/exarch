import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useShareIntoHive } from "@/hive/shareIntoHive";
import { colors, type } from "@/ui/theme";

export default function RootLayout() {
  useShareIntoHive();

  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.foreground,
          headerTitleStyle: { fontSize: type.title.fontSize, fontWeight: "600" },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: "minimal",
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="hive-form" options={{ presentation: "modal" }} />
      </Stack>
    </>
  );
}
