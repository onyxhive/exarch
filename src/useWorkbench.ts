import { useCallback, useRef, useState } from "react";
import { clampedDrawerHeight } from "./components/TerminalDrawer";
import { closeTerminalsOutside } from "./terminalSessions";

const DEFAULT_TERMINAL_HEIGHT = 232;

export type SidePanelView = "files" | "changes" | "pr";

export interface Workbench {
  isTerminalOpen: boolean;
  terminalHeight: number;
  sidePanelView: SidePanelView;
  isSidePanelFull: boolean;
  toggleTerminal: () => void;
  showTerminal: () => void;
  hideTerminal: () => void;
  resizeTerminal: (height: number) => void;
  keepTerminalsFor: (chatIds: ReadonlySet<string>) => void;
  selectSidePanelView: (view: SidePanelView) => void;
  openSidePanel: (view: SidePanelView) => void;
  toggleSidePanelFull: () => void;
}

interface WorkbenchOptions {
  chatId: string | null;
  onOpenSidePanel: () => void;
}

function withChat(chatIds: ReadonlySet<string>, chatId: string | null, isOpen: boolean): ReadonlySet<string> {
  if (chatId === null || chatIds.has(chatId) === isOpen) return chatIds;
  const next = new Set(chatIds);
  if (isOpen) next.add(chatId);
  else next.delete(chatId);
  return next;
}

export function useWorkbench({ chatId, onOpenSidePanel }: WorkbenchOptions): Workbench {
  const [terminalChatIds, setTerminalChatIds] = useState<ReadonlySet<string>>(() => new Set());
  const [terminalHeight, setTerminalHeight] = useState(() => clampedDrawerHeight(DEFAULT_TERMINAL_HEIGHT));
  const [sidePanelView, setSidePanelView] = useState<SidePanelView>("files");
  const [isSidePanelFull, setIsSidePanelFull] = useState(false);
  const onOpenSidePanelRef = useRef(onOpenSidePanel);
  onOpenSidePanelRef.current = onOpenSidePanel;
  const chatIdRef = useRef(chatId);
  chatIdRef.current = chatId;
  const isTerminalOpen = chatId !== null && terminalChatIds.has(chatId);

  return {
    isTerminalOpen,
    terminalHeight,
    sidePanelView,
    isSidePanelFull,
    toggleTerminal: useCallback(() => {
      const current = chatIdRef.current;
      setTerminalChatIds((chatIds) => withChat(chatIds, current, current !== null && !chatIds.has(current)));
    }, []),
    showTerminal: useCallback(() => setTerminalChatIds((chatIds) => withChat(chatIds, chatIdRef.current, true)), []),
    hideTerminal: useCallback(() => setTerminalChatIds((chatIds) => withChat(chatIds, chatIdRef.current, false)), []),
    resizeTerminal: setTerminalHeight,
    keepTerminalsFor: useCallback((chatIds: ReadonlySet<string>) => {
      closeTerminalsOutside(chatIds);
      setTerminalChatIds((openIds) =>
        [...openIds].every((id) => chatIds.has(id)) ? openIds : new Set([...openIds].filter((id) => chatIds.has(id))),
      );
    }, []),
    selectSidePanelView: setSidePanelView,
    openSidePanel: useCallback((view: SidePanelView) => {
      setSidePanelView(view);
      onOpenSidePanelRef.current();
    }, []),
    toggleSidePanelFull: useCallback(() => setIsSidePanelFull((isFull) => !isFull), []),
  };
}
