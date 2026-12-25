use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::Serialize;

use crate::chat_media::ShownMedia;
use crate::chats;
use crate::db::Db;
use crate::error::AppResult;
use crate::events::EventBus;
use crate::machine_health::HealthProbe;
use crate::notifier::Notifier;
use crate::project_files::ProjectFiles;
use crate::prs::GitHub;
use crate::push::ExpoPushTransport;
use crate::restart::Restarter;
use crate::runtime::AgentRuntime;
use crate::scripts::ScriptRuns;
use crate::spending::SpendLedger;
use crate::terminals::Terminals;
use crate::voice::Voice;
use crate::workspaces;

pub(crate) const DATABASE_FILE: &str = "exarch.sqlite3";

struct Shared {
    db: Db,
    data_dir: PathBuf,
    events: Arc<EventBus>,
    notifier: Notifier,
    runtime: AgentRuntime,
    github: GitHub,
    project_files: ProjectFiles,
    script_runs: ScriptRuns,
    terminals: Terminals,
    voice: Voice,
    spend_ledger: SpendLedger,
    health_probe: HealthProbe,
    restarter: Restarter,
    shown_media: ShownMedia,
}

#[derive(Clone)]
pub struct Hive {
    shared: Arc<Shared>,
}

impl Hive {
    pub fn open(data_dir: &Path) -> AppResult<Hive> {
        let hive = Hive::open_shared(data_dir)?;
        chats::settle_orphaned_turns(&hive.db().connection())?;
        Ok(hive)
    }

    pub fn open_shared(data_dir: &Path) -> AppResult<Hive> {
        std::fs::create_dir_all(data_dir)?;
        let db = Db::open(&data_dir.join(DATABASE_FILE))?;
        workspaces::ensure_default_workspace(&db.connection())?;
        Ok(Hive::with(db, data_dir))
    }

    #[cfg(test)]
    pub fn in_memory(data_dir: &Path) -> AppResult<Hive> {
        let db = Db::open_in_memory()?;
        workspaces::ensure_default_workspace(&db.connection())?;
        Ok(Hive::with(db, data_dir))
    }

    fn with(db: Db, data_dir: &Path) -> Hive {
        let events = Arc::new(EventBus::default());
        let shared = Shared {
            db,
            data_dir: data_dir.to_path_buf(),
            notifier: Notifier::new(Arc::new(ExpoPushTransport::default())),
            events,
            runtime: AgentRuntime::default(),
            github: GitHub::default(),
            project_files: ProjectFiles::default(),
            script_runs: ScriptRuns::default(),
            terminals: Terminals::default(),
            voice: Voice::default(),
            spend_ledger: SpendLedger::default(),
            health_probe: HealthProbe::default(),
            restarter: Restarter::default(),
            shown_media: ShownMedia::default(),
        };
        Hive { shared: Arc::new(shared) }
    }

    pub fn db(&self) -> &Db {
        &self.shared.db
    }

    pub fn data_dir(&self) -> &Path {
        &self.shared.data_dir
    }

    pub fn events(&self) -> &EventBus {
        &self.shared.events
    }

    pub(crate) fn notifier(&self) -> &Notifier {
        &self.shared.notifier
    }

    pub fn emit(&self, name: &'static str, payload: &impl Serialize) {
        self.shared.events.publish(name, payload);
    }

    pub(crate) fn runtime(&self) -> &AgentRuntime {
        &self.shared.runtime
    }

    pub(crate) fn github(&self) -> &GitHub {
        &self.shared.github
    }

    pub(crate) fn project_files(&self) -> &ProjectFiles {
        &self.shared.project_files
    }

    pub(crate) fn script_runs(&self) -> &ScriptRuns {
        &self.shared.script_runs
    }

    pub(crate) fn terminals(&self) -> &Terminals {
        &self.shared.terminals
    }

    pub(crate) fn voice(&self) -> &Voice {
        &self.shared.voice
    }

    pub(crate) fn spend_ledger(&self) -> &SpendLedger {
        &self.shared.spend_ledger
    }

    pub(crate) fn health_probe(&self) -> &HealthProbe {
        &self.shared.health_probe
    }

    pub(crate) fn restarter(&self) -> &Restarter {
        &self.shared.restarter
    }

    pub(crate) fn shown_media(&self) -> &ShownMedia {
        &self.shared.shown_media
    }

    pub fn shutdown(&self) {
        self.runtime().shutdown();
        self.script_runs().stop_all();
        self.terminals().close_all();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::chats::ChatState;
    use crate::db::new_id;

    fn running_chat(hive: &Hive) {
        hive.db()
            .connection()
            .execute_batch(
                "INSERT INTO projects (id, workspace_id, path, name) SELECT 'p', id, '/p', 'p' FROM workspaces; \
                 INSERT INTO chats (id, workspace_id, project_id, provider, command, model, effort, session_id, \
                 title, state, created_at, updated_at) SELECT 'c', workspace_id, id, 'Claude Code', 'claude', \
                 'default', '', 's', 't', 'running', 1, 1 FROM projects WHERE id = 'p';",
            )
            .unwrap();
    }

    fn state_of_chat(hive: &Hive) -> ChatState {
        chats::chat(&hive.db().connection(), "c").unwrap().state
    }

    #[test]
    fn only_the_owner_settles_turns_left_running_while_one_shot_commands_leave_them_live() {
        let folder = std::env::temp_dir().join(format!("exarch-open-{}", new_id()));
        let owner = Hive::open(&folder).unwrap();
        running_chat(&owner);
        let one_shot = Hive::open_shared(&folder).unwrap();
        assert_eq!(state_of_chat(&one_shot), ChatState::Running);
        drop(one_shot);
        assert_eq!(state_of_chat(&owner), ChatState::Running);
        let restarted_owner = Hive::open(&folder).unwrap();
        assert_eq!(state_of_chat(&restarted_owner), ChatState::Review);
        std::fs::remove_dir_all(folder).unwrap();
    }
}
