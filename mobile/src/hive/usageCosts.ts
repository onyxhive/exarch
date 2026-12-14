import type { AccountSpend, ChatSpend, SpendWindow, UsageCosts, WindowSpend } from "@desktop/usageCosts";
import { addedWindows, COST_SOURCE_NOTE, NO_SPEND } from "../../../src/usageCosts.ts";

export interface MachineCosts {
  machine: string;
  costs: UsageCosts;
}

export interface MachineChatSpend extends ChatSpend {
  machine: string;
}

export interface CombinedCosts {
  total: WindowSpend;
  accounts: AccountSpend[];
  machines: { machine: string; spend: WindowSpend }[];
  topChats: MachineChatSpend[];
  unpricedModels: string[];
}

const TOP_CHAT_COUNT = 10;
const NO_WINDOWS: WindowSpend = { today: NO_SPEND, week: NO_SPEND, month: NO_SPEND };

function windowsOf(spend: WindowSpend): WindowSpend {
  return { today: spend.today, week: spend.week, month: spend.month };
}

export function machineTotal(costs: UsageCosts): WindowSpend {
  return costs.accounts.reduce((total, account) => addedWindows(total, windowsOf(account)), NO_WINDOWS);
}

function combinedAccounts(machines: MachineCosts[]): AccountSpend[] {
  const byCommand = new Map<string, WindowSpend>();
  for (const { costs } of machines) {
    for (const account of costs.accounts) {
      byCommand.set(account.command, addedWindows(byCommand.get(account.command) ?? NO_WINDOWS, windowsOf(account)));
    }
  }
  return [...byCommand].map(([command, spend]) => ({ command, ...spend }));
}

export function costliestFirst<T extends WindowSpend>(chats: T[], window: SpendWindow): T[] {
  return chats
    .filter((chat) => chat[window].costUsd > 0)
    .sort((first, second) => second[window].costUsd - first[window].costUsd);
}

export function combinedCosts(machines: MachineCosts[]): CombinedCosts {
  const perMachine = machines.map(({ machine, costs }) => ({ machine, spend: machineTotal(costs) }));
  const chats = machines.flatMap(({ machine, costs }) => costs.topChats.map((chat) => ({ ...chat, machine })));
  return {
    total: perMachine.reduce((total, { spend }) => addedWindows(total, spend), NO_WINDOWS),
    accounts: combinedAccounts(machines),
    machines: perMachine,
    topChats: costliestFirst(chats, "month").slice(0, TOP_CHAT_COUNT),
    unpricedModels: [...new Set(machines.flatMap(({ costs }) => costs.unpricedModels))].sort(),
  };
}

export function costNote(unpricedModels: string[]): string {
  if (unpricedModels.length === 0) return COST_SOURCE_NOTE;
  return `${COST_SOURCE_NOTE} No price is known for ${unpricedModels.join(", ")}, so those tokens count as $0.`;
}
