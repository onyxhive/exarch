export type SpendWindow = "today" | "week" | "month";

export interface Spend {
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  costUsd: number;
}

export type WindowSpend = Record<SpendWindow, Spend>;

export interface AccountSpend extends WindowSpend {
  command: string;
}

export interface ChatSpend extends WindowSpend {
  chatId: string;
  title: string;
  command: string;
}

export interface UsageCosts {
  generatedAt: number;
  todayStartsAt: number;
  accounts: AccountSpend[];
  topChats: ChatSpend[];
  unpricedModels: string[];
}

export const SPEND_WINDOWS: SpendWindow[] = ["today", "week", "month"];

export const SPEND_WINDOW_LABEL: Record<SpendWindow, string> = {
  today: "Today",
  week: "7 days",
  month: "30 days",
};

export const COST_SOURCE_NOTE =
  "Estimated at API list prices from the Claude session files of chats started in Onyx Hive.";

export const NO_SPEND: Spend = {
  inputTokens: 0,
  outputTokens: 0,
  cacheWriteTokens: 0,
  cacheReadTokens: 0,
  costUsd: 0,
};

const SMALLEST_SHOWN_COST = 0.01;
const THOUSAND = 1_000;
const TOKEN_UNITS: [number, string][] = [
  [1_000_000_000, "B"],
  [1_000_000, "M"],
  [1_000, "K"],
];

export function totalTokens(spend: Spend): number {
  return spend.inputTokens + spend.outputTokens + spend.cacheWriteTokens + spend.cacheReadTokens;
}

export function addedSpend(first: Spend, second: Spend): Spend {
  return {
    inputTokens: first.inputTokens + second.inputTokens,
    outputTokens: first.outputTokens + second.outputTokens,
    cacheWriteTokens: first.cacheWriteTokens + second.cacheWriteTokens,
    cacheReadTokens: first.cacheReadTokens + second.cacheReadTokens,
    costUsd: first.costUsd + second.costUsd,
  };
}

export function addedWindows(first: WindowSpend, second: WindowSpend): WindowSpend {
  return {
    today: addedSpend(first.today, second.today),
    week: addedSpend(first.week, second.week),
    month: addedSpend(first.month, second.month),
  };
}

export function formatCost(usd: number): string {
  if (usd > 0 && usd < SMALLEST_SHOWN_COST) return "<$0.01";
  if (usd >= THOUSAND * 10) return `$${(usd / THOUSAND).toFixed(1)}k`;
  return `$${usd.toFixed(2)}`;
}

export function formatTokens(tokens: number): string {
  const unit = TOKEN_UNITS.find(([size]) => tokens >= size);
  if (!unit) return String(Math.round(tokens));
  const [size, suffix] = unit;
  const scaled = tokens / size;
  return `${scaled >= 100 ? Math.round(scaled) : Number(scaled.toFixed(1))}${suffix}`;
}

function windowSummary(spend: WindowSpend, window: SpendWindow): string {
  return `${formatCost(spend[window].costUsd)} ${SPEND_WINDOW_LABEL[window].toLowerCase()}`;
}

export function spendSummary(spend: WindowSpend): string {
  return SPEND_WINDOWS.map((window) => windowSummary(spend, window)).join(" · ");
}
