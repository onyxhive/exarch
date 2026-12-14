use std::error::Error;
use std::path::Path;

use hive_core::Hive;
use hive_core::chats::{AgentCommand, ChatOptions, PermissionMode};
use hive_core::schedule_timing::{RepeatUnit, ScheduleDay, ScheduleTiming};
use hive_core::schedules::{Schedule, ScheduleDraft, ScheduleRun};
use jiff::Timestamp;
use jiff::tz::TimeZone;

type Outcome = Result<(), Box<dyn Error>>;

const DEFAULT_MODEL: &str = "default";
const DEFAULT_EFFORT: &str = "high";
const NO_TIME: &str = "-";
const LOCAL_TIME_FORMAT: &str = "%Y-%m-%d %H:%M";
const TIMING_HELP: &str = "timing is every:30m, every:2h, daily:09:30, weekly:mon,fri@09:30 or once:2026-12-31T09:30";

fn timing_problem() -> Box<dyn Error> {
    TIMING_HELP.into()
}

fn repeat_timing(spec: &str) -> Result<ScheduleTiming, Box<dyn Error>> {
    let unit = match spec.chars().last() {
        Some('m') => RepeatUnit::Minutes,
        Some('h') => RepeatUnit::Hours,
        _ => return Err(timing_problem()),
    };
    let amount = spec[..spec.len() - 1].parse().map_err(|_| timing_problem())?;
    Ok(ScheduleTiming::Every { amount, unit })
}

fn day(name: &str) -> Result<ScheduleDay, Box<dyn Error>> {
    serde_json::from_value(serde_json::Value::String(name.to_lowercase())).map_err(|_| timing_problem())
}

fn weekly_timing(spec: &str) -> Result<ScheduleTiming, Box<dyn Error>> {
    let (days, time) = spec.split_once('@').ok_or_else(timing_problem)?;
    let days = days.split(',').map(day).collect::<Result<Vec<_>, _>>()?;
    Ok(ScheduleTiming::Weekly { days, time: time.to_string() })
}

fn parsed_timing(text: &str) -> Result<ScheduleTiming, Box<dyn Error>> {
    let (kind, spec) = text.split_once(':').ok_or_else(timing_problem)?;
    match kind {
        "every" => repeat_timing(spec),
        "daily" => Ok(ScheduleTiming::Daily { time: spec.to_string() }),
        "weekly" => weekly_timing(spec),
        "once" => Ok(ScheduleTiming::Once { at: spec.to_string() }),
        _ => Err(timing_problem()),
    }
}

fn day_name(day: &ScheduleDay) -> String {
    serde_json::to_value(day).ok().and_then(|value| value.as_str().map(str::to_string)).unwrap_or_default()
}

fn timing_text(timing: &ScheduleTiming) -> String {
    match timing {
        ScheduleTiming::Every { amount, unit: RepeatUnit::Minutes } => format!("every:{amount}m"),
        ScheduleTiming::Every { amount, unit: RepeatUnit::Hours } => format!("every:{amount}h"),
        ScheduleTiming::Daily { time } => format!("daily:{time}"),
        ScheduleTiming::Weekly { days, time } => {
            format!("weekly:{}@{time}", days.iter().map(day_name).collect::<Vec<_>>().join(","))
        }
        ScheduleTiming::Once { at } => format!("once:{at}"),
    }
}

fn local_time(millis: Option<i64>) -> String {
    let moment = millis.and_then(|millis| Timestamp::from_millisecond(millis).ok());
    moment.map_or_else(
        || NO_TIME.to_string(),
        |moment| moment.to_zoned(TimeZone::system()).strftime(LOCAL_TIME_FORMAT).to_string(),
    )
}

fn default_options() -> ChatOptions {
    ChatOptions {
        command: AgentCommand::Claude,
        model: DEFAULT_MODEL.into(),
        effort: DEFAULT_EFFORT.into(),
        permission_mode: PermissionMode::Default,
        is_fast_mode: false,
        is_ultracode: false,
        agent: String::new(),
    }
}

fn print_last_run(run: &ScheduleRun) {
    let outcome = serde_json::to_value(run.outcome).ok().and_then(|value| value.as_str().map(str::to_string));
    let chat = run.chat_id.as_deref().map(|chat_id| format!("  chat {chat_id}")).unwrap_or_default();
    let detail = run.detail.as_deref().map(|detail| format!("  {detail}")).unwrap_or_default();
    println!("    last {} {}{chat}{detail}", outcome.unwrap_or_default(), local_time(Some(run.at)));
}

fn print_schedule(schedule: &Schedule) {
    let state = if schedule.is_enabled { "on " } else { "off" };
    let next = local_time(schedule.next_run_at);
    println!("{}  {state}  {}  next {next}  {}", schedule.id, timing_text(&schedule.timing), schedule.name);
    if let Some(run) = &schedule.last_run {
        print_last_run(run);
    }
}

fn list(hive: &Hive) -> Outcome {
    hive.list_schedules()?.iter().for_each(print_schedule);
    Ok(())
}

fn schedule_id(hive: &Hive, wanted: &str) -> Result<String, Box<dyn Error>> {
    let all = hive.list_schedules()?;
    let matching: Vec<&Schedule> =
        all.iter().filter(|schedule| schedule.id == wanted || schedule.name == wanted).collect();
    match matching.as_slice() {
        [schedule] => Ok(schedule.id.clone()),
        [] => Err(format!("no schedule has the id or name {wanted}").into()),
        _ => Err(format!("{} schedules are named {wanted}, pass the schedule id instead", matching.len()).into()),
    }
}

pub struct NewSchedule<'a> {
    pub name: &'a str,
    pub project_id: String,
    pub timing: &'a str,
    pub prompt: &'a str,
}

fn add(hive: &Hive, wanted: &NewSchedule<'_>) -> Outcome {
    let draft = ScheduleDraft {
        name: wanted.name.to_string(),
        is_enabled: true,
        timing: parsed_timing(wanted.timing)?,
        project_id: wanted.project_id.clone(),
        options: default_options(),
        prompt: wanted.prompt.to_string(),
        skips_if_running: true,
    };
    print_schedule(&hive.create_schedule(&draft)?);
    Ok(())
}

fn queue_run(hive: &Hive, wanted: &str) -> Outcome {
    hive.request_schedule_run(&schedule_id(hive, wanted)?)?;
    println!("Queued: the running onyxhive serve starts it within a few seconds");
    Ok(())
}

fn switch(hive: &Hive, wanted: &str, is_enabled: bool) -> Outcome {
    print_schedule(&hive.set_schedule_enabled(&schedule_id(hive, wanted)?, is_enabled)?);
    Ok(())
}

pub fn add_schedule(data_dir: &Path, wanted: &NewSchedule<'_>) -> Outcome {
    add(&Hive::open_shared(data_dir)?, wanted)
}

pub fn list_schedules(data_dir: &Path) -> Outcome {
    list(&Hive::open_shared(data_dir)?)
}

pub fn remove_schedule(data_dir: &Path, wanted: &str) -> Outcome {
    let hive = Hive::open_shared(data_dir)?;
    hive.delete_schedule(&schedule_id(&hive, wanted)?)?;
    Ok(())
}

pub fn enable_schedule(data_dir: &Path, wanted: &str) -> Outcome {
    switch(&Hive::open_shared(data_dir)?, wanted, true)
}

pub fn disable_schedule(data_dir: &Path, wanted: &str) -> Outcome {
    switch(&Hive::open_shared(data_dir)?, wanted, false)
}

pub fn run_schedule(data_dir: &Path, wanted: &str) -> Outcome {
    queue_run(&Hive::open_shared(data_dir)?, wanted)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_every_timing_form_and_writes_it_back_the_same_way() {
        for text in ["every:30m", "every:2h", "daily:09:30", "weekly:mon,fri@09:30", "once:2026-12-31T09:30"] {
            assert_eq!(timing_text(&parsed_timing(text).unwrap()), text);
        }
        assert_eq!(timing_text(&parsed_timing("weekly:MON@07:00").unwrap()), "weekly:mon@07:00");
    }

    #[test]
    fn refuses_timing_it_cannot_read() {
        for text in ["hourly", "every:30", "every:xm", "weekly:funday@09:00", "weekly:mon", "cron:* * * * *"] {
            assert!(parsed_timing(text).is_err(), "{text}");
        }
    }
}
