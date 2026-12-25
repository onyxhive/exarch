import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Check, Mic, Paperclip } from "lucide-react";
import { api } from "../api";
import { draftFor, EMPTY_DRAFT, saveDraft } from "../composerDrafts";
import { useComposerInsertions, withInsertion, type InsertionPlacement } from "../composerInsertions";
import { mentionTargetsOf } from "../mentions";
import { sendNeedsModifier } from "../preferences";
import { withoutTypedSpace } from "../spaceHold";
import { useSpaceToTalk, type VoiceDelivery } from "../useSpaceToTalk";
import { ACCEPTED_IMAGE_TYPES, isImageFile } from "../imageAttachments";
import type { ImageAttachment, Suggestion } from "../types";
import { findTrigger, matchSuggestions, type SuggestionSources } from "./composerTrigger";
import { ImageThumbnail } from "./ImageThumbnail";
import { useSendBlockedReason } from "../machines";
import { MentionText } from "./MentionText";
import { SuggestionList, suggestionOptionId } from "./SuggestionPopup";
import { cn, FOCUS_RING, ICON_BUTTON, MENU_POPUP } from "./ui";
import { useImageAttachments } from "./useImageAttachments";
import { VoiceIndicator } from "./VoiceIndicator";

interface ComposerProps {
  draftKey: string;
  placeholder: string;
  variant: "hero" | "reply";
  suggestionSources: SuggestionSources;
  onSubmit: (text: string, images: ImageAttachment[]) => Promise<boolean>;
  controls?: ReactNode;
  agentControls?: ReactNode;
  drawer?: ReactNode;
  footnote?: ReactNode;
  sendBlockedReason?: string;
  canSubmitEmpty?: boolean;
  submitLabel?: string;
  onStop?: () => void;
  voice?: VoiceTarget;
}

export type VoiceTarget = { kind: "chat"; chatId: string } | { kind: "prompt" };

const DEFAULT_SUBMIT_LABEL = "Send message";
const RELEASE_ACTIONS: Record<VoiceTarget["kind"], string> = { chat: "send", prompt: "insert" };
const ATTACH_IMAGES_LABEL = "Attach images";
const TALK_LABEL = "Talk";
const COMPOSER_TEXT = "text-[15px] leading-[23px] whitespace-pre-wrap break-words";
const COMPOSER_BUTTON = cn(ICON_BUTTON, "size-8");

export const COMPOSER_PLACEHOLDER = "Reply, @ for files, / for commands";
export const NEW_CHAT_PLACEHOLDER = "Say what to build, @ for files, / for commands";
export const APPROVAL_PLACEHOLDER = "Or say what to do instead";
export const RUNNING_PLACEHOLDER = "Add something for the next step";
export const QUESTION_PLACEHOLDER = "Type your own answer, or leave this blank to use the selected option";

function cycle(index: number, step: number, length: number): number {
  return (index + step + length) % length;
}

function ArrowUpGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 19V5.5M6 11l6-6 6 6"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function StopButton({ onStop }: { onStop: () => void }) {
  return (
    <button
      type="button"
      aria-label="Stop the agent"
      title="Stop"
      onClick={onStop}
      className={cn(
        "ms-1 flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-bright text-ink",
        "transition-[background-color,scale] duration-150 ease-fluid hover:bg-bright-on active:scale-96",
        FOCUS_RING,
      )}
    >
      <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
        <rect x="1.5" y="1.5" width="9" height="9" rx="2" />
      </svg>
    </button>
  );
}

function SuggestionsEmpty({ isMention }: { isMention: boolean }) {
  return (
    <div className="px-[9px] py-1.5">
      <p className="text-[12.5px] text-soft">
        {isMention ? "No matching files or folders." : "No matching command."}
      </p>
    </div>
  );
}

function AttachedDrawer({ children }: { children: ReactNode }) {
  return <div className="relative z-0 -mb-6 rounded-t-[24px] bg-tray pb-6 shadow-lift-1">{children}</div>;
}

function SuggestionPopover({ children }: { children: ReactNode }) {
  return (
    <div
      className={cn(
        MENU_POPUP,
        "absolute bottom-full left-0 z-30 mb-2 w-[380px] max-w-full origin-bottom-left",
        "transition-[opacity,scale] duration-[140ms,240ms] ease-fluid starting:scale-94 starting:opacity-0",
        "motion-reduce:transition-none",
      )}
    >
      {children}
    </div>
  );
}

export function Composer(props: ComposerProps) {
  const { draftKey, placeholder, variant, suggestionSources, onSubmit, controls, agentControls, drawer } = props;
  const { footnote, sendBlockedReason, canSubmitEmpty = false, submitLabel = DEFAULT_SUBMIT_LABEL, onStop } = props;
  const { voice } = props;
  const [initialDraft] = useState(() => draftFor(draftKey));
  const [text, setText] = useState(initialDraft.text);
  const [caret, setCaret] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [dismissedStart, setDismissedStart] = useState<number | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const latestText = useRef(text);
  latestText.current = text;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const listId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachments = useImageAttachments(initialDraft.images);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const spaceToTalk = useSpaceToTalk(voiceDeliveryFor(voice), removeTypedSpace);
  const [isTalkingByClick, setIsTalkingByClick] = useState(false);
  const isRecording = spaceToTalk?.phase.kind === "recording";

  useEffect(() => {
    saveDraft(draftKey, { text, images: attachments.images });
  }, [draftKey, text, attachments.images]);

  useComposerInsertions(draftKey, insertText);

  const mentionTargets = useMemo(() => mentionTargetsOf(suggestionSources.mentions), [suggestionSources]);
  const trigger = findTrigger(text, caret, suggestionSources);
  const suggestions = trigger ? matchSuggestions(trigger) : [];
  const isMenuOpen = trigger !== null && dismissedStart !== trigger.start;
  const hasSuggestions = suggestions.length > 0;
  const isListOpen = isMenuOpen && hasSuggestions;
  const highlighted = Math.min(activeIndex, suggestions.length - 1);
  const hasText = text.trim().length > 0;
  const hasImages = attachments.images.length > 0;
  const machineBlockedReason = useSendBlockedReason();
  const blockedReason = sendBlockedReason ?? machineBlockedReason;
  const canSubmit = (hasText || hasImages || canSubmitEmpty) && blockedReason === undefined && !isSubmitting;
  const showsStop = !hasText && !hasImages && !canSubmitEmpty;

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
    if (pendingCaret.current === null) return;
    input.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  }, [text]);

  function insertText(inserted: string, placement: InsertionPlacement = "inline") {
    const next = withInsertion(inputRef.current?.value ?? text, inserted, placement);
    pendingCaret.current = next.length;
    setText(next);
    setCaret(next.length);
    inputRef.current?.focus();
  }

  async function insertSpokenText() {
    const spoken = (await api.transcribeVoiceRecording()).text.trim();
    if (spoken) insertText(spoken);
  }

  function voiceDeliveryFor(target: VoiceTarget | undefined): VoiceDelivery | undefined {
    if (!target) return undefined;
    if (target.kind === "prompt") return insertSpokenText;
    return () => api.sendVoiceRecording(target.chatId);
  }

  function removeTypedSpace() {
    const input = inputRef.current;
    if (!input) return;
    const next = withoutTypedSpace(input.value, input.selectionStart);
    pendingCaret.current = next.caret;
    setText(next.text);
    setCaret(next.caret);
  }

  function toggleTalking() {
    if (!spaceToTalk) return;
    setIsTalkingByClick(!isRecording);
    spaceToTalk.toggleRecording();
    inputRef.current?.focus();
  }

  function syncCaret() {
    setCaret(inputRef.current?.selectionStart ?? 0);
  }

  function pick(suggestion: Suggestion) {
    if (!trigger) return;
    const inserted = suggestion.kind === "folder" ? suggestion.value : `${suggestion.value} `;
    const nextCaret = trigger.start + inserted.length;
    pendingCaret.current = nextCaret;
    setText(text.slice(0, trigger.start) + inserted + text.slice(caret));
    setCaret(nextCaret);
    setActiveIndex(0);
    inputRef.current?.focus();
  }

  function attachFiles(files: FileList | null) {
    if (files && files.length > 0) void attachments.add([...files]);
  }

  function pasteImages(event: ClipboardEvent<HTMLTextAreaElement>) {
    const images = [...event.clipboardData.files].filter(isImageFile);
    if (images.length === 0) return;
    event.preventDefault();
    void attachments.add(images);
  }

  function hasDraggedFiles(event: DragEvent) {
    return event.dataTransfer.types.includes("Files");
  }

  function allowFileDrop(event: DragEvent<HTMLDivElement>) {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    setIsDraggingFiles(true);
  }

  function dropFiles(event: DragEvent<HTMLDivElement>) {
    setIsDraggingFiles(false);
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    attachFiles(event.dataTransfer.files);
  }

  async function submit() {
    if (!canSubmit) return;
    const submittedText = text;
    setIsSubmitting(true);
    const isSent = await onSubmit(submittedText.trim(), attachments.images).finally(() => setIsSubmitting(false));
    if (!isSent) return;
    const typedSince = latestText.current.startsWith(submittedText)
      ? latestText.current.slice(submittedText.length).trimStart()
      : latestText.current;
    saveDraft(draftKey, { ...EMPTY_DRAFT, text: typedSince });
    attachments.clear();
    setText(typedSince);
    setCaret(typedSince.length);
  }

  function menuActions(): Record<string, () => void> {
    if (!trigger || !isMenuOpen) return {};
    const dismiss = { Escape: () => setDismissedStart(trigger.start) };
    if (!hasSuggestions) return dismiss;
    return {
      ...dismiss,
      ArrowDown: () => setActiveIndex(cycle(highlighted, 1, suggestions.length)),
      ArrowUp: () => setActiveIndex(cycle(highlighted, -1, suggestions.length)),
      Tab: () => pick(suggestions[highlighted]),
      Enter: () => pick(suggestions[highlighted]),
    };
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (spaceToTalk?.handleKeyDown(event)) return;
    const menuAction = event.shiftKey ? undefined : menuActions()[event.key];
    if (menuAction) {
      event.preventDefault();
      menuAction();
      return;
    }
    if (event.key !== "Enter" || event.shiftKey || event.altKey) return;
    const hasModifier = event.metaKey || event.ctrlKey;
    if (hasModifier !== sendNeedsModifier(text)) return;
    event.preventDefault();
    void submit();
  }

  const suggestionMenu = hasSuggestions ? (
    <SuggestionList
      id={listId}
      suggestions={suggestions}
      query={trigger?.query ?? ""}
      activeIndex={highlighted}
      onPick={pick}
      onHighlight={setActiveIndex}
    />
  ) : (
    <SuggestionsEmpty isMention={trigger?.source === suggestionSources.mentions} />
  );
  const releaseAction = voice ? RELEASE_ACTIONS[voice.kind] : "";
  const clickHint = isTalkingByClick ? `Click the check to ${releaseAction}` : undefined;

  return (
    <div className="relative mx-auto w-full max-w-(--chat-content-max-width)">
      {isMenuOpen && <SuggestionPopover>{suggestionMenu}</SuggestionPopover>}
      {drawer && <AttachedDrawer>{drawer}</AttachedDrawer>}
      <div
        className={cn(
          "relative z-10 rounded-[24px] bg-composer shadow-lift-1 transition-shadow duration-150",
          isDraggingFiles && "shadow-[var(--lift-1),0_0_0_2px_var(--call)]",
        )}
        onDragOver={allowFileDrop}
        onDragLeave={() => setIsDraggingFiles(false)}
        onDrop={dropFiles}
      >
        {spaceToTalk && voice && <VoiceIndicator voice={spaceToTalk} releaseAction={releaseAction} hint={clickHint} />}
        {(hasImages || attachments.problem) && (
          <div className="flex flex-col gap-1.5 px-4.5 pt-3.5">
            {hasImages && (
              <div className="flex flex-wrap gap-2">
                {attachments.images.map((image, index) => (
                  <ImageThumbnail
                    key={index}
                    image={image}
                    className="size-14"
                    onRemove={() => attachments.remove(index)}
                  />
                ))}
              </div>
            )}
            {attachments.problem && (
              <p role="alert" className="text-[12.5px] text-bad">
                {attachments.problem}
              </p>
            )}
          </div>
        )}
        <div className="relative px-4.5 pt-3.5 pb-0.5">
          <div className="relative max-h-46 overflow-y-auto">
            <div aria-hidden className={cn(COMPOSER_TEXT, "pointer-events-none absolute inset-0 text-bright")}>
              <MentionText text={text} targets={mentionTargets} />
            </div>
            <textarea
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              ref={inputRef}
              rows={variant === "hero" ? 2 : 1}
              value={text}
              placeholder={placeholder}
              aria-label={placeholder}
              aria-autocomplete="list"
              aria-controls={isListOpen ? listId : undefined}
              aria-activedescendant={isListOpen ? suggestionOptionId(listId, highlighted) : undefined}
              autoFocus
              onChange={(event) => {
                setText(event.target.value);
                setCaret(event.target.selectionStart);
                setActiveIndex(0);
              }}
              onSelect={syncCaret}
              onKeyDown={handleKeyDown}
              onKeyUp={spaceToTalk?.handleKeyUp}
              onBlur={spaceToTalk?.handleBlur}
              onPaste={pasteImages}
              className={cn(
                COMPOSER_TEXT,
                "relative block w-full resize-none overflow-hidden bg-transparent text-transparent caret-bright",
                "outline-none placeholder:text-dim",
                variant === "hero" && "min-h-11.5",
              )}
            />
          </div>
        </div>
        <div className="@container flex min-w-0 items-center gap-1 ps-2.5 pe-[9px] pt-2 pb-[9px]">
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <button
              type="button"
              aria-label={ATTACH_IMAGES_LABEL}
              title={ATTACH_IMAGES_LABEL}
              className={COMPOSER_BUTTON}
              onClick={() => fileInputRef.current?.click()}
            >
              <Paperclip />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_IMAGE_TYPES.join(",")}
              multiple
              hidden
              onChange={(event) => {
                attachFiles(event.target.files);
                event.target.value = "";
              }}
            />
            {controls}
          </div>
          <div className="flex min-w-0 items-center">{agentControls}</div>
          {spaceToTalk && (
            <button
              type="button"
              aria-label={isRecording ? `Stop and ${releaseAction}` : TALK_LABEL}
              title={isRecording ? `Stop and ${releaseAction}` : `${TALK_LABEL}, or hold Space`}
              aria-pressed={isRecording}
              disabled={spaceToTalk.phase.kind === "sending"}
              className={COMPOSER_BUTTON}
              onClick={toggleTalking}
            >
              {isRecording ? <Check strokeWidth={2.2} /> : <Mic strokeWidth={1.8} />}
            </button>
          )}
          {onStop && showsStop ? (
            <StopButton onStop={onStop} />
          ) : (
            <span className="inline-flex" title={blockedReason ?? submitLabel}>
              <button
                type="button"
                aria-label={submitLabel}
                disabled={!canSubmit}
                onClick={() => void submit()}
                className={cn(
                  "relative ms-1 flex size-8 items-center justify-center rounded-full bg-control text-soft",
                  "transition-[background-color,color,scale] duration-150 ease-fluid enabled:cursor-pointer",
                  "enabled:bg-call enabled:text-on-call enabled:active:scale-96",
                  FOCUS_RING,
                )}
              >
                <ArrowUpGlyph />
              </button>
            </span>
          )}
        </div>
      </div>
      {machineBlockedReason && (
        <p role="status" className="px-3 pt-1.5 text-[12.5px] text-soft">
          {machineBlockedReason}, your message will wait here
        </p>
      )}
      {footnote}
    </div>
  );
}
