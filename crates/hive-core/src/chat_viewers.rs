use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};

#[derive(Default)]
struct ViewedChats {
    next_viewer: u64,
    by_viewer: HashMap<u64, String>,
}

#[derive(Clone, Default)]
pub(crate) struct ChatViewers(Arc<Mutex<ViewedChats>>);

impl ChatViewers {
    fn locked(&self) -> MutexGuard<'_, ViewedChats> {
        self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub(crate) fn viewer(&self) -> ChatViewer {
        let mut viewed = self.locked();
        let id = viewed.next_viewer;
        viewed.next_viewer += 1;
        ChatViewer { viewers: self.clone(), id }
    }

    pub(crate) fn is_viewed(&self, chat_id: &str) -> bool {
        self.locked().by_viewer.values().any(|viewed| viewed == chat_id)
    }
}

pub struct ChatViewer {
    viewers: ChatViewers,
    id: u64,
}

impl ChatViewer {
    pub fn view(&self, chat_id: Option<String>) {
        let mut viewed = self.viewers.locked();
        match chat_id {
            Some(chat_id) => viewed.by_viewer.insert(self.id, chat_id),
            None => viewed.by_viewer.remove(&self.id),
        };
    }
}

impl Drop for ChatViewer {
    fn drop(&mut self) {
        self.view(None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_chat_counts_as_viewed_while_any_viewer_has_it_open() {
        let viewers = ChatViewers::default();
        let phone = viewers.viewer();
        let tablet = viewers.viewer();
        phone.view(Some("c1".into()));
        tablet.view(Some("c1".into()));
        phone.view(Some("c2".into()));
        assert!(viewers.is_viewed("c1") && viewers.is_viewed("c2"));
        tablet.view(None);
        assert!(!viewers.is_viewed("c1"));
        drop(phone);
        assert!(!viewers.is_viewed("c2"));
    }
}
