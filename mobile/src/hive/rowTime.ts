const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEKDAY_LIMIT_MS = 6 * DAY_MS;
const LOCALE = "en-US";

const weekday = new Intl.DateTimeFormat(LOCALE, { weekday: "short" });
const longWeekday = new Intl.DateTimeFormat(LOCALE, { weekday: "long" });
const monthDay = new Intl.DateTimeFormat(LOCALE, { month: "short", day: "numeric" });

function ago(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? "" : "s"} ago`;
}

export function rowTime(timestamp: number, now: number): string {
  const age = now - timestamp;
  if (age < MINUTE_MS) return "now";
  if (age < HOUR_MS) return `${Math.floor(age / MINUTE_MS)}m`;
  if (age < DAY_MS) return `${Math.floor(age / HOUR_MS)}h`;
  return (age < WEEKDAY_LIMIT_MS ? weekday : monthDay).format(timestamp);
}

export function spokenTime(timestamp: number, now: number): string {
  const age = now - timestamp;
  if (age < MINUTE_MS) return "just now";
  if (age < HOUR_MS) return ago(Math.floor(age / MINUTE_MS), "minute");
  if (age < DAY_MS) return ago(Math.floor(age / HOUR_MS), "hour");
  return `on ${(age < WEEKDAY_LIMIT_MS ? longWeekday : monthDay).format(timestamp)}`;
}
