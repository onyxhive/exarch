use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};

#[derive(Default)]
struct ViewedChats {
    next_viewer: u64,
    by_viewer: HashMap<u64, String>,
}

type ViewListener = Arc<dyn Fn(&str) + Send + Sync>;

#[derive(Clone)]
pub(crate) struct ChatViewers {
    viewed: Arc<Mutex<ViewedChats>>,
    on_view: ViewListener,
}

impl Default for ChatViewers {
    fn default() -> Self {
        ChatViewers::telling(|_| {})
    }
}

impl ChatViewers {
    pub(crate) fn telling(on_view: impl Fn(&str) + Send + Sync + 'static) -> ChatViewers {
        ChatViewers { viewed: Arc::default(), on_view: Arc::new(on_view) }
    }

    fn locked(&self) -> MutexGuard<'_, ViewedChats> {
        self.viewed.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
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
        let Some(chat_id) = chat_id else {
            self.viewers.locked().by_viewer.remove(&self.id);
            return;
        };
        self.viewers.locked().by_viewer.insert(self.id, chat_id.clone());
        (self.viewers.on_view)(&chat_id);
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

    #[test]
    fn tells_the_listener_each_time_a_chat_is_opened() {
        let opened = Arc::new(Mutex::new(Vec::new()));
        let heard = Arc::clone(&opened);
        let viewers = ChatViewers::telling(move |chat_id| heard.lock().unwrap().push(chat_id.to_string()));
        let phone = viewers.viewer();
        phone.view(Some("c1".into()));
        phone.view(None);
        phone.view(Some("c1".into()));
        assert_eq!(*opened.lock().unwrap(), ["c1", "c1"]);
    }
}
