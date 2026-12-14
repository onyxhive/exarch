use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::Serialize;

use crate::chats;
use crate::db::Db;
use crate::error::AppResult;
use crate::events::EventBus;
use crate::notifier::Notifier;
use crate::project_files::ProjectFiles;
use crate::prs::GitHub;
use crate::runtime::AgentRuntime;
use crate::scripts::ScriptRuns;
use crate::terminals::Terminals;
use crate::voice::Voice;
use crate::workspaces;

const DATABASE_FILE: &str = "onyx-hive.sqlite3";

struct Shared {
    db: Db,
    data_dir: PathBuf,
    events: EventBus,
    notifier: Notifier,
    runtime: AgentRuntime,
    github: GitHub,
    project_files: ProjectFiles,
    script_runs: ScriptRuns,
    terminals: Terminals,
    voice: Voice,
}

#[derive(Clone)]
pub struct Hive {
    shared: Arc<Shared>,
}

impl Hive {
    pub fn open(data_dir: &Path) -> AppResult<Hive> {
        std::fs::create_dir_all(data_dir)?;
        let db = Db::open(&data_dir.join(DATABASE_FILE))?;
        workspaces::ensure_default_workspace(&db.connection())?;
        chats::settle_orphaned_turns(&db.connection())?;
        Ok(Hive::with(db, data_dir))
    }

    #[cfg(test)]
    pub fn in_memory(data_dir: &Path) -> AppResult<Hive> {
        let db = Db::open_in_memory()?;
        workspaces::ensure_default_workspace(&db.connection())?;
        Ok(Hive::with(db, data_dir))
    }

    fn with(db: Db, data_dir: &Path) -> Hive {
        let shared = Shared {
            db,
            data_dir: data_dir.to_path_buf(),
            events: EventBus::default(),
            notifier: Notifier::default(),
            runtime: AgentRuntime::default(),
            github: GitHub::default(),
            project_files: ProjectFiles::default(),
            script_runs: ScriptRuns::default(),
            terminals: Terminals::default(),
            voice: Voice::default(),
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

    pub fn shutdown(&self) {
        self.runtime().shutdown();
        self.script_runs().stop_all();
        self.terminals().close_all();
    }
}
