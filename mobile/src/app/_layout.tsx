import { StyleSheet } from "react-native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { useQuietAppUpdates } from "@/hive/appUpdates";
import { useShareIntoHive } from "@/hive/shareIntoHive";
import { usePhoneAlerts } from "@/hive/usePhoneAlerts";
import { MenuProvider } from "@/ui/Menu";
import { SLIDES_AWAY } from "@/ui/slideContext";
import { colors, fonts, type } from "@/ui/theme";

export const unstable_settings = { anchor: "index" };

const OWN_HEADER = { headerShown: false };
const OVER_HOME = {
  headerShown: false,
  presentation: "transparentModal",
  animation: "fade",
  contentStyle: { backgroundColor: "transparent" },
} as const;
const OVER_LIST = {
  headerShown: false,
  presentation: "transparentModal",
  animationTypeForReplace: "pop",
  contentStyle: { backgroundColor: "transparent" },
} as const;
const CHAT = SLIDES_AWAY ? OVER_LIST : OWN_HEADER;
const CHAT_LINK = SLIDES_AWAY ? OVER_HOME : {};
const PAGE_OVER_CHAT = SLIDES_AWAY ? ({ presentation: "card" } as const) : {};

export default function RootLayout() {
  useShareIntoHive();
  useQuietAppUpdates();
  usePhoneAlerts();

  return (
    <GestureHandlerRootView style={styles.root}>
      <KeyboardProvider>
        <StatusBar style="light" />
        <MenuProvider>
          <Stack
            screenOptions={{
              ...PAGE_OVER_CHAT,
              headerStyle: { backgroundColor: colors.background },
              headerTintColor: colors.foreground,
              headerTitleStyle: { fontFamily: fonts.sans, fontSize: type.title.fontSize, fontWeight: "600" },
              headerShadowVisible: false,
              headerBackButtonDisplayMode: "minimal",
              contentStyle: { backgroundColor: colors.background },
            }}
          >
            <Stack.Screen name="index" options={OWN_HEADER} />
            <Stack.Screen name="notifications" options={OWN_HEADER} />
            <Stack.Screen name="[hiveId]/search" options={OWN_HEADER} />
            <Stack.Screen name="[hiveId]/workspaces/index" options={OWN_HEADER} />
            <Stack.Screen name="[hiveId]/workspaces/[workspaceId]/index" options={OWN_HEADER} />
            <Stack.Screen name="[hiveId]/workspaces/[workspaceId]/folders" options={OWN_HEADER} />
            <Stack.Screen name="[hiveId]/[chatId]" options={CHAT} />
            <Stack.Screen name="[hiveId]/agents/[chatId]/index" options={OWN_HEADER} />
            <Stack.Screen name="[hiveId]/agents/[chatId]/[agentId]" options={OWN_HEADER} />
            <Stack.Screen name="viewer/code" options={OWN_HEADER} />
            <Stack.Screen name="viewer/photo" options={OWN_HEADER} />
            <Stack.Screen name="viewer/video" options={OWN_HEADER} />
            <Stack.Screen name="viewer/page" options={OWN_HEADER} />
            <Stack.Screen name="viewer/message" options={OWN_HEADER} />
            <Stack.Screen name="open" options={CHAT_LINK} />
            <Stack.Screen name="[hiveId]/new" options={OVER_HOME} />
            <Stack.Screen name="hive-form" options={{ presentation: "modal" }} />
          </Stack>
        </MenuProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
});
