use std::process::Command;
use std::time::Duration;

use hive_core::subprocess::{self, Limits};

const IOREG: &str = "/usr/sbin/ioreg";
const IDLE_LIMITS: Limits = Limits { timeout: Duration::from_secs(2), max_output: 64 * 1024, label: "ioreg" };
const REGISTRY_LIMITS: Limits = Limits { timeout: Duration::from_secs(2), max_output: 4 * 1024 * 1024, label: "ioreg" };
const IDLE_TIME_KEY: &str = "\"HIDIdleTime\"";
const CONSOLE_LOCKED_KEY: &str = "\"IOConsoleLocked\"";
const SCREEN_LOCKED_FLAG: &str = "\"CGSSessionScreenIsLocked\"=Yes";
const POWER_MANAGEMENT_KEY: &str = "\"IOPowerManagement\"";
const CURRENT_POWER_STATE: &str = "\"CurrentPowerState\"";
const MAX_POWER_STATE: &str = "\"MaxPowerState\"";
const YES: &str = "Yes";
const RECENT_INPUT: Duration = Duration::from_secs(3 * 60);
#[cfg(target_arch = "aarch64")]
const DISPLAY_CLASS: &str = "IOMobileFramebuffer";
#[cfg(not(target_arch = "aarch64"))]
const DISPLAY_CLASS: &str = "IODisplayWrangler";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct DisplayPower {
    current: u32,
    max: u32,
}

fn value_of<'a>(line: &'a str, key: &str) -> Option<&'a str> {
    let (name, value) = line.trim().split_once('=')?;
    (name.trim() == key).then(|| value.trim())
}

fn idle_time_in(ioreg_output: &str) -> Option<Duration> {
    let nanoseconds = ioreg_output.lines().find_map(|line| value_of(line, IDLE_TIME_KEY))?.parse().ok()?;
    Some(Duration::from_nanos(nanoseconds))
}

fn is_locked_in(root_entry: &str) -> Option<bool> {
    if root_entry.contains(SCREEN_LOCKED_FLAG) {
        return Some(true);
    }
    let console_locked = root_entry.lines().find_map(|line| value_of(line, CONSOLE_LOCKED_KEY))?;
    Some(console_locked == YES)
}

fn number_after(text: &str, key: &str) -> Option<u32> {
    let after_key = text.split_once(key)?.1.strip_prefix('=')?;
    let digits: String = after_key.chars().take_while(char::is_ascii_digit).collect();
    digits.parse().ok()
}

fn display_power_in(line: &str) -> Option<DisplayPower> {
    let power_management = value_of(line, POWER_MANAGEMENT_KEY)?;
    let current = number_after(power_management, CURRENT_POWER_STATE)?;
    let max = number_after(power_management, MAX_POWER_STATE)?;
    Some(DisplayPower { current, max })
}

fn is_display_asleep_in(displays: &str) -> Option<bool> {
    let powers: Vec<DisplayPower> = displays.lines().filter_map(display_power_in).collect();
    if powers.is_empty() {
        return None;
    }
    Some(powers.iter().all(|power| power.current < power.max))
}

fn ioreg(arguments: &[&str], limits: Limits) -> Option<String> {
    let output =
        subprocess::run(Command::new(IOREG).args(arguments), limits).ok().filter(|output| output.is_success)?;
    Some(output.stdout)
}

fn has_recent_input() -> bool {
    let idle = ioreg(&["-r", "-d", "1", "-c", "IOHIDSystem"], IDLE_LIMITS).and_then(|output| idle_time_in(&output));
    idle.is_some_and(|idle| idle < RECENT_INPUT)
}

fn is_screen_unlocked() -> bool {
    let root = ioreg(&["-n", "Root", "-d", "1"], REGISTRY_LIMITS);
    root.and_then(|root| is_locked_in(&root)) == Some(false)
}

fn is_display_awake() -> bool {
    let displays = ioreg(&["-r", "-d", "1", "-c", DISPLAY_CLASS], REGISTRY_LIMITS);
    displays.and_then(|displays| is_display_asleep_in(&displays)) == Some(false)
}

pub fn is_user_at_mac() -> bool {
    has_recent_input() && is_screen_unlocked() && is_display_awake()
}

#[cfg(test)]
mod tests {
    use super::*;

    const IDLE_SAMPLE: &str = r#"+-o IOHIDSystem  <class IOHIDSystem, id 0x100000502, registered, matched, active, busy 0 (0 ms), retain 23>
    {
      "IOClass" = "IOHIDSystem"
      "HIDParameters" = {"HIDClickTime"=500000000}
      "HIDIdleTime" = 48742000416
      "IOProviderClass" = "IOResources"
    }
"#;

    const UNLOCKED_ROOT: &str = r#"+-o Root  <class IORegistryEntry, id 0x100000100, retain 35>
    {
      "OS Build Version" = "25F80"
      "IOConsoleLocked" = No
      "IOConsoleUsers" = ({"kCGSSessionOnConsoleKey"=Yes,"kCGSSessionUserNameKey"="zbib","kCGSSessionUserIDKey"=501})
    }
"#;

    const LOCKED_ROOT: &str = r#"+-o Root  <class IORegistryEntry, id 0x100000100, retain 35>
    {
      "IOConsoleLocked" = Yes
      "IOConsoleUsers" = ({"kCGSSessionOnConsoleKey"=Yes,"CGSSessionScreenIsLocked"=Yes,"kCGSSessionUserIDKey"=501})
    }
"#;

    const SESSION_LOCKED_ROOT: &str = r#"+-o Root  <class IORegistryEntry, id 0x100000100, retain 35>
    {
      "IOConsoleUsers" = ({"kCGSSessionOnConsoleKey"=Yes,"CGSSessionScreenIsLocked"=Yes,"kCGSSessionUserIDKey"=501})
    }
"#;

    const AWAKE_FRAMEBUFFERS: &str = r#"+-o IOMobileFramebufferShim  <class IOMobileFramebufferShim, id 0x100000862, registered>
    {
      "IOPowerManagement" = {"CapabilityFlags"=32768,"MaxPowerState"=1,"CurrentPowerState"=1}
      "DisplayAttributes" = {"MaxHorizontalImageSize"=30}
    }
+-o IOMobileFramebufferShim  <class IOMobileFramebufferShim, id 0x100000865, registered>
    {
      "IOPowerManagement" = {"CapabilityFlags"=32768,"MaxPowerState"=1,"CurrentPowerState"=0}
    }
"#;

    const SLEEPING_FRAMEBUFFERS: &str = r#"+-o IOMobileFramebufferShim  <class IOMobileFramebufferShim, id 0x100000862, registered>
    {
      "IOPowerManagement" = {"CapabilityFlags"=32768,"MaxPowerState"=1,"CurrentPowerState"=0}
    }
+-o IOMobileFramebufferShim  <class IOMobileFramebufferShim, id 0x100000865, registered>
    {
      "IOPowerManagement" = {"CapabilityFlags"=32768,"MaxPowerState"=1,"CurrentPowerState"=0}
    }
"#;

    const SLEEPING_WRANGLER: &str = r#"+-o IODisplayWrangler  <class IODisplayWrangler, id 0x100000374, registered>
    {
      "IOPowerManagement" = {"DevicePowerState"=1,"CurrentPowerState"=1,"CapabilityFlags"=32768,"MaxPowerState"=4}
    }
"#;

    const WRANGLER_WITHOUT_POWER: &str = r#"+-o IODisplayWrangler  <class IODisplayWrangler, id 0x100000374, registered>
    {
      "IOClass" = "IODisplayWrangler"
    }
"#;

    #[test]
    fn reads_the_idle_time_ioreg_reports_in_nanoseconds() {
        assert_eq!(idle_time_in(IDLE_SAMPLE), Some(Duration::from_nanos(48_742_000_416)));
        assert_eq!(idle_time_in("\"HIDIdleTime\" = soon"), None);
        assert_eq!(idle_time_in(""), None);
    }

    #[test]
    fn reads_whether_the_screen_is_locked_from_the_console_session() {
        assert_eq!(is_locked_in(UNLOCKED_ROOT), Some(false));
        assert_eq!(is_locked_in(LOCKED_ROOT), Some(true));
        assert_eq!(is_locked_in(SESSION_LOCKED_ROOT), Some(true));
        assert_eq!(is_locked_in(""), None);
    }

    #[test]
    fn counts_the_display_asleep_only_when_every_display_is_below_full_power() {
        assert_eq!(is_display_asleep_in(AWAKE_FRAMEBUFFERS), Some(false));
        assert_eq!(is_display_asleep_in(SLEEPING_FRAMEBUFFERS), Some(true));
        assert_eq!(is_display_asleep_in(SLEEPING_WRANGLER), Some(true));
        assert_eq!(is_display_asleep_in(WRANGLER_WITHOUT_POWER), None);
        assert_eq!(is_display_asleep_in(""), None);
    }
}
