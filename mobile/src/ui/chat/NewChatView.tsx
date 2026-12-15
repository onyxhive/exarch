import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Keyboard, Pressable, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import Animated, { Keyframe, useAnimatedStyle } from "react-native-reanimated";
import { withInsertion } from "@desktop/composerInsertions";
import type { SessionPreset } from "@desktop/presets";
import type { HiveConnection } from "@/hive/connections";
import { MIN_MACHINES } from "@/hive/fanOut";
import { usePhotoAttachments } from "@/hive/photoAttachments";
import { presetDraftOf } from "@/hive/presetPicks";
import { usePresets } from "@/hive/presetsHooks";
import { useSavedHives } from "@/hive/savedHives";
import { NEW_SCHEDULE_ID } from "@/hive/schedules";
import { newChatDraftId, useChatDraft } from "@/hive/useChatDraft";
import type { MenuAction } from "../ActionSheet";
import { lightHaptic } from "../haptics";
import { Icon } from "../Icon";
import { timings } from "../motion";
import { PressableScale } from "../PressableScale";
import { colors, motion, radii, shadows, type } from "../theme";
import { setupLabel } from "./agentSetup";
import { chatSizes } from "./chatTheme";
import { Composer } from "./Composer";
import { useFoot, useKeyboardLift } from "./dockMotion";
import { Notice } from "./Notice";
import { PresetSheet } from "./PresetSheet";
import { ProjectSheet } from "./ProjectSheet";
import { SetupSheet } from "./SetupSheet";
import { useBlurWithKeyboard } from "./useBlurWithKeyboard";
import { useNewChat } from "./useNewChat";
import { useSpokenText } from "./useSpokenText";

interface NewChatParams extends Record<string, string | undefined> {
  workspaceId?: string;
  projectId?: string;
  prompt?: string;
  start?: string;
}

type OpenSheet = "project" | "setup" | "presets" | null;

const FOLDER_SIZE = 19;
const CHEVRON_SIZE = 17;
const RISE = 36;
const CHIP_HIT_SLOP = { top: 4, bottom: 4 };
const ANY_WORKSPACE = "any";
const OFFLINE_NOTE = "The machine is offline. What you write is kept.";

const rising = new Keyframe({
  from: { opacity: 0, transform: [{ translateY: RISE }] },
  to: { opacity: 1, transform: [{ translateY: 0 }], easing: timings.settle.easing },
}).duration(motion.durations.settle);

function ProjectChip({ label, isDisabled, onPress }: { label: string; isDisabled: boolean; onPress: () => void }) {
  return (
    <PressableScale
      style={styles.project}
      color={colors.raised}
      pressedColor={colors.raisedPressed}
      hitSlop={CHIP_HIT_SLOP}
      disabled={isDisabled}
      onPress={onPress}
      accessibilityLabel={`Project, ${label}`}
      accessibilityState={{ disabled: isDisabled }}
    >
      <Icon name="folder" size={FOLDER_SIZE} color={colors.bright} />
      <Text style={styles.projectName} numberOfLines={1}>
        {label}
      </Text>
      <Icon name="chevronDown" size={CHEVRON_SIZE} color={colors.soft} />
    </PressableScale>
  );
}

export function NewChatView({ connection }: { connection: HiveConnection }) {
  const { hive, client } = connection;
  const params = useLocalSearchParams<NewChatParams>();
  const [sheet, setSheet] = useState<OpenSheet>(params.start === "preset" ? "presets" : null);
  const [problem, setProblem] = useState<string | null>(null);
  const chat = useNewChat({
    connection,
    workspaceId: params.workspaceId,
    projectId: params.projectId,
    onProblem: setProblem,
  });
  const [draftId] = useState(() => newChatDraftId(params.workspaceId ?? ANY_WORKSPACE));
  const { text, setText } = useChatDraft(client, draftId);
  const attachments = usePhotoAttachments(setProblem);
  const voice = useSpokenText({ client, isOnline: chat.isOnline, text, setText, onError: setProblem });
  const presets = usePresets(client);
  const hasSeveralMachines = useSavedHives().length >= MIN_MACHINES;
  const filledIn = useRef("");
  const foot = useFoot();
  const lift = useKeyboardLift(foot);
  const lifted = useAnimatedStyle(() => ({ transform: [{ translateY: -lift.get() }] }));
  useBlurWithKeyboard();

  const { prompt, start } = params;
  const addSharedText = useEffectEvent(() => {
    if (prompt && !text.includes(prompt)) setText(withInsertion(text, prompt));
  });
  useEffect(() => addSharedText(), [prompt]);

  const { isSupported } = voice;
  const hasStartedVoice = useRef(false);
  const startVoice = useEffectEvent(() => {
    const at = Date.now();
    voice.apply({ kind: "press", at });
    voice.apply({ kind: "release", at });
  });
  useEffect(() => {
    if (start !== "voice" || !isSupported || hasStartedVoice.current) return;
    hasStartedVoice.current = true;
    startVoice();
  }, [start, isSupported]);

  const { project, workspace } = chat;
  const hasProjects = chat.workspaces?.some(({ projects }) => projects.length > 0) ?? false;
  const hasMessage = text.trim() !== "" || attachments.photos.length > 0;
  const canSend =
    project !== null && hasMessage && chat.isOnline && !chat.isStarting && !chat.loginProblem && !attachments.isPreparing;
  const notice = problem ?? chat.loginProblem ?? (chat.isOnline ? null : OFFLINE_NOTE);

  function openSheet(next: OpenSheet) {
    Keyboard.dismiss();
    setSheet(next);
  }

  const moreActions: MenuAction[] = [
    { label: "Use a preset", icon: "bookmark", onPress: () => openSheet("presets") },
    {
      label: "Run on a schedule",
      icon: "clock",
      onPress: () =>
        router.replace({
          pathname: "/[hiveId]/schedules/[scheduleId]",
          params: { hiveId: hive.id, scheduleId: NEW_SCHEDULE_ID },
        }),
    },
    ...(hasSeveralMachines
      ? [{ label: "Run on several machines", icon: "stack", onPress: () => router.replace("/runs/new") } as const]
      : []),
  ];

  function openProjects() {
    if (hasProjects) openSheet("project");
    else if (workspace) {
      router.replace({
        pathname: "/[hiveId]/workspaces/[workspaceId]",
        params: { hiveId: hive.id, workspaceId: workspace.id },
      });
    }
  }

  function fillIn(preset: SessionPreset) {
    chat.applyPreset(preset);
    if (!preset.prompt) return;
    const isUntouched = text.trim() === "" || text === filledIn.current;
    filledIn.current = preset.prompt;
    setText(isUntouched ? preset.prompt : withInsertion(text, preset.prompt));
  }

  async function savePreset(name: string) {
    if (!project) return;
    const draft = presetDraftOf({ name, projectId: project.id, options: chat.options, prompt: text });
    await client.call("create_preset", { draft });
  }

  async function send() {
    if (!canSend) return;
    lightHaptic();
    setProblem(null);
    if (await chat.start(text.trim(), attachments.photos)) setText("");
  }

  return (
    <View style={styles.screen}>
      <Pressable
        style={styles.scrim}
        onPress={() => router.back()}
        accessibilityRole="button"
        accessibilityLabel="Close new chat"
      />
      <Animated.View style={[styles.anchor, { bottom: foot }, lifted]} pointerEvents="box-none">
        <Animated.View style={styles.card} entering={rising} accessibilityViewIsModal>
          {notice && <Notice text={notice} onDismiss={problem ? () => setProblem(null) : undefined} />}
          <Composer
            layout="new"
            text={text}
            placeholder="What should it do?"
            setupLabel={setupLabel(chat.options, chat.lists)}
            attachments={attachments}
            voice={voice}
            mainAction={chat.isStarting ? "busy" : "send"}
            canSend={canSend}
            isOnline={chat.isOnline}
            moreActions={moreActions}
            autoFocus={start === undefined}
            header={
              <ProjectChip
                label={project?.name ?? (hasProjects || !workspace ? "Choose project" : "Add a project")}
                isDisabled={!workspace}
                onPress={openProjects}
              />
            }
            onText={setText}
            onSetup={() => openSheet("setup")}
            onSend={() => void send()}
          />
        </Animated.View>
      </Animated.View>
      <ProjectSheet
        workspaces={chat.workspaces ?? []}
        current={workspace}
        pickedId={project?.id ?? null}
        isOpen={sheet === "project"}
        onPick={chat.pickPlace}
        onClose={() => setSheet(null)}
      />
      <SetupSheet
        options={chat.options}
        lists={chat.lists}
        isBusy={false}
        isOpen={sheet === "setup"}
        onChange={chat.changeOptions}
        onClose={() => setSheet(null)}
      />
      <PresetSheet
        presets={presets}
        isOpen={sheet === "presets"}
        canSave={project !== null && chat.isOnline}
        onPick={fillIn}
        onSave={savePreset}
        onRename={(preset, name) => client.call("rename_preset", { presetId: preset.id, name })}
        onDelete={(preset) => client.call("delete_preset", { presetId: preset.id })}
        onClose={() => setSheet(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim },
  anchor: { position: "absolute", left: chatSizes.dockGap, right: chatSizes.dockGap },
  card: { overflow: "hidden", borderRadius: radii.dock, backgroundColor: colors.float, boxShadow: shadows.floating },
  project: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    maxWidth: "92%",
    minHeight: 40,
    marginTop: 8,
    marginLeft: 8,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
  },
  projectName: { flexShrink: 1, ...type.body, color: colors.bright, fontWeight: "500" },
});
