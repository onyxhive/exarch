import { useCallback, useRef, useState } from "react";
import { clampedDrawerHeight } from "./components/TerminalDrawer";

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
  selectSidePanelView: (view: SidePanelView) => void;
  openSidePanel: (view: SidePanelView) => void;
  toggleSidePanelFull: () => void;
}

interface WorkbenchOptions {
  onOpenSidePanel: () => void;
}

export function useWorkbench({ onOpenSidePanel }: WorkbenchOptions): Workbench {
  const [isTerminalOpen, setIsTerminalOpen] = useState(false);
  const [terminalHeight, setTerminalHeight] = useState(() => clampedDrawerHeight(DEFAULT_TERMINAL_HEIGHT));
  const [sidePanelView, setSidePanelView] = useState<SidePanelView>("files");
  const [isSidePanelFull, setIsSidePanelFull] = useState(false);
  const onOpenSidePanelRef = useRef(onOpenSidePanel);
  onOpenSidePanelRef.current = onOpenSidePanel;

  return {
    isTerminalOpen,
    terminalHeight,
    sidePanelView,
    isSidePanelFull,
    toggleTerminal: useCallback(() => setIsTerminalOpen((isOpen) => !isOpen), []),
    showTerminal: useCallback(() => setIsTerminalOpen(true), []),
    hideTerminal: useCallback(() => setIsTerminalOpen(false), []),
    resizeTerminal: setTerminalHeight,
    selectSidePanelView: setSidePanelView,
    openSidePanel: useCallback((view: SidePanelView) => {
      setSidePanelView(view);
      onOpenSidePanelRef.current();
    }, []),
    toggleSidePanelFull: useCallback(() => setIsSidePanelFull((isFull) => !isFull), []),
  };
}
