import { useState } from "react";
import { api, type RemoteStatus } from "../api";
import { useLoaded } from "../useLoaded";
import { SettingsRow, SettingsSection, SMALL_BUTTON, Switch } from "./settingsControls";
import { cn, GHOST_BUTTON, OUTLINE_BUTTON } from "./ui";
import { useCopyToClipboard } from "./useCopyToClipboard";

const REMOTE_ACCESS_DESCRIPTION = "The Exarch phone app and your other Macs run chats here over Tailscale";
const OWNER_DEVICES_DESCRIPTION = "Your Tailscale devices connect without a token. Type this name in the phone app";
const ADDRESS_DESCRIPTION = "Enter this address in the phone app";
const TOKEN_DESCRIPTION = "For devices outside your Tailscale account. Rotating it signs out every phone that uses it";
const TOKEN_PREVIEW_LENGTH = 8;

function CopyValueButton({ label, value }: { label: string; value: string }) {
  const { isCopied, copy } = useCopyToClipboard();
  return (
    <button type="button" aria-label={label} onClick={() => copy(value)} className={cn(OUTLINE_BUTTON, SMALL_BUTTON)}>
      <span aria-live="polite">{isCopied ? "Copied" : "Copy"}</span>
    </button>
  );
}

function ProblemText({ problem }: { problem: string }) {
  return (
    <span role="alert" className="text-bad [overflow-wrap:anywhere]">
      {problem}
    </span>
  );
}

function MonoValue({ children }: { children: string }) {
  return <span className="font-mono text-[12.5px] text-soft [overflow-wrap:anywhere]">{children}</span>;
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
    <SettingsSection>
      <SettingsRow
        title="Let other devices connect"
        description={problem ? <ProblemText problem={problem} /> : REMOTE_ACCESS_DESCRIPTION}
        control={
          <Switch
            label="Let other devices connect"
            isChecked={status?.isEnabled ?? false}
            onChange={(isChecked) => void apply(() => api.setRemoteEnabled(isChecked))}
          />
        }
      />
      {phoneAddress && (
        <SettingsRow
          title="This Mac's address"
          description={
            <>
              <MonoValue>{phoneAddress}</MonoValue>
              <span className="block">{status?.ownerLogin ? OWNER_DEVICES_DESCRIPTION : ADDRESS_DESCRIPTION}</span>
            </>
          }
          control={<CopyValueButton label="Copy address" value={phoneAddress} />}
        />
      )}
      {status?.token && (
        <SettingsRow
          title="Token"
          description={
            <>
              <MonoValue>{`${status.token.slice(0, TOKEN_PREVIEW_LENGTH)}…`}</MonoValue>
              <span className="block">{TOKEN_DESCRIPTION}</span>
            </>
          }
          control={
            <>
              <CopyValueButton label="Copy token" value={status.token} />
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void apply(api.rotateRemoteToken)}
                className={cn(GHOST_BUTTON, SMALL_BUTTON)}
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
