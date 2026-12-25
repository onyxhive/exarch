use std::collections::HashMap;
use std::path::PathBuf;

use hive_core::attachments::Attachment;
use hive_core::chat_media::{ChatMediaQuery, MediaPiece};
use hive_core::chat_search::{ChatSearchPage, ChatSearchQuery};
use hive_core::chats::{AgentCommand, Chat, ChatOptions, ChatState, ListedChat, NewChat};
use hive_core::error::{AppError, AppResult};
use hive_core::explorer::{DirEntry, FileContent};
use hive_core::git::{Branches, CommitResult, Diff, GitStatus, GitTarget, NewBranch};
use hive_core::hive::Hive;
use hive_core::presets::{PresetDraft, SessionPreset};
use hive_core::protocol::{Capabilities, LineEvent, RuleScope};
use hive_core::prs::{MergeMethod, PrAuthorFilter, PrCheck, PrState, PullRequest, PullRequestDetail, PullRequestDraft};
use hive_core::runtime::{PermissionAnswer, PermissionDecision};
use hive_core::schedules::{Schedule, ScheduleDraft};
use hive_core::scripts::ProjectScript;
use hive_core::session_worktrees::SessionWorktree;
use hive_core::spending::UsageCosts;
use hive_core::subagents::Subagent;
use hive_core::tags::{ColorTone, Tag};
use hive_core::usage::UsageReport;
use hive_core::workspaces::{Project, Workspace, WorkspaceLogo};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

use crate::background::on_hive;
use crate::theme;

#[tauri::command]
pub fn list_workspaces(hive: State<'_, Hive>) -> AppResult<Vec<Workspace>> {
    hive.list_workspaces()
}

#[tauri::command]
pub fn create_workspace(hive: State<'_, Hive>, name: String) -> AppResult<Workspace> {
    hive.create_workspace(&name)
}

#[tauri::command]
pub fn rename_workspace(hive: State<'_, Hive>, workspace_id: String, name: String) -> AppResult<()> {
    hive.rename_workspace(&workspace_id, &name)
}

#[tauri::command]
pub fn set_workspace_logo(hive: State<'_, Hive>, workspace_id: String, logo: Option<WorkspaceLogo>) -> AppResult<()> {
    hive.set_workspace_logo(&workspace_id, logo.as_ref())
}

#[tauri::command]
pub fn reorder_workspaces(hive: State<'_, Hive>, workspace_ids: Vec<String>) -> AppResult<()> {
    hive.reorder_workspaces(&workspace_ids)
}

#[tauri::command]
pub async fn add_project(app: AppHandle, hive: State<'_, Hive>, workspace_id: String) -> AppResult<Option<Project>> {
    let picked = app.dialog().file().set_title("Add project").blocking_pick_folder();
    let Some(folder) = picked else {
        return Ok(None);
    };
    let path: PathBuf = folder.into_path().map_err(|error| AppError::Invalid(error.to_string()))?;
    hive.add_project(&workspace_id, &path).map(Some)
}

#[tauri::command]
pub fn remove_project(hive: State<'_, Hive>, project_id: String) -> AppResult<()> {
    hive.remove_project(&project_id)
}

#[tauri::command]
pub fn list_tags(hive: State<'_, Hive>) -> AppResult<Vec<Tag>> {
    hive.list_tags()
}

#[tauri::command]
pub fn create_tag(hive: State<'_, Hive>, name: String, color: ColorTone) -> AppResult<Tag> {
    hive.create_tag(&name, color)
}

#[tauri::command]
pub fn set_tag_color(hive: State<'_, Hive>, tag_id: String, color: ColorTone) -> AppResult<()> {
    hive.set_tag_color(&tag_id, color)
}

#[tauri::command]
pub fn attach_tag(hive: State<'_, Hive>, workspace_id: String, tag_id: String) -> AppResult<()> {
    hive.attach_tag(&workspace_id, &tag_id)
}

#[tauri::command]
pub fn detach_tag(hive: State<'_, Hive>, workspace_id: String, tag_id: String) -> AppResult<()> {
    hive.detach_tag(&workspace_id, &tag_id)
}

#[tauri::command]
pub fn list_presets(hive: State<'_, Hive>) -> AppResult<Vec<SessionPreset>> {
    hive.list_presets()
}

#[tauri::command]
pub fn create_preset(hive: State<'_, Hive>, draft: PresetDraft) -> AppResult<SessionPreset> {
    hive.create_preset(&draft)
}

#[tauri::command]
pub fn rename_preset(hive: State<'_, Hive>, preset_id: String, name: String) -> AppResult<SessionPreset> {
    hive.rename_preset(&preset_id, &name)
}

#[tauri::command]
pub fn delete_preset(hive: State<'_, Hive>, preset_id: String) -> AppResult<()> {
    hive.delete_preset(&preset_id)
}

#[tauri::command]
pub fn list_schedules(hive: State<'_, Hive>) -> AppResult<Vec<Schedule>> {
    hive.list_schedules()
}

#[tauri::command]
pub fn create_schedule(hive: State<'_, Hive>, draft: ScheduleDraft) -> AppResult<Schedule> {
    hive.create_schedule(&draft)
}

#[tauri::command]
pub fn update_schedule(hive: State<'_, Hive>, schedule_id: String, draft: ScheduleDraft) -> AppResult<Schedule> {
    hive.update_schedule(&schedule_id, &draft)
}

#[tauri::command]
pub fn set_schedule_enabled(hive: State<'_, Hive>, schedule_id: String, enabled: bool) -> AppResult<Schedule> {
    hive.set_schedule_enabled(&schedule_id, enabled)
}

#[tauri::command]
pub fn delete_schedule(hive: State<'_, Hive>, schedule_id: String) -> AppResult<()> {
    hive.delete_schedule(&schedule_id)
}

#[tauri::command]
pub async fn run_schedule(hive: State<'_, Hive>, schedule_id: String) -> AppResult<Schedule> {
    on_hive(&hive, move |hive| hive.run_schedule(&schedule_id)).await
}

#[tauri::command]
pub fn list_chats(hive: State<'_, Hive>) -> AppResult<Vec<ListedChat>> {
    hive.list_chats()
}

#[tauri::command]
pub async fn create_chat(hive: State<'_, Hive>, draft: NewChat) -> AppResult<Chat> {
    on_hive(&hive, move |hive| hive.create_chat(draft)).await
}

#[tauri::command]
pub fn set_chat_state(hive: State<'_, Hive>, chat_id: String, state: ChatState) -> AppResult<Chat> {
    hive.set_chat_state(&chat_id, state)
}

#[tauri::command]
pub async fn remove_chat_worktree(hive: State<'_, Hive>, chat_id: String) -> AppResult<Chat> {
    on_hive(&hive, move |hive| hive.remove_chat_worktree(&chat_id)).await
}

#[tauri::command]
pub fn get_settings(hive: State<'_, Hive>) -> AppResult<HashMap<String, String>> {
    hive.get_settings()
}

#[tauri::command]
pub fn set_setting(app: AppHandle, hive: State<'_, Hive>, key: String, value: String) -> AppResult<()> {
    hive.set_setting(&key, &value)?;
    theme::apply_color_scheme_setting(&app, &key, &value);
    Ok(())
}

#[tauri::command]
pub async fn send_message(
    hive: State<'_, Hive>,
    chat_id: String,
    text: String,
    attachments: Option<Vec<Attachment>>,
) -> AppResult<()> {
    on_hive(&hive, move |hive| hive.send_message(&chat_id, &text, attachments)).await
}

#[tauri::command]
pub fn interrupt_chat(hive: State<'_, Hive>, chat_id: String) -> AppResult<()> {
    hive.interrupt_chat(&chat_id)
}

#[tauri::command]
pub async fn update_chat_options(hive: State<'_, Hive>, chat_id: String, options: ChatOptions) -> AppResult<Chat> {
    on_hive(&hive, move |hive| hive.update_chat_options(&chat_id, &options)).await
}

#[tauri::command]
pub async fn answer_permission(
    hive: State<'_, Hive>,
    chat_id: String,
    request_id: String,
    decision: PermissionDecision,
    suggestion: Option<RuleScope>,
) -> AppResult<()> {
    let answer = PermissionAnswer { request_id, decision, suggestion };
    on_hive(&hive, move |hive| hive.answer_permission(&chat_id, &answer)).await
}

#[tauri::command]
pub fn answer_question(
    hive: State<'_, Hive>,
    chat_id: String,
    request_id: String,
    answers: HashMap<String, String>,
) -> AppResult<()> {
    hive.answer_question(&chat_id, &request_id, &answers)
}

#[tauri::command]
pub async fn discover_capabilities(
    hive: State<'_, Hive>,
    command: AgentCommand,
    project_id: String,
    model: Option<String>,
) -> AppResult<Capabilities> {
    on_hive(&hive, move |hive| hive.discover_capabilities(command, &project_id, model)).await
}

#[tauri::command]
pub async fn plan_usage(hive: State<'_, Hive>, command: AgentCommand) -> AppResult<UsageReport> {
    on_hive(&hive, move |hive| hive.plan_usage(command)).await
}

#[tauri::command]
pub async fn refresh_plan_usage(hive: State<'_, Hive>, command: AgentCommand) -> AppResult<UsageReport> {
    on_hive(&hive, move |hive| hive.refresh_plan_usage(command)).await
}

#[tauri::command]
pub async fn usage_costs(hive: State<'_, Hive>) -> AppResult<UsageCosts> {
    on_hive(&hive, Hive::usage_costs).await
}

#[tauri::command]
pub fn load_chat_history(hive: State<'_, Hive>, chat_id: String) -> AppResult<Vec<LineEvent>> {
    hive.load_chat_history(&chat_id)
}

#[tauri::command]
pub async fn load_chat_media(
    hive: State<'_, Hive>,
    chat_id: String,
    path: String,
    offset: u64,
) -> AppResult<MediaPiece> {
    on_hive(&hive, move |hive| hive.load_chat_media(&ChatMediaQuery { chat_id, path, offset })).await
}

#[tauri::command]
pub async fn search_chats(hive: State<'_, Hive>, query: ChatSearchQuery) -> AppResult<ChatSearchPage> {
    on_hive(&hive, move |hive| hive.search_chats(&query)).await
}

#[tauri::command]
pub async fn list_project_files(hive: State<'_, Hive>, target: GitTarget) -> AppResult<Vec<String>> {
    on_hive(&hive, move |hive| hive.list_project_files(&target)).await
}

#[tauri::command]
pub async fn git_status(hive: State<'_, Hive>, target: GitTarget) -> AppResult<GitStatus> {
    on_hive(&hive, move |hive| hive.git_status(&target)).await
}

#[tauri::command]
pub async fn git_branches(hive: State<'_, Hive>, target: GitTarget) -> AppResult<Branches> {
    on_hive(&hive, move |hive| hive.git_branches(&target)).await
}

#[tauri::command]
pub async fn git_checkout(
    hive: State<'_, Hive>,
    target: GitTarget,
    branch: String,
    force: Option<bool>,
) -> AppResult<GitStatus> {
    on_hive(&hive, move |hive| hive.git_checkout(&target, &branch, force)).await
}

#[tauri::command]
pub async fn git_create_branch(
    hive: State<'_, Hive>,
    target: GitTarget,
    name: String,
    from: Option<String>,
    force: Option<bool>,
) -> AppResult<GitStatus> {
    let branch = NewBranch { name, from, force };
    on_hive(&hive, move |hive| hive.git_create_branch(&target, &branch)).await
}

#[tauri::command]
pub async fn git_commit(
    hive: State<'_, Hive>,
    target: GitTarget,
    message: String,
    files: Option<Vec<String>>,
) -> AppResult<CommitResult> {
    on_hive(&hive, move |hive| hive.git_commit(&target, &message, files)).await
}

#[tauri::command]
pub async fn git_push(hive: State<'_, Hive>, target: GitTarget) -> AppResult<GitStatus> {
    on_hive(&hive, move |hive| hive.git_push(&target)).await
}

#[tauri::command]
pub async fn pr_list(
    hive: State<'_, Hive>,
    project_id: String,
    state: Option<PrState>,
    author: Option<PrAuthorFilter>,
) -> AppResult<Vec<PullRequest>> {
    on_hive(&hive, move |hive| hive.pr_list(&project_id, state, author)).await
}

#[tauri::command]
pub async fn pr_view(hive: State<'_, Hive>, project_id: String, number: u64) -> AppResult<PullRequestDetail> {
    on_hive(&hive, move |hive| hive.pr_view(&project_id, number)).await
}

#[tauri::command]
pub async fn pr_for_branch(
    hive: State<'_, Hive>,
    project_id: String,
    branch: String,
) -> AppResult<Option<PullRequest>> {
    on_hive(&hive, move |hive| hive.pr_for_branch(&project_id, &branch)).await
}

#[tauri::command]
pub async fn pr_checks(hive: State<'_, Hive>, project_id: String, number: u64) -> AppResult<Vec<PrCheck>> {
    on_hive(&hive, move |hive| hive.pr_checks(&project_id, number)).await
}

#[tauri::command]
pub async fn pr_diff(hive: State<'_, Hive>, project_id: String, number: u64) -> AppResult<Diff> {
    on_hive(&hive, move |hive| hive.pr_diff(&project_id, number)).await
}

#[tauri::command]
pub async fn pr_create(
    hive: State<'_, Hive>,
    target: GitTarget,
    draft: PullRequestDraft,
) -> AppResult<PullRequestDetail> {
    on_hive(&hive, move |hive| hive.pr_create(&target, draft)).await
}

#[tauri::command]
pub async fn pr_merge(hive: State<'_, Hive>, project_id: String, number: u64, method: MergeMethod) -> AppResult<()> {
    on_hive(&hive, move |hive| hive.pr_merge(&project_id, number, method)).await
}

#[tauri::command]
pub async fn pr_projects_for_repository(hive: State<'_, Hive>, owner: String, name: String) -> AppResult<Vec<String>> {
    on_hive(&hive, move |hive| hive.pr_projects_for_repository(&owner, &name)).await
}

#[tauri::command]
pub async fn list_subagents(hive: State<'_, Hive>, chat_id: String) -> AppResult<Vec<Subagent>> {
    on_hive(&hive, move |hive| hive.list_subagents(&chat_id)).await
}

#[tauri::command]
pub fn create_side_chat(hive: State<'_, Hive>, chat_id: String) -> AppResult<Chat> {
    hive.create_side_chat(&chat_id)
}

#[tauri::command]
pub fn list_side_chats(hive: State<'_, Hive>, chat_id: String) -> AppResult<Vec<Chat>> {
    hive.list_side_chats(&chat_id)
}

#[tauri::command]
pub async fn summarize_side_chat(hive: State<'_, Hive>, chat_id: String) -> AppResult<String> {
    on_hive(&hive, move |hive| hive.summarize_side_chat(&chat_id)).await
}

#[tauri::command]
pub async fn list_session_worktrees(hive: State<'_, Hive>, chat_id: String) -> AppResult<Vec<SessionWorktree>> {
    on_hive(&hive, move |hive| hive.list_session_worktrees(&chat_id)).await
}

#[tauri::command]
pub async fn session_worktree_diff(
    hive: State<'_, Hive>,
    chat_id: String,
    worktree_path: String,
    file: Option<String>,
) -> AppResult<Diff> {
    on_hive(&hive, move |hive| hive.session_worktree_diff(&chat_id, &worktree_path, file.as_deref())).await
}

#[tauri::command]
pub fn list_scripts(hive: State<'_, Hive>, project_id: String) -> AppResult<Vec<ProjectScript>> {
    hive.list_scripts(&project_id)
}

#[tauri::command]
pub fn add_script(
    hive: State<'_, Hive>,
    project_id: String,
    name: String,
    command: String,
) -> AppResult<ProjectScript> {
    hive.add_script(&project_id, &name, &command)
}

#[tauri::command]
pub fn remove_script(hive: State<'_, Hive>, script_id: String) -> AppResult<()> {
    hive.remove_script(&script_id)
}

#[tauri::command]
pub fn run_script(hive: State<'_, Hive>, script_id: String) -> AppResult<String> {
    hive.run_script(&script_id)
}

#[tauri::command]
pub fn stop_script(hive: State<'_, Hive>, run_id: String) -> AppResult<()> {
    hive.stop_script(&run_id)
}

#[tauri::command]
pub fn terminal_open(hive: State<'_, Hive>, target: GitTarget, cols: u16, rows: u16) -> AppResult<String> {
    hive.terminal_open(&target, cols, rows)
}

#[tauri::command]
pub fn terminal_write(hive: State<'_, Hive>, terminal_id: String, data: String) -> AppResult<()> {
    hive.terminal_write(&terminal_id, &data)
}

#[tauri::command]
pub fn terminal_resize(hive: State<'_, Hive>, terminal_id: String, cols: u16, rows: u16) -> AppResult<()> {
    hive.terminal_resize(&terminal_id, cols, rows)
}

#[tauri::command]
pub fn terminal_close(hive: State<'_, Hive>, terminal_id: String) -> AppResult<()> {
    hive.terminal_close(&terminal_id)
}

#[tauri::command]
pub async fn list_dir(hive: State<'_, Hive>, target: GitTarget, rel_path: String) -> AppResult<Vec<DirEntry>> {
    on_hive(&hive, move |hive| hive.list_dir(&target, &rel_path)).await
}

#[tauri::command]
pub async fn read_file(hive: State<'_, Hive>, target: GitTarget, rel_path: String) -> AppResult<FileContent> {
    on_hive(&hive, move |hive| hive.read_file(&target, &rel_path)).await
}
