import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { Toast } from "../types";
import { cn, FOCUS_RING, ICON_BUTTON, OUTLINE_BUTTON } from "./ui";

const TOAST_LIFETIME_MS = 3000;
const UNDO_LIFETIME_MS = 5000;

export interface UndoNotice {
  id: string;
  message: string;
  onUndo: () => void;
}

interface ToastsProps {
  toasts: Toast[];
  undo?: UndoNotice | null;
  onOpen: (toast: Toast) => void;
  onDismiss: (toastId: string) => void;
  onUndoExpire?: () => void;
}

interface ToastCardProps {
  toast: Toast;
  onOpen: (toast: Toast) => void;
  onDismiss: (toastId: string) => void;
}

const ENTER_MOTION = cn(
  "transition-[opacity,translate] duration-250 ease-fluid starting:translate-y-2 starting:opacity-0",
  "motion-reduce:transition-opacity motion-reduce:starting:translate-y-0",
);

function useLifetime(lifetimeMs: number, onExpire: () => void, key: string) {
  const [isHeld, setIsHeld] = useState(false);

  useEffect(() => {
    if (isHeld) return;
    const timer = window.setTimeout(onExpire, lifetimeMs);
    return () => window.clearTimeout(timer);
  }, [isHeld, key]);

  return { onMouseEnter: () => setIsHeld(true), onMouseLeave: () => setIsHeld(false) };
}

function ToastCard({ toast, onOpen, onDismiss }: ToastCardProps) {
  const hold = useLifetime(TOAST_LIFETIME_MS, () => onDismiss(toast.id), toast.id);
  const isError = toast.tone === "error";

  return (
    <div
      {...hold}
      className={cn(
        "pointer-events-auto relative flex items-start gap-1 rounded-row bg-float p-1 shadow-lift-2",
        ENTER_MOTION,
      )}
    >
      <button
        type="button"
        onClick={() => onOpen(toast)}
        className={cn(
          "flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 rounded-menu-item px-2.5 py-2 text-left",
          "transition-colors duration-150 hover:bg-float-on",
          FOCUS_RING,
        )}
      >
        <span className={cn("font-semibold [overflow-wrap:anywhere]", isError ? "text-bad" : "text-bright")}>
          {toast.headline}
        </span>
        {toast.detail && <span className="line-clamp-2 text-[13px] text-soft [overflow-wrap:anywhere]">{toast.detail}</span>}
      </button>
      <button type="button" className={cn(ICON_BUTTON, "mt-1 me-1 size-7")} aria-label="Dismiss" onClick={() => onDismiss(toast.id)}>
        <X />
      </button>
    </div>
  );
}

function UndoPill({ undo, onExpire }: { undo: UndoNotice; onExpire: () => void }) {
  const hold = useLifetime(UNDO_LIFETIME_MS, onExpire, undo.id);

  return (
    <div
      {...hold}
      role="status"
      className={cn(
        "pointer-events-auto flex h-10 items-center gap-2 rounded-full bg-float ps-4 pe-1.25 font-medium text-bright",
        "shadow-lift-2",
        ENTER_MOTION,
      )}
    >
      <span className="min-w-0 flex-1 truncate">{undo.message}</span>
      <button
        type="button"
        onClick={() => {
          undo.onUndo();
          onExpire();
        }}
        className={OUTLINE_BUTTON}
      >
        Undo
      </button>
    </div>
  );
}

export function Toasts({ toasts, undo, onOpen, onDismiss, onUndoExpire }: ToastsProps) {
  return (
    <>
      <div
        role="region"
        aria-label="Alerts"
        aria-live="polite"
        className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-88 max-w-[calc(100vw-2rem)] flex-col gap-2 text-[13.5px]"
      >
        {toasts.map((toast) => (
          <ToastCard key={toast.id} toast={toast} onOpen={onOpen} onDismiss={onDismiss} />
        ))}
      </div>
      <div
        aria-live="polite"
        className={cn(
          "pointer-events-none fixed bottom-[calc(var(--float-gap)+3.5rem)] left-[calc(var(--float-gap)+0.625rem)] z-50",
          "w-[min(calc(var(--sidebar-width)-1.25rem),calc(100vw-2rem))] text-[13.5px]",
        )}
      >
        {undo && <UndoPill key={undo.id} undo={undo} onExpire={() => onUndoExpire?.()} />}
      </div>
    </>
  );
}
