import { useEffect, useRef, useState } from "react";
import {
  AudioQuality,
  IOSOutputFormat,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from "expo-audio";
import { File } from "expo-file-system";
import type { HiveClient } from "./client";
import { errorMessage, useHiveEvent } from "./connections";
import { IDLE_MIC, isMissingVoiceSupport, nextMicHold, type MicEffect, type MicHold, type MicInput } from "./micHold";
import { VOICE_STATUS_EVENT, type VoiceStatus } from "@desktop/voice";

const VOICE_MIME_TYPE = "audio/mp4";
const VOICE_SAMPLE_RATE = 16_000;
const VOICE_BIT_RATE = 32_000;
const ELAPSED_REFRESH_MS = 250;
const MICROPHONE_DENIED = "Allow microphone access in Settings to send voice messages";

const VOICE_RECORDING: RecordingOptions = {
  extension: ".m4a",
  sampleRate: VOICE_SAMPLE_RATE,
  numberOfChannels: 1,
  bitRate: VOICE_BIT_RATE,
  android: { outputFormat: "mpeg4", audioEncoder: "aac" },
  ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.MEDIUM },
  web: { mimeType: "audio/webm", bitsPerSecond: VOICE_BIT_RATE },
};

export interface VoiceUpload {
  audioBase64: string;
  mimeType: string;
}

export interface VoiceMessage {
  isSupported: boolean;
  hold: MicHold;
  elapsedMs: number;
  status: VoiceStatus | null;
  apply: (input: MicInput) => void;
}

function deleteRecording(uri: string) {
  try {
    new File(uri).delete();
  } catch {
    return;
  }
}

interface VoiceMessageOptions {
  client: HiveClient;
  isOnline: boolean;
  onError: (message: string) => void;
  deliver: (upload: VoiceUpload) => Promise<void>;
}

export function useVoiceMessage({ client, isOnline, onError, deliver }: VoiceMessageOptions): VoiceMessage {
  const recorder = useAudioRecorder(VOICE_RECORDING);
  const recorderState = useAudioRecorderState(recorder, ELAPSED_REFRESH_MS);
  const [hold, setHold] = useState<MicHold>(IDLE_MIC);
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  const [isSupported, setIsSupported] = useState(false);
  const holdRef = useRef<MicHold>(IDLE_MIC);
  const started = useRef<Promise<boolean>>(Promise.resolve(false));

  useHiveEvent<VoiceStatus>(client, VOICE_STATUS_EVENT, setStatus);

  useEffect(() => {
    if (!isOnline) return;
    let isCurrent = true;
    client.call<VoiceStatus>("voice_status").then(
      (current) => {
        if (!isCurrent) return;
        setStatus(current);
        setIsSupported(true);
      },
      () => isCurrent && setIsSupported(false),
    );
    return () => {
      isCurrent = false;
    };
  }, [client, isOnline]);

  function report(failure: unknown) {
    const message = errorMessage(failure);
    if (isMissingVoiceSupport(message)) setIsSupported(false);
    else onError(message);
  }

  function apply(input: MicInput) {
    const next = nextMicHold(holdRef.current, input);
    if (next.hold !== holdRef.current) {
      holdRef.current = next.hold;
      setHold(next.hold);
    }
    run(next.effect);
  }

  function run(effect: MicEffect) {
    if (effect === "startRecording") started.current = startRecording();
    if (effect === "discardRecording") void discardRecording();
    if (effect === "sendRecording") void sendRecording();
  }

  async function startRecording(): Promise<boolean> {
    client.call<VoiceStatus>("prepare_voice").then(setStatus, () => undefined);
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) throw new Error(MICROPHONE_DENIED);
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      return true;
    } catch (failure) {
      report(failure);
      apply({ kind: "cancel" });
      return false;
    }
  }

  async function stopRecording(): Promise<string | null> {
    if (!(await started.current)) return null;
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false });
    return recorder.uri;
  }

  async function discardRecording() {
    try {
      const uri = await stopRecording();
      if (uri) deleteRecording(uri);
    } catch (failure) {
      report(failure);
    }
  }

  async function sendRecording() {
    let uri: string | null = null;
    try {
      uri = await stopRecording();
      if (!uri) return;
      const audioBase64 = await new File(uri).base64();
      await deliver({ audioBase64, mimeType: VOICE_MIME_TYPE });
    } catch (failure) {
      report(failure);
    } finally {
      if (uri) deleteRecording(uri);
      apply({ kind: "sent" });
    }
  }

  return { isSupported, hold, elapsedMs: recorderState.durationMillis, status, apply };
}
