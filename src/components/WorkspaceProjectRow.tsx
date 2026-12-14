import { useState } from "react";
import { Folder, X } from "lucide-react";
import type { Project } from "../types";
import { cn, GHOST_BUTTON, ICON_BUTTON, PRIMARY_BUTTON } from "./ui";

const SMALL_GHOST = cn(GHOST_BUTTON, "h-7 px-2.5 text-xs");
const SMALL_PRIMARY = cn(PRIMARY_BUTTON, "h-7 px-2.5 text-xs");

interface WorkspaceProjectRowProps {
  project: Project;
  onRemove: (projectId: string) => void;
}

export function WorkspaceProjectRow({ project, onRemove }: WorkspaceProjectRowProps) {
  const [isConfirming, setIsConfirming] = useState(false);

  return (
    <li className="flex min-w-0 flex-col">
      <div className="group/project flex h-7 min-w-0 items-center gap-2 rounded-sm px-1.5 hover:bg-accent">
        <Folder className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="shrink-0 text-xs font-medium">{project.name}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={project.path}>
          {project.path}
        </span>
        <button
          type="button"
          className={cn(ICON_BUTTON, "size-5 opacity-0 group-hover/project:opacity-100 [&_svg]:size-3")}
          aria-label={`Remove ${project.name}`}
          title="Remove from workspace"
          onClick={() => setIsConfirming(true)}
        >
          <X />
        </button>
      </div>
      {isConfirming && (
        <div role="alertdialog" aria-label={`Remove ${project.name}`} className="flex flex-col gap-1.5 px-1.5 py-1.5">
          <p className="text-xs text-muted-foreground">
            Remove {project.name} from this workspace? The folder on disk stays.
          </p>
          <div className="flex justify-end gap-1.5">
            <button type="button" className={SMALL_GHOST} onClick={() => setIsConfirming(false)}>
              Cancel
            </button>
            <button type="button" className={SMALL_PRIMARY} onClick={() => onRemove(project.id)}>
              Remove
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
