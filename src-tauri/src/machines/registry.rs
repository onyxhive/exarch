use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};

use serde::Serialize;
use serde_json::Value;

use super::link::{Caller, Link, LinkState, Signal, Target};
use super::saved::{MachineDraft, SavedMachine, load_machines, saved_machine_of, store_machines};

const UNKNOWN_MACHINE: &str = "That machine is not saved on this Mac";
const ALREADY_SAVED: &str = "That machine is already saved";

pub type Announcer = Arc<dyn Fn(&str, Signal) + Send + Sync>;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MachineView {
    id: String,
    name: String,
    address: String,
    has_token: bool,
    #[serde(flatten)]
    state: LinkState,
}

struct Entry {
    saved: SavedMachine,
    link: Link,
}

impl Entry {
    fn view(&self) -> MachineView {
        MachineView {
            id: self.saved.id.clone(),
            name: self.saved.name.clone(),
            address: self.saved.address.clone(),
            has_token: self.saved.token.is_some(),
            state: self.link.state(),
        }
    }
}

pub struct MachineRegistry {
    data_dir: PathBuf,
    announce: Announcer,
    entries: Mutex<Vec<Entry>>,
}

fn linked(saved: SavedMachine, announce: &Announcer) -> Result<Entry, String> {
    let target = Target { url: saved.socket_url()?, token: saved.token.clone() };
    let announce = Arc::clone(announce);
    let machine_id = saved.id.clone();
    let link = Link::start(target, Arc::new(move |signal| announce(&machine_id, signal)));
    Ok(Entry { saved, link })
}

impl MachineRegistry {
    pub fn open(data_dir: PathBuf, announce: Announcer) -> Self {
        let entries = load_machines(&data_dir).into_iter().filter_map(|saved| linked(saved, &announce).ok()).collect();
        MachineRegistry { data_dir, announce, entries: Mutex::new(entries) }
    }

    fn entries(&self) -> MutexGuard<'_, Vec<Entry>> {
        self.entries.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn store(&self, entries: &[Entry], extra: Option<&SavedMachine>) -> Result<(), String> {
        let saved: Vec<SavedMachine> = entries.iter().map(|entry| entry.saved.clone()).chain(extra.cloned()).collect();
        store_machines(&self.data_dir, &saved).map_err(|error| error.to_string())
    }

    pub fn list(&self) -> Vec<MachineView> {
        self.entries().iter().map(Entry::view).collect()
    }

    pub fn saved_addresses(&self) -> Vec<String> {
        self.entries().iter().map(|entry| entry.saved.address.clone()).collect()
    }

    pub fn add(&self, draft: MachineDraft) -> Result<MachineView, String> {
        let saved = saved_machine_of(draft)?;
        let url = saved.socket_url()?;
        let mut entries = self.entries();
        if entries.iter().any(|entry| entry.saved.socket_url().as_deref() == Ok(url.as_str())) {
            return Err(ALREADY_SAVED.to_string());
        }
        self.store(&entries, Some(&saved))?;
        let entry = linked(saved, &self.announce)?;
        let view = entry.view();
        entries.push(entry);
        Ok(view)
    }

    pub fn remove(&self, machine_id: &str) -> Result<(), String> {
        let mut entries = self.entries();
        let index = entries.iter().position(|entry| entry.saved.id == machine_id).ok_or(UNKNOWN_MACHINE)?;
        let removed = entries.remove(index);
        if let Err(error) = self.store(&entries, None) {
            entries.insert(index, removed);
            return Err(error);
        }
        Ok(())
    }

    pub fn caller(&self, machine_id: &str) -> Result<Caller, String> {
        let entries = self.entries();
        let entry = entries.iter().find(|entry| entry.saved.id == machine_id).ok_or(UNKNOWN_MACHINE)?;
        Ok(entry.link.caller())
    }

    pub async fn call(&self, machine_id: &str, command: String, args: Value) -> Result<Value, String> {
        let caller = self.caller(machine_id)?;
        caller.call(command, args).await
    }
}
