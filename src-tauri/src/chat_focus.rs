use hive_core::chat_viewers::ChatViewer;
use tauri::{Manager, State, WebviewWindow, Window, WindowEvent};

pub struct FocusedChat(ChatViewer);

impl FocusedChat {
    pub fn new(viewer: ChatViewer) -> FocusedChat {
        FocusedChat(viewer)
    }
}

pub fn forget_focused_chat_on_blur(window: &Window, event: &WindowEvent) {
    if !matches!(event, WindowEvent::Focused(false) | WindowEvent::Destroyed) {
        return;
    }
    if let Some(focused) = window.try_state::<FocusedChat>() {
        focused.0.view(None);
    }
}

#[tauri::command]
pub fn view_chat_on_desktop(focused: State<'_, FocusedChat>, window: WebviewWindow, chat_id: Option<String>) {
    let is_focused = window.is_focused().unwrap_or(false);
    focused.0.view(chat_id.filter(|_| is_focused));
}
