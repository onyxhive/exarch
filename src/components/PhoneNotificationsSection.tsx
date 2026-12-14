import { useState } from "react";
import { api, type Settings } from "../api";
import {
  isToggleOn,
  PHONE_NOTIFICATIONS_SETTING,
  PHONE_NOTIFICATIONS_TOKEN_SETTING,
  PHONE_NOTIFICATIONS_URL_SETTING,
} from "../preferences";
import { SettingsRow, SettingsSection, Switch } from "./settingsControls";
import { cn, GHOST_BUTTON, TEXT_INPUT } from "./ui";

const PHONE_NOTIFICATIONS_DESCRIPTION =
  "Sends a notification through your ntfy server when a chat needs you, finishes or fails. " +
  "Tapping it opens the chat in the phone app while remote access is on.";
const SERVER_DESCRIPTION = "The ntfy topic URL the ntfy phone app subscribes to.";
const TOKEN_DESCRIPTION = "An ntfy access token that may publish to the topic.";
const TEST_SENT = "Test notification sent.";

interface PhoneNotificationsSectionProps {
  settings: Settings;
  onRemember: (key: string, value: string) => void;
}

interface SavedInputProps {
  label: string;
  type: "url" | "password";
  placeholder: string;
  saved: string;
  onSave: (value: string) => void;
}

function SavedInput({ label, type, placeholder, saved, onSave }: SavedInputProps) {
  const [draft, setDraft] = useState(saved);

  function save() {
    const value = draft.trim();
    if (value !== saved) onSave(value);
  }

  return (
    <input
      type={type}
      aria-label={label}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      placeholder={placeholder}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
      className={cn(TEXT_INPUT, "w-72 font-mono text-xs")}
    />
  );
}

function TestOutcome({ outcome }: { outcome: string }) {
  return (
    <span role="status" className="text-muted-foreground">
      {outcome}
    </span>
  );
}

export function PhoneNotificationsSection({ settings, onRemember }: PhoneNotificationsSectionProps) {
  const [outcome, setOutcome] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  async function sendTest() {
    setIsSending(true);
    try {
      await api.sendTestPhoneNotification();
      setOutcome(TEST_SENT);
    } catch (error) {
      setOutcome(String(error));
    } finally {
      setIsSending(false);
    }
  }

  return (
    <SettingsSection title="Phone notifications">
      <SettingsRow
        title="Phone notifications"
        description={PHONE_NOTIFICATIONS_DESCRIPTION}
        control={
          <Switch
            label="Phone notifications"
            isChecked={isToggleOn(settings, PHONE_NOTIFICATIONS_SETTING, false)}
            onChange={(isChecked) => onRemember(PHONE_NOTIFICATIONS_SETTING, String(isChecked))}
          />
        }
      />
      <SettingsRow
        title="Server"
        description={SERVER_DESCRIPTION}
        control={
          <SavedInput
            label="ntfy topic URL"
            type="url"
            placeholder="https://ntfy.example/topic"
            saved={settings[PHONE_NOTIFICATIONS_URL_SETTING] ?? ""}
            onSave={(url) => onRemember(PHONE_NOTIFICATIONS_URL_SETTING, url)}
          />
        }
      />
      <SettingsRow
        title="Access token"
        description={TOKEN_DESCRIPTION}
        control={
          <SavedInput
            label="ntfy access token"
            type="password"
            placeholder="tk_…"
            saved={settings[PHONE_NOTIFICATIONS_TOKEN_SETTING] ?? ""}
            onSave={(token) => onRemember(PHONE_NOTIFICATIONS_TOKEN_SETTING, token)}
          />
        }
      />
      <SettingsRow
        title="Send a test"
        description={outcome ? <TestOutcome outcome={outcome} /> : "Checks the server and token right now."}
        control={
          <button type="button" disabled={isSending} onClick={() => void sendTest()} className={GHOST_BUTTON}>
            Send test
          </button>
        }
      />
    </SettingsSection>
  );
}
