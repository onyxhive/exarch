const SUMMARY_OPENING =
  "This session is being continued from a previous conversation that ran out of context.";

export function isCompactSummary(text: string): boolean {
  return text.startsWith(SUMMARY_OPENING);
}
