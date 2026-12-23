import { useState, type FormEvent } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ghProblemOf, prApi, type GitTarget } from "../gitApi";
import type { PullRequestDetail } from "../types";
import { Dialog } from "./Dialog";
import { GhProblemState } from "./GhProblemState";
import { cn, OUTLINE_BUTTON, PRIMARY_BUTTON, TEXT_INPUT } from "./ui";

interface CreatePrDialogProps {
  target: GitTarget;
  initialTitle: string;
  branch?: string | null;
  onClose: () => void;
}

const FIELD_LABEL = "mt-3.5 flex flex-col gap-1.5 text-sm font-medium text-text";
const DIALOG_FOOTER = "mt-5 flex justify-end gap-2";

function CreatedPr({ pr, onClose }: { pr: PullRequestDetail; onClose: () => void }) {
  return (
    <div className="px-5.5 pb-5.5 text-start">
      <p className="text-sm text-soft">
        Opened <span className="font-semibold text-bright">#{pr.number}</span> {pr.title}.
      </p>
      <div className={DIALOG_FOOTER}>
        <button type="button" className={OUTLINE_BUTTON} onClick={onClose}>
          Done
        </button>
        <button type="button" className={PRIMARY_BUTTON} onClick={() => void openUrl(pr.url)}>
          Open on GitHub
        </button>
      </div>
    </div>
  );
}

function descriptionOf(branch: string | null | undefined, base: string): string {
  const into = base.trim() || "the default branch";
  return branch ? `${branch} into ${into}` : `The current branch into ${into}`;
}

export function CreatePrDialog({ target, initialTitle, branch, onClose }: CreatePrDialogProps) {
  const [title, setTitle] = useState(initialTitle);
  const [body, setBody] = useState("");
  const [base, setBase] = useState("");
  const [isDraft, setIsDraft] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [created, setCreated] = useState<PullRequestDetail | null>(null);
  const ghProblem = error ? ghProblemOf(error) : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setIsBusy(true);
    setError(null);
    try {
      const draft = { title: title.trim(), body, base: base.trim() || null, draft: isDraft };
      setCreated(await prApi.create(target, draft));
    } catch (failure) {
      setError(failure);
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <Dialog
      title="Open a pull request"
      description={descriptionOf(branch, base)}
      onClose={onClose}
      className="surface-sheet! max-w-110! rounded-sheet!"
    >
      {created && <CreatedPr pr={created} onClose={onClose} />}
      {!created && ghProblem && <GhProblemState problem={ghProblem} onRetry={() => setError(null)} className="py-6" />}
      {!created && !ghProblem && (
        <form onSubmit={submit} className="px-5.5 pb-5.5 text-start text-[13.5px] leading-[19px]">
          <label className={cn(FIELD_LABEL, "mt-0")}>
            Title
            <input
              autoFocus
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className={TEXT_INPUT}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className={FIELD_LABEL}>
            What changed
            <textarea
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="What changed and how to try it. Markdown works."
              className={cn(TEXT_INPUT, "h-22 resize-none py-2.25 leading-5")}
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
          </label>
          <div className="flex items-end gap-3">
            <label className={cn(FIELD_LABEL, "min-w-0 flex-1")}>
              Into
              <input
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className={cn(TEXT_INPUT, "font-mono text-[13px]")}
                placeholder="Default branch"
                value={base}
                onChange={(event) => setBase(event.target.value)}
              />
            </label>
            <label className="flex h-8 cursor-pointer items-center gap-2 text-sm font-medium text-text">
              <input
                type="checkbox"
                className="size-4 accent-(--bright)"
                checked={isDraft}
                onChange={(event) => setIsDraft(event.target.checked)}
              />
              Draft
            </label>
          </div>
          {error !== null && (
            <p role="alert" className="mt-2 text-[13px] text-bad">
              {String(error)}
            </p>
          )}
          <div className={DIALOG_FOOTER}>
            <button type="button" className={OUTLINE_BUTTON} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className={PRIMARY_BUTTON} disabled={!title.trim() || isBusy}>
              {isBusy ? "Opening…" : isDraft ? "Open as draft" : "Open pull request"}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
