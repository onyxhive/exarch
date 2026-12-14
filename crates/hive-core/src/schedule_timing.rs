use std::collections::HashSet;

use jiff::{Timestamp, Zoned};
use jiff::civil::{Date, DateTime, Time, Weekday};
use jiff::tz::TimeZone;
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

const MINUTE_MS: i64 = 60_000;
const HOUR_MS: i64 = 60 * MINUTE_MS;
const MIN_MINUTES: u32 = 5;
const MAX_MINUTES: u32 = 1440;
const MIN_HOURS: u32 = 1;
const MAX_HOURS: u32 = 168;
const DAYS_TO_SEARCH: usize = 8;
const CLOCK_TIME_LENGTH: usize = 5;
const MAX_MOMENT_LENGTH: usize = 32;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum RepeatUnit {
    Minutes,
    Hours,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum ScheduleDay {
    Mon,
    Tue,
    Wed,
    Thu,
    Fri,
    Sat,
    Sun,
}

impl ScheduleDay {
    fn weekday(self) -> Weekday {
        match self {
            ScheduleDay::Mon => Weekday::Monday,
            ScheduleDay::Tue => Weekday::Tuesday,
            ScheduleDay::Wed => Weekday::Wednesday,
            ScheduleDay::Thu => Weekday::Thursday,
            ScheduleDay::Fri => Weekday::Friday,
            ScheduleDay::Sat => Weekday::Saturday,
            ScheduleDay::Sun => Weekday::Sunday,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase", deny_unknown_fields)]
pub enum ScheduleTiming {
    Every { amount: u32, unit: RepeatUnit },
    Daily { time: String },
    Weekly { days: Vec<ScheduleDay>, time: String },
    Once { at: String },
}

fn invalid(reason: &str) -> AppError {
    AppError::Invalid(reason.to_string())
}

fn clock_time(text: &str) -> AppResult<Time> {
    let problem = || invalid("time must be HH:MM in 24-hour form");
    let (hour, minute) = text.split_once(':').ok_or_else(problem)?;
    let is_shaped = text.len() == CLOCK_TIME_LENGTH && hour.len() == 2 && minute.len() == 2;
    let is_digits = text.chars().filter(|character| *character != ':').all(|character| character.is_ascii_digit());
    if !is_shaped || !is_digits {
        return Err(problem());
    }
    let (hour, minute) = (hour.parse::<i8>().map_err(|_| problem())?, minute.parse::<i8>().map_err(|_| problem())?);
    Time::new(hour, minute, 0, 0).map_err(|_| problem())
}

fn moment(text: &str) -> AppResult<DateTime> {
    let problem = || invalid("one-time runs need a date and time like 2026-12-31T09:30");
    if text.len() > MAX_MOMENT_LENGTH {
        return Err(problem());
    }
    let parsed: DateTime = text.parse().map_err(|_| problem())?;
    if parsed.second() != 0 || parsed.subsec_nanosecond() != 0 {
        return Err(problem());
    }
    Ok(parsed)
}

fn moment_text(moment: DateTime) -> String {
    moment.strftime("%Y-%m-%dT%H:%M").to_string()
}

fn repeat_period_ms(amount: u32, unit: RepeatUnit) -> AppResult<i64> {
    let (low, high, unit_ms, label) = match unit {
        RepeatUnit::Minutes => (MIN_MINUTES, MAX_MINUTES, MINUTE_MS, "minutes"),
        RepeatUnit::Hours => (MIN_HOURS, MAX_HOURS, HOUR_MS, "hours"),
    };
    if !(low..=high).contains(&amount) {
        return Err(AppError::Invalid(format!("repeat every {low} to {high} {label}")));
    }
    Ok(i64::from(amount) * unit_ms)
}

fn validated_days(days: &[ScheduleDay]) -> AppResult<Vec<ScheduleDay>> {
    let mut seen = HashSet::new();
    let unique: Vec<ScheduleDay> = days.iter().copied().filter(|day| seen.insert(*day)).collect();
    if unique.is_empty() {
        return Err(invalid("pick at least one day of the week"));
    }
    Ok(unique)
}

pub fn validated_timing(timing: &ScheduleTiming) -> AppResult<ScheduleTiming> {
    match timing {
        ScheduleTiming::Every { amount, unit } => {
            repeat_period_ms(*amount, *unit)?;
            Ok(timing.clone())
        }
        ScheduleTiming::Daily { time } => {
            clock_time(time)?;
            Ok(timing.clone())
        }
        ScheduleTiming::Weekly { days, time } => {
            clock_time(time)?;
            Ok(ScheduleTiming::Weekly { days: validated_days(days)?, time: time.clone() })
        }
        ScheduleTiming::Once { at } => Ok(ScheduleTiming::Once { at: moment_text(moment(at)?) }),
    }
}

fn first_clock_match(after: &Zoned, time: Time, is_wanted: impl Fn(Weekday) -> bool) -> Option<i64> {
    let mut date: Date = after.date();
    for _ in 0..DAYS_TO_SEARCH {
        if is_wanted(date.weekday()) {
            let candidate = date.to_datetime(time).to_zoned(after.time_zone().clone()).ok()?.timestamp();
            if candidate > after.timestamp() {
                return Some(candidate.as_millisecond());
            }
        }
        date = date.tomorrow().ok()?;
    }
    None
}

pub fn next_run_after(timing: &ScheduleTiming, after_ms: i64, zone: &TimeZone) -> Option<i64> {
    let after = Timestamp::from_millisecond(after_ms).ok()?.to_zoned(zone.clone());
    match timing {
        ScheduleTiming::Every { amount, unit } => after_ms.checked_add(repeat_period_ms(*amount, *unit).ok()?),
        ScheduleTiming::Daily { time } => first_clock_match(&after, clock_time(time).ok()?, |_| true),
        ScheduleTiming::Weekly { days, time } => {
            let weekdays: Vec<Weekday> = days.iter().map(|day| day.weekday()).collect();
            first_clock_match(&after, clock_time(time).ok()?, |weekday| weekdays.contains(&weekday))
        }
        ScheduleTiming::Once { at } => {
            let planned = moment(at).ok()?.to_zoned(zone.clone()).ok()?.timestamp();
            (planned > after.timestamp()).then_some(planned.as_millisecond())
        }
    }
}

pub fn is_repeating(timing: &ScheduleTiming) -> bool {
    !matches!(timing, ScheduleTiming::Once { .. })
}

#[cfg(test)]
mod tests {
    use super::*;

    const NEW_YORK: &str = "EST5EDT,M3.2.0,M11.1.0";

    fn new_york() -> TimeZone {
        TimeZone::posix(NEW_YORK).unwrap()
    }

    fn at(local: &str) -> i64 {
        local.parse::<DateTime>().unwrap().to_zoned(new_york()).unwrap().timestamp().as_millisecond()
    }

    fn local(ms: i64) -> String {
        Timestamp::from_millisecond(ms).unwrap().to_zoned(new_york()).strftime("%Y-%m-%dT%H:%M %Z").to_string()
    }

    fn next(timing: &ScheduleTiming, after: &str) -> Option<String> {
        next_run_after(timing, at(after), &new_york()).map(local)
    }

    fn daily(time: &str) -> ScheduleTiming {
        ScheduleTiming::Daily { time: time.into() }
    }

    #[test]
    fn runs_daily_later_today_or_else_tomorrow_across_month_and_year_ends() {
        assert_eq!(next(&daily("09:30"), "2026-01-31T08:00"), Some("2026-01-31T09:30 EST".into()));
        assert_eq!(next(&daily("09:30"), "2026-01-31T09:30"), Some("2026-02-01T09:30 EST".into()));
        assert_eq!(next(&daily("00:00"), "2028-02-28T23:59"), Some("2028-02-29T00:00 EST".into()));
        assert_eq!(next(&daily("08:00"), "2026-12-31T23:00"), Some("2027-01-01T08:00 EST".into()));
    }

    #[test]
    fn moves_a_time_skipped_by_spring_forward_to_just_after_the_jump() {
        assert_eq!(next(&daily("02:30"), "2026-03-08T00:00"), Some("2026-03-08T03:30 EDT".into()));
        assert_eq!(next(&daily("02:30"), "2026-03-08T03:30"), Some("2026-03-09T02:30 EDT".into()));
    }

    #[test]
    fn runs_a_time_repeated_by_fall_back_only_once() {
        let first = next(&daily("01:30"), "2026-11-01T00:00");
        assert_eq!(first, Some("2026-11-01T01:30 EDT".into()));
        let after_first = at("2026-11-01T01:30");
        let second = next_run_after(&daily("01:30"), after_first, &new_york()).map(local);
        assert_eq!(second, Some("2026-11-02T01:30 EST".into()));
    }

    #[test]
    fn keeps_local_wall_time_across_daylight_saving_changes() {
        let before = next_run_after(&daily("09:00"), at("2026-03-07T08:00"), &new_york()).unwrap();
        let after = next_run_after(&daily("09:00"), before, &new_york()).unwrap();
        assert_eq!(local(after), "2026-03-08T09:00 EDT");
        assert_eq!(after - before, 23 * HOUR_MS);
    }

    #[test]
    fn runs_weekly_on_the_next_chosen_day_wrapping_into_next_week_and_month() {
        let weekdays = ScheduleTiming::Weekly { days: vec![ScheduleDay::Mon, ScheduleDay::Fri], time: "07:15".into() };
        assert_eq!(next(&weekdays, "2026-12-14T07:15"), Some("2026-12-18T07:15 EST".into()));
        assert_eq!(next(&weekdays, "2026-12-18T08:00"), Some("2026-12-21T07:15 EST".into()));
        assert_eq!(next(&weekdays, "2026-12-14T06:00"), Some("2026-12-14T07:15 EST".into()));
        let sundays = ScheduleTiming::Weekly { days: vec![ScheduleDay::Sun], time: "23:00".into() };
        assert_eq!(next(&sundays, "2026-04-26T23:00"), Some("2026-05-03T23:00 EDT".into()));
    }

    #[test]
    fn repeats_a_fixed_period_regardless_of_daylight_saving() {
        let hourly = ScheduleTiming::Every { amount: 2, unit: RepeatUnit::Hours };
        assert_eq!(next(&hourly, "2026-03-08T01:00"), Some("2026-03-08T04:00 EDT".into()));
        let often = ScheduleTiming::Every { amount: 15, unit: RepeatUnit::Minutes };
        assert_eq!(next(&often, "2026-12-31T23:50"), Some("2027-01-01T00:05 EST".into()));
    }

    #[test]
    fn runs_a_one_time_schedule_only_while_its_moment_is_ahead() {
        let once = ScheduleTiming::Once { at: "2026-12-20T18:00".into() };
        assert_eq!(next(&once, "2026-12-14T09:00"), Some("2026-12-20T18:00 EST".into()));
        assert_eq!(next(&once, "2026-12-20T18:00"), None);
        assert!(!is_repeating(&once));
    }

    #[test]
    fn refuses_out_of_range_periods_times_days_and_moments() {
        for timing in [
            ScheduleTiming::Every { amount: 4, unit: RepeatUnit::Minutes },
            ScheduleTiming::Every { amount: 1441, unit: RepeatUnit::Minutes },
            ScheduleTiming::Every { amount: 0, unit: RepeatUnit::Hours },
            ScheduleTiming::Every { amount: 169, unit: RepeatUnit::Hours },
            daily("24:00"),
            daily("9:30"),
            daily("09:60"),
            daily("+9:30"),
            ScheduleTiming::Weekly { days: vec![], time: "09:00".into() },
            ScheduleTiming::Once { at: "tomorrow".into() },
            ScheduleTiming::Once { at: "2026-12-20T18:00:30".into() },
        ] {
            assert!(validated_timing(&timing).is_err(), "{timing:?}");
        }
    }

    #[test]
    fn keeps_each_day_once_and_writes_one_time_moments_to_the_minute() {
        let repeated = ScheduleTiming::Weekly { days: vec![ScheduleDay::Tue, ScheduleDay::Tue], time: "09:00".into() };
        let kept = ScheduleTiming::Weekly { days: vec![ScheduleDay::Tue], time: "09:00".into() };
        assert_eq!(validated_timing(&repeated).unwrap(), kept);
        let once = ScheduleTiming::Once { at: "2026-12-20T18:00:00".into() };
        assert_eq!(validated_timing(&once).unwrap(), ScheduleTiming::Once { at: "2026-12-20T18:00".into() });
    }

    #[test]
    fn reads_timing_from_the_wire_and_refuses_unknown_fields() {
        let every: ScheduleTiming = serde_json::from_str(r#"{"kind":"every","amount":3,"unit":"hours"}"#).unwrap();
        assert_eq!(every, ScheduleTiming::Every { amount: 3, unit: RepeatUnit::Hours });
        let weekly = r#"{"kind":"weekly","days":["mon"],"time":"09:00"}"#;
        assert!(serde_json::from_str::<ScheduleTiming>(weekly).is_ok());
        assert!(serde_json::from_str::<ScheduleTiming>(r#"{"kind":"daily","time":"09:00","extra":1}"#).is_err());
        assert!(serde_json::from_str::<ScheduleTiming>(r#"{"kind":"cron","spec":"* * * * *"}"#).is_err());
    }
}
