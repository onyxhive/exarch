use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize};

use crate::error::{AppError, AppResult};
use crate::git::{self, Git, GitTarget, project_root, workdir};
use crate::hive::Hive;
use crate::process::login_shell;
use crate::subprocess::{self, Limits, Output};
use crate::workspaces::workspaces;

pub const PRS_UPDATED: &str = "prs-updated";
const LIST_LIFETIME: Duration = Duration::from_secs(30);
const GH_LIMITS: Limits = Limits { timeout: Duration::from_secs(30), max_output: 8 << 20, label: "gh" };
const DIFF_LIMITS: Limits = Limits { timeout: Duration::from_secs(30), max_output: 2 << 20, label: "gh" };
const PUSH_LIMITS: Limits = Limits { timeout: Duration::from_secs(120), max_output: 1 << 20, label: "gh" };
const SHELL_LIMITS: Limits = Limits { timeout: Duration::from_secs(15), max_output: 64 << 10, label: "login shell" };
const COMMON_GH_PATHS: &[&str] = &["/opt/homebrew/bin/gh", "/usr/local/bin/gh"];
const LIST_FIELDS: &str =
    "number,title,state,headRefName,baseRefName,author,isDraft,reviewDecision,statusCheckRollup,url,updatedAt";
const DETAIL_FIELDS: &str = "body,files,comments,reviews,mergeable";
const CHECK_FIELDS: &str = "name,state,bucket,link,workflow,description,startedAt,completedAt";
const LIST_LIMIT: &str = "100";
const NO_CHECKS: &str = "no checks reported";
const PULL_PATH: &str = "/pull/";
const GITHUB_HOST: &str = "github.com";
const ORIGIN_REMOTE: &str = "origin";
const MAX_REPOSITORY_PART_LENGTH: usize = 100;
const MAX_TITLE_LENGTH: usize = 256;
const MAX_BODY_LENGTH: usize = 65_536;
const GH_ENV: &[(&str, &str)] =
    &[("GH_PROMPT_DISABLED", "1"), ("GH_NO_UPDATE_NOTIFIER", "1"), ("GH_SPINNER_DISABLED", "1"), ("NO_COLOR", "1")];

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum PrState {
    Open,
    Closed,
    Merged,
    All,
}

impl PrState {
    fn as_str(self) -> &'static str {
        match self {
            PrState::Open => "open",
            PrState::Closed => "closed",
            PrState::Merged => "merged",
            PrState::All => "all",
        }
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum PrAuthorFilter {
    #[default]
    Everyone,
    Mine,
    ReviewRequested,
}

impl PrAuthorFilter {
    fn filter(self) -> &'static [&'static str] {
        match self {
            PrAuthorFilter::Everyone => &[],
            PrAuthorFilter::Mine => &["--author", "@me"],
            PrAuthorFilter::ReviewRequested => &["--search", "review-requested:@me"],
        }
    }
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum MergeMethod {
    Merge,
    Squash,
    Rebase,
}

impl MergeMethod {
    fn flag(self) -> &'static str {
        match self {
            MergeMethod::Merge => "--merge",
            MergeMethod::Squash => "--squash",
            MergeMethod::Rebase => "--rebase",
        }
    }
}

fn null_as_default<'de, D: Deserializer<'de>, T: Default + Deserialize<'de>>(deserializer: D) -> Result<T, D::Error> {
    Ok(Option::<T>::deserialize(deserializer)?.unwrap_or_default())
}

fn non_empty<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<String>, D::Error> {
    Ok(Option::<String>::deserialize(deserializer)?.filter(|text| !text.is_empty()))
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct Author {
    #[serde(default)]
    pub login: String,
}

#[derive(Debug, Default, Deserialize)]
struct RollupItem {
    status: Option<String>,
    conclusion: Option<String>,
    state: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CheckOutcome {
    Passed,
    Failed,
    Pending,
}

impl RollupItem {
    fn outcome(&self) -> CheckOutcome {
        if let Some(state) = &self.state {
            return match state.as_str() {
                "SUCCESS" => CheckOutcome::Passed,
                "FAILURE" | "ERROR" => CheckOutcome::Failed,
                _ => CheckOutcome::Pending,
            };
        }
        if self.status.as_deref() != Some("COMPLETED") {
            return CheckOutcome::Pending;
        }
        match self.conclusion.as_deref() {
            Some("SUCCESS" | "NEUTRAL" | "SKIPPED") => CheckOutcome::Passed,
            _ => CheckOutcome::Failed,
        }
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChecksSummary {
    pub total: u32,
    pub passed: u32,
    pub failed: u32,
    pub pending: u32,
}

impl ChecksSummary {
    fn count(mut self, outcome: CheckOutcome) -> Self {
        self.total += 1;
        match outcome {
            CheckOutcome::Passed => self.passed += 1,
            CheckOutcome::Failed => self.failed += 1,
            CheckOutcome::Pending => self.pending += 1,
        }
        self
    }
}

fn summarized_checks<'de, D: Deserializer<'de>>(deserializer: D) -> Result<ChecksSummary, D::Error> {
    let items: Vec<RollupItem> = null_as_default(deserializer)?;
    Ok(items.iter().map(RollupItem::outcome).fold(ChecksSummary::default(), ChecksSummary::count))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PullRequest {
    pub number: u64,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub state: String,
    #[serde(default)]
    pub head_ref_name: String,
    #[serde(default)]
    pub base_ref_name: String,
    #[serde(default, deserialize_with = "null_as_default")]
    pub author: Author,
    #[serde(default)]
    pub is_draft: bool,
    #[serde(default, deserialize_with = "non_empty")]
    pub review_decision: Option<String>,
    #[serde(default, rename(deserialize = "statusCheckRollup"), deserialize_with = "summarized_checks")]
    pub checks: ChecksSummary,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PrFile {
    pub path: String,
    #[serde(default)]
    pub additions: u64,
    #[serde(default)]
    pub deletions: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PrComment {
    #[serde(default, deserialize_with = "null_as_default")]
    pub author: Author,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PrReview {
    #[serde(default, deserialize_with = "null_as_default")]
    pub author: Author,
    #[serde(default)]
    pub state: String,
    #[serde(default)]
    pub body: String,
    #[serde(default, deserialize_with = "null_as_default")]
    pub submitted_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestDetail {
    #[serde(flatten)]
    pub pull_request: PullRequest,
    #[serde(default, deserialize_with = "null_as_default")]
    pub body: String,
    #[serde(default, deserialize_with = "null_as_default")]
    pub files: Vec<PrFile>,
    #[serde(default, deserialize_with = "null_as_default")]
    pub comments: Vec<PrComment>,
    #[serde(default, deserialize_with = "null_as_default")]
    pub reviews: Vec<PrReview>,
    #[serde(default, deserialize_with = "null_as_default")]
    pub mergeable: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct PrCheck {
    pub name: String,
    pub state: String,
    pub bucket: String,
    pub link: String,
    pub workflow: String,
    pub description: String,
    pub started_at: String,
    pub completed_at: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ChatPullRequest {
    pub number: u64,
    pub state: String,
    pub is_draft: bool,
    pub url: String,
    pub checks: ChecksSummary,
}

impl From<&PullRequest> for ChatPullRequest {
    fn from(pull_request: &PullRequest) -> Self {
        ChatPullRequest {
            number: pull_request.number,
            state: pull_request.state.clone(),
            is_draft: pull_request.is_draft,
            url: pull_request.url.clone(),
            checks: pull_request.checks,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PullRequestDraft {
    pub title: String,
    #[serde(default)]
    pub body: String,
    pub base: Option<String>,
    #[serde(default)]
    pub draft: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PrsUpdated<'a> {
    project_id: &'a str,
}

struct Gh {
    executable: PathBuf,
    root: PathBuf,
}

impl Gh {
    fn command(&self, arguments: &[&str]) -> Command {
        let mut command = Command::new(&self.executable);
        command.args(arguments).current_dir(&self.root).envs(GH_ENV.iter().copied());
        if let Some(folder) = self.executable.parent() {
            let inherited = std::env::var("PATH").unwrap_or_default();
            command.env("PATH", format!("{}:{inherited}", folder.display()));
        }
        command
    }

    fn run(&self, arguments: &[&str], limits: Limits) -> AppResult<Output> {
        subprocess::run(&mut self.command(arguments), limits)
    }

    fn is_logged_in(&self) -> bool {
        self.run(&["auth", "status"], GH_LIMITS).is_ok_and(|output| output.is_success)
    }

    fn failure(&self, output: Output) -> AppError {
        if !self.is_logged_in() {
            return AppError::GhNotLoggedIn;
        }
        let reason = if output.stderr.is_empty() { output.stdout.trim().to_string() } else { output.stderr };
        AppError::GitHub(reason)
    }

    fn checked(&self, arguments: &[&str], limits: Limits) -> AppResult<String> {
        let output = self.run(arguments, limits)?;
        if !output.is_success {
            return Err(self.failure(output));
        }
        Ok(output.stdout)
    }

    fn json<T: DeserializeOwned>(&self, arguments: &[&str]) -> AppResult<T> {
        parsed(&self.checked(arguments, GH_LIMITS)?)
    }

    fn list(&self, state: PrState, author: PrAuthorFilter) -> AppResult<Vec<PullRequest>> {
        let mut arguments = vec!["pr", "list", "--state", state.as_str(), "--limit", LIST_LIMIT, "--json", LIST_FIELDS];
        arguments.extend_from_slice(author.filter());
        self.json(&arguments)
    }

    fn for_branch(&self, branch: &str) -> AppResult<Option<PullRequest>> {
        let head = format!("--head={branch}");
        let found: Vec<PullRequest> =
            self.json(&["pr", "list", &head, "--state", "all", "--limit", "1", "--json", LIST_FIELDS])?;
        Ok(found.into_iter().next())
    }

    fn view(&self, number: u64) -> AppResult<PullRequestDetail> {
        let fields = format!("{LIST_FIELDS},{DETAIL_FIELDS}");
        self.json(&["pr", "view", &number.to_string(), "--json", &fields])
    }

    fn checks(&self, number: u64) -> AppResult<Vec<PrCheck>> {
        let output = self.run(&["pr", "checks", &number.to_string(), "--json", CHECK_FIELDS], GH_LIMITS)?;
        if let Ok(checks) = parsed(&output.stdout) {
            return Ok(checks);
        }
        if output.stderr.contains(NO_CHECKS) {
            return Ok(Vec::new());
        }
        Err(self.failure(output))
    }

    fn diff(&self, number: u64) -> AppResult<git::Diff> {
        let output = self.run(&["pr", "diff", &number.to_string(), "--color=never"], DIFF_LIMITS)?;
        if !output.is_success {
            return Err(self.failure(output));
        }
        Ok(git::Diff { text: output.stdout, is_truncated: output.is_truncated })
    }

    fn create(&self, branch: &str, draft: &PullRequestDraft) -> AppResult<u64> {
        let flags = [format!("--title={}", draft.title), format!("--body={}", draft.body), format!("--head={branch}")];
        let mut arguments: Vec<&str> = vec!["pr", "create"];
        arguments.extend(flags.iter().map(String::as_str));
        let base = draft.base.as_ref().map(|base| format!("--base={base}"));
        arguments.extend(base.as_deref());
        if draft.draft {
            arguments.push("--draft");
        }
        number_from_url(&self.checked(&arguments, PUSH_LIMITS)?)
    }

    fn merge(&self, number: u64, method: MergeMethod) -> AppResult<()> {
        self.checked(&["pr", "merge", &number.to_string(), method.flag()], PUSH_LIMITS)?;
        Ok(())
    }
}

fn parsed<T: DeserializeOwned>(text: &str) -> AppResult<T> {
    serde_json::from_str(text).map_err(|error| AppError::GitHub(format!("unexpected gh output: {error}")))
}

fn number_from_url(output: &str) -> AppResult<u64> {
    output
        .lines()
        .rev()
        .find_map(|line| line.trim().rsplit_once(PULL_PATH)?.1.parse().ok())
        .ok_or_else(|| AppError::GitHub(format!("gh did not print a pull request url: {}", output.trim())))
}

fn gh_from_login_shell() -> Option<PathBuf> {
    let mut shell = Command::new(login_shell());
    shell.args(["-l", "-i", "-c", "command -v gh"]);
    let output = subprocess::run(&mut shell, SHELL_LIMITS).ok()?;
    let found = output.stdout.lines().map(str::trim).rfind(|line| line.starts_with('/')).map(PathBuf::from);
    found.filter(|path| path.is_file())
}

fn locate_gh() -> Option<PathBuf> {
    COMMON_GH_PATHS.iter().map(PathBuf::from).find(|path| path.is_file()).or_else(gh_from_login_shell)
}

type ListKey = (String, PrState, PrAuthorFilter);
type CachedList = (Instant, Vec<PullRequest>);

#[derive(Default)]
pub struct GitHub {
    executable: Mutex<Option<PathBuf>>,
    lists: Mutex<HashMap<ListKey, CachedList>>,
    refreshing: Mutex<HashSet<String>>,
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl GitHub {
    fn gh(&self, root: &Path) -> AppResult<Gh> {
        let mut executable = locked(&self.executable);
        if executable.is_none() {
            *executable = locate_gh();
        }
        let executable = executable.clone().ok_or(AppError::GhNotInstalled)?;
        Ok(Gh { executable, root: root.to_path_buf() })
    }

    fn fresh_list(&self, key: &ListKey) -> Option<Vec<PullRequest>> {
        let lists = locked(&self.lists);
        let (read_at, pull_requests) = lists.get(key)?;
        (read_at.elapsed() < LIST_LIFETIME).then(|| pull_requests.clone())
    }

    fn remember_list(&self, key: ListKey, pull_requests: Vec<PullRequest>) {
        locked(&self.lists).insert(key, (Instant::now(), pull_requests));
    }

    fn forget_project(&self, project_id: &str) {
        locked(&self.lists).retain(|(cached_project, _, _), _| cached_project != project_id);
    }

    pub fn chat_pull_request(&self, project_id: &str, branch: &str) -> Option<ChatPullRequest> {
        let pull_requests = self.fresh_list(&everyones_prs(project_id))?;
        pull_requests.iter().find(|pull_request| pull_request.head_ref_name == branch).map(ChatPullRequest::from)
    }

    pub fn refresh_stale(&self, hive: &Hive, project_ids: HashSet<String>) {
        for project_id in project_ids {
            let is_fresh = self.fresh_list(&everyones_prs(&project_id)).is_some();
            if is_fresh || !locked(&self.refreshing).insert(project_id.clone()) {
                continue;
            }
            let hive = hive.clone();
            thread::spawn(move || refresh_project(&hive, &project_id));
        }
    }
}

fn everyones_prs(project_id: &str) -> ListKey {
    (project_id.to_string(), PrState::All, PrAuthorFilter::Everyone)
}

fn refresh_project(hive: &Hive, project_id: &str) {
    let github = hive.github();
    let listed = project_root(hive.db(), project_id)
        .and_then(|root| github.gh(&root))
        .and_then(|gh| gh.list(PrState::All, PrAuthorFilter::Everyone));
    let is_listed = listed.is_ok();
    github.remember_list(everyones_prs(project_id), listed.unwrap_or_default());
    locked(&github.refreshing).remove(project_id);
    if is_listed {
        hive.emit(PRS_UPDATED, &PrsUpdated { project_id });
    }
}

fn validated_number(number: u64) -> AppResult<u64> {
    if number == 0 {
        return Err(AppError::Invalid("pull request number must be positive".into()));
    }
    Ok(number)
}

fn validated_draft(git: &Git, draft: PullRequestDraft) -> AppResult<PullRequestDraft> {
    let title = draft.title.trim().to_string();
    if title.is_empty() || title.chars().count() > MAX_TITLE_LENGTH || title.chars().any(char::is_control) {
        return Err(AppError::Invalid(format!("title must be 1 to {MAX_TITLE_LENGTH} characters on one line")));
    }
    if draft.body.len() > MAX_BODY_LENGTH || draft.body.contains('\0') {
        return Err(AppError::Invalid(format!("body must be under {MAX_BODY_LENGTH} bytes")));
    }
    let base = draft.base.map(|base| git::validated_branch(git, &base)).transpose()?;
    Ok(PullRequestDraft { title, base, ..draft })
}

fn validated_repository_part(part: &str, what: &str) -> AppResult<String> {
    let is_plain = !part.is_empty()
        && part.len() <= MAX_REPOSITORY_PART_LENGTH
        && part.chars().all(|character| character.is_ascii_alphanumeric() || "-_.".contains(character));
    if is_plain {
        return Ok(part.to_ascii_lowercase());
    }
    Err(AppError::Invalid(format!(
        "{what} must be up to {MAX_REPOSITORY_PART_LENGTH} letters, digits, dots, dashes or underscores"
    )))
}

fn github_repository_of(remote_url: &str) -> Option<(String, String)> {
    let lowered = remote_url.trim().to_ascii_lowercase();
    let (before_host, after_host) = lowered.split_once(GITHUB_HOST)?;
    let is_host = before_host.is_empty() || before_host.ends_with('@') || before_host.ends_with("//");
    let path = after_host.strip_prefix(':').or_else(|| after_host.strip_prefix('/')).filter(|_| is_host)?;
    let path = path.trim_end_matches('/');
    let (owner, name) = path.strip_suffix(".git").unwrap_or(path).split_once('/')?;
    let is_repository = !owner.is_empty() && !name.is_empty() && !name.contains('/');
    is_repository.then(|| (owner.to_string(), name.to_string()))
}

fn origin_repository(root: &str) -> Option<(String, String)> {
    github_repository_of(&Git::at(root).output(&["remote", "get-url", ORIGIN_REMOTE]).ok()?)
}

fn open_pull_request(gh: &Gh, git: &Git, draft: PullRequestDraft) -> AppResult<PullRequestDetail> {
    let draft = validated_draft(git, draft)?;
    let branch = push_if_needed(git)?;
    gh.view(gh.create(&branch, &draft)?)
}

fn push_if_needed(git: &Git) -> AppResult<String> {
    let status = git::status(git)?;
    let branch =
        status.branch.ok_or_else(|| AppError::Invalid("cannot open a pull request from a detached HEAD".into()))?;
    if status.upstream.is_none() || status.ahead > 0 {
        git::push(git)?;
    }
    Ok(branch)
}

impl Hive {
    fn gh_for_project(&self, project_id: &str) -> AppResult<Gh> {
        self.github().gh(&project_root(self.db(), project_id)?)
    }

    pub fn pr_list(
        &self,
        project_id: &str,
        state: Option<PrState>,
        author: Option<PrAuthorFilter>,
    ) -> AppResult<Vec<PullRequest>> {
        let (state, author) = (state.unwrap_or(PrState::Open), author.unwrap_or_default());
        let root = project_root(self.db(), project_id)?;
        let key = (project_id.to_string(), state, author);
        if let Some(cached) = self.github().fresh_list(&key) {
            return Ok(cached);
        }
        let listed = self.github().gh(&root)?.list(state, author)?;
        self.github().remember_list(key, listed.clone());
        Ok(listed)
    }

    pub fn pr_view(&self, project_id: &str, number: u64) -> AppResult<PullRequestDetail> {
        let number = validated_number(number)?;
        self.gh_for_project(project_id)?.view(number)
    }

    pub fn pr_for_branch(&self, project_id: &str, branch: &str) -> AppResult<Option<PullRequest>> {
        let root = project_root(self.db(), project_id)?;
        let gh = self.github().gh(&root)?;
        let branch = git::validated_branch(&Git::at(&root), branch)?;
        gh.for_branch(&branch)
    }

    pub fn pr_checks(&self, project_id: &str, number: u64) -> AppResult<Vec<PrCheck>> {
        let number = validated_number(number)?;
        self.gh_for_project(project_id)?.checks(number)
    }

    pub fn pr_diff(&self, project_id: &str, number: u64) -> AppResult<git::Diff> {
        let number = validated_number(number)?;
        self.gh_for_project(project_id)?.diff(number)
    }

    pub fn pr_create(&self, target: &GitTarget, draft: PullRequestDraft) -> AppResult<PullRequestDetail> {
        let workdir = workdir(self.db(), target)?;
        let gh = self.github().gh(&workdir.root)?;
        let created = open_pull_request(&gh, &workdir.git(), draft);
        self.github().forget_project(&workdir.project_id);
        created
    }

    pub fn pr_merge(&self, project_id: &str, number: u64, method: MergeMethod) -> AppResult<()> {
        let number = validated_number(number)?;
        let gh = self.gh_for_project(project_id)?;
        let merged = gh.merge(number, method);
        self.github().forget_project(project_id);
        merged
    }

    pub fn pr_projects_for_repository(&self, owner: &str, name: &str) -> AppResult<Vec<String>> {
        let wanted = (validated_repository_part(owner, "owner")?, validated_repository_part(name, "repository")?);
        let projects: Vec<_> =
            workspaces(&self.db().connection())?.into_iter().flat_map(|workspace| workspace.projects).collect();
        let matching =
            projects.into_iter().filter(|project| origin_repository(&project.path).as_ref() == Some(&wanted));
        Ok(matching.map(|project| project.id).collect())
    }
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::PermissionsExt;

    use super::*;

    const LIST: &str = include_str!("fixtures/gh_pr_list.json");
    const VIEW: &str = include_str!("fixtures/gh_pr_view.json");
    const CHECKS: &str = include_str!("fixtures/gh_pr_checks.json");
    const DIFF: &str = include_str!("fixtures/gh_pr_diff.patch");
    const DIFF_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/src/fixtures/gh_pr_diff.patch");
    const LIST_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/src/fixtures/gh_pr_list.json");
    const OVERSIZED_PR: u64 = 7;
    const EXECUTABLE_MODE: u32 = 0o755;

    fn fake_gh_running(name: &str, script: &str) -> Gh {
        let folder = std::env::temp_dir().join(format!("exarch-fake-gh-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let executable = folder.join("gh");
        std::fs::write(&executable, script).unwrap();
        std::fs::set_permissions(&executable, std::fs::Permissions::from_mode(EXECUTABLE_MODE)).unwrap();
        Gh { executable, root: folder }
    }

    fn fake_gh(name: &str) -> Gh {
        let script = format!(
            "#!/bin/sh\n[ \"$1 $2 $4\" = \"pr diff --color=never\" ] || exit 1\n\
             [ \"$3\" = {OVERSIZED_PR} ] && exec head -c 3000000 /dev/zero\ncat '{DIFF_PATH}'\n"
        );
        fake_gh_running(name, &script)
    }

    fn fake_gh_listing_by_author() -> Gh {
        let listing = format!("pr list --state merged --limit {LIST_LIMIT} --json {LIST_FIELDS}");
        let script = format!(
            "#!/bin/sh\ncase \"$*\" in\n\
             \"{listing} --author @me\") cat '{LIST_PATH}' ;;\n\
             \"{listing} --search review-requested:@me\") echo '[{{\"number\":9}}]' ;;\n\
             \"{listing}\") echo '[]' ;;\n\
             *) exit 1 ;;\nesac\n"
        );
        fake_gh_running("authors", &script)
    }

    #[test]
    fn reads_the_patch_of_a_pr() {
        let diff = fake_gh("patch").diff(42).unwrap();
        assert_eq!(diff, git::Diff { text: DIFF.to_string(), is_truncated: false });
        assert!(diff.text.contains("diff --git a/src/distance.ts b/src/distance.ts"));
    }

    #[test]
    fn caps_the_patch_of_a_pr_at_two_megabytes() {
        let diff = fake_gh("oversized").diff(OVERSIZED_PR).unwrap();
        assert_eq!(diff.text.len(), DIFF_LIMITS.max_output);
        assert!(diff.is_truncated);
    }

    #[test]
    fn reads_a_pr_list_and_summarises_its_checks() {
        let listed: Vec<PullRequest> = parsed(LIST).unwrap();
        assert_eq!(listed.len(), 2);
        let first = &listed[0];
        assert_eq!((first.number, first.head_ref_name.as_str()), (42, "exarch/fix-the-sort"));
        assert_eq!(first.author.login, "mhmd-zbib");
        assert_eq!(first.review_decision.as_deref(), Some("REVIEW_REQUIRED"));
        assert_eq!(first.checks, ChecksSummary { total: 4, passed: 2, failed: 1, pending: 1 });
    }

    #[test]
    fn tolerates_null_authors_empty_decisions_and_unknown_fields() {
        let listed: Vec<PullRequest> = parsed(LIST).unwrap();
        let second = &listed[1];
        assert_eq!(second.author, Author::default());
        assert_eq!(second.review_decision, None);
        assert_eq!(second.checks, ChecksSummary::default());
        assert!(second.is_draft);
    }

    #[test]
    fn reads_a_pr_with_body_files_comments_and_reviews() {
        let detail: PullRequestDetail = parsed(VIEW).unwrap();
        assert_eq!(detail.pull_request.number, 42);
        assert_eq!(detail.pull_request.checks.total, 0);
        assert_eq!(detail.files[0], PrFile { path: "src/order.ts".into(), additions: 12, deletions: 3 });
        assert_eq!(detail.comments[0].author.login, "reviewer");
        assert_eq!(detail.reviews[0].state, "APPROVED");
        assert_eq!(detail.mergeable, "MERGEABLE");
        let wire = serde_json::to_value(&detail).unwrap();
        assert_eq!(wire["headRefName"], "exarch/fix-the-sort");
        assert_eq!(wire["checks"]["total"], 0);
        assert!(wire.get("statusCheckRollup").is_none());
    }

    #[test]
    fn reads_check_runs() {
        let checks: Vec<PrCheck> = parsed(CHECKS).unwrap();
        assert_eq!(checks.len(), 2);
        assert_eq!((checks[1].name.as_str(), checks[1].bucket.as_str()), ("build", "pending"));
    }

    #[test]
    fn finds_the_number_in_the_created_pr_url() {
        let output = "Warning: 1 uncommitted change\nhttps://github.com/acme/geo/pull/43\n";
        assert_eq!(number_from_url(output).unwrap(), 43);
        assert!(number_from_url("something went wrong").is_err());
    }

    #[test]
    fn reads_the_github_repository_of_https_and_ssh_remotes() {
        let repository = Some(("acme".to_string(), "geo.api".to_string()));
        for remote in [
            "https://github.com/acme/geo.api.git",
            "https://token@GitHub.com/Acme/Geo.Api/",
            "git@github.com:acme/geo.api.git\n",
            "ssh://git@github.com/acme/geo.api",
        ] {
            assert_eq!(github_repository_of(remote), repository, "{remote}");
        }
        assert_eq!(github_repository_of("https://notgithub.com/acme/geo.api"), None);
        assert_eq!(github_repository_of("https://gitlab.com/acme/geo.api"), None);
        assert_eq!(github_repository_of("https://github.com/acme"), None);
        assert!(validated_repository_part("geo.api", "repository").is_ok());
        assert!(validated_repository_part("../etc", "repository").is_err());
    }

    #[test]
    fn lists_prs_by_me_awaiting_my_review_or_by_everyone() {
        let gh = fake_gh_listing_by_author();
        let numbers = |author| gh.list(PrState::Merged, author).unwrap().iter().map(|pr| pr.number).collect::<Vec<_>>();
        assert_eq!(numbers(PrAuthorFilter::Mine), vec![42, 41]);
        assert_eq!(numbers(PrAuthorFilter::ReviewRequested), vec![9]);
        assert_eq!(numbers(PrAuthorFilter::Everyone), Vec::<u64>::new());
    }

    #[test]
    fn caches_lists_per_project_and_finds_a_branch_pr() {
        let github = GitHub::default();
        assert!(github.chat_pull_request("p1", "exarch/fix-the-sort").is_none());
        github.remember_list(everyones_prs("p1"), parsed(LIST).unwrap());
        let found = github.chat_pull_request("p1", "exarch/fix-the-sort").unwrap();
        assert_eq!((found.number, found.checks.failed), (42, 1));
        assert!(github.fresh_list(&("p1".into(), PrState::Open, PrAuthorFilter::Everyone)).is_none());
        assert!(github.fresh_list(&("p1".into(), PrState::All, PrAuthorFilter::Mine)).is_none());
        github.forget_project("p1");
        assert!(github.chat_pull_request("p1", "exarch/fix-the-sort").is_none());
    }

    #[test]
    fn rejects_bad_states_methods_and_drafts_at_the_boundary() {
        assert!(serde_json::from_str::<PrState>("\"draft\"").is_err());
        assert!(serde_json::from_str::<PrAuthorFilter>("\"someone-else\"").is_err());
        assert_eq!(
            serde_json::from_str::<PrAuthorFilter>("\"review-requested\"").unwrap(),
            PrAuthorFilter::ReviewRequested
        );
        assert!(serde_json::from_str::<MergeMethod>("\"force\"").is_err());
        let extra = r#"{"title":"t","body":"","base":null,"draft":false,"reviewers":["x"]}"#;
        assert!(serde_json::from_str::<PullRequestDraft>(extra).is_err());
        assert!(validated_number(0).is_err());
    }

    #[test]
    #[ignore = "calls gh against a real repository named by EXARCH_LIVE_REPO"]
    fn live_lists_pull_requests_of_a_real_repository() {
        let Ok(root) = std::env::var("EXARCH_LIVE_REPO") else { return };
        let gh = GitHub::default().gh(Path::new(&root)).unwrap();
        for state in [PrState::Open, PrState::All] {
            match gh.list(state, PrAuthorFilter::Everyone) {
                Ok(listed) => {
                    eprintln!("{} prs: {}", state.as_str(), listed.len());
                    for pull_request in listed.iter().take(3) {
                        eprintln!("pr: {}", serde_json::to_string(pull_request).unwrap());
                    }
                }
                Err(error) => eprintln!("{} prs failed: {error}", state.as_str()),
            }
        }
    }
}
