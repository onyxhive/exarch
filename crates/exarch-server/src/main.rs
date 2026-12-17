use std::collections::BTreeSet;
use std::error::Error;
use std::io;
use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use hive_core::Hive;
use hive_core::legacy_data::{self, LegacyData};
use hive_core::notifier::NtfyTarget;
use hive_core::workspaces::Project;
use hive_server::{
    DEFAULT_PORT, HEARTBEAT, ServerOptions, TailnetNode, remote_token, rotate_remote_token, tailnet_node,
    tailscale_ipv4,
};
use tokio::signal::unix::{SignalKind, signal};
use tokio::sync::Notify;

mod schedule_commands;

use schedule_commands::NewSchedule;

type Outcome = Result<(), Box<dyn Error>>;

const DATA_DIR_NAME: &str = "exarch";
const LEGACY_DATA_DIR_NAME: &str = "onyx-hive";
const ALLOW_LOGIN_VARIABLE: Variable = Variable { name: "EXARCH_ALLOW_LOGIN", legacy_name: "ONYXHIVE_ALLOW_LOGIN" };
const LOGIN_SEPARATOR: char = ',';
const NTFY_URL_VARIABLE: Variable = Variable { name: "EXARCH_NTFY_URL", legacy_name: "ONYXHIVE_NTFY_URL" };
const NTFY_TOKEN_VARIABLE: Variable = Variable { name: "EXARCH_NTFY_TOKEN", legacy_name: "ONYXHIVE_NTFY_TOKEN" };
const RESTART_EXIT_CODE: u8 = 75;
const RESTART_GRACE: Duration = Duration::from_secs(1);
const USAGE: &str = "\
Usage:
  exarch serve [--bind ADDR] [--port N] [--allow-login LOGIN]... [--ntfy-url URL] [--data-dir DIR]
  exarch token [--rotate] [--data-dir DIR]
  exarch workspace list [--data-dir DIR]
  exarch workspace add <name> [--data-dir DIR]
  exarch workspace rename <workspace> <name> [--data-dir DIR]
  exarch project add <workspace> <path> [--data-dir DIR]
  exarch project remove <project id or path> [--data-dir DIR]
  exarch schedule list [--data-dir DIR]
  exarch schedule add <name> <project id or path> <timing> <prompt> [--data-dir DIR]
  exarch schedule remove|enable|disable|run <schedule id or name> [--data-dir DIR]

serve binds to this machine's Tailscale IPv4 address unless --bind is given.
Devices signed in to Tailscale as this machine's owner connect without a token.
--allow-login, or EXARCH_ALLOW_LOGIN=a@x.com,b@y.com, lets more Tailscale logins in.
--ntfy-url, or EXARCH_NTFY_URL=https://ntfy.example/topic, sends phone notifications there,
with the access token in EXARCH_NTFY_TOKEN.
Schedule timing is every:30m, every:2h, daily:09:30, weekly:mon,fri@09:30 or once:2026-12-31T09:30
in this machine's time zone. schedule run asks the running exarch serve to start it now.
The default port is 7878 and the default data dir is ~/.local/share/exarch on Linux.";

struct Variable {
    name: &'static str,
    legacy_name: &'static str,
}

impl Variable {
    fn value(&self) -> Option<String> {
        self.value_from(environment_value)
    }

    fn value_from(&self, lookup: impl Fn(&str) -> Option<String>) -> Option<String> {
        lookup(self.name).or_else(|| lookup(self.legacy_name))
    }
}

fn environment_value(name: &str) -> Option<String> {
    std::env::var_os(name).map(|value| value.to_string_lossy().into_owned())
}

enum Stop {
    Signal,
    Restart,
}

impl Stop {
    fn exit_code(&self) -> ExitCode {
        match self {
            Stop::Signal => ExitCode::SUCCESS,
            Stop::Restart => ExitCode::from(RESTART_EXIT_CODE),
        }
    }
}

struct Options {
    words: Vec<String>,
    data_dir: Option<PathBuf>,
    bind: Option<IpAddr>,
    port: u16,
    allowed_logins: Vec<String>,
    ntfy_url: Option<String>,
    is_rotation: bool,
    is_help: bool,
}

fn flag_value(flag: &str, arguments: &mut impl Iterator<Item = String>) -> Result<String, String> {
    arguments.next().ok_or_else(|| format!("{flag} needs a value"))
}

fn parsed_options(mut arguments: impl Iterator<Item = String>) -> Result<Options, String> {
    let mut options = Options {
        words: Vec::new(),
        data_dir: None,
        bind: None,
        port: DEFAULT_PORT,
        allowed_logins: Vec::new(),
        ntfy_url: None,
        is_rotation: false,
        is_help: false,
    };
    while let Some(argument) = arguments.next() {
        match argument.as_str() {
            "--data-dir" => options.data_dir = Some(flag_value(&argument, &mut arguments)?.into()),
            "--bind" => {
                let address = flag_value(&argument, &mut arguments)?;
                options.bind = Some(address.parse().map_err(|_| format!("{address} is not an IP address"))?);
            }
            "--port" => {
                let port = flag_value(&argument, &mut arguments)?;
                options.port = port.parse().map_err(|_| format!("{port} is not a port number"))?;
            }
            "--allow-login" => options.allowed_logins.push(flag_value(&argument, &mut arguments)?),
            "--ntfy-url" => options.ntfy_url = Some(flag_value(&argument, &mut arguments)?),
            "--rotate" => options.is_rotation = true,
            "-h" | "--help" => options.is_help = true,
            flag if flag.starts_with('-') => return Err(format!("unknown option {flag}")),
            _ => options.words.push(argument),
        }
    }
    Ok(options)
}

fn data_dir(options: &Options) -> Result<PathBuf, String> {
    if let Some(folder) = &options.data_dir {
        return Ok(folder.clone());
    }
    dirs::data_dir().map(|folder| folder.join(DATA_DIR_NAME)).ok_or_else(|| "no data dir found, pass --data-dir".into())
}

fn legacy_data_dir(options: &Options) -> Option<PathBuf> {
    if options.data_dir.is_some() {
        return None;
    }
    dirs::data_dir().map(|folder| folder.join(LEGACY_DATA_DIR_NAME))
}

fn adopt_legacy_data(options: &Options, data_dir: &Path) -> Outcome {
    let legacy_dir = legacy_data_dir(options);
    let home = dirs::home_dir();
    legacy_data::adopt(&LegacyData { legacy_dir: legacy_dir.as_deref(), data_dir, home: home.as_deref() })?;
    Ok(())
}

fn allowed_logins(options: &Options, node: Option<&TailnetNode>) -> BTreeSet<String> {
    logins_from(ALLOW_LOGIN_VARIABLE.value().as_deref(), options, node)
}

fn logins_from(from_environment: Option<&str>, options: &Options, node: Option<&TailnetNode>) -> BTreeSet<String> {
    let from_environment = from_environment.unwrap_or_default();
    let explicit = from_environment.split(LOGIN_SEPARATOR).chain(options.allowed_logins.iter().map(String::as_str));
    let owner = node.and_then(|node| node.owner_login.as_deref());
    owner.into_iter().chain(explicit).map(str::trim).filter(|login| !login.is_empty()).map(str::to_string).collect()
}

fn ntfy_target(options: &Options) -> Result<Option<NtfyTarget>, String> {
    let url = options.ntfy_url.clone().or_else(|| NTFY_URL_VARIABLE.value());
    let Some(url) = url.filter(|url| !url.trim().is_empty()) else { return Ok(None) };
    let token = NTFY_TOKEN_VARIABLE.value().unwrap_or_default();
    NtfyTarget::new(&url, &token).map(Some).map_err(|error| error.to_string())
}

fn set_up_phone_alerts(hive: &Hive, options: &Options, node: Option<&TailnetNode>) -> Outcome {
    hive.always_alert_phones();
    let Some(target) = ntfy_target(options)? else { return Ok(()) };
    println!("Phone notifications go to {}", target.url());
    hive.link_phone_notifications_to(node.and_then(|node| node.magic_dns_name.clone()));
    hive.send_phone_notifications_to(target);
    Ok(())
}

fn print_pairing(ip: IpAddr, node: Option<&TailnetNode>, allowed_logins: &BTreeSet<String>) {
    match node.and_then(|node| node.magic_dns_name.as_deref()) {
        Some(name) => println!("Type this machine name in the phone app: {name} ({ip})"),
        None => println!("Type this address in the phone app: {ip}"),
    }
    if allowed_logins.is_empty() {
        println!("Tailscale sign-in is off: this machine has no Tailscale owner (tagged) and no login is allowed.");
        println!("Turn it on with --allow-login you@example.com or {}=you@example.com", ALLOW_LOGIN_VARIABLE.name);
    } else {
        let logins: Vec<&str> = allowed_logins.iter().map(String::as_str).collect();
        println!("Tailscale sign-in is on for: {}", logins.join(", "));
    }
    println!("Other devices need the token, print it with: exarch token");
}

fn serve(options: &Options, data_dir: &Path) -> Result<Stop, Box<dyn Error>> {
    let ip = match options.bind {
        Some(ip) => ip,
        None => IpAddr::V4(tailscale_ipv4()?),
    };
    let node = tailnet_node().ok();
    let allowed_logins = allowed_logins(options, node.as_ref());
    let hive = Hive::open(data_dir)?;
    set_up_phone_alerts(&hive, options, node.as_ref())?;
    hive.start_reaper();
    hive.start_outside_write_watcher();
    hive.start_search_indexer();
    hive.start_scheduler();
    let restart = Arc::new(Notify::new());
    let requested = Arc::clone(&restart);
    hive.on_restart_request(move || requested.notify_one());
    let server_options = ServerOptions {
        address: SocketAddr::new(ip, options.port),
        heartbeat: HEARTBEAT,
        allowed_logins: allowed_logins.clone(),
    };
    let server = hive_server::start(hive.clone(), server_options)?;
    println!("Exarch is listening on {}", server.socket_url());
    print_pairing(ip, node.as_ref(), &allowed_logins);
    let stop = wait_for_stop(&restart)?;
    announce_stop(&stop);
    server.stop();
    hive.shutdown();
    Ok(stop)
}

fn announce_stop(stop: &Stop) {
    match stop {
        Stop::Signal => println!("Stopping Exarch"),
        Stop::Restart => {
            println!("Restarting Exarch");
            thread::sleep(RESTART_GRACE);
        }
    }
}

fn wait_for_stop(restart: &Notify) -> io::Result<Stop> {
    let runtime = tokio::runtime::Builder::new_current_thread().enable_io().build()?;
    runtime.block_on(async {
        let mut interrupt = signal(SignalKind::interrupt())?;
        let mut terminate = signal(SignalKind::terminate())?;
        let stop = tokio::select! {
            _ = interrupt.recv() => Stop::Signal,
            _ = terminate.recv() => Stop::Signal,
            () = restart.notified() => Stop::Restart,
        };
        Ok(stop)
    })
}

fn print_token(options: &Options, data_dir: &Path) -> Outcome {
    let token = if options.is_rotation { rotate_remote_token(data_dir)? } else { remote_token(data_dir)? };
    println!("{token}");
    Ok(())
}

fn list_workspaces(data_dir: &Path) -> Outcome {
    for workspace in Hive::open_shared(data_dir)?.list_workspaces()? {
        println!("{}  {}", workspace.id, workspace.name);
        for project in workspace.projects {
            println!("    {}  {}", project.id, project.path);
        }
    }
    Ok(())
}

fn add_workspace(data_dir: &Path, name: &str) -> Outcome {
    let workspace = Hive::open_shared(data_dir)?.create_workspace(name)?;
    println!("{}  {}", workspace.id, workspace.name);
    Ok(())
}

fn workspace_id(hive: &Hive, wanted: &str) -> Result<String, Box<dyn Error>> {
    let found =
        hive.list_workspaces()?.into_iter().find(|workspace| workspace.id == wanted || workspace.name == wanted);
    found.map(|workspace| workspace.id).ok_or_else(|| format!("no workspace has the id or name {wanted}").into())
}

fn add_project(data_dir: &Path, workspace: &str, folder: &str) -> Outcome {
    let hive = Hive::open_shared(data_dir)?;
    let folder = std::fs::canonicalize(folder).map_err(|error| format!("{folder}: {error}"))?;
    let project = hive.add_project(&workspace_id(&hive, workspace)?, &folder)?;
    println!("{}  {}", project.id, project.path);
    Ok(())
}

fn rename_workspace(data_dir: &Path, workspace: &str, name: &str) -> Outcome {
    let hive = Hive::open_shared(data_dir)?;
    hive.rename_workspace(&workspace_id(&hive, workspace)?, name)?;
    Ok(())
}

fn project_id(hive: &Hive, wanted: &str) -> Result<String, Box<dyn Error>> {
    let wanted_path = std::fs::canonicalize(wanted).map(|path| path.to_string_lossy().into_owned()).ok();
    let matching: Vec<Project> = hive
        .list_workspaces()?
        .into_iter()
        .flat_map(|workspace| workspace.projects)
        .filter(|project| project.id == wanted || Some(&project.path) == wanted_path.as_ref())
        .collect();
    match matching.as_slice() {
        [project] => Ok(project.id.clone()),
        [] => Err(format!("no project has the id or path {wanted}").into()),
        _ => Err(format!("{} workspaces hold {wanted}, pass the project id instead", matching.len()).into()),
    }
}

fn remove_project(data_dir: &Path, project: &str) -> Outcome {
    let hive = Hive::open_shared(data_dir)?;
    hive.remove_project(&project_id(&hive, project)?)?;
    Ok(())
}

fn add_schedule(data_dir: &Path, words: [&str; 4]) -> Outcome {
    let [name, project, timing, prompt] = words;
    let project_id = project_id(&Hive::open_shared(data_dir)?, project)?;
    schedule_commands::add_schedule(data_dir, &NewSchedule { name, project_id, timing, prompt })
}

fn run_schedule_command(data_dir: &Path, words: &[&str]) -> Outcome {
    match words {
        ["list"] => schedule_commands::list_schedules(data_dir),
        ["add", name, project, timing, prompt] => add_schedule(data_dir, [name, project, timing, prompt]),
        ["remove", schedule] => schedule_commands::remove_schedule(data_dir, schedule),
        ["enable", schedule] => schedule_commands::enable_schedule(data_dir, schedule),
        ["disable", schedule] => schedule_commands::disable_schedule(data_dir, schedule),
        ["run", schedule] => schedule_commands::run_schedule(data_dir, schedule),
        _ => Err(USAGE.into()),
    }
}

fn run(options: &Options) -> Result<ExitCode, Box<dyn Error>> {
    let data_dir = data_dir(options)?;
    adopt_legacy_data(options, &data_dir)?;
    let words: Vec<&str> = options.words.iter().map(String::as_str).collect();
    if words.as_slice() == ["serve"] {
        return Ok(serve(options, &data_dir)?.exit_code());
    }
    run_command(options, &data_dir, &words)?;
    Ok(ExitCode::SUCCESS)
}

fn run_command(options: &Options, data_dir: &Path, words: &[&str]) -> Outcome {
    match words {
        ["token"] => print_token(options, data_dir),
        ["workspace", "list"] => list_workspaces(data_dir),
        ["workspace", "add", name] => add_workspace(data_dir, name),
        ["workspace", "rename", workspace, name] => rename_workspace(data_dir, workspace, name),
        ["project", "add", workspace, folder] => add_project(data_dir, workspace, folder),
        ["project", "remove", project] => remove_project(data_dir, project),
        ["schedule", rest @ ..] => run_schedule_command(data_dir, rest),
        _ => Err(USAGE.into()),
    }
}

fn main() -> ExitCode {
    let options = match parsed_options(std::env::args().skip(1)) {
        Ok(options) => options,
        Err(problem) => {
            eprintln!("exarch: {problem}\n\n{USAGE}");
            return ExitCode::FAILURE;
        }
    };
    if options.is_help {
        println!("{USAGE}");
        return ExitCode::SUCCESS;
    }
    match run(&options) {
        Ok(code) => code,
        Err(problem) => {
            eprintln!("exarch: {problem}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;

    const UNIT: &str = include_str!("../exarch.service");
    const RESTARTING_POLICIES: [&str; 2] = ["Restart=on-failure", "Restart=always"];

    #[test]
    fn exits_a_restart_with_a_status_the_systemd_unit_restarts() {
        assert_eq!(Stop::Signal.exit_code(), ExitCode::SUCCESS);
        assert_ne!(Stop::Restart.exit_code(), ExitCode::SUCCESS);
        assert!(UNIT.lines().any(|line| RESTARTING_POLICIES.contains(&line.trim())), "{UNIT}");
    }

    fn value_with(environment: &[(&str, &str)]) -> Option<String> {
        let environment: HashMap<&str, &str> = environment.iter().copied().collect();
        ALLOW_LOGIN_VARIABLE.value_from(|name| environment.get(name).map(|value| value.to_string()))
    }

    #[test]
    fn prefers_any_set_exarch_variable_and_falls_back_only_when_it_is_unset() {
        let both = [("EXARCH_ALLOW_LOGIN", "new"), ("ONYXHIVE_ALLOW_LOGIN", "old")];
        assert_eq!(value_with(&both).as_deref(), Some("new"));
        let emptied = [("EXARCH_ALLOW_LOGIN", ""), ("ONYXHIVE_ALLOW_LOGIN", "old")];
        assert_eq!(value_with(&emptied).as_deref(), Some(""));
        assert_eq!(value_with(&[("ONYXHIVE_ALLOW_LOGIN", "old")]).as_deref(), Some("old"));
        assert_eq!(value_with(&[]), None);
    }

    #[test]
    fn an_emptied_exarch_variable_turns_the_onyx_hive_logins_off() {
        let options = parsed_options(std::iter::empty()).unwrap();
        let emptied = value_with(&[("EXARCH_ALLOW_LOGIN", ""), ("ONYXHIVE_ALLOW_LOGIN", "old@example.com")]);
        assert!(logins_from(emptied.as_deref(), &options, None).is_empty());
    }

    #[test]
    fn the_unit_leaves_exarch_variables_unset_so_onyx_hive_ones_still_apply() {
        assert!(!UNIT.lines().any(|line| line.starts_with("Environment=EXARCH_")), "{UNIT}");
    }

    #[test]
    fn the_unit_reads_the_exarch_env_file_after_the_onyx_hive_one() {
        let env_files: Vec<&str> = UNIT.lines().filter(|line| line.starts_with("EnvironmentFile=-")).collect();
        assert_eq!(env_files, ["EnvironmentFile=-%h/.config/onyxhive/env", "EnvironmentFile=-%h/.config/exarch/env"]);
    }
}
