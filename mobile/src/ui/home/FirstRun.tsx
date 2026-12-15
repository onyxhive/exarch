import { useState } from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { connectFirstHive } from "@/hive/machines";
import { ExarchMark } from "@/ui/ExarchMark";
import { colors, space, type } from "@/ui/theme";
import { CardButton } from "./CardButton";
import { openHiveForm } from "./links";
import { NameField } from "./NameField";

const MARK_WIDTH = 60;

export function FirstRun() {
  const insets = useSafeAreaInsets();
  const [address, setAddress] = useState("");
  const [isConnecting, setIsConnecting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const typed = address.trim();

  async function connect() {
    if (typed === "" || isConnecting) return;
    setIsConnecting(true);
    setProblem(null);
    const result = await connectFirstHive(typed);
    setIsConnecting(false);
    if (result === "needsToken") openHiveForm({ name: typed.split(".")[0], address: typed, advanced: "open" });
    if (result === "noHive") setProblem(`${typed} did not answer. Check that Exarch runs there and Tailscale is on.`);
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding">
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + space.xl, paddingBottom: insets.bottom + space.xl },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.welcome}>
          <ExarchMark width={MARK_WIDTH} color={colors.bright} />
          <View>
            <Text style={styles.title} accessibilityRole="header">
              Connect your first machine
            </Text>
            <Text style={styles.detail}>
              Type the name of a computer that runs Exarch. The rest of your machines show up after that.
            </Text>
          </View>
        </View>
        <NameField
          value={address}
          onChangeText={setAddress}
          placeholder="my-macbook"
          accessibilityLabel="Machine name"
          autoCorrect={false}
          autoCapitalize="none"
          keyboardType="url"
          returnKeyType="go"
          onSubmitEditing={() => void connect()}
        />
        {problem && (
          <Text style={styles.problem} accessibilityRole="alert">
            {problem}
          </Text>
        )}
        <View style={styles.actions}>
          <CardButton
            label={isConnecting ? "Connecting" : "Connect"}
            isMain
            isDisabled={typed === "" || isConnecting}
            onPress={() => void connect()}
          />
          <CardButton label="Set it up by hand" onPress={() => openHiveForm()} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, justifyContent: "flex-end", gap: space.lg, paddingHorizontal: space.lg },
  welcome: { flex: 1, justifyContent: "center", gap: space.xl, paddingHorizontal: space.sm },
  title: { ...type.pageTitle, color: colors.bright },
  detail: { ...type.rowTitle, lineHeight: 24, color: colors.soft, marginTop: space.sm },
  problem: { ...type.body, color: colors.bad, paddingHorizontal: space.sm },
  actions: { gap: space.sm },
});
