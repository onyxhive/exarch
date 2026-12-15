import darkModeMark from "../assets/logo-dark-mode.svg";
import lightModeMark from "../assets/logo-light-mode.svg";
import { cn } from "./ui";

interface ExarchMarkProps {
  className?: string;
}

export function ExarchMark({ className }: ExarchMarkProps) {
  return (
    <span className={cn("inline-flex shrink-0", className)}>
      <img src={lightModeMark} alt="Exarch" draggable={false} className="size-full dark:hidden" />
      <img src={darkModeMark} alt="Exarch" draggable={false} className="hidden size-full dark:block" />
    </span>
  );
}
