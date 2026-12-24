import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "./backend";
import { api, type Settings } from "./api";
import { isOnThisMac, machineScopedKey, useReconnections } from "./machines";
import type { ColorTone } from "./colorTones";
import type { Tag, Workspace, WorkspaceLogo } from "./types";
import { WORKSPACES_UPDATED } from "./workspaceEvents";

const WORKSPACE_SETTING_BASE = "workspaceId";

function inOrder(workspaces: Workspace[], workspaceIds: string[]): Workspace[] {
  return workspaceIds.flatMap((workspaceId) => workspaces.find((workspace) => workspace.id === workspaceId) ?? []);
}

interface WorkspacesInput {
  settings: Settings | null;
  remember: (key: string, value: string) => void;
  onError: (message: string) => void;
}

export function useWorkspaces({ settings, remember, onError }: WorkspacesInput) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [lastAddedProjectId, setLastAddedProjectId] = useState<string | null>(null);
  const [isPickingFolder, setIsPickingFolder] = useState(false);
  const workspaceSetting = machineScopedKey(WORKSPACE_SETTING_BASE);
  const latestReload = useRef(0);

  const reload = useCallback(async () => {
    latestReload.current += 1;
    const reloadNumber = latestReload.current;
    const [loadedWorkspaces, loadedTags] = await Promise.all([api.listWorkspaces(), api.listTags()]);
    if (reloadNumber !== latestReload.current) return;
    setWorkspaces(loadedWorkspaces);
    setTags(loadedTags);
  }, []);

  useEffect(() => {
    const subscription = listen(WORKSPACES_UPDATED, () => void reload().catch((error) => onError(String(error))));
    return () => void subscription.then((unlisten) => unlisten());
  }, [reload]);

  const reconnections = useReconnections();

  useEffect(() => {
    if (reconnections > 0) void reload().catch((error) => onError(String(error)));
  }, [reconnections, reload]);

  const isSettingsLoaded = settings !== null;

  useEffect(() => {
    if (!settings) return;
    api.listWorkspaces().then(
      (loaded) => {
        setWorkspaces(loaded);
        const remembered = loaded.find((candidate) => candidate.id === settings[workspaceSetting]);
        setWorkspaceId((remembered ?? loaded[0])?.id ?? null);
      },
      (error) => onError(String(error)),
    );
    api.listTags().then(setTags, (error) => onError(String(error)));
  }, [isSettingsLoaded]);

  const workspace = workspaces.find((candidate) => candidate.id === workspaceId) ?? workspaces[0] ?? null;

  const select = useCallback(
    (nextWorkspaceId: string) => {
      setWorkspaceId(nextWorkspaceId);
      remember(workspaceSetting, nextWorkspaceId);
    },
    [remember, workspaceSetting],
  );

  async function guarded(work: () => Promise<unknown>) {
    try {
      await work();
      await reload();
    } catch (error) {
      onError(String(error));
    }
  }

  function addProjectFromDialog() {
    return guarded(async () => {
      if (!workspace) return;
      const added = await api.addProject(workspace.id);
      if (added) setLastAddedProjectId(added.id);
    });
  }

  function addProjectAt(path: string) {
    setIsPickingFolder(false);
    return guarded(async () => {
      if (!workspace) return;
      const added = await api.addProjectPath(workspace.id, path);
      setLastAddedProjectId(added.id);
    });
  }

  const folderPicker = { isOpen: isPickingFolder, onPick: addProjectAt, onCancel: () => setIsPickingFolder(false) };

  const actions = {
    onSelect: select,
    onCreate: (name: string) =>
      guarded(async () => {
        const created = await api.createWorkspace(name);
        select(created.id);
      }),
    onRename: (id: string, name: string) => guarded(() => api.renameWorkspace(id, name)),
    onReorder: (workspaceIds: string[]) => {
      const previous = workspaces;
      setWorkspaces(inOrder(workspaces, workspaceIds));
      return guarded(() =>
        api.reorderWorkspaces(workspaceIds).catch((error: unknown) => {
          setWorkspaces(previous);
          throw error;
        }),
      );
    },
    onSetLogo: (workspaceId: string, logo: WorkspaceLogo | null) =>
      guarded(() => api.setWorkspaceLogo(workspaceId, logo)),
    onCreateTag: (workspaceId: string, name: string, color: ColorTone) =>
      guarded(async () => {
        const created = await api.createTag(name, color);
        await api.attachTag(workspaceId, created.id);
      }),
    onAttachTag: (workspaceId: string, tagId: string) => guarded(() => api.attachTag(workspaceId, tagId)),
    onDetachTag: (workspaceId: string, tagId: string) => guarded(() => api.detachTag(workspaceId, tagId)),
    onSetTagColor: (tagId: string, color: ColorTone) => guarded(() => api.setTagColor(tagId, color)),
    onAddProject: isOnThisMac() ? addProjectFromDialog : () => setIsPickingFolder(true),
    onRemoveProject: (projectId: string) => guarded(() => api.removeProject(projectId)),
  };

  return { workspaces, workspace, tags, actions, lastAddedProjectId, folderPicker };
}
