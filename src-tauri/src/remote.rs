use std::io;
use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::Duration;

use hive_core::error::AppResult;
use hive_core::hive::Hive;
use hive_core::settings::REMOTE_ACCESS_SETTING;
use hive_server::{
    DEFAULT_PORT, HEARTBEAT, ServerHandle, ServerOptions, TailnetNode, remote_token, tailnet_node, tailscale_ipv4,
};
use serde::Serialize;
use tauri::State;

use crate::background::in_background;

const ENABLED: &str = "true";
const RETRY_INTERVAL: Duration = Duration::from_secs(30);

#[derive(Default)]
struct Remote {
    server: Option<ServerHandle>,
    tailnet: Option<TailnetNode>,
    error: Option<String>,
}

#[derive(Clone, Default)]
pub struct RemoteAccess(Arc<Mutex<Remote>>);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteStatus {
    is_enabled: bool,
    address: Option<String>,
    machine_name: Option<String>,
    owner_login: Option<String>,
    token: Option<String>,
    error: Option<String>,
}

fn is_enabled(hive: &Hive) -> AppResult<bool> {
    Ok(hive.stored_setting(REMOTE_ACCESS_SETTING)?.as_deref() == Some(ENABLED))
}

fn launched(hive: &Hive) -> io::Result<Remote> {
    let address = SocketAddr::new(IpAddr::V4(tailscale_ipv4()?), DEFAULT_PORT);
    let tailnet = tailnet_node().ok();
    hive.link_phone_notifications_to(tailnet.as_ref().and_then(|node| node.magic_dns_name.clone()));
    let allowed_logins = tailnet.as_ref().and_then(|node| node.owner_login.clone()).into_iter().collect();
    let server = hive_server::start(hive.clone(), ServerOptions { address, heartbeat: HEARTBEAT, allowed_logins })?;
    Ok(Remote { server: Some(server), tailnet, error: None })
}

fn needs_relaunch(remote: &Remote, fresh_tailnet: Option<TailnetNode>) -> bool {
    let has_tailnet_changed =
        remote.server.is_some() && fresh_tailnet.is_some_and(|fresh| remote.tailnet.as_ref() != Some(&fresh));
    remote.error.is_some() || has_tailnet_changed
}

fn relaunch(remote: &mut Remote, hive: &Hive) {
    remote.server = None;
    match launched(hive) {
        Ok(launched) => *remote = launched,
        Err(error) => remote.error = Some(error.to_string()),
    }
}

impl RemoteAccess {
    fn locked(&self) -> MutexGuard<'_, Remote> {
        self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn start_if_enabled(&self, hive: &Hive) {
        if matches!(is_enabled(hive), Ok(true)) {
            self.restart(hive);
        }
    }

    pub fn keep_current(&self, hive: Hive) {
        let remote = self.clone();
        thread::spawn(move || {
            loop {
                thread::sleep(RETRY_INTERVAL);
                remote.retry_or_refresh(&hive);
            }
        });
    }

    fn retry_or_refresh(&self, hive: &Hive) {
        let fresh_tailnet = if self.is_running() { tailnet_node().ok() } else { None };
        let mut remote = self.locked();
        if needs_relaunch(&remote, fresh_tailnet) {
            relaunch(&mut remote, hive);
        }
    }

    fn restart(&self, hive: &Hive) {
        relaunch(&mut self.locked(), hive);
    }

    pub fn stop(&self) {
        *self.locked() = Remote::default();
    }

    fn is_running(&self) -> bool {
        self.locked().server.is_some()
    }

    fn status(&self, hive: &Hive) -> AppResult<RemoteStatus> {
        let is_enabled = is_enabled(hive)?;
        let remote = self.locked();
        let address = remote.server.as_ref().map(ServerHandle::socket_url);
        let token = if address.is_some() { Some(remote_token(hive.data_dir())?) } else { None };
        let tailnet = remote.server.as_ref().and(remote.tailnet.as_ref());
        Ok(RemoteStatus {
            is_enabled,
            address,
            machine_name: tailnet.and_then(|node| node.magic_dns_name.clone()),
            owner_login: tailnet.and_then(|node| node.owner_login.clone()),
            token,
            error: remote.error.clone(),
        })
    }
}

async fn on_remote<T: Send + 'static>(
    hive: State<'_, Hive>,
    remote: State<'_, RemoteAccess>,
    work: impl FnOnce(&Hive, &RemoteAccess) -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    let (hive, remote) = (hive.inner().clone(), remote.inner().clone());
    in_background(move || work(&hive, &remote)).await
}

#[tauri::command]
pub async fn remote_status(hive: State<'_, Hive>, remote: State<'_, RemoteAccess>) -> AppResult<RemoteStatus> {
    on_remote(hive, remote, |hive, remote| remote.status(hive)).await
}

#[tauri::command]
pub async fn set_remote_enabled(
    hive: State<'_, Hive>,
    remote: State<'_, RemoteAccess>,
    enabled: bool,
) -> AppResult<RemoteStatus> {
    on_remote(hive, remote, move |hive, remote| {
        hive.set_setting(REMOTE_ACCESS_SETTING, &enabled.to_string())?;
        if enabled {
            remote.restart(hive);
        } else {
            remote.stop();
        }
        remote.status(hive)
    })
    .await
}

#[tauri::command]
pub async fn rotate_remote_token(hive: State<'_, Hive>, remote: State<'_, RemoteAccess>) -> AppResult<RemoteStatus> {
    on_remote(hive, remote, |hive, remote| {
        hive_server::rotate_remote_token(hive.data_dir())?;
        if remote.is_running() {
            remote.restart(hive);
        }
        remote.status(hive)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stays_off_and_hides_the_token_until_turned_on() {
        let folder = std::env::temp_dir().join(format!("onyx-hive-remote-{}", uuid::Uuid::new_v4()));
        let hive = Hive::open(&folder).unwrap();
        let remote = RemoteAccess::default();
        remote.start_if_enabled(&hive);
        let status = remote.status(&hive).unwrap();
        assert!(!status.is_enabled);
        assert_eq!((status.address, status.token, status.error), (None, None, None));
        assert_eq!((status.machine_name, status.owner_login), (None, None));
        assert!(!remote.is_running());
        hive.shutdown();
    }
}
