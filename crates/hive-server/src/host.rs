use std::io;
use std::net::{IpAddr, Ipv4Addr};
use std::process::Command;
use std::time::Duration;

use hive_core::error::{AppError, AppResult};
use hive_core::subprocess::{self, Limits, Output};

use crate::identity::{Tailnet, TailnetNode, tailnet_node_of};
use crate::machines::{Machine, machines_of};

pub const DEFAULT_PORT: u16 = 7878;
const QUICK_LIMITS: Limits = Limits { timeout: Duration::from_secs(5), max_output: 4096, label: "host lookup" };
const TAILSCALE_LIMITS: Limits =
    Limits { timeout: Duration::from_secs(3), max_output: 256 * 1024, label: "tailscale lookup" };
const TAILSCALE_PROGRAMS: [&str; 4] = [
    "tailscale",
    "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
    "/opt/homebrew/bin/tailscale",
    "/usr/local/bin/tailscale",
];
const CLI_MODE_VARIABLE: &str = "TAILSCALE_BE_CLI";
const SELF_STATUS_ARGS: [&str; 3] = ["status", "--json", "--peers=false"];
const TAILSCALE_MISSING: &str =
    "Tailscale is not installed or not connected. Start Tailscale, or pass an explicit bind address";
const HOSTNAME_PROGRAM: &str = "hostname";
const UNNAMED_MACHINE: &str = "Onyx Hive";

fn first_line_of(command: &mut Command) -> Option<String> {
    let output = subprocess::run(command, QUICK_LIMITS).ok().filter(|output| output.is_success)?;
    let line = output.stdout.lines().next()?.trim().to_string();
    (!line.is_empty()).then_some(line)
}

fn tailscale_command(program: &str, args: &[&str]) -> Command {
    let mut command = Command::new(program);
    command.args(args).env(CLI_MODE_VARIABLE, "1");
    command
}

pub fn tailscale_ipv4() -> io::Result<Ipv4Addr> {
    TAILSCALE_PROGRAMS
        .iter()
        .find_map(|program| first_line_of(&mut tailscale_command(program, &["ip", "-4"]))?.parse().ok())
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, TAILSCALE_MISSING))
}

fn first_installed_tailscale_run(args: &[&str]) -> Option<AppResult<Output>> {
    TAILSCALE_PROGRAMS.iter().find_map(|program| {
        match subprocess::run(&mut tailscale_command(program, args), TAILSCALE_LIMITS) {
            Err(AppError::Io(_)) => None,
            outcome => Some(outcome),
        }
    })
}

fn tailscale_answer(args: &[&str]) -> Option<String> {
    let output = first_installed_tailscale_run(args)?.ok()?;
    (output.is_success && !output.is_truncated).then_some(output.stdout)
}

pub(crate) struct InstalledTailscale;

impl Tailnet for InstalledTailscale {
    fn whois_json(&self, peer: IpAddr) -> Option<String> {
        tailscale_answer(&["whois", "--json", &peer.to_string()])
    }

    fn self_status_json(&self) -> Option<String> {
        tailscale_answer(&SELF_STATUS_ARGS)
    }
}

pub fn tailnet_node() -> io::Result<TailnetNode> {
    let status = tailscale_answer(&SELF_STATUS_ARGS)
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, TAILSCALE_MISSING))?;
    tailnet_node_of(&status).map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))
}

pub(crate) fn tailnet_machines() -> Result<Vec<Machine>, String> {
    let status = tailscale_answer(&["status", "--json"]).ok_or(TAILSCALE_MISSING)?;
    machines_of(&status).map_err(|error| error.to_string())
}

pub(crate) fn machine_name() -> String {
    first_line_of(&mut Command::new(HOSTNAME_PROGRAM)).unwrap_or_else(|| UNNAMED_MACHINE.to_string())
}

#[cfg(test)]
mod tests {
    use std::ffi::OsStr;

    use super::*;

    #[test]
    fn a_tailscale_command_asks_the_app_binary_for_cli_mode() {
        let command = tailscale_command(TAILSCALE_PROGRAMS[1], &SELF_STATUS_ARGS);

        let cli_mode = command.get_envs().find(|(name, _)| *name == OsStr::new(CLI_MODE_VARIABLE));

        assert_eq!(cli_mode, Some((OsStr::new(CLI_MODE_VARIABLE), Some(OsStr::new("1")))));
    }
}
