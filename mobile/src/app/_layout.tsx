import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { colors } from "@/ui/theme";

export default function RootLayout() {
  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.foreground,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="hive-form" options={{ presentation: "modal" }} />
      </Stack>
    </>
  );
}
