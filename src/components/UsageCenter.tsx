import { useEffect } from "react";
import { ChartNoAxesColumn, RotateCw } from "lucide-react";
import type { ExtraUsage, PlanUsage, UsageWindow } from "../planUsage";
import { COST_SOURCE_NOTE, formatCost, SPEND_WINDOW_LABEL, SPEND_WINDOWS, type WindowSpend } from "../usageCosts";
import { usePlanUsage, type AccountUsage } from "../usePlanUsage";
import { useUsageCosts } from "../useUsageCosts";
import { CAPSULE_BUTTON, cn, ICON_BUTTON } from "./ui";
import { ANCHORED_POPOVER, useAnchoredPosition } from "./useAnchoredPosition";
import { useNow } from "./useNow";
import { usePopup } from "./usePopup";

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const HOT_PERCENT = 80;
const FULL_PERCENT = 100;
const SKELETON_ROWS = 2;
const POPOVER_WIDTH = "22.5rem";
const SKELETON = "rounded-full bg-press animate-pulse motion-reduce:animate-none";

function minutesUntil(timestamp: number, now: number): number {
  return Math.max(0, Math.round((timestamp - now) / MS_PER_SECOND / SECONDS_PER_MINUTE));
}

function resetLabel(resetsAt: number, now: number): string {
  const minutes = minutesUntil(resetsAt, now);
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  if (hours < 1) return `Resets in ${minutes}m`;
  if (hours < HOURS_PER_DAY) return `Resets in ${hours}h ${minutes % MINUTES_PER_HOUR}m`;
  const clock = new Date(resetsAt).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
  return `Resets ${clock}`;
}

function updatedLabel(updatedAt: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - updatedAt) / MS_PER_SECOND));
  if (seconds < SECONDS_PER_MINUTE) return `Updated ${seconds}s ago`;
  return `Updated ${Math.floor(seconds / SECONDS_PER_MINUTE)}m ago`;
}

function planLabel(subscriptionType: string | null): string {
  if (!subscriptionType) return "";
  return subscriptionType.charAt(0).toUpperCase() + subscriptionType.slice(1);
}

function money(amount: number, currency: string | null): string {
  return new Intl.NumberFormat(undefined, { style: "currency", currency: currency ?? "USD" }).format(amount);
}

function spentLabel(extra: ExtraUsage): string | null {
  if (extra.used === null) return null;
  const used = money(extra.used, extra.currency);
  if (extra.monthlyLimit === null) return `${used} spent`;
  return `${used} of ${money(extra.monthlyLimit, extra.currency)} spent`;
}

interface MeterProps {
  label: string;
  utilization: number;
  note: string | null;
  noteTitle?: string;
}

function Meter({ label, utilization, note, noteTitle }: MeterProps) {
  const percent = Math.round(utilization);
  return (
    <div className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-0.5">
      <span className="min-w-0 truncate text-text">{label}</span>
      <span className="font-semibold text-bright tabular-nums">{percent}%</span>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={FULL_PERCENT}
        aria-valuenow={percent}
        className="col-span-2 my-0.5 h-1 overflow-hidden rounded-full bg-tile"
      >
        <div
          className={cn("h-full rounded-full", utilization >= HOT_PERCENT ? "bg-bright" : "bg-soft")}
          style={{ width: `${Math.min(utilization, FULL_PERCENT)}%` }}
        />
      </div>
      {note && (
        <span title={noteTitle} className="col-span-2 text-[12.5px] leading-[17px] text-soft tabular-nums">
          {note}
        </span>
      )}
    </div>
  );
}

function WindowMeter({ label, window, now }: { label: string; window: UsageWindow; now: number }) {
  const resetsAt = window.resetsAt;
  return (
    <Meter
      label={label}
      utilization={window.utilization}
      note={resetsAt === null ? null : resetLabel(resetsAt, now)}
      noteTitle={resetsAt === null ? undefined : new Date(resetsAt).toLocaleString()}
    />
  );
}

function ExtraUsageMeter({ extra }: { extra: ExtraUsage }) {
  const spent = spentLabel(extra);
  if (extra.utilization === null) {
    return (
      <p className="text-text">
        Extra usage{spent && <span className="text-soft"> {spent}</span>}
      </p>
    );
  }
  return <Meter label="Extra usage" utilization={extra.utilization} note={spent} />;
}

function Note({ children }: { children: string }) {
  return <p className="text-soft">{children}</p>;
}

function PayAsYouGo({ spend }: { spend: WindowSpend | undefined }) {
  if (!spend) return <Note>No plan limits on API-key accounts</Note>;
  return (
    <div title={COST_SOURCE_NOTE}>
      <p className="text-[27px] leading-[34px] font-bold tracking-[-0.025em] text-bright tabular-nums">
        {formatCost(spend.today.costUsd)}
      </p>
      <p className="mt-0.5 text-soft">Spent today. There is no limit, you pay for what you use</p>
    </div>
  );
}

function UsageDetails({ usage, spend, now }: { usage: PlanUsage; spend: WindowSpend | undefined; now: number }) {
  if (!usage.hasPlanLimits) return <PayAsYouGo spend={spend} />;
  const hasWindows = usage.session || usage.week || usage.modelWeeks.length > 0;
  return (
    <>
      {!hasWindows && <Note>No limits reported</Note>}
      {usage.session && <WindowMeter label="Session" window={usage.session} now={now} />}
      {usage.week && <WindowMeter label="Week" window={usage.week} now={now} />}
      {usage.modelWeeks.map((week) => (
        <WindowMeter key={week.model} label={`Week, ${week.model}`} window={week} now={now} />
      ))}
      {usage.extraUsage && <ExtraUsageMeter extra={usage.extraUsage} />}
    </>
  );
}

function UsageSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3">
      {Array.from({ length: SKELETON_ROWS }, (_, row) => (
        <div key={row} className="flex flex-col gap-1.5">
          <div className="flex justify-between">
            <span className={cn(SKELETON, "h-3 w-28")} />
            <span className={cn(SKELETON, "h-3 w-10")} />
          </div>
          <span className={cn(SKELETON, "h-1 w-full")} />
          <span className={cn(SKELETON, "h-2.5 w-20")} />
        </div>
      ))}
    </div>
  );
}

function SpendStrip({ spend }: { spend: WindowSpend }) {
  return (
    <dl title={COST_SOURCE_NOTE} className="grid grid-cols-3 gap-2 border-t border-line-2 pt-2.5">
      {SPEND_WINDOWS.map((window) => (
        <div key={window} className="flex min-w-0 flex-col">
          <dt className="text-[12.5px] text-soft">{SPEND_WINDOW_LABEL[window]}</dt>
          <dd className="font-semibold text-bright tabular-nums">{formatCost(spend[window].costUsd)}</dd>
        </div>
      ))}
    </dl>
  );
}

function AccountBody({ account, spend, now }: { account: AccountUsage; spend: WindowSpend | undefined; now: number }) {
  if (account.problem) {
    return (
      <p title={account.problem} className="flex flex-col gap-0.5">
        <span className="font-medium text-bad">Usage unavailable</span>
        <span className="line-clamp-2 text-[12.5px] text-soft [overflow-wrap:anywhere]">{account.problem}</span>
      </p>
    );
  }
  if (!account.report) return <UsageSkeleton />;
  return <UsageDetails usage={account.report.usage} spend={spend} now={now} />;
}

interface AccountSectionProps {
  command: string;
  account: AccountUsage;
  spend: WindowSpend | undefined;
  now: number;
}

function AccountSection({ command, account, spend, now }: AccountSectionProps) {
  const usage = account.report?.usage;
  const plan = usage?.hasPlanLimits === false ? "Pay as you go" : planLabel(usage?.subscriptionType ?? null);
  const showsSpendStrip = spend && usage?.hasPlanLimits !== false;
  return (
    <section
      aria-label={command}
      aria-busy={account.isLoading}
      className="flex flex-col gap-2.75 rounded-row bg-sheet px-3.5 pt-3 pb-3.5 shadow-lift-1 dark:shadow-[inset_0_1px_0_rgb(255_255_255/5%)]"
    >
      <header className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate font-semibold text-bright">{command}</span>
        {plan && <span className="shrink-0 text-soft">{plan}</span>}
      </header>
      <AccountBody account={account} spend={spend} now={now} />
      {showsSpendStrip && <SpendStrip spend={spend} />}
    </section>
  );
}

interface UsageCenterProps {
  commands: string[];
  isOpenRequested: boolean;
  onOpenRequestHandled: () => void;
}

export function UsageCenter({ commands, isOpenRequested, onOpenRequestHandled }: UsageCenterProps) {
  const popup = usePopup();
  const { open } = popup;
  useEffect(() => {
    if (!isOpenRequested) return;
    open();
    onOpenRequestHandled();
  }, [isOpenRequested, open, onOpenRequestHandled]);
  const usage = usePlanUsage(commands, popup.isOpen);
  const spends = useUsageCosts(popup.isOpen);
  const now = useNow(popup.isOpen);
  const position = useAnchoredPosition(popup.rootRef, popup.isOpen, POPOVER_WIDTH);

  return (
    <div ref={popup.rootRef} className="flex min-w-0 flex-1">
      <button
        type="button"
        aria-label="Usage"
        title="Usage"
        aria-haspopup="dialog"
        aria-expanded={popup.isOpen}
        onClick={popup.toggle}
        className={cn(CAPSULE_BUTTON, "w-full")}
      >
        <ChartNoAxesColumn />
      </button>
      {popup.isOpen && position && (
        <div role="dialog" aria-label="Usage" style={position} className={ANCHORED_POPOVER}>
          <header className="flex shrink-0 items-center gap-2 ps-4.5 pe-2 pt-2.5 pb-1.5">
            <span className="text-[14.5px] font-semibold text-bright">Usage</span>
            <span className="min-w-0 flex-1 truncate text-[12.5px] text-soft tabular-nums">
              {usage.oldestUpdate !== null && updatedLabel(usage.oldestUpdate, now)}
            </span>
            <button
              type="button"
              aria-label="Refresh usage"
              title="Refresh usage"
              disabled={usage.isRefreshing}
              onClick={usage.refresh}
              className={ICON_BUTTON}
            >
              <RotateCw className={cn(usage.isRefreshing && "animate-spin motion-reduce:animate-none")} />
            </button>
          </header>
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain px-2 pb-2">
            {usage.accounts.map(({ command, account }) => (
              <AccountSection key={command} command={command} account={account} spend={spends.get(command)} now={now} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
