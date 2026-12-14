import { useState } from "react";
import { ActivityIndicator, Alert, KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ChatDraft, ChatOptions } from "@desktop/api";
import { effortOptionsFor, modelChoices, pickOption } from "@desktop/agentChoices";
import { DEFAULT_EFFORT, DEFAULT_MODEL } from "@desktop/agentOptions";
import { MAIN_AGENT, pickAgent } from "@desktop/agentTypes";
import type { SessionPreset } from "@desktop/presets";
import { DEFAULT_PERMISSION_MODE } from "@desktop/permissionModes";
import { withInsertion } from "@desktop/composerInsertions";
import { commandsByRecentUse } from "@desktop/planUsage";
import { titleFrom } from "@desktop/tasks";
import type { Chat } from "@desktop/types";
import type { Transcript } from "@desktop/voice";
import { useChats } from "@/hive/chats";
import { cacheKeyOf, errorMessage, useHiveStatus, type HiveConnection } from "@/hive/connections";
import { readCached, writeCached } from "@/hive/deviceCache";
import { isStoredRecord, newSessionPicksKey, rememberedPicks } from "@/hive/newSessionPicks";
import { useHiveCapabilities, useHiveUltracode } from "@/hive/optionsHooks";
import { usePhotoAttachments } from "@/hive/photoAttachments";
import { launchOfPreset, presetDraftOf, type SessionLaunch } from "@/hive/presetPicks";
import { usePresets } from "@/hive/presetsHooks";
import { useWorkspaces } from "@/hive/sessionBoard";
import { useVoiceMessage, type VoiceUpload } from "@/hive/voiceMessage";
import { AgentOptionControls } from "@/ui/AgentOptionControls";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { Dropdown } from "@/ui/Dropdown";
import { HiveGate } from "@/ui/HiveGate";
import { AttachPhotoButton, PendingPhotos } from "@/ui/PhotoAttachments";
import { PresetBar } from "@/ui/PresetBar";
import { TextField } from "@/ui/TextField";
import { MicButton, RecordingBar } from "@/ui/VoiceControls";
import { WorkspaceMark } from "@/ui/WorkspaceMark";
import { colors, radii, space, type } from "@/ui/theme";

const NO_PROJECT = "";
const PROMPT_MIN_HEIGHT = 140;
const DICTATE_LABEL = "Hold to dictate the prompt";
const DICTATE_HINT = "Hold the mic to dictate";
const PHOTO_ONLY_TITLE = "Photo";
const DEFAULT_OPTIONS: Omit<ChatOptions, "command"> = {
  model: DEFAULT_MODEL,
  effort: DEFAULT_EFFORT,
  permissionMode: DEFAULT_PERMISSION_MODE,
  fastMode: false,
  ultracode: false,
  agent: MAIN_AGENT,
};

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
  const [picksKey] = useState(() => newSessionPicksKey(cacheKeyOf(client)));
  const [remembered] = useState(() => rememberedPicks(readCached(picksKey, isStoredRecord)));
  const [workspaceId, setWorkspaceId] = useState<string | null>(remembered.workspaceId);
  const [projectId, setProjectId] = useState<string | null>(remembered.projectId);
  const [picks, setPicks] = useState<Partial<ChatOptions>>(remembered.options);
  const { prompt: sharedPrompt } = useLocalSearchParams<{ prompt?: string }>();
  const [text, setText] = useState(sharedPrompt ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const isOnline = status === "online";
  const voice = useVoiceMessage({ client, isOnline, onError: setError, deliver: insertSpokenPrompt });
  const attachments = usePhotoAttachments(setError);
  const presets = usePresets(client);

  const workspace = workspaces.find((candidate) => candidate.id === workspaceId) ?? workspaces[0];
  const projects = workspace?.projects ?? [];
  const project = projects.find((candidate) => candidate.id === projectId) ?? projects[0];
  const preferred: ChatOptions = { ...DEFAULT_OPTIONS, command: commands[0], ...picks };
  const capabilityState = useHiveCapabilities(client, preferred.command, project?.id);
  const { capabilities, problem } = capabilityState;
  const models = capabilities?.models ?? [];
  const agents = capabilities?.agents ?? [];
  const modelValues = modelChoices(models).map((choice) => choice.value);
  const model = pickOption(modelValues, preferred.model, DEFAULT_MODEL);
  const isUltracodeAvailable = useHiveUltracode(client, preferred.command, project?.id, model);
  const efforts = effortOptionsFor(models.find((candidate) => candidate.value === model));
  const options: ChatOptions = {
    ...preferred,
    model,
    effort: pickOption(efforts, preferred.effort, DEFAULT_EFFORT),
    agent: pickAgent(agents, preferred.agent),
    ultracode: preferred.ultracode && isUltracodeAvailable,
  };
  const lists = { commands, models, agents, isUltracodeAvailable };
  const hasMessage = text.trim() !== "" || attachments.photos.length > 0;
  const canStart = Boolean(project) && hasMessage && isOnline && !isStarting && !problem && !attachments.isPreparing;

  async function insertSpokenPrompt(upload: VoiceUpload) {
    const spoken = (await client.call<Transcript>("transcribe_audio", { ...upload })).text.trim();
    if (spoken) setText((current) => withInsertion(current, spoken));
  }

  function pick(change: Partial<ChatOptions>) {
    setPicks((current) => ({ ...current, ...change }));
  }

  function pickWorkspace(id: string) {
    setWorkspaceId(id);
    setProjectId(null);
  }

  function rememberPicks(started: SessionLaunch) {
    const startedWith = { workspaceId: started.workspaceId, projectId: started.projectId, options: started.options };
    writeCached(picksKey, JSON.stringify(startedWith));
  }

  function start() {
    if (!project) return;
    void launch({ workspaceId: workspace?.id ?? null, projectId: project.id, options, prompt: text.trim() });
  }

  function startPreset(preset: SessionPreset) {
    void launch(launchOfPreset(preset));
  }

  function applyPreset(preset: SessionPreset) {
    setWorkspaceId(preset.workspaceId);
    setProjectId(preset.projectId);
    setPicks(preset.options);
    if (!preset.prompt) return;
    setText(preset.prompt);
    Alert.alert(`Start ${preset.name} now?`, preset.prompt, [
      { text: "Just fill in", style: "cancel" },
      { text: "Start", onPress: () => startPreset(preset) },
    ]);
  }

  async function savePreset(name: string) {
    if (!project) return;
    const draft = presetDraftOf({ name, projectId: project.id, options, prompt: text });
    await client.call("create_preset", { draft });
  }

  async function renamePreset(preset: SessionPreset, name: string) {
    await client.call("rename_preset", { presetId: preset.id, name });
  }

  async function deletePreset(preset: SessionPreset) {
    await client.call("delete_preset", { presetId: preset.id });
  }

  async function launch(started: SessionLaunch) {
    const title = titleFrom(started.prompt) || PHOTO_ONLY_TITLE;
    const draft: ChatDraft = { ...started.options, projectId: started.projectId, provider: "Claude Code", title };
    setIsStarting(true);
    try {
      const chat = await client.call<Chat>("create_chat", { draft });
      rememberPicks(started);
      await client.call("send_message", { chatId: chat.id, text: started.prompt, attachments: attachments.photos });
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
        {isOnline && (
          <PresetBar
            presets={presets}
            canSave={Boolean(project) && !isStarting}
            savesPrompt={text.trim() !== ""}
            onApply={applyPreset}
            onSave={savePreset}
            onRename={renamePreset}
            onDelete={deletePreset}
          />
        )}
        <TextField
          value={text}
          onChangeText={setText}
          placeholder={project ? `What should we build in ${project.name}?` : "Add a project on the hive first"}
          multiline
          autoFocus
          minHeight={PROMPT_MIN_HEIGHT}
          accessibilityLabel="Prompt"
        />
        <PendingPhotos attachments={attachments} />
        <View style={styles.voiceRow}>
          <AttachPhotoButton attachments={attachments} isEnabled={isOnline} />
          {voice.isSupported && voice.hold.phase !== "idle" ? (
            <RecordingBar voice={voice} />
          ) : (
            <Text style={styles.voiceHint}>{voice.isSupported ? DICTATE_HINT : ""}</Text>
          )}
          {voice.isSupported && <MicButton voice={voice} isEnabled={isOnline} label={DICTATE_LABEL} />}
        </View>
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
          <AgentOptionControls look="row" options={options} lists={lists} onChange={pick} />
        </View>
        {capabilityState.isLoading && (
          <View style={styles.notice}>
            <ActivityIndicator size="small" color={colors.secondaryLabel} />
            <Text style={styles.hint}>{`Loading models and agents from ${hive.name}`}</Text>
          </View>
        )}
        {problem && <Text style={styles.problem}>{problem}</Text>}
        {!project && workspace && isOnline ? (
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
  voiceRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  voiceHint: { flex: 1, ...type.label, color: colors.secondaryLabel },
  notice: { flexDirection: "row", alignItems: "center", gap: space.sm },
  problem: { ...type.label, color: colors.error },
  missingProject: { gap: space.sm },
});
