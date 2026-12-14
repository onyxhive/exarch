import { useState } from "react";
import { api, type RemoteStatus } from "../api";
import { useLoaded } from "../useLoaded";
import { CopyButton } from "./CopyButton";
import { SettingsRow, SettingsSection, Switch } from "./settingsControls";
import { GHOST_BUTTON } from "./ui";

const REMOTE_ACCESS_DESCRIPTION = "Lets the Onyx Hive phone app run chats on this Mac over Tailscale.";
const OWNER_DEVICES_DESCRIPTION =
  "Your Tailscale devices can connect without a token. Type this name in the phone app.";
const ADDRESS_DESCRIPTION = "Enter this address in the phone app.";
const TOKEN_PREVIEW_LENGTH = 8;

function CopyableValue({ label, shown, value }: { label: string; shown: string; value: string }) {
  return (
    <>
      <code className="font-mono text-xs text-muted-foreground">{shown}</code>
      <CopyButton text={value} label={label} variant="code" />
    </>
  );
}

function ProblemText({ problem }: { problem: string }) {
  return (
    <span role="alert" className="text-error-foreground">
      {problem}
    </span>
  );
}

export function RemoteAccessSection() {
  const loaded = useLoaded("remote-status", api.remoteStatus);
  const [changed, setChanged] = useState<RemoteStatus | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const status = changed ?? loaded.data;

  async function apply(change: () => Promise<RemoteStatus>) {
    if (isBusy) return;
    setIsBusy(true);
    try {
      setChanged(await change());
      setFailure(null);
    } catch (error) {
      setFailure(String(error));
    } finally {
      setIsBusy(false);
    }
  }

  const problem = failure ?? status?.error ?? loaded.error;
  const shortMachineName = status?.machineName?.split(".")[0];
  const phoneAddress = shortMachineName || status?.address;
  return (
    <SettingsSection title="Remote access">
      <SettingsRow
        title="Remote access"
        description={problem ? <ProblemText problem={problem} /> : REMOTE_ACCESS_DESCRIPTION}
        control={
          <Switch
            label="Remote access"
            isChecked={status?.isEnabled ?? false}
            onChange={(isChecked) => void apply(() => api.setRemoteEnabled(isChecked))}
          />
        }
      />
      {phoneAddress && (
        <SettingsRow
          title="Address"
          description={status?.ownerLogin ? OWNER_DEVICES_DESCRIPTION : ADDRESS_DESCRIPTION}
          control={<CopyableValue label="Copy address" shown={phoneAddress} value={phoneAddress} />}
        />
      )}
      {status?.token && (
        <SettingsRow
          title="Token (for devices outside your account)"
          description="Rotating the token signs out every phone that uses it."
          control={
            <>
              <CopyableValue
                label="Copy token"
                shown={`${status.token.slice(0, TOKEN_PREVIEW_LENGTH)}…`}
                value={status.token}
              />
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void apply(api.rotateRemoteToken)}
                className={GHOST_BUTTON}
              >
                Rotate
              </button>
            </>
          }
        />
      )}
    </SettingsSection>
  );
}
