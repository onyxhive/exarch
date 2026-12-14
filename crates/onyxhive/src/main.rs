use std::error::Error;
use std::io;
use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use hive_core::Hive;
use hive_server::{DEFAULT_PORT, HEARTBEAT, remote_token, rotate_remote_token, tailscale_ipv4, token_path};
use tokio::signal::unix::{SignalKind, signal};

type Outcome = Result<(), Box<dyn Error>>;

const DATA_DIR_NAME: &str = "onyx-hive";
const USAGE: &str = "\
Usage:
  onyxhive serve [--bind ADDR] [--port N] [--data-dir DIR]
  onyxhive token [--rotate] [--data-dir DIR]
  onyxhive workspace list [--data-dir DIR]
  onyxhive workspace add <name> [--data-dir DIR]
  onyxhive project add <workspace> <path> [--data-dir DIR]

serve binds to this machine's Tailscale IPv4 address unless --bind is given.
The default port is 7878 and the default data dir is ~/.local/share/onyx-hive on Linux.";

struct Options {
    words: Vec<String>,
    data_dir: Option<PathBuf>,
    bind: Option<IpAddr>,
    port: u16,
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

fn serve(options: &Options, data_dir: &Path) -> Outcome {
    let ip = match options.bind {
        Some(ip) => ip,
        None => IpAddr::V4(tailscale_ipv4()?),
    };
    let hive = Hive::open(data_dir)?;
    hive.start_reaper();
    let server = hive_server::start(hive.clone(), SocketAddr::new(ip, options.port), HEARTBEAT)?;
    println!("Onyx Hive is listening on {}", server.socket_url());
    println!("Pair the phone app with that address and the token in {}", token_path(data_dir).display());
    println!("Print the token with: onyxhive token");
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
    for workspace in Hive::open(data_dir)?.list_workspaces()? {
        println!("{}  {}", workspace.id, workspace.name);
        for project in workspace.projects {
            println!("    {}  {}", project.id, project.path);
        }
    }
    Ok(())
}

fn add_workspace(data_dir: &Path, name: &str) -> Outcome {
    let workspace = Hive::open(data_dir)?.create_workspace(name)?;
    println!("{}  {}", workspace.id, workspace.name);
    Ok(())
}

fn workspace_id(hive: &Hive, wanted: &str) -> Result<String, Box<dyn Error>> {
    let found =
        hive.list_workspaces()?.into_iter().find(|workspace| workspace.id == wanted || workspace.name == wanted);
    found.map(|workspace| workspace.id).ok_or_else(|| format!("no workspace has the id or name {wanted}").into())
}

fn add_project(data_dir: &Path, workspace: &str, folder: &str) -> Outcome {
    let hive = Hive::open(data_dir)?;
    let folder = std::fs::canonicalize(folder).map_err(|error| format!("{folder}: {error}"))?;
    let project = hive.add_project(&workspace_id(&hive, workspace)?, &folder)?;
    println!("{}  {}", project.id, project.path);
    Ok(())
}

fn run(options: &Options) -> Outcome {
    let data_dir = data_dir(options)?;
    let words: Vec<&str> = options.words.iter().map(String::as_str).collect();
    match words.as_slice() {
        ["serve"] => serve(options, &data_dir),
        ["token"] => print_token(options, &data_dir),
        ["workspace", "list"] => list_workspaces(&data_dir),
        ["workspace", "add", name] => add_workspace(&data_dir, name),
        ["project", "add", workspace, folder] => add_project(&data_dir, workspace, folder),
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
