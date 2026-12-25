use std::collections::HashSet;
use std::os::unix::process::CommandExt;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{Map, Value};

use crate::chats::{AgentCommand, PermissionMode};

pub const STRIPPED_ENV: &[&str] = &[
    "CLAUDECODE",
    "CLAUDE_CODE_CHILD_SESSION",
    "CLAUDE_CODE_SESSION_ID",
    "CLAUDE_CODE_ENTRYPOINT",
    "CLAUDE_CODE_MESSAGING_SOCKET",
    "CLAUDE_CODE_MESSAGING_TOKEN",
    "CLAUDE_CODE_SESSION_ATTENDED",
    "CLAUDE_CODE_EXECPATH",
    "CLAUDE_PID",
    "CLAUDE_EFFORT",
    "CLAUDE_AGENT_SDK_VERSION",
    "ANTHROPIC_API_KEY",
    "CLAUDE_CONFIG_DIR",
];
#[cfg(target_os = "macos")]
const FALLBACK_SHELL: &str = "/bin/zsh";
#[cfg(not(target_os = "macos"))]
const FALLBACK_SHELL: &str = "/bin/sh";
pub const DEFAULT_MODEL: &str = "default";
pub const SHOW_MEDIA_NOTE: &str = "This chat runs in Exarch, which renders media inside your reply. \
To show the user an image, a video or an HTML page, save it to a file and put ![short caption](/absolute/path) \
on its own line in your reply. Use an absolute path, and wrap it in angle brackets when it has spaces: \
![caption](</path/with spaces.png>). Supported: png, jpg, gif, webp, svg, mp4, m4v, mov, webm, html. \
HTML must be one self-contained file. Do this whenever the user asks to see something or you made something \
visual for them. Do not show screenshots you took only to check your own work.";
#[cfg(test)]
pub const STAND_IN_AGENT: &str = "stand-in-agent";
const ZOMBIE_STATUS: char = 'Z';
const GRACE_PERIOD: Duration = Duration::from_secs(3);
const EXIT_POLL_INTERVAL: Duration = Duration::from_millis(50);
const STREAM_FLAGS: &[&str] = &[
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--permission-prompt-tool",
    "stdio",
];

pub enum SessionFlag {
    Start(String),
    Resume(String),
    Fork { from: String, into: String },
    ForkUnsaved(String),
    Discover,
}

impl SessionFlag {
    fn is_chat(&self) -> bool {
        matches!(self, SessionFlag::Start(_) | SessionFlag::Resume(_) | SessionFlag::Fork { .. })
    }
}

pub struct Launch<'a> {
    pub command: AgentCommand,
    pub model: &'a str,
    pub effort: &'a str,
    pub permission_mode: PermissionMode,
    pub is_fast_mode: bool,
    pub is_ultracode: bool,
    pub agent: &'a str,
    pub project_permissions: Option<Value>,
    pub session: SessionFlag,
    pub cwd: &'a Path,
}

pub fn shell_quote(argument: &str) -> String {
    let is_plain = !argument.is_empty()
        && argument.chars().all(|character| character.is_ascii_alphanumeric() || "-_./=:@".contains(character));
    if is_plain {
        return argument.to_string();
    }
    format!("'{}'", argument.replace('\'', r"'\''"))
}

fn flag_settings(launch: &Launch<'_>) -> Option<String> {
    let mut settings = Map::new();
    if launch.is_fast_mode {
        settings.insert("fastMode".into(), Value::Bool(true));
    }
    if launch.is_ultracode {
        settings.insert("ultracode".into(), Value::Bool(true));
    }
    if let Some(permissions) = &launch.project_permissions {
        settings.insert("permissions".into(), permissions.clone());
    }
    (!settings.is_empty()).then(|| Value::Object(settings).to_string())
}

fn arguments(launch: &Launch<'_>) -> Vec<String> {
    let mut arguments: Vec<String> =
        std::iter::once(launch.command.as_str()).chain(STREAM_FLAGS.iter().copied()).map(String::from).collect();
    if launch.session.is_chat() {
        arguments.extend(["--append-system-prompt".to_string(), SHOW_MEDIA_NOTE.to_string()]);
    }
    if !launch.model.is_empty() && launch.model != DEFAULT_MODEL {
        arguments.extend(["--model".to_string(), launch.model.to_string()]);
    }
    if !launch.effort.is_empty() {
        arguments.extend(["--effort".to_string(), launch.effort.to_string()]);
    }
    arguments.extend(["--permission-mode".to_string(), launch.permission_mode.as_str().to_string()]);
    if !launch.agent.is_empty() {
        arguments.extend(["--agent".to_string(), launch.agent.to_string()]);
    }
    if let Some(settings) = flag_settings(launch) {
        arguments.extend(["--settings".to_string(), settings]);
    }
    match &launch.session {
        SessionFlag::Start(session_id) => arguments.extend(["--session-id".to_string(), session_id.clone()]),
        SessionFlag::Resume(session_id) => arguments.extend(["--resume".to_string(), session_id.clone()]),
        SessionFlag::Fork { from, into } => arguments.extend([
            "--resume".to_string(),
            from.clone(),
            "--fork-session".to_string(),
            "--session-id".to_string(),
            into.clone(),
        ]),
        SessionFlag::ForkUnsaved(session_id) => arguments.extend([
            "--resume".to_string(),
            session_id.clone(),
            "--fork-session".to_string(),
            "--no-session-persistence".to_string(),
        ]),
        SessionFlag::Discover => {}
    }
    arguments
}

pub fn command_line(launch: &Launch<'_>) -> String {
    arguments(launch).iter().map(|argument| shell_quote(argument)).collect::<Vec<_>>().join(" ")
}

pub fn login_shell() -> String {
    std::env::var("SHELL").ok().filter(|shell| shell.starts_with('/')).unwrap_or_else(|| FALLBACK_SHELL.to_string())
}

#[cfg(not(test))]
fn agent_shell(_: &Path) -> String {
    login_shell()
}

#[cfg(test)]
fn agent_shell(cwd: &Path) -> String {
    let stand_in = cwd.join(STAND_IN_AGENT);
    if stand_in.exists() { stand_in.to_string_lossy().into_owned() } else { login_shell() }
}

pub fn spawn(launch: &Launch<'_>) -> std::io::Result<Child> {
    let mut command = Command::new(agent_shell(launch.cwd));
    command
        .args(["-l", "-i", "-c", &command_line(launch)])
        .current_dir(launch.cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0);
    for name in STRIPPED_ENV {
        command.env_remove(name);
    }
    command.spawn()
}

fn signal_groups(process_groups: &HashSet<u32>, signal: &str) {
    let _ = Command::new("/bin/kill")
        .args([signal, "--"])
        .args(process_groups.iter().map(|process_group| format!("-{process_group}")))
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

fn has_exited(child: &mut Child) -> bool {
    !matches!(child.try_wait(), Ok(None))
}

fn is_living_member(listed: &str, process_groups: &HashSet<u32>) -> bool {
    let mut columns = listed.split_whitespace();
    let is_member = columns.next().and_then(|id| id.parse().ok()).is_some_and(|id| process_groups.contains(&id));
    is_member && !columns.next().is_some_and(|status| status.starts_with(ZOMBIE_STATUS))
}

fn has_living_member(process_groups: &HashSet<u32>) -> bool {
    let listing = Command::new("/bin/ps").args(["-A", "-o", "pgid=", "-o", "stat="]).stderr(Stdio::null()).output();
    match listing {
        Ok(listing) if listing.status.success() => {
            String::from_utf8_lossy(&listing.stdout).lines().any(|line| is_living_member(line, process_groups))
        }
        _ => true,
    }
}

pub fn terminate_all(children: &mut [&mut Child]) {
    let mut unreaped: Vec<&mut Child> = children
        .iter_mut()
        .map(|child| &mut **child)
        .filter_map(|child| (!has_exited(child)).then_some(child))
        .collect();
    if unreaped.is_empty() {
        return;
    }
    let process_groups: HashSet<u32> = unreaped.iter().map(|child| child.id()).collect();
    signal_groups(&process_groups, "-TERM");
    let deadline = Instant::now() + GRACE_PERIOD;
    while Instant::now() < deadline && has_living_member(&process_groups) {
        thread::sleep(EXIT_POLL_INTERVAL);
    }
    signal_groups(&process_groups, "-KILL");
    for child in &mut unreaped {
        let _ = child.wait();
    }
}

#[cfg(test)]
mod tests {
    use std::io::{BufRead, BufReader};

    use super::*;

    fn stopped_group(script: &str) -> (HashSet<u32>, Duration, std::path::PathBuf) {
        let folder = std::env::temp_dir().join(format!("exarch-process-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&folder).unwrap();
        let mut child = Command::new("/bin/sh")
            .args(["-c", script])
            .current_dir(&folder)
            .stdout(Stdio::piped())
            .process_group(0)
            .spawn()
            .unwrap();
        BufReader::new(child.stdout.as_mut().unwrap()).read_line(&mut String::new()).unwrap();
        let process_groups = HashSet::from([child.id()]);
        let started = Instant::now();
        terminate_all(&mut [&mut child]);
        (process_groups, started.elapsed(), folder)
    }

    #[test]
    fn kills_a_child_that_ignores_the_stop_after_its_main_process_has_exited() {
        let (process_groups, took, _) = stopped_group(
            r#"sh -c 'trap "" TERM; echo ready; while :; do sleep 0.1; done' & trap 'exit 0' TERM; wait"#,
        );
        let has_survivor = has_living_member(&process_groups);
        signal_groups(&process_groups, "-KILL");
        assert!(!has_survivor);
        assert!(took >= GRACE_PERIOD);
    }

    #[test]
    fn lets_a_child_finish_its_cleanup_after_its_main_process_has_exited() {
        let (_, took, folder) = stopped_group(
            r#"sh -c 'trap "sleep 0.3; echo saved > cleanup; exit 0" TERM; echo ready; while :; do sleep 0.05; done' &
            trap 'exit 0' TERM; wait"#,
        );
        assert_eq!(std::fs::read_to_string(folder.join("cleanup")).unwrap().trim(), "saved");
        assert!(took < GRACE_PERIOD);
    }

    #[test]
    fn stops_waiting_as_soon_as_the_whole_group_is_gone() {
        let (process_groups, took, _) = stopped_group("echo ready; exec sleep 30");
        assert!(!has_living_member(&process_groups));
        assert!(took < GRACE_PERIOD / 2, "{took:?}");
    }

    #[test]
    fn quotes_only_what_the_shell_would_split() {
        assert_eq!(shell_quote("claude-lyxa-team"), "claude-lyxa-team");
        assert_eq!(shell_quote("it's"), r"'it'\''s'");
        assert_eq!(shell_quote("a b"), "'a b'");
        assert_eq!(shell_quote(""), "''");
    }

    #[test]
    fn starts_new_sessions_with_an_id_and_resumes_later_ones() {
        let cwd = Path::new("/tmp");
        let start = Launch {
            command: AgentCommand::ClaudeLyxaTeam,
            model: "haiku",
            effort: "low",
            permission_mode: PermissionMode::AcceptEdits,
            is_fast_mode: false,
            is_ultracode: false,
            agent: "",
            project_permissions: None,
            session: SessionFlag::Start("abc".into()),
            cwd,
        };
        assert_eq!(
            command_line(&start),
            format!(
                "claude-lyxa-team -p --input-format stream-json --output-format stream-json --verbose \
                 --include-partial-messages --permission-prompt-tool stdio --append-system-prompt '{SHOW_MEDIA_NOTE}' \
                 --model haiku --effort low --permission-mode acceptEdits --session-id abc"
            )
        );
        let resume = Launch {
            command: AgentCommand::Claude,
            model: "default",
            effort: "",
            permission_mode: PermissionMode::BypassPermissions,
            is_fast_mode: false,
            is_ultracode: false,
            agent: "",
            project_permissions: None,
            session: SessionFlag::Resume("abc".into()),
            cwd,
        };
        assert!(command_line(&resume).ends_with(" --permission-mode bypassPermissions --resume abc"));
        assert!(!command_line(&resume).contains("exec"));
        let auto = Launch { permission_mode: PermissionMode::Auto, ..resume };
        assert!(command_line(&auto).contains(" --permission-mode auto --resume abc"));
        let fast = Launch { is_fast_mode: true, ..auto };
        assert!(command_line(&fast).ends_with(r#"auto --settings '{"fastMode":true}' --resume abc"#));
        let both = Launch { is_ultracode: true, ..fast };
        assert!(command_line(&both).contains(r#"--settings '{"fastMode":true,"ultracode":true}'"#));
        let coding = Launch { agent: "plugin:coding", ..both };
        assert!(command_line(&coding).contains(r#"--permission-mode auto --agent plugin:coding --settings"#));
        let ruled = Launch { project_permissions: Some(serde_json::json!({"allow": ["Bash(ls:*)"]})), ..coding };
        assert!(
            command_line(&ruled)
                .contains(r#"--settings '{"fastMode":true,"permissions":{"allow":["Bash(ls:*)"]},"ultracode":true}'"#)
        );
    }
    #[test]
    fn forks_a_side_chat_into_its_own_session_and_summarizes_without_saving() {
        let side = Launch {
            command: AgentCommand::Claude,
            model: "default",
            effort: "",
            permission_mode: PermissionMode::Default,
            is_fast_mode: false,
            is_ultracode: false,
            agent: "",
            project_permissions: None,
            session: SessionFlag::Fork { from: "parent".into(), into: "side".into() },
            cwd: Path::new("/tmp"),
        };
        assert!(
            command_line(&side).ends_with("--permission-mode default --resume parent --fork-session --session-id side")
        );
        let summary = Launch { session: SessionFlag::ForkUnsaved("side".into()), ..side };
        assert!(command_line(&summary).ends_with("--resume side --fork-session --no-session-persistence"));
    }

    fn prompt_note_for(session: SessionFlag) -> Option<String> {
        let launch = Launch {
            command: AgentCommand::Claude,
            model: DEFAULT_MODEL,
            effort: "",
            permission_mode: PermissionMode::Default,
            is_fast_mode: false,
            is_ultracode: false,
            agent: "",
            project_permissions: None,
            session,
            cwd: Path::new("/tmp"),
        };
        arguments(&launch).into_iter().skip_while(|argument| argument != "--append-system-prompt").nth(1)
    }

    #[test]
    fn tells_every_chat_how_to_show_media_but_not_the_helper_runs() {
        let fork = SessionFlag::Fork { from: "parent".into(), into: "side".into() };
        for session in [SessionFlag::Start("abc".into()), SessionFlag::Resume("abc".into()), fork] {
            assert_eq!(prompt_note_for(session).as_deref(), Some(SHOW_MEDIA_NOTE));
        }
        for session in [SessionFlag::ForkUnsaved("side".into()), SessionFlag::Discover] {
            assert_eq!(prompt_note_for(session), None);
        }
    }
}
