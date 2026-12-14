use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};
use crate::hive::Hive;

pub const HIVE_RESTARTING: &str = "hive-restarting";
const CANNOT_RESTART: &str = "This hive can't restart itself. Restart it on the machine it runs on.";
const ALREADY_RESTARTING: &str = "This hive is already restarting.";

type RestartHandler = Arc<dyn Fn() + Send + Sync>;

#[derive(Default)]
pub struct Restarter {
    handler: Mutex<Option<RestartHandler>>,
    has_begun: AtomicBool,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RestartRequest {
    #[serde(default)]
    pub force: bool,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RestartNotice {
    pub stopped_agents: usize,
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn restart_refusal(busy_agents: usize, request: &RestartRequest) -> Option<String> {
    if busy_agents == 0 || request.force {
        return None;
    }
    let agents = if busy_agents == 1 { "1 agent is".to_string() } else { format!("{busy_agents} agents are") };
    Some(format!("{agents} mid-turn. Restart anyway to stop them."))
}

impl Hive {
    pub fn on_restart_request(&self, handler: impl Fn() + Send + Sync + 'static) {
        *locked(&self.restarter().handler) = Some(Arc::new(handler));
    }

    pub fn restart_hive(&self, request: &RestartRequest) -> AppResult<()> {
        let restarter = self.restarter();
        let handler = locked(&restarter.handler).clone().ok_or_else(|| AppError::Agent(CANNOT_RESTART.into()))?;
        let busy_agents = self.runtime().busy_agent_count();
        if let Some(refusal) = restart_refusal(busy_agents, request) {
            return Err(AppError::Agent(refusal));
        }
        if restarter.has_begun.swap(true, Ordering::SeqCst) {
            return Err(AppError::Agent(ALREADY_RESTARTING.into()));
        }
        self.emit(HIVE_RESTARTING, &RestartNotice { stopped_agents: busy_agents });
        handler();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::AtomicUsize;

    use super::*;

    fn scratch_hive() -> Hive {
        let folder = std::env::temp_dir().join(format!("onyx-hive-restart-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&folder).unwrap();
        Hive::in_memory(&folder).unwrap()
    }

    #[test]
    fn refuses_while_agents_are_mid_turn_unless_forced() {
        let gentle = RestartRequest { force: false };
        let forced = RestartRequest { force: true };
        assert_eq!(restart_refusal(0, &gentle), None);
        assert_eq!(restart_refusal(3, &forced), None);
        assert_eq!(restart_refusal(1, &gentle).as_deref(), Some("1 agent is mid-turn. Restart anyway to stop them."));
        assert_eq!(restart_refusal(2, &gentle).as_deref(), Some("2 agents are mid-turn. Restart anyway to stop them."));
    }

    #[test]
    fn refuses_when_nothing_on_this_machine_can_restart_the_hive() {
        let hive = scratch_hive();
        assert_eq!(hive.restart_hive(&RestartRequest::default()).unwrap_err().to_string(), CANNOT_RESTART);
    }

    #[test]
    fn announces_the_restart_to_clients_before_handing_over_and_only_once() {
        let hive = scratch_hive();
        let order = Arc::new(Mutex::new(Vec::new()));
        let restarts = Arc::new(AtomicUsize::new(0));
        let (seen, counted) = (order.clone(), restarts.clone());
        hive.events().subscribe(move |event| seen.lock().unwrap().push(format!("{}={}", event.name, event.payload)));
        let handed = order.clone();
        hive.on_restart_request(move || {
            counted.fetch_add(1, Ordering::SeqCst);
            handed.lock().unwrap().push("restart".to_string());
        });
        hive.restart_hive(&RestartRequest::default()).unwrap();
        let again = hive.restart_hive(&RestartRequest { force: true }).unwrap_err();
        assert_eq!(again.to_string(), ALREADY_RESTARTING);
        assert_eq!(restarts.load(Ordering::SeqCst), 1);
        assert_eq!(
            *order.lock().unwrap(),
            vec![format!(r#"{HIVE_RESTARTING}={{"stoppedAgents":0}}"#), "restart".into()]
        );
    }
}
