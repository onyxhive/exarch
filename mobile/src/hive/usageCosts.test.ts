import assert from "node:assert/strict";
import { test } from "node:test";
import type { ChatSpend, Spend, UsageCosts, WindowSpend } from "@desktop/usageCosts";
import { formatCost, formatTokens, spendSummary, totalTokens } from "../../../src/usageCosts.ts";
import { combinedCosts, costliestFirst, costNote, machineTotal } from "./usageCosts.ts";

function spend(costUsd: number, outputTokens = 0): Spend {
  return { inputTokens: 0, outputTokens, cacheWriteTokens: 0, cacheReadTokens: 0, costUsd };
}

function windows(today: number, week: number, month: number): WindowSpend {
  return { today: spend(today, 1), week: spend(week, 2), month: spend(month, 3) };
}

function chat(chatId: string, month: number): ChatSpend {
  return { chatId, title: chatId, command: "claude", ...windows(0, 0, month) };
}

function costs(accounts: [string, WindowSpend][], topChats: ChatSpend[], unpricedModels: string[] = []): UsageCosts {
  return {
    generatedAt: 1,
    todayStartsAt: 0,
    accounts: accounts.map(([command, spend]) => ({ command, ...spend })),
    topChats,
    unpricedModels,
  };
}

test("formats costs and token counts the way people read them", () => {
  assert.deepEqual([0, 0.004, 1.5, 12.345, 9999.99, 12_345].map(formatCost), [
    "$0.00",
    "<$0.01",
    "$1.50",
    "$12.35",
    "$9999.99",
    "$12.3k",
  ]);
  assert.deepEqual([0, 950, 12_300, 4_500_000, 250_000_000, 1_200_000_000].map(formatTokens), [
    "0",
    "950",
    "12.3K",
    "4.5M",
    "250M",
    "1.2B",
  ]);
  const mixed = { inputTokens: 1, outputTokens: 2, cacheWriteTokens: 3, cacheReadTokens: 4, costUsd: 0 };
  assert.equal(totalTokens(mixed), 10);
  assert.equal(spendSummary(windows(1, 2, 30)), "$1.00 today · $2.00 7 days · $30.00 30 days");
});

test("totals one machine across its accounts", () => {
  const total = machineTotal(costs([["claude", windows(1, 2, 3)], ["claude-lyxa", windows(10, 20, 30)]], []));
  assert.deepEqual([total.today.costUsd, total.week.costUsd, total.month.costUsd], [11, 22, 33]);
  assert.equal(total.month.outputTokens, 6);
});

test("adds every machine per account and ranks chats across machines", () => {
  const macAccounts: [string, WindowSpend][] = [
    ["claude", windows(1, 1, 1)],
    ["claude-lyxa", windows(2, 2, 2)],
  ];
  const mac = costs(macAccounts, [chat("a", 5), chat("b", 1)], ["x"]);
  const server = costs([["claude", windows(4, 4, 4)]], [chat("c", 3), chat("idle", 0)], ["x", "w"]);
  const combined = combinedCosts([
    { machine: "mac", costs: mac },
    { machine: "exarch", costs: server },
  ]);
  assert.equal(combined.total.month.costUsd, 7);
  assert.deepEqual(
    combined.accounts.map((account) => [account.command, account.month.costUsd]),
    [
      ["claude", 5],
      ["claude-lyxa", 2],
    ],
  );
  assert.deepEqual(
    combined.machines.map(({ machine, spend }) => [machine, spend.today.costUsd]),
    [
      ["mac", 3],
      ["exarch", 4],
    ],
  );
  assert.deepEqual(
    combined.topChats.map((chat) => `${chat.machine}/${chat.chatId}`),
    ["mac/a", "exarch/c", "mac/b"],
  );
  assert.deepEqual(combined.unpricedModels, ["w", "x"]);
});

test("ranks by the chosen window and drops chats that cost nothing there", () => {
  const chats = [
    { ...windows(0, 3, 3), id: "x" },
    { ...windows(2, 2, 9), id: "y" },
  ];
  const ranked = costliestFirst(chats, "today");
  assert.deepEqual(
    ranked.map((chat) => chat.id),
    ["y"],
  );
  assert.deepEqual(combinedCosts([]).accounts, []);
});

test("says where costs come from and which models had no price", () => {
  assert.match(costNote([]), /^Estimated at API list prices/);
  assert.match(costNote(["gpt-x", "y"]), /No price is known for gpt-x, y, so those tokens count as \$0\.$/);
});
