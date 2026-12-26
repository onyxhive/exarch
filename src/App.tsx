import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { CHAT_CHOICE_SETTING } from "./agentOptions";
import { ChatHeader, type ChatHeaderActions } from "./components/ChatHeader";
import { ChatView, type ChatActions } from "./components/ChatView";
import { CommandPalette, type PaletteActions } from "./components/CommandPalette";
import { NewChat, type ChatStart } from "./components/NewChat";
import { NotificationCenter } from "./components/NotificationCenter";
import { UsageCenter } from "./components/UsageCenter";
import { RemoteFolderDialog } from "./components/RemoteFolderDialog";
import { prAuthorFilterFrom, PullRequestsPage, type PullRequestSelection } from "./components/PullRequestsPage";
import { SettingsBackButton, SettingsNav, settingsPaneTitle, type SettingsPane } from "./components/SettingsNav";
import { SettingsPage } from "./components/SettingsPage";
import { SideChatPanel, type SideChatRuntime } from "./components/SideChatPanel";
import { SidePanel } from "./components/SidePanel";
import { Sidebar, type SidebarActions } from "./components/Sidebar";
import { TerminalDrawer } from "./components/TerminalDrawer";
import { defaultPermissionModeOf, PERMISSION_MODE_SETTING } from "./permissionModes";
import { SidebarToggle, TopBar, TopBarHeading, type View } from "./components/TitleBar";
import { Toasts } from "./components/Toasts";
import { cn } from "./components/ui";
import { useIsFullscreen } from "./components/useIsFullscreen";
import { WorkspaceSwitcher } from "./components/WorkspaceSwitcher";
import { focusComposer } from "./composerInsertions";
import { EMPTY_FEED } from "./feed";
import { PR_AUTHOR_FILTER_SETTING, PREFERRED_EDITOR_SETTING } from "./gitApi";
import { displayTitle, toTask } from "./tasks";
import type { Chat, Task, TaskStatus, Toast } from "./types";
import { collapsedSectionsFrom } from "./collapsedSections";
import { commandsByRecentUse } from "./planUsage";
import { activeMachine, isOnThisMac, machineScopedKey } from "./machines";
import { useChats } from "./useChats";
import { useDefaultChoice } from "./useDefaultChoice";
import { useDesktopChatView } from "./useDesktopChatView";
import { useNotificationHistory } from "./useNotificationHistory";
import { shortcutCommandFor, type ShortcutCommand } from "./keybindings";
import { isTurnActiveStatus, nextWaitingTask, statusSectionsOf, waitingTasksOf } from "./status";
import { setPullRequestOpener } from "./links";
import { applyPreferences, areInAppNotificationsOn, areSystemNotificationsOn } from "./preferences";
import { isWindowFocused, notifySystem, watchWindowFocus } from "./systemNotifications";
import { useSettings } from "./useSettings";
import { useSideChats } from "./useSideChats";
import { useWorkbench } from "./useWorkbench";
import { useWorkspaces } from "./useWorkspaces";

const IS_MAC = navigator.platform.startsWith("Mac");
const MAC_WINDOW_CONTROLS_INSET = { "--workspace-controls-left": "80px" } as CSSProperties;
const NOTICE_MS = 2400;

const SIDE_PANEL_SETTING = "sidePanelOpen";

const LAST_PROJECT_SETTING_PREFIX = "lastProject:";

const SIDE_CHAT_NEEDS_MESSAGE = "send a message in this chat first";

const CHAT_SWITCH_COMMANDS = new Set<ShortcutCommand>(["nextChat", "previousChat"]);


const ATTENTION_HEADLINES: Partial<Record<TaskStatus, string>> = {
  permission: "needs your permission",
  question: "asked you a question",
  review: "is waiting for you",
  failed: "failed",
};

function lastProjectSettingOf(workspaceId: string): string {
  return `${LAST_PROJECT_SETTING_PREFIX}${workspaceId}`;
}

interface OpenedPullRequest extends PullRequestSelection {
  openedAt: number;
}

function sideChatBlockedReasonOf(task: Task | null): string | null {
  if (!task || task.feed.some((item) => item.kind === "user")) return null;
  return SIDE_CHAT_NEEDS_MESSAGE;
}

function isTypingIn(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"));
}

export default function App() {
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [view, setView] = useState<View>("chat");
  const [settingsPane, setSettingsPane] = useState<SettingsPane>("appearance");
  const [viewBeforeSettings, setViewBeforeSettings] = useState<View>("chat");
  const isSettingsOpenRef = useRef(false);
  isSettingsOpenRef.current = view === "settings";
  const [openedPullRequest, setOpenedPullRequest] = useState<OpenedPullRequest | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isUsageOpenRequested, setIsUsageOpenRequested] = useState(false);
  const handleUsageOpenRequest = useCallback(() => setIsUsageOpenRequested(false), []);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const isFullscreen = useIsFullscreen();
  const workbench = useWorkbench({
    chatId: view === "chat" ? selectedTaskId : null,
    onOpenSidePanel: () => setIsSidePanelOpen(true),
  });
  const { toggleTerminal } = workbench;
  const [toasts, setToasts] = useState<Toast[]>([]);
  const notificationHistory = useNotificationHistory();

  function showError(message: string) {
    const toast: Toast = {
      id: `error-${Date.now()}`,
      taskId: "",
      headline: "Something failed",
      detail: message,
      tone: "error",
    };
    setToasts((current) => [...current, toast]);
    notificationHistory.record(toast);
  }

  const { settings, remember } = useSettings();
  const isSidePanelOpen = settings?.[SIDE_PANEL_SETTING] === "true";
  const isSidePanelOpenRef = useRef(isSidePanelOpen);
  isSidePanelOpenRef.current = isSidePanelOpen;

  function setIsSidePanelOpen(isOpen: boolean) {
    remember(SIDE_PANEL_SETTING, String(isOpen));
  }

  const [openTrayChatId, setOpenTrayChatId] = useState<string | null>(null);
  const isSubagentTrayCollapsed = openTrayChatId === null || openTrayChatId !== selectedTaskId;
  const workspaceState = useWorkspaces({ settings, remember, onError: showError });
  const { workspaces, workspace, actions: workspaceActions } = workspaceState;
  const projects = workspaces.flatMap((candidate) => candidate.projects);
  const sidebarSections = collapsedSectionsFrom(settings, remember);
  const { lastAddedProjectId, folderPicker } = workspaceState;
  const hasLocalTools = isOnThisMac();
  const lastProjectSetting = workspace ? lastProjectSettingOf(workspace.id) : null;
  const lastProjectId = lastProjectSetting ? settings?.[lastProjectSetting] : undefined;
  const choiceSetting = machineScopedKey(CHAT_CHOICE_SETTING);
  const defaultChoice = useDefaultChoice(settings?.[choiceSetting], lastProjectId ?? workspace?.projects[0]?.id);
  useEffect(() => {
    if (settings) applyPreferences(settings);
  }, [settings]);
  const selectedTaskIdRef = useRef(selectedTaskId);
  selectedTaskIdRef.current = selectedTaskId;

  function notifyInBackground(chat: Chat) {
    if (isWindowFocused() || !areSystemNotificationsOn()) return;
    const workspaceName = workspaces.find((candidate) => candidate.id === chat.workspaceId)?.name;
    const title = displayTitle(chat.title);
    notifySystem(workspaceName ? `${workspaceName} · ${title}` : title, chat.state);
  }

  function announce(chat: Chat, previous: TaskStatus | undefined) {
    const headline = ATTENTION_HEADLINES[chat.state];
    if (!previous || !isTurnActiveStatus(previous) || !headline) return;
    notifyInBackground(chat);
    if (chat.id === selectedTaskIdRef.current || !areInAppNotificationsOn()) return;
    const toast: Toast = {
      id: `${chat.id}-${chat.state}-${Date.now()}`,
      taskId: chat.id,
      projectId: chat.projectId,
      headline: `${displayTitle(chat.title)} ${headline}`,
      detail: projectName(chat.projectId),
      tone: chat.state,
    };
    setToasts((current) => [...current.filter((candidate) => candidate.taskId !== chat.id), toast]);
    notificationHistory.record(toast);
  }

  const chatState = useChats({ onError: showError, onStateChange: announce });
  const { chats, feeds, startChat } = chatState;

  const now = Date.now();
  const tasks = chats.map((chat) => toTask(chat, feeds[chat.id] ?? EMPTY_FEED, now));
  const workspaceChatIds = new Set(chats.filter((chat) => chat.workspaceId === workspace?.id).map((chat) => chat.id));
  const workspaceTasks = tasks.filter((task) => workspaceChatIds.has(task.id));
  const selectedTask = workspaceTasks.find((task) => task.id === selectedTaskId) ?? null;
  const sideChats = useSideChats(selectedTask?.id ?? null, showError);
  const sideChatsRef = useRef(sideChats);
  sideChatsRef.current = sideChats;
  const activeSideChat = sideChats.activeSideChat;
  const sideTask = activeSideChat ? toTask(activeSideChat, feeds[activeSideChat.id] ?? EMPTY_FEED, now) : null;
  const sideChatBlockedReason = sideChatBlockedReasonOf(selectedTask);
  const sideChatBlockedReasonRef = useRef(sideChatBlockedReason);
  const isChatOpenRef = useRef(false);
  const isSideChatVisibleRef = useRef(false);
  const isSidePanelFullRef = useRef(false);
  sideChatBlockedReasonRef.current = sideChatBlockedReason;
  const sidebarChatIdsRef = useRef<string[]>([]);
  sidebarChatIdsRef.current = statusSectionsOf(workspaceTasks).flatMap((section) =>
    section.tasks.map((task) => task.id),
  );

  useEffect(() => {
    if (selectedTaskId) void chatState.loadHistory(selectedTaskId);
  }, [selectedTaskId]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const nextWaiting = nextWaitingTask(
    waitingTasksOf(workspaceTasks),
    tasks.filter((task) => !workspaceChatIds.has(task.id)),
    view === "chat" ? selectedTaskId : null,
  );

  function jumpToNextWaiting() {
    if (!nextWaiting) {
      setNotice("Nothing is waiting for you");
      return;
    }
    openChat(nextWaiting.id);
  }

  const jumpToNextWaitingRef = useRef(jumpToNextWaiting);
  jumpToNextWaitingRef.current = jumpToNextWaiting;

  function toggleSidebar() {
    setIsSidebarOpen((isOpen) => !isOpen || isSettingsOpenRef.current);
  }

  function toggleSidePanel() {
    setIsSidePanelOpen(!isSidePanelOpenRef.current);
  }

  function closeSideChat() {
    sideChatsRef.current.close();
    const parentId = selectedTaskIdRef.current;
    if (parentId) focusComposer(parentId);
  }

  function toggleSideChat() {
    if (isSideChatVisibleRef.current) {
      closeSideChat();
      return;
    }
    if (!isChatOpenRef.current) return;
    if (!sideChatsRef.current.isOpen) {
      const blockedReason = sideChatBlockedReasonRef.current;
      if (blockedReason) {
        setNotice(`To open a side chat, ${blockedReason}`);
        return;
      }
      sideChatsRef.current.open();
    }
    if (isSidePanelFullRef.current) workbench.toggleSidePanelFull();
  }

  function openChatAtOffset(offset: number) {
    const chatIds = sidebarChatIdsRef.current;
    if (chatIds.length === 0) return;
    const currentIndex = chatIds.indexOf(selectedTaskIdRef.current ?? "");
    const nextIndex = currentIndex === -1 ? 0 : (currentIndex + offset + chatIds.length) % chatIds.length;
    openTask(chatIds[nextIndex]);
  }

  useEffect(() => {
    const commands: Record<ShortcutCommand, () => void> = {
      newChat: () => openNewChat(),
      toggleSidebar,
      toggleSidePanel,
      toggleTerminal,
      toggleSideChat,
      nextChat: () => openChatAtOffset(1),
      previousChat: () => openChatAtOffset(-1),
      nextWaitingChat: () => jumpToNextWaitingRef.current(),
      openPalette: () => setIsPaletteOpen((isOpen) => !isOpen),
    };
    function runShortcut(event: KeyboardEvent) {
      const command = shortcutCommandFor(event);
      if (!command) return;
      event.preventDefault();
      commands[command]();
    }
    function runChatSwitch(event: KeyboardEvent) {
      const command = shortcutCommandFor(event);
      if (!command || !CHAT_SWITCH_COMMANDS.has(command)) return;
      event.stopPropagation();
      runShortcut(event);
    }
    window.addEventListener("keydown", runChatSwitch, { capture: true });
    window.addEventListener("keydown", runShortcut);
    return () => {
      window.removeEventListener("keydown", runChatSwitch, { capture: true });
      window.removeEventListener("keydown", runShortcut);
    };
  }, []);

  function projectName(projectId: string): string {
    return projects.find((project) => project.id === projectId)?.name ?? "removed project";
  }

  function openTask(taskId: string) {
    notificationHistory.markChatRead(taskId);
    setSelectedTaskId(taskId);
    setView("chat");
  }

  function showPullRequest(projectIds: string[], number: number) {
    const projectId = projectIds.find((id) => workspace?.projects.some((project) => project.id === id)) ?? projectIds[0];
    const projectWorkspaceId = projects.find((project) => project.id === projectId)?.workspaceId;
    if (projectWorkspaceId && projectWorkspaceId !== workspace?.id) workspaceActions.onSelect(projectWorkspaceId);
    setOpenedPullRequest({ projectId, number, openedAt: Date.now() });
    setView("prs");
  }

  useEffect(() => {
    setPullRequestOpener(showPullRequest);
    return () => setPullRequestOpener(null);
  });

  function rememberProject(projectId: string) {
    if (lastProjectSetting) remember(lastProjectSetting, projectId);
  }

  function openNewChat(projectId?: string) {
    if (projectId) rememberProject(projectId);
    setSelectedTaskId(null);
    setView("chat");
  }

  useEffect(() => {
    if (lastAddedProjectId) rememberProject(lastAddedProjectId);
  }, [lastAddedProjectId]);

  async function start(chatStart: ChatStart) {
    const { provider, command, model, effort, projectId } = chatStart;
    remember(choiceSetting, JSON.stringify({ provider, command, model, effort }));
    rememberProject(projectId);
    const chat = await startChat(chatStart);
    if (chat) setSelectedTaskId(chat.id);
    return chat !== null;
  }

  function openChat(chatId: string) {
    const chat = chats.find((candidate) => candidate.id === chatId);
    if (!chat) return;
    workspaceActions.onSelect(chat.workspaceId);
    openTask(chat.id);
  }

  useEffect(() => watchWindowFocus(), []);
  useDesktopChatView(view === "chat" ? (selectedTask?.id ?? null) : null);

  function openNotification(toast: Toast) {
    notificationHistory.markRead(toast.id);
    openChat(toast.taskId);
    dismissToast(toast.id);
  }

  function dismissToast(toastId: string) {
    setToasts((current) => current.filter((toast) => toast.id !== toastId));
  }

  function withSelectedChat(action: (chatId: string) => void) {
    if (selectedTaskId) action(selectedTaskId);
  }

  const chatActions: ChatActions = {
    onReply: (text, images) =>
      selectedTaskId ? chatState.send(selectedTaskId, text, images) : Promise.resolve(false),
    onDecide: (requestId, decision, suggestion) =>
      withSelectedChat((chatId) => chatState.decide(chatId, requestId, decision, suggestion)),
    onAnswer: (requestId, answers) => withSelectedChat((chatId) => chatState.answer(chatId, requestId, answers)),
    onStop: () => withSelectedChat(chatState.stop),
    onChangeChoice: ({ command, model, effort }) =>
      withSelectedChat((chatId) => chatState.changeOptions(chatId, { command, model, effort })),
    onChangeFastMode: (fastMode) => withSelectedChat((chatId) => chatState.changeOptions(chatId, { fastMode })),
    onChangeUltracode: (ultracode) => withSelectedChat((chatId) => chatState.changeOptions(chatId, { ultracode })),
    onChangeAgent: (agent) => withSelectedChat((chatId) => chatState.changeOptions(chatId, { agent })),
    onToggleSubagentTray: () => setOpenTrayChatId(isSubagentTrayCollapsed ? selectedTaskId : null),
    onChangePermissionMode: (permissionMode) => {
      remember(PERMISSION_MODE_SETTING, permissionMode);
      withSelectedChat((chatId) => chatState.changeOptions(chatId, { permissionMode }));
    },
  };

  const chatHeaderActions: ChatHeaderActions = {
    onToggleSidePanel: toggleSidePanel,
    onToggleTerminal: toggleTerminal,
    onToggleSideChat: toggleSideChat,
    onOpenSidePanel: workbench.openSidePanel,
  };

  const sidebarActions: SidebarActions = {
    onSelect: openTask,
    onMarkDone: (taskId) => chatState.setState(taskId, "done"),
    onReopen: (taskId) => chatState.setState(taskId, "review"),
    onRestore: (taskId, status) => chatState.setState(taskId, status),
    onNewChat: openNewChat,
    onAddProject: workspaceActions.onAddProject,
    onTogglePullRequests: hasLocalTools
      ? () => {
          setOpenedPullRequest(null);
          setView(view === "prs" ? "chat" : "prs");
        }
      : null,
    onToggleSettings: () => (view === "settings" ? leaveSettings() : openSettings()),
    onPeek: (taskId) => void chatState.loadHistory(taskId),
    onDecide: (taskId, requestId, decision) => chatState.decide(taskId, requestId, decision),
    onAnswer: (taskId, requestId, answers) => chatState.answer(taskId, requestId, answers),
  };

  function openSettings() {
    setIsSidebarOpen(true);
    if (view !== "settings") setViewBeforeSettings(view);
    setView("settings");
  }

  function leaveSettings() {
    setView(viewBeforeSettings);
  }

  useEffect(() => {
    if (view !== "settings") return;
    function leaveOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || isTypingIn(event.target)) return;
      setView(viewBeforeSettings);
    }
    window.addEventListener("keydown", leaveOnEscape);
    return () => window.removeEventListener("keydown", leaveOnEscape);
  }, [view, viewBeforeSettings]);

  function openUsage() {
    setIsSidebarOpen(true);
    if (view === "settings") leaveSettings();
    setIsUsageOpenRequested(true);
  }

  const paletteActions: PaletteActions = {
    onOpenChat: openChat,
    onNewChat: openNewChat,
    onNextWaiting: nextWaiting ? jumpToNextWaiting : null,
    onAddProject: workspaceActions.onAddProject,
    onPullRequests: hasLocalTools
      ? () => {
          setOpenedPullRequest(null);
          setView("prs");
        }
      : null,
    onUsage: openUsage,
    onSettings: openSettings,
    onToggleSidebar: toggleSidebar,
  };

  const unreadTaskIds = new Set(
    notificationHistory.entries.filter((entry) => !entry.isRead && entry.taskId).map((entry) => entry.taskId),
  );

  function renderHeading() {
    if (view === "prs") return <TopBarHeading title="Pull requests" meta={workspace?.name ?? ""} />;
    if (view === "settings") return <TopBarHeading title={settingsPaneTitle(settingsPane)} meta="" />;
    if (!selectedTask) return null;
    const project = projects.find((candidate) => candidate.id === selectedTask.projectId);
    return (
      <ChatHeader
        task={selectedTask}
        project={project}
        isSidePanelOpen={isSidePanelOpen}
        isTerminalOpen={workbench.isTerminalOpen}
        sideChat={{ isOpen: isSideChatVisible, blockedReason: sideChatBlockedReason }}
        actions={chatHeaderActions}
      />
    );
  }

  function renderMain() {
    if (!workspace || !settings) return null;
    if (view === "prs") {
      return (
        <PullRequestsPage
          key={`${workspace.id}:${openedPullRequest?.openedAt}`}
          projects={workspace.projects}
          initialSelection={openedPullRequest}
          author={prAuthorFilterFrom(settings[PR_AUTHOR_FILTER_SETTING])}
          onAuthorChange={(author) => remember(PR_AUTHOR_FILTER_SETTING, author)}
        />
      );
    }
    if (view === "settings") {
      return (
        <SettingsPage
          pane={settingsPane}
          settings={settings}
          projects={projects}
          defaultChoice={defaultChoice}
          onDefaultChoiceChange={(choice) => remember(choiceSetting, JSON.stringify(choice))}
          onRemember={remember}
        />
      );
    }
    if (!selectedTask) {
      return (
        <NewChat
          key={`${workspace.id}:${defaultChoice.command}`}
          workspace={workspace}
          initialChoice={defaultChoice}
          initialPermissionMode={defaultPermissionModeOf(settings)}
          projectId={lastProjectId ?? null}
          onStart={start}
          onPickProject={rememberProject}
          onPickPermissionMode={(mode) => remember(PERMISSION_MODE_SETTING, mode)}
          onAddProject={workspaceActions.onAddProject}
        />
      );
    }
    const chatProject = projects.find((project) => project.id === selectedTask.projectId);
    return (
      <ChatView
        task={selectedTask}
        projectPath={chatProject?.path ?? null}
        isSubagentTrayCollapsed={isSubagentTrayCollapsed}
        actions={chatActions}
      />
    );
  }

  const isChatOpen = view === "chat" && selectedTask !== null;
  const isSidePanelVisible = isChatOpen && isSidePanelOpen;
  const isSideChatVisible = isChatOpen && sideChats.isOpen && !(isSidePanelVisible && workbench.isSidePanelFull);
  isChatOpenRef.current = isChatOpen;
  isSideChatVisibleRef.current = isSideChatVisible;
  isSidePanelFullRef.current = isSidePanelVisible && workbench.isSidePanelFull;
  const sideChatRuntime: SideChatRuntime = {
    send: chatState.send,
    decide: chatState.decide,
    answer: chatState.answer,
    stop: chatState.stop,
    loadHistory: chatState.loadHistory,
  };

  if (!workspace) return <div className="h-full bg-main" />;

  return (
    <div
      style={isFullscreen || !IS_MAC ? undefined : MAC_WINDOW_CONTROLS_INSET}
      data-workspace-root
      data-tauri-drag-region
      className="relative h-full overflow-hidden text-text"
    >
      <Sidebar
        workspace={workspace}
        tasks={workspaceTasks}
        unreadTaskIds={unreadTaskIds}
        sections={sidebarSections}
        selectedTaskId={view === "chat" ? (selectedTask?.id ?? null) : null}
        isOpen={isSidebarOpen}
        isNewChatActive={view === "chat" && !selectedTask}
        isPullRequestsActive={view === "prs"}
        settingsNav={view === "settings" ? <SettingsNav current={settingsPane} onSelect={setSettingsPane} /> : null}
        actions={sidebarActions}
        usage={
          <UsageCenter
            commands={commandsByRecentUse(chats)}
            isOpenRequested={isUsageOpenRequested}
            onOpenRequestHandled={handleUsageOpenRequest}
          />
        }
        notifications={
          <NotificationCenter
            entries={notificationHistory.entries}
            unreadCount={notificationHistory.unreadCount}
            projects={projects}
            chats={chats}
            actions={{
              onOpen: openNotification,
              onMarkAllRead: notificationHistory.markAllRead,
              onClear: notificationHistory.clear,
            }}
          />
        }
        header={
          view === "settings" ? (
            <SettingsBackButton onBack={leaveSettings} />
          ) : (
            <WorkspaceSwitcher
              workspaces={workspaces}
              current={workspace}
              tags={workspaceState.tags}
              tasks={tasks}
              unreadTaskIds={unreadTaskIds}
              actions={{
                ...workspaceActions,
                onSelect: (workspaceId) => {
                  workspaceActions.onSelect(workspaceId);
                  setSelectedTaskId(null);
                },
              }}
            />
          )
        }
      />
      <main
        data-tauri-drag-region
        tabIndex={-1}
        className={cn(
          "absolute inset-y-0 right-0 flex min-w-0 bg-main outline-none motion-reduce:transition-none",
          "[transition:left_var(--spring)]",
          isSidebarOpen ? "left-[calc(var(--sidebar-width)+var(--float-gap))]" : "left-0",
        )}
      >
        <div
          data-tauri-drag-region
          className={isSidePanelVisible && workbench.isSidePanelFull ? "hidden" : "flex min-w-0 flex-1 flex-col"}
        >
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <TopBar isSidebarOpen={isSidebarOpen} onNewChat={() => openNewChat()}>{renderHeading()}</TopBar>
            {renderMain()}
          </div>
          {isChatOpen && workbench.isTerminalOpen && (
            <TerminalDrawer
              chatId={selectedTask.id}
              height={workbench.terminalHeight}
              onHeightChange={workbench.resizeTerminal}
              onHide={workbench.hideTerminal}
              onError={showError}
            />
          )}
        </div>
        {isSideChatVisible && (
          <SideChatPanel
            key={selectedTask.id}
            parent={selectedTask}
            sideTask={sideTask}
            sideChats={sideChats}
            runtime={sideChatRuntime}
            projectPath={projects.find((project) => project.id === selectedTask.projectId)?.path ?? null}
            isRightmost={!isSidePanelVisible}
            onClose={closeSideChat}
          />
        )}
        {isSidePanelVisible && (
          <SidePanel
            workbench={workbench}
            task={selectedTask}
            preferredEditor={settings?.[PREFERRED_EDITOR_SETTING]}
            onError={showError}
          />
        )}
      </main>
      <SidebarToggle isSidebarOpen={isSidebarOpen} isLocked={view === "settings"} onToggleSidebar={toggleSidebar} />
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2"
      >
        {notice && (
          <span className="flex h-10 items-center rounded-full bg-float px-4 text-sm font-medium text-bright shadow-lift-2">
            {notice}
          </span>
        )}
      </div>
      {isPaletteOpen && (
        <CommandPalette
          tasks={tasks}
          workspaceTaskIds={workspaceChatIds}
          projects={projects}
          workspaceProjects={workspace.projects}
          workspaceNameOf={(workspaceId) => workspaces.find((candidate) => candidate.id === workspaceId)?.name ?? ""}
          actions={paletteActions}
          onClose={() => setIsPaletteOpen(false)}
        />
      )}
      {folderPicker.isOpen && (
        <RemoteFolderDialog
          machineName={activeMachine()?.name ?? ""}
          onPick={(path) => void folderPicker.onPick(path)}
          onCancel={folderPicker.onCancel}
        />
      )}
      <Toasts toasts={toasts} onOpen={openNotification} onDismiss={dismissToast} />
    </div>
  );
}
