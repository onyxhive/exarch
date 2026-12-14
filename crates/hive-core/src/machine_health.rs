use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use sysinfo::{Disks, MINIMUM_CPU_UPDATE_INTERVAL, System};

use crate::chats::AgentCommand;
use crate::db::now_millis;
use crate::error::AppResult;
use crate::hive::Hive;
use crate::process::{STRIPPED_ENV, login_shell};
use crate::protocol::clipped;
use crate::subprocess::{self, Limits};

const HEALTH_FRESHNESS: Duration = Duration::from_secs(5);
const CLI_VERSION_FRESHNESS: Duration = Duration::from_secs(10 * 60);
const CLI_VERSION_LIMITS: Limits =
    Limits { timeout: Duration::from_secs(20), max_output: 64 * 1024, label: "claude --version" };
const VERSION_LENGTH: usize = 60;
const PERCENT_PRECISION: f64 = 10.0;
const HIVE_VERSION: &str = env!("CARGO_PKG_VERSION");
const CLI_NOT_FOUND: &str = "not installed on this machine";

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(rename_all = "lowercase")]
pub enum VolumeRole {
    Data,
    Projects,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Volume {
    pub mount_point: String,
    pub total_bytes: u64,
    pub available_bytes: u64,
    pub roles: BTreeSet<VolumeRole>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LoadAverage {
    pub one: f64,
    pub five: f64,
    pub fifteen: f64,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Memory {
    pub total_bytes: u64,
    pub used_bytes: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CliVersion {
    pub command: AgentCommand,
    pub version: Option<String>,
    pub problem: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MachineHealth {
    pub checked_at: i64,
    pub cpu_percent: f64,
    pub load_average: LoadAverage,
    pub memory: Memory,
    pub volumes: Vec<Volume>,
    pub machine_uptime_secs: u64,
    pub hive_uptime_secs: u64,
    pub hive_version: String,
    pub running_agents: usize,
    pub cli_versions: Vec<CliVersion>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Mount {
    pub mount_point: PathBuf,
    pub total_bytes: u64,
    pub available_bytes: u64,
}

pub struct HealthProbe {
    started_at: Instant,
    system: Mutex<Option<System>>,
    latest: Mutex<Option<(Instant, MachineHealth)>>,
    cli_versions: Mutex<Option<(Instant, Vec<CliVersion>)>>,
}

impl Default for HealthProbe {
    fn default() -> Self {
        HealthProbe {
            started_at: Instant::now(),
            system: Mutex::new(None),
            latest: Mutex::new(None),
            cli_versions: Mutex::new(None),
        }
    }
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn rounded(value: f64) -> f64 {
    (value * PERCENT_PRECISION).round() / PERCENT_PRECISION
}

fn sampled_system() -> System {
    let mut system = System::new();
    system.refresh_cpu_usage();
    thread::sleep(MINIMUM_CPU_UPDATE_INTERVAL);
    system
}

fn mount_of<'a>(path: &Path, mounts: &'a [Mount]) -> Option<&'a Mount> {
    mounts
        .iter()
        .filter(|mount| path.starts_with(&mount.mount_point))
        .max_by_key(|mount| mount.mount_point.components().count())
}

pub fn volumes_of(paths: &[(PathBuf, VolumeRole)], mounts: &[Mount]) -> Vec<Volume> {
    let mut volumes: Vec<Volume> = Vec::new();
    for (path, role) in paths {
        let Some(mount) = mount_of(path, mounts) else { continue };
        let mount_point = mount.mount_point.to_string_lossy().into_owned();
        match volumes.iter_mut().find(|volume| volume.mount_point == mount_point) {
            Some(volume) => {
                volume.roles.insert(*role);
            }
            None => volumes.push(Volume {
                mount_point,
                total_bytes: mount.total_bytes,
                available_bytes: mount.available_bytes,
                roles: BTreeSet::from([*role]),
            }),
        }
    }
    volumes
}

fn mounted_disks() -> Vec<Mount> {
    Disks::new_with_refreshed_list()
        .list()
        .iter()
        .map(|disk| Mount {
            mount_point: disk.mount_point().to_path_buf(),
            total_bytes: disk.total_space(),
            available_bytes: disk.available_space(),
        })
        .collect()
}

pub fn version_line(stdout: &str) -> Option<String> {
    let line = stdout.lines().map(str::trim).rfind(|line| !line.is_empty())?;
    Some(clipped(line, VERSION_LENGTH))
}

fn cli_version(command: AgentCommand) -> CliVersion {
    let mut shell = Command::new(login_shell());
    shell.args(["-l", "-i", "-c", &format!("{} --version", command.as_str())]);
    for name in STRIPPED_ENV {
        shell.env_remove(name);
    }
    let (version, problem) = match subprocess::run(&mut shell, CLI_VERSION_LIMITS) {
        Ok(output) if output.is_success => (version_line(&output.stdout), None),
        Ok(_) => (None, Some(CLI_NOT_FOUND.to_string())),
        Err(error) => (None, Some(error.to_string())),
    };
    CliVersion { command, version, problem }
}

fn cli_versions() -> Vec<CliVersion> {
    let probes: Vec<_> = AgentCommand::CLAUDE_ACCOUNTS
        .iter()
        .map(|command| {
            let command = *command;
            thread::spawn(move || cli_version(command))
        })
        .collect();
    probes.into_iter().filter_map(|probe| probe.join().ok()).collect()
}

impl HealthProbe {
    fn cpu_and_memory(&self) -> (f64, Memory) {
        let mut system = locked(&self.system);
        let system = system.get_or_insert_with(sampled_system);
        system.refresh_cpu_usage();
        system.refresh_memory();
        let memory = Memory { total_bytes: system.total_memory(), used_bytes: system.used_memory() };
        (rounded(f64::from(system.global_cpu_usage())), memory)
    }

    fn cli_versions(&self) -> Vec<CliVersion> {
        let mut cached = locked(&self.cli_versions);
        if let Some((_, versions)) = cached.as_ref().filter(|(at, _)| at.elapsed() < CLI_VERSION_FRESHNESS) {
            return versions.clone();
        }
        let versions = cli_versions();
        *cached = Some((Instant::now(), versions.clone()));
        versions
    }
}

fn load_average() -> LoadAverage {
    let load = System::load_average();
    LoadAverage { one: rounded(load.one), five: rounded(load.five), fifteen: rounded(load.fifteen) }
}

impl Hive {
    fn volume_paths(&self) -> AppResult<Vec<(PathBuf, VolumeRole)>> {
        let data = std::iter::once((self.data_dir().to_path_buf(), VolumeRole::Data));
        let projects = self.list_workspaces()?.into_iter().flat_map(|workspace| workspace.projects);
        Ok(data.chain(projects.map(|project| (PathBuf::from(project.path), VolumeRole::Projects))).collect())
    }

    fn measured_health(&self) -> AppResult<MachineHealth> {
        let probe = self.health_probe();
        let (cpu_percent, memory) = probe.cpu_and_memory();
        Ok(MachineHealth {
            checked_at: now_millis(),
            cpu_percent,
            load_average: load_average(),
            memory,
            volumes: volumes_of(&self.volume_paths()?, &mounted_disks()),
            machine_uptime_secs: System::uptime(),
            hive_uptime_secs: probe.started_at.elapsed().as_secs(),
            hive_version: HIVE_VERSION.to_string(),
            running_agents: self.runtime().busy_agent_count(),
            cli_versions: probe.cli_versions(),
        })
    }

    pub fn machine_health(&self) -> AppResult<MachineHealth> {
        let mut latest = locked(&self.health_probe().latest);
        if let Some((_, health)) = latest.as_ref().filter(|(at, _)| at.elapsed() < HEALTH_FRESHNESS) {
            return Ok(health.clone());
        }
        let health = self.measured_health()?;
        *latest = Some((Instant::now(), health.clone()));
        Ok(health)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mount(point: &str, total_bytes: u64) -> Mount {
        Mount { mount_point: PathBuf::from(point), total_bytes, available_bytes: total_bytes / 2 }
    }

    #[test]
    fn puts_each_path_on_its_deepest_mount_and_merges_shared_volumes() {
        let mounts = [mount("/", 100), mount("/home", 200), mount("/home/me/big", 300)];
        let paths = [
            (PathBuf::from("/home/me/.local/share/onyx-hive"), VolumeRole::Data),
            (PathBuf::from("/home/me/code/api"), VolumeRole::Projects),
            (PathBuf::from("/home/me/big/repo"), VolumeRole::Projects),
            (PathBuf::from("/home/me/bigger"), VolumeRole::Projects),
        ];
        let volumes = volumes_of(&paths, &mounts);
        let summary: Vec<(&str, u64, Vec<VolumeRole>)> = volumes
            .iter()
            .map(|volume| (volume.mount_point.as_str(), volume.total_bytes, volume.roles.iter().copied().collect()))
            .collect();
        assert_eq!(
            summary,
            vec![
                ("/home", 200, vec![VolumeRole::Data, VolumeRole::Projects]),
                ("/home/me/big", 300, vec![VolumeRole::Projects]),
            ]
        );
    }

    #[test]
    fn skips_paths_outside_every_mount() {
        assert!(volumes_of(&[(PathBuf::from("/srv/x"), VolumeRole::Data)], &[mount("/home", 1)]).is_empty());
    }

    #[test]
    fn reads_the_version_from_the_last_line_shell_start_up_noise_aside() {
        assert_eq!(version_line("welcome!\n\n2.1.346 (Claude Code)\n"), Some("2.1.346 (Claude Code)".into()));
        assert_eq!(version_line("  \n"), None);
    }

    #[test]
    fn serializes_roles_and_sizes_for_the_phone() {
        let volume = &volumes_of(&[(PathBuf::from("/data"), VolumeRole::Data)], &[mount("/", 10)])[0];
        let value = serde_json::to_value(volume).unwrap();
        assert_eq!(
            value,
            serde_json::json!({"mountPoint": "/", "totalBytes": 10, "availableBytes": 5, "roles": ["data"]})
        );
    }

    #[test]
    fn reports_this_hive_without_agents_running() {
        let folder = std::env::temp_dir().join(format!("onyx-hive-health-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&folder).unwrap();
        let hive = Hive::in_memory(&folder).unwrap();
        let (cpu_percent, memory) = hive.health_probe().cpu_and_memory();
        assert!((0.0..=100.0).contains(&cpu_percent));
        assert!(memory.total_bytes >= memory.used_bytes && memory.total_bytes > 0);
        assert_eq!(hive.runtime().busy_agent_count(), 0);
        assert!(!volumes_of(&hive.volume_paths().unwrap(), &mounted_disks()).is_empty());
    }
}
