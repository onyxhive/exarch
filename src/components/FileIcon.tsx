import { File, Folder } from "lucide-react";
import { cn } from "./ui";

const TREE_ICON = "size-4 shrink-0 text-dim";
const TREE_ICON_STROKE = 1.7;

export function FileIcon({ className }: { className?: string }) {
  return <File aria-hidden strokeWidth={TREE_ICON_STROKE} className={cn(TREE_ICON, className)} />;
}

export function FolderIcon() {
  return <Folder aria-hidden strokeWidth={TREE_ICON_STROKE} className={TREE_ICON} />;
}
