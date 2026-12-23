import { useState } from "react";
import { Folder, X } from "lucide-react";
import type { Project } from "../types";
import { cn, DANGER_BUTTON, GHOST_BUTTON, ICON_BUTTON } from "./ui";

const SMALL_GHOST = cn(GHOST_BUTTON, "h-7 px-3 text-[13px]");
const SMALL_DANGER = cn(DANGER_BUTTON, "h-7 px-3 text-[13px]");

interface WorkspaceProjectRowProps {
  project: Project;
  onRemove: (projectId: string) => void;
}

export function WorkspaceProjectRow({ project, onRemove }: WorkspaceProjectRowProps) {
  const [isConfirming, setIsConfirming] = useState(false);

  return (
    <li className="flex min-w-0 flex-col">
      <div className="group/project flex h-8 min-w-0 items-center gap-2 rounded-menu-item px-2 transition-colors duration-150 hover:bg-hover">
        <Folder className="size-3.5 shrink-0 text-soft" />
        <span className="shrink-0 text-[13px] font-medium text-text">{project.name}</span>
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-dim" title={project.path}>
          {project.path}
        </span>
        <button
          type="button"
          className={cn(
            ICON_BUTTON,
            "size-6 opacity-0 group-hover/project:opacity-100 focus-visible:opacity-100 [&_svg]:size-3.5",
          )}
          aria-label={`Remove ${project.name}`}
          title="Remove from workspace"
          onClick={() => setIsConfirming(true)}
        >
          <X />
        </button>
      </div>
      {isConfirming && (
        <div role="alertdialog" aria-label={`Remove ${project.name}`} className="flex flex-col gap-2 px-2 py-2">
          <p className="text-[13px] text-soft">
            Remove {project.name} from this workspace? The folder on disk stays.
          </p>
          <div className="flex justify-end gap-1.5">
            <button type="button" className={SMALL_GHOST} onClick={() => setIsConfirming(false)}>
              Cancel
            </button>
            <button type="button" className={SMALL_DANGER} onClick={() => onRemove(project.id)}>
              Remove
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
