use std::collections::BTreeSet;
use std::error::Error;
use std::io;
use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use hive_core::Hive;
use hive_core::notifier::NtfyTarget;
use hive_core::workspaces::Project;
use hive_server::{
    DEFAULT_PORT, HEARTBEAT, ServerOptions, TailnetNode, remote_token, rotate_remote_token, tailnet_node,
    tailscale_ipv4,
};
use tokio::signal::unix::{SignalKind, signal};

mod schedule_commands;

use schedule_commands::NewSchedule;

type Outcome = Result<(), Box<dyn Error>>;

const DATA_DIR_NAME: &str = "onyx-hive";
const ALLOW_LOGIN_VARIABLE: &str = "ONYXHIVE_ALLOW_LOGIN";
const LOGIN_SEPARATOR: char = ',';
const NTFY_URL_VARIABLE: &str = "ONYXHIVE_NTFY_URL";
const NTFY_TOKEN_VARIABLE: &str = "ONYXHIVE_NTFY_TOKEN";
const USAGE: &str = "\
Usage:
  onyxhive serve [--bind ADDR] [--port N] [--allow-login LOGIN]... [--ntfy-url URL] [--data-dir DIR]
  onyxhive token [--rotate] [--data-dir DIR]
  onyxhive workspace list [--data-dir DIR]
  onyxhive workspace add <name> [--data-dir DIR]
  onyxhive workspace rename <workspace> <name> [--data-dir DIR]
  onyxhive project add <workspace> <path> [--data-dir DIR]
  onyxhive project remove <project id or path> [--data-dir DIR]
  onyxhive schedule list [--data-dir DIR]
  onyxhive schedule add <name> <project id or path> <timing> <prompt> [--data-dir DIR]
  onyxhive schedule remove|enable|disable|run <schedule id or name> [--data-dir DIR]

serve binds to this machine's Tailscale IPv4 address unless --bind is given.
Devices signed in to Tailscale as this machine's owner connect without a token.
--allow-login, or ONYXHIVE_ALLOW_LOGIN=a@x.com,b@y.com, lets more Tailscale logins in.
--ntfy-url, or ONYXHIVE_NTFY_URL=https://ntfy.example/topic, sends phone notifications there,
with the access token in ONYXHIVE_NTFY_TOKEN.
Schedule timing is every:30m, every:2h, daily:09:30, weekly:mon,fri@09:30 or once:2026-12-31T09:30
in this machine's time zone. schedule run asks the running onyxhive serve to start it now.
The default port is 7878 and the default data dir is ~/.local/share/onyx-hive on Linux.";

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

fn allowed_logins(options: &Options, node: Option<&TailnetNode>) -> BTreeSet<String> {
    let from_environment = std::env::var(ALLOW_LOGIN_VARIABLE).unwrap_or_default();
    let explicit = from_environment.split(LOGIN_SEPARATOR).chain(options.allowed_logins.iter().map(String::as_str));
    let owner = node.and_then(|node| node.owner_login.as_deref());
    owner.into_iter().chain(explicit).map(str::trim).filter(|login| !login.is_empty()).map(str::to_string).collect()
}

fn ntfy_target(options: &Options) -> Result<Option<NtfyTarget>, String> {
    let url = options.ntfy_url.clone().or_else(|| std::env::var(NTFY_URL_VARIABLE).ok());
    let Some(url) = url.filter(|url| !url.trim().is_empty()) else { return Ok(None) };
    let token = std::env::var(NTFY_TOKEN_VARIABLE).unwrap_or_default();
    NtfyTarget::new(&url, &token).map(Some).map_err(|error| error.to_string())
}

fn send_phone_notifications(hive: &Hive, options: &Options, node: Option<&TailnetNode>) -> Outcome {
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
        println!("Turn it on with --allow-login you@example.com or {ALLOW_LOGIN_VARIABLE}=you@example.com");
    } else {
        let logins: Vec<&str> = allowed_logins.iter().map(String::as_str).collect();
        println!("Tailscale sign-in is on for: {}", logins.join(", "));
    }
    println!("Other devices need the token, print it with: onyxhive token");
}

fn serve(options: &Options, data_dir: &Path) -> Outcome {
    let ip = match options.bind {
        Some(ip) => ip,
        None => IpAddr::V4(tailscale_ipv4()?),
    };
    let node = tailnet_node().ok();
    let allowed_logins = allowed_logins(options, node.as_ref());
    let hive = Hive::open(data_dir)?;
    send_phone_notifications(&hive, options, node.as_ref())?;
    hive.start_reaper();
    hive.start_outside_write_watcher();
    hive.start_search_indexer();
    hive.start_scheduler();
    let server_options = ServerOptions {
        address: SocketAddr::new(ip, options.port),
        heartbeat: HEARTBEAT,
        allowed_logins: allowed_logins.clone(),
    };
    let server = hive_server::start(hive.clone(), server_options)?;
    println!("Onyx Hive is listening on {}", server.socket_url());
    print_pairing(ip, node.as_ref(), &allowed_logins);
    wait_for_stop_signal()?;
    println!("Stopping Onyx Hive");
    server.stop();
    hive.shutdown();
    Ok(())
}

fn wait_for_stop_signal() -> io::Result<()> {
    let runtime = tokio::runtime::Builder::new_current_thread().enable_io().build()?;
    runtime.block_on(async {
        let mut interrupt = signal(SignalKind::interrupt())?;
        let mut terminate = signal(SignalKind::terminate())?;
        tokio::select! {
            _ = interrupt.recv() => {}
            _ = terminate.recv() => {}
        }
        Ok(())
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

fn run(options: &Options) -> Outcome {
    let data_dir = data_dir(options)?;
    let words: Vec<&str> = options.words.iter().map(String::as_str).collect();
    match words.as_slice() {
        ["serve"] => serve(options, &data_dir),
        ["token"] => print_token(options, &data_dir),
        ["workspace", "list"] => list_workspaces(&data_dir),
        ["workspace", "add", name] => add_workspace(&data_dir, name),
        ["workspace", "rename", workspace, name] => rename_workspace(&data_dir, workspace, name),
        ["project", "add", workspace, folder] => add_project(&data_dir, workspace, folder),
        ["project", "remove", project] => remove_project(&data_dir, project),
        ["schedule", rest @ ..] => run_schedule_command(&data_dir, rest),
        _ => Err(USAGE.into()),
    }
}

fn main() -> ExitCode {
    let options = match parsed_options(std::env::args().skip(1)) {
        Ok(options) => options,
        Err(problem) => {
            eprintln!("onyxhive: {problem}\n\n{USAGE}");
            return ExitCode::FAILURE;
        }
    };
    if options.is_help {
        println!("{USAGE}");
        return ExitCode::SUCCESS;
    }
    if let Err(problem) = run(&options) {
        eprintln!("onyxhive: {problem}");
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}
