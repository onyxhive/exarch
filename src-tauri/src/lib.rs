mod background;
mod chat_focus;
mod commands;
mod desktop;
mod editors;
mod machines;
mod presence;
mod remote;
#[cfg(target_os = "macos")]
mod sleep_watch;
mod theme;
mod voice;

use std::error::Error;
use std::path::Path;
use std::thread;
use std::time::Duration;

use chat_focus::FocusedChat;
use hive_core::hive::Hive;
use hive_core::legacy_data::{self, LegacyData};
use remote::RemoteAccess;
use rfd::{MessageDialog, MessageLevel};
use tauri::{AppHandle, Emitter, Manager, RunEvent};

const RESTART_GRACE: Duration = Duration::from_secs(1);
const LEGACY_IDENTIFIER: &str = "ai.onyxhive.app";
const DATA_MOVE_FAILURE_TITLE: &str = "Exarch could not move your Onyx Hive data";
const DATA_MOVE_FAILURE_EXIT_CODE: i32 = 1;

fn adopt_legacy_data(data_dir: &Path) -> Result<(), String> {
    let legacy_dir = data_dir.with_file_name(LEGACY_IDENTIFIER);
    let home = dirs::home_dir();
    let legacy = LegacyData { legacy_dir: Some(&legacy_dir), data_dir, home: home.as_deref() };
    legacy_data::adopt(&legacy).map_err(|problem| {
        format!(
            "{problem}\n\nYour Onyx Hive data is still in {}. Anything already moved is in {}.",
            legacy_dir.display(),
            data_dir.display()
        )
    })
}

fn stop_after_failed_data_move(app: &AppHandle, message: &str) {
    eprintln!("{DATA_MOVE_FAILURE_TITLE}: {message}");
    MessageDialog::new()
        .set_level(MessageLevel::Error)
        .set_title(DATA_MOVE_FAILURE_TITLE)
        .set_description(message)
        .show();
    app.exit(DATA_MOVE_FAILURE_EXIT_CODE);
}

fn open_hive(app: &tauri::App, data_dir: &Path) -> Result<Hive, Box<dyn Error>> {
    let hive = Hive::open(data_dir)?;
    theme::apply_stored_color_scheme(app.handle(), &hive)?;
    Ok(hive)
}

fn forward_events_to_window(app: AppHandle, hive: &Hive) {
    hive.events().subscribe(move |event| {
        let _ = app.emit(event.name, &event.payload);
    });
}

fn relaunch_on_restart_request(app: AppHandle, hive: &Hive) {
    hive.on_restart_request(move || {
        let app = app.clone();
        thread::spawn(move || {
            thread::sleep(RESTART_GRACE);
            app.restart();
        });
    });
}

fn resume_remote_access(app: &tauri::App, hive: &Hive) {
    let remote = RemoteAccess::default();
    app.manage(remote.clone());
    remote.keep_current(hive.clone());
    let hive = hive.clone();
    tauri::async_runtime::spawn_blocking(move || remote.start_if_enabled(&hive));
}

fn set_up(app: &mut tauri::App) -> Result<(), Box<dyn Error>> {
    let data_dir = app.path().app_data_dir()?;
    if let Err(message) = adopt_legacy_data(&data_dir) {
        stop_after_failed_data_move(app.handle(), &message);
        return Ok(());
    }
    let hive = open_hive(app, &data_dir)?;
    forward_events_to_window(app.handle().clone(), &hive);
    relaunch_on_restart_request(app.handle().clone(), &hive);
    hive.start_reaper();
    hive.start_search_indexer();
    hive.start_scheduler();
    hive.hold_phone_alerts_while(presence::is_user_at_mac);
    #[cfg(target_os = "macos")]
    sleep_watch::send_held_phone_alerts_before_sleep(&hive);
    app.manage(FocusedChat::new(hive.desktop_chat_viewer()));
    resume_remote_access(app, &hive);
    machines::manage_machines(app, &data_dir);
    app.manage(hive);
    app.manage(voice::VoiceRecorder::default());
    Ok(())
}

fn shut_down(app: &AppHandle) {
    if let Some(remote) = app.try_state::<RemoteAccess>() {
        remote.stop();
    }
    if let Some(hive) = app.try_state::<Hive>() {
        hive.shutdown();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(set_up)
        .on_window_event(chat_focus::forget_focused_chat_on_blur)
        .invoke_handler(tauri::generate_handler![
            commands::list_workspaces,
            commands::create_workspace,
            commands::rename_workspace,
            commands::reorder_workspaces,
            commands::set_workspace_logo,
            commands::add_project,
            commands::remove_project,
            commands::list_tags,
            commands::create_tag,
            commands::set_tag_color,
            commands::attach_tag,
            commands::detach_tag,
            commands::list_presets,
            commands::create_preset,
            commands::rename_preset,
            commands::delete_preset,
            commands::list_schedules,
            commands::create_schedule,
            commands::update_schedule,
            commands::set_schedule_enabled,
            commands::delete_schedule,
            commands::run_schedule,
            commands::list_chats,
            commands::search_chats,
            commands::create_chat,
            commands::set_chat_state,
            commands::remove_chat_worktree,
            commands::get_settings,
            commands::set_setting,
            chat_focus::view_chat_on_desktop,
            commands::send_message,
            commands::interrupt_chat,
            commands::update_chat_options,
            commands::answer_permission,
            commands::answer_question,
            commands::discover_capabilities,
            commands::plan_usage,
            commands::refresh_plan_usage,
            commands::usage_costs,
            commands::load_chat_history,
            commands::load_chat_media,
            commands::list_project_files,
            commands::git_status,
            commands::git_branches,
            commands::git_checkout,
            commands::git_create_branch,
            commands::git_commit,
            commands::git_push,
            commands::pr_list,
            commands::pr_view,
            commands::pr_for_branch,
            commands::pr_checks,
            commands::pr_diff,
            commands::pr_create,
            commands::pr_merge,
            commands::pr_projects_for_repository,
            commands::list_subagents,
            commands::create_side_chat,
            commands::list_side_chats,
            commands::summarize_side_chat,
            commands::list_session_worktrees,
            commands::session_worktree_diff,
            desktop::machine_name,
            desktop::reveal_project,
            editors::list_editors,
            editors::open_in_editor,
            commands::list_scripts,
            commands::add_script,
            commands::remove_script,
            commands::run_script,
            commands::stop_script,
            commands::terminal_open,
            commands::terminal_write,
            commands::terminal_resize,
            commands::terminal_close,
            commands::list_dir,
            commands::read_file,
            machines::saved_machines,
            machines::add_machine,
            machines::remove_machine,
            machines::discover_machines,
            machines::machine_call,
            remote::remote_status,
            remote::set_remote_enabled,
            remote::rotate_remote_token,
            voice::voice_status,
            voice::prepare_voice,
            voice::start_voice_recording,
            voice::cancel_voice_recording,
            voice::send_voice_recording,
            voice::transcribe_voice_recording,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                shut_down(app);
            }
        });
}
