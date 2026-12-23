import { useMemo } from "react";
import { parseUnifiedDiff } from "../diffText";
import { prApi } from "../gitApi";
import type { PrFile } from "../types";
import { useLoaded } from "../useLoaded";
import { DiffFileCard } from "./DiffFileCard";

interface PullRequestChangesProps {
  projectId: string;
  number: number;
  files: PrFile[];
}

export function PullRequestChanges({ projectId, number, files }: PullRequestChangesProps) {
  const patch = useLoaded(`${projectId}:${number}:diff`, () => prApi.diff(projectId, number));
  const text = patch.data?.text ?? "";
  const diffs = useMemo(() => parseUnifiedDiff(text), [text]);

  if (files.length === 0) return <p className="text-dim">No files changed</p>;
  return (
    <section aria-label="Changes">
      {patch.data?.isTruncated && <p className="pb-2 text-xs text-dim">The diff is too large and was cut short.</p>}
      {patch.error && <p className="pb-2 text-xs text-bad-read">{patch.error}</p>}
      {files.map((file) => (
        <DiffFileCard
          key={file.path}
          path={file.path}
          added={file.additions}
          removed={file.deletions}
          diff={diffs.find((diff) => diff.path === file.path) ?? null}
          isLoading={patch.isLoading}
        />
      ))}
    </section>
  );
}
