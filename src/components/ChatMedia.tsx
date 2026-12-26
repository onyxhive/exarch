import { useContext, useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { FileX, ImageOff, Maximize2, Play, VideoOff, type LucideIcon } from "lucide-react";
import { UNSUPPORTED_FILE_TEXT, type MediaKind } from "../chatMedia";
import { useChatMedia, useHasComeNear, useHeldScrollPlace } from "../useChatMedia";
import { Dialog } from "./Dialog";
import { StreamingMarkdownContext } from "./MarkdownCodeBlock";
import { cn, OUTLINE_BUTTON } from "./ui";

const PAGE_SANDBOX = "allow-scripts";
const SVG_TYPE = "image/svg+xml";
const FRAME_SIZES: Record<MediaKind, string> = {
  image: "aspect-video w-full max-w-142",
  video: "aspect-video w-full max-w-142",
  html: "h-96 w-full",
};
const FAILURE_ICONS: Record<MediaKind, LucideIcon> = { image: ImageOff, video: VideoOff, html: FileX };

const MEDIA_ROOT = "my-[13px] block";
const FRAME = "relative overflow-hidden rounded-(--pop-radius)";
const EMPTY_FRAME = cn(FRAME, "flex items-center justify-center bg-fill");
const FOCUS_OUTLINE = "outline-none focus-visible:outline-2 focus-visible:outline-ring";
const FRAME_BUTTON = cn(FOCUS_OUTLINE, "focus-visible:outline-offset-2");
const COVER_BUTTON = cn(
  FOCUS_OUTLINE,
  "absolute inset-0 z-10 cursor-pointer rounded-[inherit] focus-visible:-outline-offset-2",
);
const HAIRLINE = cn(
  "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit]",
  "after:shadow-[inset_0_0_0_1px_var(--line)]",
);
const CAPTION = "mt-1.5 block text-[13px] leading-[18px] font-normal tracking-normal text-soft";
const APPEAR = "transition-opacity duration-200 ease-fluid starting:opacity-0";
const CORNER_MARK = cn(
  "absolute top-2.5 right-2.5 flex size-7.5 items-center justify-center rounded-full bg-raised text-soft",
  "shadow-lift-btn transition-colors duration-150 group-hover/page:text-bright",
);
const PLAY_MARK = cn(
  "flex size-13 items-center justify-center rounded-full bg-raised text-bright shadow-lift-1",
  "transition-[background-color,transform] duration-150 ease-fluid group-hover/play:bg-raised-on",
  "group-active/play:scale-96",
);

function fileNameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

function labelOf(caption: string, path: string): string {
  return caption.trim() || fileNameOf(path);
}

function LoadingMark({ percent }: { percent: number | null }) {
  return (
    <span role="status" className="flex items-center gap-2 text-[13px] text-soft tabular-nums">
      <span aria-hidden className="spinner-ring" />
      <span className={cn(percent === null && "sr-only")}>{percent === null ? "Loading" : `${percent}%`}</span>
    </span>
  );
}

function LoadingFrame({ kind, percent = null }: { kind: MediaKind; percent?: number | null }) {
  return (
    <span className={cn(EMPTY_FRAME, FRAME_SIZES[kind])}>
      <LoadingMark percent={percent} />
    </span>
  );
}

interface MediaViewerProps {
  label: string;
  onClose: () => void;
  children: ReactNode;
}

function useBorrowedFocus(): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);
  return ref;
}

function MediaViewer({ label, onClose, children }: MediaViewerProps) {
  const viewerRef = useBorrowedFocus();

  function closeOnEscape(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  }

  return createPortal(
    <div
      ref={viewerRef}
      tabIndex={-1}
      className="outline-none"
      onKeyDown={closeOnEscape}
      onWheel={(event) => event.stopPropagation()}
    >
      <Dialog title={label} onClose={onClose} className="sm:max-w-6xl">
        <div className="px-5 pb-5">{children}</div>
      </Dialog>
    </div>,
    document.body,
  );
}

interface ShownMediaProps {
  blob: Blob;
  url: string;
  label: string;
  onBroken: () => void;
}

function ShownImage({ blob, url, label, onBroken }: ShownMediaProps) {
  const [isDrawn, setIsDrawn] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const mayLackOwnSize = blob.type === SVG_TYPE;
  return (
    <>
      {!isDrawn && <LoadingFrame kind="image" />}
      <button
        type="button"
        aria-label={`Open ${label}`}
        className={cn(
          FRAME_BUTTON,
          APPEAR,
          "max-w-full cursor-zoom-in rounded-(--pop-radius)",
          mayLackOwnSize && "w-full",
          isDrawn ? "block" : "hidden",
        )}
        onClick={() => setIsOpen(true)}
      >
        <img
          src={url}
          alt={label}
          className={cn(
            "block max-h-80 max-w-full rounded-(--pop-radius) bg-white",
            "outline -outline-offset-1 outline-(--line)",
          )}
          onLoad={() => setIsDrawn(true)}
          onError={onBroken}
        />
      </button>
      {isOpen && (
        <MediaViewer label={label} onClose={() => setIsOpen(false)}>
          <img src={url} alt={label} className="mx-auto max-h-[72vh] max-w-full rounded-lg bg-white" />
        </MediaViewer>
      )}
    </>
  );
}

interface VideoCardProps {
  label: string;
  isLoading: boolean;
  percent: number | null;
  onPlay: () => void;
}

function VideoCard({ label, isLoading, percent, onPlay }: VideoCardProps) {
  const progress = percent === null ? "" : ` ${percent}%`;
  return (
    <button
      type="button"
      aria-label={isLoading ? `Loading ${label}${progress}` : `Play ${label}`}
      aria-disabled={isLoading}
      className={cn(
        EMPTY_FRAME,
        FRAME_SIZES.video,
        FRAME_BUTTON,
        "group/play cursor-pointer aria-disabled:cursor-default",
      )}
      onClick={onPlay}
    >
      {isLoading ? (
        <LoadingMark percent={percent} />
      ) : (
        <span className={PLAY_MARK}>
          <Play aria-hidden fill="currentColor" className="ms-0.5 size-5" />
        </span>
      )}
    </button>
  );
}

function focusWhenNothingElseIs(video: HTMLVideoElement | null) {
  if (document.activeElement === document.body) video?.focus();
}

function ShownVideo({ url, label, onBroken }: Omit<ShownMediaProps, "blob">) {
  return (
    <video
      ref={focusWhenNothingElseIs}
      src={url}
      aria-label={label}
      controls
      autoPlay
      playsInline
      className={cn(FRAME, FRAME_SIZES.video, FRAME_BUTTON, "block bg-black")}
      onError={onBroken}
    />
  );
}

function usePageSource(blob: Blob): string | null {
  const [source, setSource] = useState<string | null>(null);
  useEffect(() => {
    let isCurrent = true;
    void blob.text().then((text) => isCurrent && setSource(text));
    return () => {
      isCurrent = false;
    };
  }, [blob]);
  return source;
}

function ShownPage({ blob, label }: { blob: Blob; label: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const source = usePageSource(blob);
  if (source === null) return <LoadingFrame kind="html" />;
  return (
    <span className={cn(FRAME, HAIRLINE, APPEAR, FRAME_SIZES.html, "group/page block bg-white")}>
      <iframe
        inert
        title={label}
        srcDoc={source}
        sandbox={PAGE_SANDBOX}
        className="pointer-events-none block size-full scheme-light"
      />
      <button
        type="button"
        aria-label={`Open ${label}`}
        className={COVER_BUTTON}
        onClick={() => setIsOpen(true)}
      >
        <span className={CORNER_MARK}>
          <Maximize2 aria-hidden className="size-3.5" />
        </span>
      </button>
      {isOpen && (
        <MediaViewer label={label} onClose={() => setIsOpen(false)}>
          <iframe
            title={label}
            srcDoc={source}
            sandbox={PAGE_SANDBOX}
            className="block h-[72vh] w-full rounded-lg bg-white scheme-light"
          />
        </MediaViewer>
      )}
    </span>
  );
}

interface FailedMediaProps {
  icon: LucideIcon;
  label: string;
  message: string;
  children?: ReactNode;
}

function FailedMedia({ icon: Icon, label, message, children }: FailedMediaProps) {
  return (
    <span className="flex max-w-142 items-center gap-3 rounded-(--pop-radius) bg-fill py-3 ps-4 pe-3">
      <Icon aria-hidden className="size-5 shrink-0 text-soft" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] leading-5 font-medium text-bright" title={label}>
          {label}
        </span>
        <span role="status" className="block text-[13px] leading-[18px] text-soft">
          {message}
        </span>
      </span>
      {children}
    </span>
  );
}

function RetryButton({ isRetrying, onRetry }: { isRetrying: boolean; onRetry: () => void }) {
  return (
    <button
      type="button"
      aria-disabled={isRetrying}
      className={cn(OUTLINE_BUTTON, "aria-disabled:cursor-default aria-disabled:opacity-45")}
      onClick={isRetrying ? undefined : onRetry}
    >
      Try again
    </button>
  );
}

export function UnsupportedMedia({ path, caption }: { path: string; caption: string }) {
  return (
    <span className={MEDIA_ROOT}>
      <FailedMedia icon={FileX} label={labelOf(caption, path)} message={UNSUPPORTED_FILE_TEXT} />
    </span>
  );
}

interface ChatMediaProps {
  path: string;
  kind: MediaKind;
  caption: string;
}

export function ChatMedia({ path, kind, caption }: ChatMediaProps) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const isStreaming = useContext(StreamingMarkdownContext) !== null;
  const hasComeNear = useHasComeNear(rootRef);
  const [isPlayRequested, setIsPlayRequested] = useState(false);
  const isRequested = kind === "video" ? isPlayRequested : hasComeNear;
  const { media, retry, markBroken } = useChatMedia(path, isRequested && !isStreaming);
  useHeldScrollPlace(rootRef);
  const label = labelOf(caption, path);
  const isRetrying = media.status === "loading" && media.isRetry;
  const percent = media.status === "loading" ? media.percent : null;

  function content() {
    if (media.status === "failed" || isRetrying) {
      const message = media.status === "failed" ? media.message : "Loading";
      return (
        <FailedMedia icon={FAILURE_ICONS[kind]} label={label} message={message}>
          <RetryButton isRetrying={isRetrying} onRetry={retry} />
        </FailedMedia>
      );
    }
    if (media.status !== "ready") {
      if (kind !== "video") return <LoadingFrame kind={kind} percent={percent} />;
      return (
        <VideoCard
          label={label}
          isLoading={isPlayRequested}
          percent={percent}
          onPlay={() => setIsPlayRequested(true)}
        />
      );
    }
    if (kind === "html") return <ShownPage blob={media.blob} label={label} />;
    if (kind === "video") return <ShownVideo url={media.url} label={label} onBroken={markBroken} />;
    return <ShownImage blob={media.blob} url={media.url} label={label} onBroken={markBroken} />;
  }

  const showsCaption = media.status !== "failed" && !isRetrying;
  return (
    <span ref={rootRef} data-chat-media={kind} className={MEDIA_ROOT}>
      {content()}
      {showsCaption && <span className={CAPTION}>{label}</span>}
    </span>
  );
}
