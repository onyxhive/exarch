use std::process::Command;
use std::time::Duration;

use hive_core::subprocess::{self, Limits};

const IOREG: &str = "/usr/sbin/ioreg";
const IOREG_LIMITS: Limits = Limits { timeout: Duration::from_secs(2), max_output: 64 * 1024, label: "ioreg" };
const IDLE_TIME_KEY: &str = "\"HIDIdleTime\"";
const RECENT_INPUT: Duration = Duration::from_secs(600);

fn idle_time_in(ioreg_output: &str) -> Option<Duration> {
    let line = ioreg_output.lines().find(|line| line.trim_start().starts_with(IDLE_TIME_KEY))?;
    let nanoseconds = line.split('=').nth(1)?.trim().parse().ok()?;
    Some(Duration::from_nanos(nanoseconds))
}

fn idle_time() -> Option<Duration> {
    let output = subprocess::run(Command::new(IOREG).args(["-r", "-d", "1", "-c", "IOHIDSystem"]), IOREG_LIMITS)
        .ok()
        .filter(|output| output.is_success)?;
    idle_time_in(&output.stdout)
}

pub fn is_user_at_mac() -> bool {
    idle_time().is_some_and(|idle| idle < RECENT_INPUT)
}

#[cfg(test)]
mod tests {
    use super::*;

    const IOREG_SAMPLE: &str = r#"+-o IOHIDSystem  <class IOHIDSystem, id 0x100000502, registered, matched, active, busy 0 (0 ms), retain 23>
    {
      "IOClass" = "IOHIDSystem"
      "HIDParameters" = {"HIDClickTime"=500000000}
      "HIDIdleTime" = 48742000416
      "IOProviderClass" = "IOResources"
    }
"#;

    #[test]
    fn reads_the_idle_time_ioreg_reports_in_nanoseconds() {
        assert_eq!(idle_time_in(IOREG_SAMPLE), Some(Duration::from_nanos(48_742_000_416)));
        assert_eq!(idle_time_in("\"HIDIdleTime\" = soon"), None);
        assert_eq!(idle_time_in(""), None);
    }
}
