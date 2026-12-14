import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, StyleSheet, Text, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { useHiveStatus, type HiveConnection } from "@/hive/connections";
import { TERMINAL_PAGE_HTML } from "@/hive/terminalPage.generated";
import { useTerminalSession, type TerminalPhase } from "@/hive/terminalHooks";
import {
  arrowSequence,
  chatTerminal,
  clampedFontSize,
  DEFAULT_FONT_SIZE,
  pageCall,
  parsePageMessage,
  projectTerminal,
  withControl,
  type ExtraKey,
} from "@/hive/terminalSession";
import { Banner } from "@/ui/Banner";
import { Button, IconButton } from "@/ui/Button";
import { HiveGate } from "@/ui/HiveGate";
import { TerminalKeys } from "@/ui/TerminalKeys";
import { useKeyboardVisible } from "@/ui/useKeyboardVisible";
import { colors, radii, space, type } from "@/ui/theme";

const FONT_STEP = 1;
const COPIED_FOR_MS = 1200;
const TITLE = "Terminal";

function EndedNotice({ phase, onRestart }: { phase: TerminalPhase; onRestart: () => void }) {
  if (phase.kind !== "ended") return null;
  return (
    <View style={styles.notice}>
      <Text style={styles.noticeText}>{phase.reason}</Text>
      <Button label="Start a new shell" tone="primary" onPress={onRestart} />
    </View>
  );
}

function TerminalSession({ client }: HiveConnection) {
  const { chatId, projectId = "" } = useLocalSearchParams<{ chatId?: string; projectId?: string }>();
  const status = useHiveStatus(client);
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const isKeyboardVisible = useKeyboardVisible();
  const page = useRef<WebView<object>>(null);
  const runInPage = useCallback((script: string) => page.current?.injectJavaScript(script), []);
  const [target] = useState(() => (chatId ? chatTerminal(chatId) : projectTerminal(projectId)));
  const terminal = useTerminalSession(client, target, runInPage);
  const [fontSize, setFontSize] = useState(DEFAULT_FONT_SIZE);
  const [isControlArmed, setIsControlArmed] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const controlArmed = useRef(false);
  const isApplicationCursor = useRef(false);

  useEffect(() => {
    if (!isCopied) return;
    const timer = setTimeout(() => setIsCopied(false), COPIED_FOR_MS);
    return () => clearTimeout(timer);
  }, [isCopied]);

  useEffect(() => {
    if (terminal.phase.kind === "live") runInPage(pageCall("focus"));
  }, [terminal.phase.kind, runInPage]);

  function changeFontSize(step: number) {
    const next = clampedFontSize(fontSize + step);
    setFontSize(next);
    runInPage(pageCall("setFontSize", next));
  }

  function armControl(isArmed: boolean) {
    controlArmed.current = isArmed;
    setIsControlArmed(isArmed);
  }

  function typeText(data: string) {
    if (!controlArmed.current) return terminal.sendInput(data);
    armControl(false);
    terminal.sendInput(withControl(data));
  }

  function pressKey(key: ExtraKey) {
    switch (key.kind) {
      case "control":
        return armControl(!controlArmed.current);
      case "arrow":
        return terminal.sendInput(arrowSequence(key.direction, isApplicationCursor.current));
      case "text":
        return typeText(key.text);
    }
  }

  async function paste() {
    const text = await Clipboard.getStringAsync();
    if (text !== "") runInPage(pageCall("paste", text));
  }

  async function copy(text: string) {
    await Clipboard.setStringAsync(text);
    setIsCopied(true);
  }

  function receive(event: WebViewMessageEvent) {
    const message = parsePageMessage(event.nativeEvent.data);
    if (!message) return;
    switch (message.type) {
      case "ready":
        runInPage(pageCall("setFontSize", fontSize));
        return terminal.pageReady({ cols: message.cols, rows: message.rows });
      case "resize":
        return terminal.resized({ cols: message.cols, rows: message.rows });
      case "input":
        return typeText(message.data);
      case "cursorMode":
        isApplicationCursor.current = message.isApplication;
        return;
      case "copy":
        return void copy(message.text);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <Stack.Screen
        options={{
          title: TITLE,
          headerRight: () => (
            <View style={styles.headerActions}>
              <IconButton icon="minus" label="Smaller text" onPress={() => changeFontSize(-FONT_STEP)} />
              <IconButton icon="plus" label="Larger text" onPress={() => changeFontSize(FONT_STEP)} />
            </View>
          ),
        }}
      />
      <Banner status={status} error={terminal.error} onDismiss={terminal.clearError} />
      <View style={styles.page}>
        <WebView<object>
          ref={page}
          source={{ html: TERMINAL_PAGE_HTML }}
          originWhitelist={["*"]}
          onMessage={receive}
          style={styles.webView}
          scrollEnabled={false}
          bounces={false}
          overScrollMode="never"
          keyboardDisplayRequiresUserAction={false}
          hideKeyboardAccessoryView
          automaticallyAdjustContentInsets={false}
          contentInsetAdjustmentBehavior="never"
          setSupportMultipleWindows={false}
          allowsLinkPreview={false}
          textZoom={100}
          accessibilityLabel="Terminal"
        />
        <EndedNotice phase={terminal.phase} onRestart={terminal.restart} />
      </View>
      <TerminalKeys
        isControlArmed={isControlArmed}
        isCopied={isCopied}
        bottomInset={isKeyboardVisible ? 0 : insets.bottom}
        onKey={pressKey}
        onCopy={() => runInPage(pageCall("copy"))}
        onPaste={() => void paste()}
      />
    </KeyboardAvoidingView>
  );
}

export default function TerminalScreen() {
  return <HiveGate render={(connection) => <TerminalSession {...connection} />} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  headerActions: { flexDirection: "row" },
  page: { flex: 1 },
  webView: { flex: 1, backgroundColor: colors.background },
  notice: {
    position: "absolute",
    left: space.lg,
    right: space.lg,
    bottom: space.lg,
    gap: space.md,
    padding: space.lg,
    borderRadius: radii.card,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  noticeText: { ...type.body, color: colors.foreground },
});
