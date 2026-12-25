import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { insertIntoComposer } from "../composerInsertions";
import { desktopApi, gitApi, type GitTarget } from "../gitApi";
import { isOnThisMac } from "../machines";
import type { DiffFile, Task } from "../types";
import { targetKey } from "../useGit";
import { useLoaded } from "../useLoaded";
import { useProjectFiles } from "../useProjectFiles";
import { useEditors } from "../useProjectTools";
import { explorerApi, type DirEntry } from "../workbenchApi";
import { FileIcon, FolderIcon } from "./FileIcon";
import { DiffStat } from "./DiffStat";
import { FileViewer } from "./FileViewer";
import { cn, FOCUS_RING, TEXT_INPUT } from "./ui";
import { preferredOf } from "./WorkspaceRows";

const ROOT_PATH = "";
const MAX_FILTER_RESULTS = 200;
const INDENT_PER_LEVEL = 16;
const ROW_INSET = 8;
const FILE_ROW_INSET = 30;

interface FilesPanelProps {
  task: Task;
  preferredEditor: string | undefined;
  onError: (message: string) => void;
}

type Listing = { entries: DirEntry[] } | { error: string };

function childPath(parent: string, name: string): string {
  return parent === ROOT_PATH ? name : `${parent}/${name}`;
}

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

function folderOf(path: string): string {
  return path.split("/").slice(0, -1).join("/");
}

function useDirectoryTree(target: GitTarget, revision: string) {
  const [listings, setListings] = useState<Record<string, Listing>>({});
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([ROOT_PATH]));
  const key = targetKey(target);

  const load = useCallback(
    (path: string) => {
      explorerApi.listDir(target, path).then(
        (entries) => setListings((current) => ({ ...current, [path]: { entries } })),
        (error) => setListings((current) => ({ ...current, [path]: { error: String(error) } })),
      );
    },
    [key],
  );

  useEffect(() => {
    setListings({});
    setExpanded(new Set([ROOT_PATH]));
    load(ROOT_PATH);
  }, [load]);

  function toggle(path: string) {
    const next = new Set(expanded);
    if (next.has(path)) {
      next.delete(path);
    } else {
      next.add(path);
      load(path);
    }
    setExpanded(next);
  }

  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  const isFirstRevision = useRef(true);

  useEffect(() => {
    if (isFirstRevision.current) {
      isFirstRevision.current = false;
      return;
    }
    expandedRef.current.forEach(load);
  }, [revision]);

  return { listings, expanded, toggle };
}

type ChangedFiles = Map<string, DiffFile>;

function useChangedFiles(task: Task): ChangedFiles {
  const loaded = useLoaded(isOnThisMac() ? `${task.id}:${task.status}:changed` : null, () =>
    gitApi.sessionWorktrees(task.id),
  );
  return useMemo(() => {
    const worktrees = loaded.data ?? [];
    const root = worktrees.find((worktree) => worktree.isChatRoot) ?? worktrees[0];
    return new Map((root?.files ?? []).map((file) => [file.path, file]));
  }, [loaded.data]);
}

interface TreeRowProps {
  label: string;
  inset: number;
  isSelected?: boolean;
  isDimmed?: boolean;
  title?: string;
  onClick: () => void;
  icon: ReactNode;
  trailing?: ReactNode;
  isExpanded?: boolean;
}

function TreeRow({ label, inset, isSelected, isDimmed, title, onClick, icon, trailing, isExpanded }: TreeRowProps) {
  return (
    <button
      type="button"
      title={title ?? label}
      aria-current={isSelected || undefined}
      aria-expanded={isExpanded}
      onClick={onClick}
      style={{ paddingInlineStart: inset }}
      className={cn(
        "flex h-7.25 w-full min-w-0 cursor-pointer items-center gap-2 rounded-[10px] pe-2.5 text-left text-text",
        "transition-colors duration-150 hover:bg-hover aria-[current]:bg-press aria-[current]:text-bright",
        isDimmed && "opacity-55",
        FOCUS_RING,
      )}
    >
      {icon}
      <span className="min-w-0 truncate">{label}</span>
      {trailing}
    </button>
  );
}

function ChangeStat({ file }: { file: DiffFile | undefined }) {
  if (!file) return null;
  return <DiffStat added={file.added} removed={file.removed} className="ms-auto shrink-0 text-xs" />;
}

interface FolderRowsProps {
  path: string;
  depth: number;
  tree: ReturnType<typeof useDirectoryTree>;
  changed: ChangedFiles;
  selectedPath: string | null;
  onOpenFile: (path: string) => void;
}

function FolderRows({ path, depth, tree, changed, selectedPath, onOpenFile }: FolderRowsProps) {
  const listing = tree.listings[path];
  const inset = ROW_INSET + depth * INDENT_PER_LEVEL;
  if (!listing) return <p className="py-1 text-xs text-dim" style={{ paddingInlineStart: inset }}>Loading…</p>;
  if ("error" in listing) {
    return <p className="py-1 text-xs text-bad-read" style={{ paddingInlineStart: inset }}>{listing.error}</p>;
  }
  if (listing.entries.length === 0 && depth === 0) {
    return <p className="px-2 py-2 text-dim">This folder is empty.</p>;
  }
  return (
    <ul>
      {listing.entries.map((entry) => {
        const entryPath = childPath(path, entry.name);
        const isExpanded = entry.isDir && tree.expanded.has(entryPath);
        const Chevron = isExpanded ? ChevronDown : ChevronRight;
        return (
          <li key={entry.name}>
            {entry.isDir ? (
              <TreeRow
                label={entry.name}
                title={entryPath}
                inset={inset}
                isDimmed={entry.isIgnored}
                isExpanded={isExpanded}
                icon={
                  <>
                    <Chevron aria-hidden strokeWidth={2} className="-me-0.5 size-3.5 shrink-0 text-dim" />
                    <FolderIcon />
                  </>
                }
                onClick={() => tree.toggle(entryPath)}
              />
            ) : (
              <TreeRow
                label={entry.name}
                title={entryPath}
                inset={inset + FILE_ROW_INSET - ROW_INSET}
                isDimmed={entry.isIgnored}
                isSelected={entryPath === selectedPath}
                icon={<FileIcon />}
                trailing={<ChangeStat file={changed.get(entryPath)} />}
                onClick={() => onOpenFile(entryPath)}
              />
            )}
            {isExpanded && (
              <FolderRows
                path={entryPath}
                depth={depth + 1}
                tree={tree}
                changed={changed}
                selectedPath={selectedPath}
                onOpenFile={onOpenFile}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

interface FilteredFilesProps {
  files: string[];
  query: string;
  changed: ChangedFiles;
  selectedPath: string | null;
  onOpenFile: (path: string) => void;
}

function FilteredFiles({ files, query, changed, selectedPath, onOpenFile }: FilteredFilesProps) {
  const needle = query.toLowerCase();
  const matches = files
    .filter((path) => !path.endsWith("/") && path.toLowerCase().includes(needle))
    .slice(0, MAX_FILTER_RESULTS);
  if (matches.length === 0) return <p className="px-4 py-6 text-center text-dim">No files match</p>;
  return (
    <ul>
      {matches.map((path) => (
        <li key={path}>
          <TreeRow
            label={fileName(path)}
            title={path}
            inset={ROW_INSET + 2}
            isSelected={path === selectedPath}
            icon={<FileIcon />}
            trailing={
              <>
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-soft">{folderOf(path)}</span>
                <ChangeStat file={changed.get(path)} />
              </>
            }
            onClick={() => onOpenFile(path)}
          />
        </li>
      ))}
    </ul>
  );
}

export function FilesPanel({ task, preferredEditor, onError }: FilesPanelProps) {
  const target = useMemo<GitTarget>(() => ({ chat: task.id }), [task.id]);
  const tree = useDirectoryTree(target, task.status);
  const changed = useChangedFiles(task);
  const editor = preferredOf(useEditors().data ?? [], preferredEditor);
  const projectFiles = useProjectFiles(target);
  const [query, setQuery] = useState("");
  const [chosenPath, setChosenPath] = useState<string | null | undefined>(undefined);
  const selectedPath = chosenPath === undefined ? (changed.keys().next().value ?? null) : chosenPath;
  const file = useLoaded(selectedPath === null ? null : `${task.id}:${selectedPath}:${task.status}`, () =>
    explorerApi.readFile(target, selectedPath ?? ROOT_PATH),
  );
  const isFiltering = query.trim() !== "";

  function openInEditor() {
    if (!editor) return;
    desktopApi.openInEditor(target, editor.id).catch((error) => onError(String(error)));
  }

  return (
    <>
      <div className="flex min-h-10 shrink-0 items-center px-4 pt-0.5 pb-2.5">
        <input
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter files"
          aria-label="Filter files"
          className={TEXT_INPUT}
        />
      </div>
      <nav
        aria-label="File tree"
        className={cn("min-h-0 overflow-y-auto px-2 pb-2", selectedPath ? "flex-[1_1_40%]" : "flex-1")}
      >
        {isFiltering ? (
          <FilteredFiles
            files={projectFiles}
            query={query.trim()}
            changed={changed}
            selectedPath={selectedPath}
            onOpenFile={setChosenPath}
          />
        ) : (
          <FolderRows
            path={ROOT_PATH}
            depth={0}
            tree={tree}
            changed={changed}
            selectedPath={selectedPath}
            onOpenFile={setChosenPath}
          />
        )}
      </nav>
      {selectedPath && (
        <FileViewer
          path={selectedPath}
          content={file.isLoading ? null : file.data}
          error={file.error}
          editorName={editor?.name ?? null}
          actions={{
            onMention: (path) => insertIntoComposer(task.id, `@${path} `),
            onOpenInEditor: editor ? openInEditor : null,
            onClose: () => setChosenPath(null),
          }}
        />
      )}
    </>
  );
}
