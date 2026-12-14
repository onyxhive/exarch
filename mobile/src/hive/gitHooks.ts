import { useCallback } from "react";
import type { GitDiff, GitStatus } from "@desktop/types";
import type { HiveClient } from "./client";
import { useHiveQuery } from "./connections";
import type { Commit } from "./gitView";
import { chatTarget } from "./projectFiles";

const RECENT_COMMIT_COUNT = 20;

export function useGitOverview(client: HiveClient, chatId: string) {
  const status = useHiveQuery<GitStatus>(client, "git_status", { target: chatTarget(chatId) });
  const commits = useHiveQuery<Commit[]>(client, "git_log", { target: chatTarget(chatId), count: RECENT_COMMIT_COUNT });
  const { setData: setStatus } = status;
  const { setData: setCommits } = commits;

  const refresh = useCallback(async () => {
    const target = chatTarget(chatId);
    const [fresh, recent] = await Promise.all([
      client.call<GitStatus>("git_status", { target }),
      client.call<Commit[]>("git_log", { target, count: RECENT_COMMIT_COUNT }),
    ]);
    setStatus(() => fresh);
    setCommits(() => recent);
  }, [client, chatId, setStatus, setCommits]);

  return { status, commits, refresh };
}

export function useFileDiff(client: HiveClient, chatId: string, file: string) {
  return useHiveQuery<GitDiff>(client, "git_file_diff", { target: chatTarget(chatId), file });
}
