use std::io;
use std::net::Ipv4Addr;
use std::process::Command;
use std::time::Duration;

use hive_core::subprocess::{self, Limits};

pub const DEFAULT_PORT: u16 = 7878;
const QUICK_LIMITS: Limits = Limits { timeout: Duration::from_secs(5), max_output: 4096, label: "host lookup" };
const TAILSCALE_PROGRAMS: [&str; 4] = [
    "tailscale",
    "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
    "/opt/homebrew/bin/tailscale",
    "/usr/local/bin/tailscale",
];
const TAILSCALE_MISSING: &str =
    "Tailscale is not installed or not connected. Start Tailscale, or pass an explicit bind address";
const HOSTNAME_PROGRAM: &str = "hostname";
const UNNAMED_MACHINE: &str = "Onyx Hive";

fn first_line_of(command: &mut Command) -> Option<String> {
    let output = subprocess::run(command, QUICK_LIMITS).ok().filter(|output| output.is_success)?;
    let line = output.stdout.lines().next()?.trim().to_string();
    (!line.is_empty()).then_some(line)
}

pub fn tailscale_ipv4() -> io::Result<Ipv4Addr> {
    TAILSCALE_PROGRAMS
        .iter()
        .find_map(|program| first_line_of(Command::new(program).args(["ip", "-4"]))?.parse().ok())
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, TAILSCALE_MISSING))
}

pub(crate) fn machine_name() -> String {
    first_line_of(&mut Command::new(HOSTNAME_PROGRAM)).unwrap_or_else(|| UNNAMED_MACHINE.to_string())
}
