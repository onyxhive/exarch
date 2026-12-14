import { useCallback, useEffect, useRef, useState } from "react";
import type { HiveClient } from "./client";
import { errorMessage, useHiveEvent, useHiveStatus } from "./connections";
import {
  EarlyEvents,
  exitLabel,
  inputChunks,
  pageCall,
  TERMINAL_EXITED,
  TERMINAL_OUTPUT,
  type GridSize,
  type OpenedTerminal,
  type TerminalExited,
  type TerminalOutput,
  type TerminalTarget,
} from "./terminalSession";

export type TerminalPhase = { kind: "starting" } | { kind: "live" } | { kind: "ended"; reason: string };

interface Attached {
  scrollback: string;
}

const LOST_WHILE_AWAY = "This terminal closed while the phone was away.";
const STARTING: TerminalPhase = { kind: "starting" };
const LIVE: TerminalPhase = { kind: "live" };

function ignore(): void {}

function resizeArgs(terminalId: string, size: GridSize): Record<string, unknown> {
  return { terminalId, cols: size.cols, rows: size.rows };
}

export function useTerminalSession(client: HiveClient, target: TerminalTarget, runInPage: (script: string) => void) {
  const status = useHiveStatus(client);
  const [phase, setPhase] = useState<TerminalPhase>(STARTING);
  const [isPageReady, setIsPageReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [startCount, setStartCount] = useState(0);
  const session = useRef<OpenedTerminal | null>(null);
  const size = useRef<GridSize | null>(null);
  const hasEnded = useRef(false);
  const early = useRef(new EarlyEvents());
  const targetKey = JSON.stringify(target);

  const end = useCallback((reason: string) => {
    session.current = null;
    hasEnded.current = true;
    setPhase({ kind: "ended", reason });
  }, []);

  useHiveEvent<TerminalOutput>(client, TERMINAL_OUTPUT, (output) => {
    if (early.current.isHolding) return early.current.addOutput(output);
    if (output.terminalId === session.current?.terminalId) runInPage(pageCall("write", output.data));
  });

  useHiveEvent<TerminalExited>(client, TERMINAL_EXITED, (exited) => {
    if (early.current.isHolding) return early.current.addExit(exited);
    if (exited.terminalId === session.current?.terminalId) end(exitLabel(exited.code));
  });

  const settle = useCallback(
    (terminal: OpenedTerminal, scrollback: string | null) => {
      session.current = terminal;
      const held = early.current.release(terminal.terminalId);
      if (scrollback === null) runInPage(pageCall("write", held.output));
      else runInPage(pageCall("reset", scrollback + held.output));
      if (held.exitCode === undefined) return setPhase(LIVE);
      end(exitLabel(held.exitCode));
    },
    [runInPage, end],
  );

  const fail = useCallback(
    (reason: string) => {
      early.current.release("");
      end(reason);
    },
    [end],
  );

  useEffect(() => {
    const opened = size.current;
    if (status !== "online" || !isPageReady || !opened || hasEnded.current) return;
    let isCurrent = true;
    const isAnswered = () => isCurrent && client.currentStatus() === "online";
    const existing = session.current;
    early.current.hold();
    if (existing) {
      client
        .call<Attached>("terminal_attach", { terminalId: existing.terminalId, reattachKey: existing.reattachKey })
        .then((attached) => {
          if (!isCurrent) return;
          settle(existing, attached.scrollback);
          client.call("terminal_resize", resizeArgs(existing.terminalId, size.current ?? opened)).catch(ignore);
        })
        .catch(() => isAnswered() && fail(LOST_WHILE_AWAY));
      return () => {
        isCurrent = false;
      };
    }
    client
      .call<OpenedTerminal>("terminal_open", { target: JSON.parse(targetKey), cols: opened.cols, rows: opened.rows })
      .then((terminal) => {
        if (!isCurrent) {
          client.call("terminal_close", { terminalId: terminal.terminalId }).catch(ignore);
          return;
        }
        setError(null);
        settle(terminal, null);
      })
      .catch((failure) => isAnswered() && fail(errorMessage(failure)));
    return () => {
      isCurrent = false;
    };
  }, [client, status, isPageReady, targetKey, startCount, settle, fail]);

  useEffect(
    () => () => {
      const terminal = session.current;
      session.current = null;
      if (terminal) client.call("terminal_close", { terminalId: terminal.terminalId }).catch(ignore);
    },
    [client],
  );

  const pageReady = useCallback((ready: GridSize) => {
    size.current = ready;
    setIsPageReady(true);
  }, []);

  const resized = useCallback(
    (resize: GridSize) => {
      size.current = resize;
      const terminal = session.current;
      if (terminal) client.call("terminal_resize", resizeArgs(terminal.terminalId, resize)).catch(ignore);
    },
    [client],
  );

  const sendInput = useCallback(
    (data: string) => {
      const terminal = session.current;
      if (!terminal) return;
      for (const chunk of inputChunks(data)) {
        client
          .call("terminal_write", { terminalId: terminal.terminalId, data: chunk })
          .catch((failure) => setError(errorMessage(failure)));
      }
    },
    [client],
  );

  const restart = useCallback(() => {
    runInPage(pageCall("reset", ""));
    hasEnded.current = false;
    setPhase(STARTING);
    setStartCount((count) => count + 1);
  }, [runInPage]);

  return { phase, error, pageReady, resized, sendInput, restart, clearError: () => setError(null) };
}
