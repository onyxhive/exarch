import { useState } from "react";
import { Keyboard } from "react-native";
import type { ImageAttachment } from "@desktop/types";
import type { HiveClient } from "@/hive/client";
import { usePhotoAttachments } from "@/hive/photoAttachments";
import { useChatDraft } from "@/hive/useChatDraft";
import { lightHaptic } from "../haptics";
import { useHoldSlide } from "../slideContext";
import type { AskItem } from "./AskPanel";
import { Composer, type ComposerLayout, type MainAction } from "./Composer";
import { useSpokenText } from "./useSpokenText";

interface ChatComposerProps {
  client: HiveClient;
  chatId: string;
  ask: AskItem | null;
  isFocused: boolean;
  isOnline: boolean;
  canPost: boolean;
  isRunning: boolean;
  setupLabel: string;
  onFocusChange: (isFocused: boolean) => void;
  onSend: (text: string, photos: readonly ImageAttachment[]) => Promise<boolean>;
  onStop: () => void;
  onSetup: () => void;
  onProblem: (message: string) => void;
}

const OFFLINE_HINT = "Offline, you can still write";

function placeholderFor(ask: AskItem | null, isOnline: boolean): string {
  if (!isOnline) return OFFLINE_HINT;
  if (!ask) return "Reply";
  return ask.kind === "question" ? "Or answer in your own words" : "Or say what to do instead";
}

export function ChatComposer({
  client,
  chatId,
  ask,
  isFocused,
  isOnline,
  canPost,
  isRunning,
  setupLabel,
  onFocusChange,
  onSend,
  onStop,
  onSetup,
  onProblem,
}: ChatComposerProps) {
  const { text, setText } = useChatDraft(client, chatId);
  const attachments = usePhotoAttachments(onProblem);
  const voice = useSpokenText({ client, isOnline, text, setText, onError: onProblem });
  useHoldSlide(voice.hold.phase === "recording");
  const [isStopping, setIsStopping] = useState(false);
  if (isStopping && !isRunning) setIsStopping(false);

  const photos = ask ? [] : attachments.photos;
  const hasDraft = text.trim() !== "" || photos.length > 0;
  const isOpen = isFocused || hasDraft || attachments.isPreparing;
  const layout: ComposerLayout = ask ? "asking" : isOpen ? "open" : "closed";
  const canStop = isRunning && !hasDraft && isOnline;
  const mainAction: MainAction = canStop ? (isStopping ? "busy" : "stop") : "send";

  async function submit() {
    if (!hasDraft || !canPost || attachments.isPreparing) return;
    const message = text.trim();
    lightHaptic();
    setText("");
    if (!ask) attachments.clear();
    Keyboard.dismiss();
    if (!(await onSend(message, photos))) setText(message);
  }

  function stop() {
    lightHaptic();
    setIsStopping(true);
    onStop();
  }

  return (
    <Composer
      layout={layout}
      text={text}
      placeholder={placeholderFor(ask, isOnline)}
      setupLabel={setupLabel}
      attachments={attachments}
      voice={voice}
      mainAction={mainAction}
      canSend={hasDraft && canPost && !attachments.isPreparing}
      isOnline={isOnline}
      onText={setText}
      onFocus={() => onFocusChange(true)}
      onBlur={() => onFocusChange(false)}
      onSetup={onSetup}
      onSend={() => void submit()}
      onStop={stop}
    />
  );
}
