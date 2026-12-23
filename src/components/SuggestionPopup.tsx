import { Fragment, useEffect } from "react";
import type { Suggestion, SuggestionKind } from "../types";
import {
  commandGroupOf,
  displayNameOf,
  matchedCharacters,
  withoutLeadingParenthetical,
} from "./composerTrigger";
import { cn } from "./ui";

interface SuggestionListProps {
  id: string;
  suggestions: Suggestion[];
  query: string;
  activeIndex: number;
  onPick: (suggestion: Suggestion) => void;
  onHighlight: (index: number) => void;
}

interface SuggestionOptionProps {
  optionId: string;
  suggestion: Suggestion;
  query: string;
  isActive: boolean;
  onPick: () => void;
  onHighlight: () => void;
}

const KIND_LABELS: Record<SuggestionKind, string> = {
  command: "Commands",
  agent: "Agents, folders and files",
  folder: "Agents, folders and files",
  file: "Agents, folders and files",
};

const COMMAND_PREFIX = "/";

export function suggestionOptionId(listId: string, index: number): string {
  return `${listId}-option-${index}`;
}

function HighlightedMatch({ text, query }: { text: string; query: string }) {
  const matched = matchedCharacters(text, query);
  return Array.from(text, (character, index) =>
    matched.has(index) ? (
      <b key={index} className="font-semibold text-bright">
        {character}
      </b>
    ) : (
      character
    ),
  );
}

function SuggestionOption({ optionId, suggestion, query, isActive, onPick, onHighlight }: SuggestionOptionProps) {
  const isCommand = suggestion.kind === "command";
  const description = withoutLeadingParenthetical(suggestion.description);
  return (
    <li
      id={optionId}
      role="option"
      aria-selected={isActive}
      title={suggestion.value}
      onMouseDown={(event) => event.preventDefault()}
      onMouseMove={() => !isActive && onHighlight()}
      onClick={onPick}
      className={cn(
        "group flex min-h-6.5 cursor-pointer select-none items-center gap-[9px] rounded-menu-item px-[9px] py-[3px]",
        "text-[13px] leading-[18px] font-medium text-text outline-none aria-selected:bg-pop-on",
        "aria-selected:text-bright",
      )}
    >
      <span className="max-w-[55%] min-w-0 shrink-0 truncate">
        {isCommand && COMMAND_PREFIX}
        <HighlightedMatch text={displayNameOf(suggestion)} query={query} />
        {suggestion.hint && (
          <span className="ms-1.5 font-normal text-soft group-aria-selected:text-text">{suggestion.hint}</span>
        )}
      </span>
      <span className="min-w-0 flex-1 truncate text-[12.5px] font-normal text-soft group-aria-selected:text-text">
        {description}
      </span>
      {!isCommand && (
        <span className="shrink-0 text-[12.5px] font-normal text-soft group-aria-selected:text-text">
          {suggestion.kind}
        </span>
      )}
    </li>
  );
}

function GroupHeader({ label }: { label: string }) {
  return (
    <li role="presentation" className="px-[9px] pt-[5px] pb-[3px] text-[12.5px] text-soft">
      {label}
    </li>
  );
}

function headerBefore(suggestions: Suggestion[], index: number): string | null {
  const suggestion = suggestions[index];
  if (suggestion.kind !== "command") return null;
  const group = commandGroupOf(suggestion);
  const previous = suggestions[index - 1];
  return previous && commandGroupOf(previous) === group ? null : group;
}

export function SuggestionList({ id, suggestions, query, activeIndex, onPick, onHighlight }: SuggestionListProps) {
  useEffect(() => {
    document.getElementById(suggestionOptionId(id, activeIndex))?.scrollIntoView({ block: "nearest" });
  }, [id, activeIndex]);

  return (
    <ul
      role="listbox"
      id={id}
      aria-label={KIND_LABELS[suggestions[0]?.kind ?? "command"]}
      className="max-h-64 min-h-0 overflow-y-auto"
    >
      {suggestions.map((suggestion, index) => {
        const header = headerBefore(suggestions, index);
        return (
          <Fragment key={suggestion.value}>
            {header && <GroupHeader label={header} />}
            <SuggestionOption
              optionId={suggestionOptionId(id, index)}
              suggestion={suggestion}
              query={query}
              isActive={index === activeIndex}
              onPick={() => onPick(suggestion)}
              onHighlight={() => onHighlight(index)}
            />
          </Fragment>
        );
      })}
    </ul>
  );
}
