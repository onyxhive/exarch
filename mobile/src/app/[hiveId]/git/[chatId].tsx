import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { elapsedSince } from "@desktop/tasks";
import type { CommitResult, GitChangedFile, GitStatus, PullRequestDetail } from "@desktop/types";
import type { HiveClient } from "@/hive/client";
import { errorMessage, useHiveStatus, type HiveConnection } from "@/hive/connections";
import { useFileDiff, useGitOverview } from "@/hive/gitHooks";
import {
  canOpenPullRequest,
  canPush,
  changeLetterOf,
  commitPlanOf,
  committedAtMs,
  ghProblemMessage,
  hunksFromDiff,
  syncLabelOf,
  type Commit,
  type CommitPlan,
} from "@/hive/gitView";
import { chatTarget, isSecretRefusal, nameOf } from "@/hive/projectFiles";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { DiffHunks, DiffStat } from "@/ui/DiffView";
import { HiveGate } from "@/ui/HiveGate";
import { Icon } from "@/ui/Icon";
import { TextField } from "@/ui/TextField";
import { colors, fonts, radii, SMALL_ICON_SIZE, space, TOUCH_TARGET, type } from "@/ui/theme";
import { useNow } from "@/ui/useNow";

type GitAction = "commit" | "push" | "pullRequest";

function SectionTitle({ title }: { title: string }) {
  return <Text style={styles.sectionTitle}>{title}</Text>;
}

function BranchCard({ status }: { status: GitStatus }) {
  return (
    <View style={styles.card}>
      <View style={styles.cardRow}>
        <Icon name="branch" color={colors.mutedForeground} />
        <Text style={styles.branch} numberOfLines={1}>
          {status.branch ?? "Detached HEAD"}
        </Text>
      </View>
      <Text style={styles.muted}>{syncLabelOf(status)}</Text>
    </View>
  );
}

interface ChangedFileProps {
  client: HiveClient;
  chatId: string;
  file: GitChangedFile;
}

function FileDiff({ client, chatId, path }: { client: HiveClient; chatId: string; path: string }) {
  const diff = useFileDiff(client, chatId, path);
  if (isSecretRefusal(diff.error)) return <Text style={styles.note}>Hidden because this file may hold secrets.</Text>;
  if (diff.error) return <Text style={styles.error}>{diff.error}</Text>;
  if (!diff.data) return <ActivityIndicator color={colors.mutedForeground} accessibilityLabel="Loading diff" />;
  const hunks = hunksFromDiff(diff.data.text);
  if (hunks.length === 0) return <Text style={styles.note}>No text changes to show.</Text>;
  return <DiffHunks hunks={hunks} isClipped={diff.data.isTruncated} />;
}

function ChangedFileRow({ client, chatId, file }: ChangedFileProps) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <View>
      <Pressable
        style={({ pressed }) => [styles.fileRow, pressed && styles.pressed]}
        onPress={() => setIsOpen(!isOpen)}
        accessibilityRole="button"
        accessibilityLabel={`Diff of ${file.path}`}
        accessibilityState={{ expanded: isOpen }}
      >
        <Text style={styles.changeLetter}>{changeLetterOf(file.change)}</Text>
        <Text style={styles.fileName} numberOfLines={1}>
          {nameOf(file.path)}
          <Text style={styles.muted}>{file.path === nameOf(file.path) ? "" : `  ${file.path}`}</Text>
        </Text>
        <DiffStat added={file.added} removed={file.removed} />
        <Icon name={isOpen ? "chevronDown" : "chevronRight"} size={SMALL_ICON_SIZE} color={colors.secondaryLabel} />
      </Pressable>
      {isOpen && <FileDiff client={client} chatId={chatId} path={file.path} />}
    </View>
  );
}

function CommitRow({ commit, now }: { commit: Commit; now: number }) {
  return (
    <View style={styles.commitRow}>
      <Text style={styles.oid}>{commit.shortOid}</Text>
      <View style={styles.commitText}>
        <Text style={styles.body} numberOfLines={2}>
          {commit.summary}
        </Text>
        <Text style={styles.muted}>{`${commit.author} · ${elapsedSince(committedAtMs(commit), now)}`}</Text>
      </View>
    </View>
  );
}

function SecretToggle({ path, isIncluded, onToggle }: { path: string; isIncluded: boolean; onToggle: () => void }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.secretRow, pressed && styles.pressed]}
      onPress={onToggle}
      role="checkbox"
      aria-checked={isIncluded}
      accessibilityLabel={`Include ${path} in the commit`}
    >
      <Icon name="lock" size={SMALL_ICON_SIZE} color={colors.warning} />
      <Text style={styles.fileName} numberOfLines={1}>
        {path}
      </Text>
      <Text style={isIncluded ? styles.included : styles.muted}>{isIncluded ? "Included" : "Left out"}</Text>
    </Pressable>
  );
}

interface SecretFilesProps {
  files: string[];
  included: string[];
  onToggle: (path: string) => void;
}

function SecretFiles({ files, included, onToggle }: SecretFilesProps) {
  return (
    <View style={styles.secrets}>
      <Text style={styles.muted}>These may hold secrets and stay out of the commit unless you include them.</Text>
      {files.map((path) => (
        <SecretToggle key={path} path={path} isIncluded={included.includes(path)} onToggle={() => onToggle(path)} />
      ))}
    </View>
  );
}

interface ActionsProps {
  status: GitStatus;
  busy: GitAction | null;
  pullRequest: PullRequestDetail | null;
  onCommit: (message: string, plan: CommitPlan) => Promise<boolean>;
  onPush: () => void;
  onOpenPullRequest: (title: string) => void;
}

function GitActions({ status, busy, pullRequest, onCommit, onPush, onOpenPullRequest }: ActionsProps) {
  const [message, setMessage] = useState("");
  const [title, setTitle] = useState("");
  const [includedSecrets, setIncludedSecrets] = useState<string[]>([]);
  const hasChanges = status.files.length > 0;
  const isBusy = busy !== null;
  const secretPaths = status.files.filter((file) => file.isSecret).map((file) => file.path);
  const plan = commitPlanOf(status.files, includedSecrets);
  const hasNothingToCommit = plan.files !== null && plan.files.length === 0;

  function toggleSecret(path: string) {
    setIncludedSecrets((current) =>
      current.includes(path) ? current.filter((candidate) => candidate !== path) : [...current, path],
    );
  }

  async function commit() {
    if (!(await onCommit(message.trim(), plan))) return;
    setMessage("");
    setIncludedSecrets([]);
  }

  return (
    <View style={styles.actions}>
      {hasChanges && (
        <>
          <TextField value={message} onChangeText={setMessage} placeholder="Commit message" multiline label="Commit" />
          {secretPaths.length > 0 && (
            <SecretFiles files={secretPaths} included={includedSecrets} onToggle={toggleSecret} />
          )}
          <Button
            label={secretPaths.length > 0 ? "Commit the other changes" : "Commit all changes"}
            tone="primary"
            isDisabled={message.trim() === "" || hasNothingToCommit || isBusy}
            isBusy={busy === "commit"}
            onPress={() => void commit()}
          />
        </>
      )}
      {canPush(status) && <Button label="Push" isDisabled={isBusy} isBusy={busy === "push"} onPress={onPush} />}
      {canOpenPullRequest(status) && !pullRequest && (
        <>
          <TextField value={title} onChangeText={setTitle} placeholder="Pull request title" label="Pull request" />
          <Button
            label="Open pull request"
            isDisabled={title.trim() === "" || isBusy}
            isBusy={busy === "pullRequest"}
            onPress={() => onOpenPullRequest(title.trim())}
          />
        </>
      )}
      {pullRequest && (
        <Button
          label={`Open PR #${pullRequest.number} on GitHub`}
          onPress={() => void Linking.openURL(pullRequest.url)}
        />
      )}
    </View>
  );
}

function GitPage({ client }: HiveConnection) {
  const { chatId } = useLocalSearchParams<{ chatId: string }>();
  const hiveStatus = useHiveStatus(client);
  const insets = useSafeAreaInsets();
  const { status, commits, refresh } = useGitOverview(client, chatId);
  const [busy, setBusy] = useState<GitAction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pullRequest, setPullRequest] = useState<PullRequestDetail | null>(null);
  const target = chatTarget(chatId);

  async function perform(action: GitAction, work: () => Promise<void>): Promise<boolean> {
    setBusy(action);
    setActionError(null);
    try {
      await work();
      await refresh();
      return true;
    } catch (failure) {
      const message = errorMessage(failure);
      setActionError(ghProblemMessage(message) ?? message);
      return false;
    } finally {
      setBusy(null);
    }
  }

  const commitAll = (message: string, plan: CommitPlan) =>
    perform("commit", async () => {
      await client.call<CommitResult>("git_commit", { target, message, ...plan });
    });
  const push = () =>
    void perform("push", async () => {
      await client.call<GitStatus>("git_push", { target });
    });
  const openPullRequest = (title: string) =>
    void perform("pullRequest", async () => {
      setPullRequest(await client.call<PullRequestDetail>("pr_create", { target, draft: { title } }));
    });

  const now = useNow();
  const error = actionError ?? status.error ?? commits.error;

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: "Git" }} />
      <Banner status={hiveStatus} error={error} onDismiss={() => setActionError(null)} />
      {!status.data && !status.error && (
        <ActivityIndicator style={styles.loading} color={colors.mutedForeground} accessibilityLabel="Loading git" />
      )}
      {status.data && (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xl }]}
          keyboardShouldPersistTaps="handled"
        >
          <BranchCard status={status.data} />
          <GitActions
            status={status.data}
            busy={busy}
            pullRequest={pullRequest}
            onCommit={commitAll}
            onPush={push}
            onOpenPullRequest={openPullRequest}
          />
          <SectionTitle title={status.data.files.length > 0 ? "Changed files" : "No uncommitted changes"} />
          {status.data.files.map((file) => (
            <ChangedFileRow key={file.path} client={client} chatId={chatId} file={file} />
          ))}
          {commits.data && commits.data.length > 0 && <SectionTitle title="Recent commits" />}
          {commits.data?.map((commit) => (
            <CommitRow key={commit.oid} commit={commit} now={now} />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

export default function GitScreen() {
  return <HiveGate render={(connection) => <GitPage {...connection} />} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  loading: { marginTop: space.xl },
  content: { gap: space.sm, padding: space.lg },
  card: {
    gap: space.xs,
    padding: space.md,
    borderRadius: radii.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  cardRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  branch: { flex: 1, ...type.title, fontFamily: fonts.mono, color: colors.foreground },
  actions: { gap: space.sm, paddingVertical: space.sm },
  sectionTitle: { ...type.label, color: colors.secondaryLabel, fontWeight: "600", paddingTop: space.md },
  fileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: TOUCH_TARGET,
    borderRadius: radii.control,
  },
  pressed: { backgroundColor: colors.pressed },
  changeLetter: {
    width: space.lg,
    ...type.caption,
    fontFamily: fonts.mono,
    color: colors.working,
    textAlign: "center",
  },
  fileName: { flex: 1, ...type.label, color: colors.foreground },
  secrets: { gap: space.xs },
  secretRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: TOUCH_TARGET,
    borderRadius: radii.control,
  },
  included: { ...type.caption, color: colors.warning, fontWeight: "600" },
  commitRow: { flexDirection: "row", gap: space.md, paddingVertical: space.sm },
  oid: { ...type.caption, fontFamily: fonts.mono, color: colors.secondaryLabel, paddingTop: 2 },
  commitText: { flex: 1, gap: 2 },
  body: { ...type.body, color: colors.foreground },
  muted: { ...type.caption, color: colors.secondaryLabel },
  note: { ...type.label, color: colors.secondaryLabel, paddingVertical: space.sm },
  error: { ...type.label, color: colors.error, paddingVertical: space.sm },
});
