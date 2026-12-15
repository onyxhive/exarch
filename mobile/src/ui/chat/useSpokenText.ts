import { useEffect, useRef } from "react";
import { withInsertion } from "@desktop/composerInsertions";
import type { Transcript } from "@desktop/voice";
import type { HiveClient } from "@/hive/client";
import { useVoiceMessage, type VoiceUpload } from "@/hive/voiceMessage";

interface SpokenTextInput {
  client: HiveClient;
  isOnline: boolean;
  text: string;
  setText: (text: string) => void;
  onError: (message: string) => void;
}

export function useSpokenText({ client, isOnline, text, setText, onError }: SpokenTextInput) {
  const latestText = useRef(text);
  useEffect(() => {
    latestText.current = text;
  }, [text]);

  async function writeDown(upload: VoiceUpload) {
    const spoken = (await client.call<Transcript>("transcribe_audio", { ...upload })).text.trim();
    if (spoken) setText(withInsertion(latestText.current, spoken));
  }

  return useVoiceMessage({ client, isOnline, onError, deliver: writeDown });
}
