import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Stack, router } from "expo-router";
import type { ChatDraft } from "@desktop/api";
import { DEFAULT_EFFORT, DEFAULT_MODEL } from "@desktop/agentOptions";
import { DEFAULT_PERMISSION_MODE, type PermissionMode } from "@desktop/permissionModes";
import { commandsByRecentUse } from "@desktop/planUsage";
import { titleFrom } from "@desktop/tasks";
import type { Chat, Workspace } from "@desktop/types";
import { useChats } from "@/hive/chats";
import { errorMessage, useHiveQuery, useHiveStatus, type HiveConnection } from "@/hive/connections";
import { Banner } from "@/ui/Banner";
import { Dropdown } from "@/ui/Dropdown";
import { HiveGate } from "@/ui/HiveGate";
import { EFFORT_OPTIONS, PERMISSION_MODE_OPTIONS } from "@/ui/options";
import { colors } from "@/ui/theme";

const NO_PROJECT = "";

function NewChat({ hive, client }: HiveConnection) {
  const status = useHiveStatus(client);
  const { chats } = useChats(client);
  const workspaces = useHiveQuery<Workspace[]>(client, "list_workspaces").data ?? [];
  const commands = commandsByRecentUse(chats);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [command, setCommand] = useState<string | null>(null);
  const [effort, setEffort] = useState(DEFAULT_EFFORT);
  const [permissionMode, setPermissionMode] = useState<PermissionMode>(DEFAULT_PERMISSION_MODE);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);

  const workspace = workspaces.find((candidate) => candidate.id === workspaceId) ?? workspaces[0];
  const projects = workspace?.projects ?? [];
  const project = projects.find((candidate) => candidate.id === projectId) ?? projects[0];
  const chosenCommand = command ?? commands[0];
  const canStart = Boolean(project) && text.trim() !== "" && status === "online" && !isStarting;

  function pickWorkspace(id: string) {
    setWorkspaceId(id);
    setProjectId(null);
  }

  async function start() {
    if (!project) return;
    const prompt = text.trim();
    const draft: ChatDraft = {
      projectId: project.id,
      provider: "Claude Code",
      command: chosenCommand,
      model: DEFAULT_MODEL,
      effort,
      permissionMode,
      fastMode: false,
      ultracode: false,
      title: titleFrom(prompt),
    };
    setIsStarting(true);
    try {
      const chat = await client.call<Chat>("create_chat", { draft });
      await client.call("send_message", { chatId: chat.id, text: prompt, attachments: [] });
      router.replace({ pathname: "/[hiveId]/[chatId]", params: { hiveId: hive.id, chatId: chat.id } });
    } catch (failure) {
      setError(errorMessage(failure));
      setIsStarting(false);
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: "New session" }} />
      <Banner status={status} error={error} onDismiss={() => setError(null)} />
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <View style={styles.pickers}>
          {workspace && (
            <Dropdown
              label="Workspace"
              value={workspace.id}
              options={workspaces.map((candidate) => ({ value: candidate.id, label: candidate.name }))}
              onChange={pickWorkspace}
            />
          )}
          <Dropdown
            label="Project"
            value={project?.id ?? NO_PROJECT}
            options={projects.map(({ id, name, path }) => ({ value: id, label: name, description: path }))}
            onChange={setProjectId}
          />
          <Dropdown
            label="Agent"
            value={chosenCommand}
            options={commands.map((candidate) => ({ value: candidate, label: candidate }))}
            onChange={setCommand}
          />
          <Dropdown label="Effort" value={effort} options={EFFORT_OPTIONS} onChange={setEffort} />
          <Dropdown
            label="Permissions"
            value={permissionMode}
            options={PERMISSION_MODE_OPTIONS}
            onChange={setPermissionMode}
          />
        </View>
        <TextInput
          style={styles.prompt}
          value={text}
          onChangeText={setText}
          placeholder={project ? `What should we build in ${project.name}?` : "Add a project on the hive first"}
          placeholderTextColor={colors.placeholder}
          multiline
          autoFocus
          accessibilityLabel="Prompt"
        />
        <Pressable
          style={[styles.start, !canStart && styles.disabled]}
          disabled={!canStart}
          onPress={start}
          accessibilityRole="button"
        >
          <Text style={styles.startLabel}>{isStarting ? "Starting…" : "Start"}</Text>
        </Pressable>
      </ScrollView>
    </>
  );
}

export default function NewChatScreen() {
  return <HiveGate render={(connection) => <NewChat {...connection} />} />;
}

const styles = StyleSheet.create({
  form: { gap: 12, padding: 16 },
  pickers: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  prompt: {
    minHeight: 140,
    padding: 12,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.input,
    backgroundColor: colors.card,
    color: colors.foreground,
    fontSize: 16,
    textAlignVertical: "top",
  },
  start: { alignItems: "center", padding: 12, borderRadius: 8, backgroundColor: colors.primary },
  startLabel: { color: colors.primaryForeground, fontSize: 16, fontWeight: "600" },
  disabled: { opacity: 0.4 },
});
