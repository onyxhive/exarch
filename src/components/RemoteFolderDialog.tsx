import { useState } from "react";
import { CornerLeftUp, Folder } from "lucide-react";
import { api } from "../api";
import { useLoaded } from "../useLoaded";
import { Dialog } from "./Dialog";
import { cn, GHOST_BUTTON, MENU_ITEM, PRIMARY_BUTTON } from "./ui";

const HOME_FOLDER_KEY = "~";

interface RemoteFolderDialogProps {
  machineName: string;
  onPick: (path: string) => void;
  onCancel: () => void;
}

export function RemoteFolderDialog({ machineName, onPick, onCancel }: RemoteFolderDialogProps) {
  const [path, setPath] = useState<string | null>(null);
  const listing = useLoaded(path ?? HOME_FOLDER_KEY, () => api.listFolders(path));
  const shown = listing.data;

  return (
    <Dialog title="Add project" description={`Pick a folder on ${machineName}`} onClose={onCancel}>
      <div className="px-5 pb-4">
        <p className="truncate text-sm text-soft" title={shown?.path}>
          {shown?.path ?? "Loading folders…"}
        </p>
        {listing.error && <p className="mt-1 text-sm text-bad">{listing.error}</p>}
        <ul className="mt-2 max-h-72 overflow-auto">
          {shown?.parent && (
            <li>
              <button type="button" className={cn(MENU_ITEM, "w-full")} onClick={() => setPath(shown.parent)}>
                <CornerLeftUp aria-hidden className="size-4" />
                Up one folder
              </button>
            </li>
          )}
          {shown?.folders.map((folder) => (
            <li key={folder.path}>
              <button type="button" className={cn(MENU_ITEM, "w-full")} onClick={() => setPath(folder.path)}>
                <Folder aria-hidden className="size-4" />
                <span className="truncate">{folder.name}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" className={GHOST_BUTTON} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className={PRIMARY_BUTTON}
            disabled={!shown || listing.isLoading}
            onClick={() => shown && onPick(shown.path)}
          >
            Add this folder
          </button>
        </div>
      </div>
    </Dialog>
  );
}
