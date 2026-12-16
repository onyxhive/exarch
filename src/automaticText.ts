const SUMMARY_OPENING =
  "This session is being continued from a previous conversation that ran out of context.";
const TASK_NOTE_OPENING = "<task-notification>";
const COMMAND_OUTPUT_OPENING = "<local-command-stdout>";
const AUTOMATIC_OPENINGS = [SUMMARY_OPENING, TASK_NOTE_OPENING, COMMAND_OUTPUT_OPENING];

export function isAutomaticText(text: string): boolean {
  return AUTOMATIC_OPENINGS.some((opening) => text.startsWith(opening));
}

export function startsAutomaticTurn(text: string): boolean {
  return text.startsWith(TASK_NOTE_OPENING);
}
