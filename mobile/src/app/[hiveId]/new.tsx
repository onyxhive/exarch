import { useState } from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, router } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ChatDraft } from "@desktop/api";
import { DEFAULT_EFFORT, DEFAULT_MODEL } from "@desktop/agentOptions";
import { DEFAULT_PERMISSION_MODE, type PermissionMode } from "@desktop/permissionModes";
import { commandsByRecentUse } from "@desktop/planUsage";
import { titleFrom } from "@desktop/tasks";
import type { Chat } from "@desktop/types";
import { useChats } from "@/hive/chats";
import { errorMessage, useHiveStatus, type HiveConnection } from "@/hive/connections";
import { useWorkspaces } from "@/hive/sessionBoard";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { Dropdown } from "@/ui/Dropdown";
import { HiveGate } from "@/ui/HiveGate";
import { EFFORT_OPTIONS, PERMISSION_MODE_OPTIONS } from "@/ui/options";
import { TextField } from "@/ui/TextField";
import { WorkspaceMark } from "@/ui/WorkspaceMark";
import { colors, radii, space, type } from "@/ui/theme";

const NO_PROJECT = "";
const PROMPT_MIN_HEIGHT = 140;

function openWorkspace(hiveId: string, workspaceId: string) {
  router.push({ pathname: "/[hiveId]/workspaces/[workspaceId]", params: { hiveId, workspaceId } });
}

function NewChat({ hive, client, connectionId }: HiveConnection) {
  const status = useHiveStatus(client);
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const { chats } = useChats(client);
  const workspaces = useWorkspaces(connectionId, client).workspaces ?? [];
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
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <Stack.Screen options={{ title: "New session" }} />
      <Banner status={status} error={error} onDismiss={() => setError(null)} />
      <ScrollView
        contentContainerStyle={[styles.form, { paddingBottom: insets.bottom + space.xl }]}
        keyboardShouldPersistTaps="handled"
      >
        <TextField
          value={text}
          onChangeText={setText}
          placeholder={project ? `What should we build in ${project.name}?` : "Add a project on the hive first"}
          multiline
          autoFocus
          minHeight={PROMPT_MIN_HEIGHT}
          accessibilityLabel="Prompt"
        />
        <View style={styles.group}>
          {workspaces.length > 1 && workspace && (
            <Dropdown
              label="Workspace"
              value={workspace.id}
              options={workspaces.map((candidate) => ({
                value: candidate.id,
                label: candidate.name,
                leading: <WorkspaceMark workspace={candidate} />,
              }))}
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
            isLast
            onChange={setPermissionMode}
          />
        </View>
        {!project && workspace && status === "online" ? (
          <View style={styles.missingProject}>
            <Text style={styles.hint}>{workspace.name} has no projects yet.</Text>
            <Button label="Add a project" onPress={() => openWorkspace(hive.id, workspace.id)} />
          </View>
        ) : null}
        <Button
          label={isStarting ? "Starting…" : "Start session"}
          tone="primary"
          isDisabled={!canStart && !isStarting}
          isBusy={isStarting}
          onPress={start}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export default function NewChatScreen() {
  return <HiveGate render={(connection) => <NewChat {...connection} />} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  form: { gap: space.lg, padding: space.lg },
  group: {
    overflow: "hidden",
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  hint: { ...type.label, color: colors.secondaryLabel },
  missingProject: { gap: space.sm },
});
