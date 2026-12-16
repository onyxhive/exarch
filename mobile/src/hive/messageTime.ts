export interface Clock {
  readonly is24Hour: boolean;
}

const LOCALE = "en-US";
const HOURS_IN_HALF_DAY = 12;

const monthDay = new Intl.DateTimeFormat(LOCALE, { month: "short", day: "numeric" });
const monthDayYear = new Intl.DateTimeFormat(LOCALE, { month: "short", day: "numeric", year: "numeric" });
const weekday = new Intl.DateTimeFormat(LOCALE, { weekday: "short" });
const spokenDay = new Intl.DateTimeFormat(LOCALE, { weekday: "long", month: "long", day: "numeric" });
const spokenDayYear = new Intl.DateTimeFormat(LOCALE, { month: "long", day: "numeric", year: "numeric" });

const PHONE_CLOCK: Clock = {
  is24Hour: new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12 === false,
};

export function dayStart(moment: number): number {
  return new Date(moment).setHours(0, 0, 0, 0);
}

function isSameYear(moment: number, today: number): boolean {
  return new Date(moment).getFullYear() === new Date(today).getFullYear();
}

function clockTime(moment: number, { is24Hour }: Clock): string {
  const date = new Date(moment);
  const hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, "0");
  if (is24Hour) return `${String(hours).padStart(2, "0")}:${minutes}`;
  return `${hours % HOURS_IN_HALF_DAY || HOURS_IN_HALF_DAY}:${minutes} ${hours < HOURS_IN_HALF_DAY ? "AM" : "PM"}`;
}

export function shortTime(moment: number, today: number, clock = PHONE_CLOCK): string {
  const time = clockTime(moment, clock);
  if (dayStart(moment) === dayStart(today)) return time;
  return `${(isSameYear(moment, today) ? monthDay : monthDayYear).format(moment)}, ${time}`;
}

export function fullTime(moment: number, today: number, clock = PHONE_CLOCK): string {
  if (dayStart(moment) === dayStart(today)) return `Today, ${clockTime(moment, clock)}`;
  return `${weekday.format(moment)}, ${shortTime(moment, today, clock)}`;
}

export function spokenSentTime(moment: number, today: number, clock = PHONE_CLOCK): string {
  const time = clockTime(moment, clock);
  if (dayStart(moment) === dayStart(today)) return `sent today at ${time}`;
  return `sent on ${(isSameYear(moment, today) ? spokenDay : spokenDayYear).format(moment)} at ${time}`;
}
