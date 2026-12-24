use std::time::Duration;

use futures_util::StreamExt;
use hive_server::{Machine, UNAUTHORIZED_CLOSE_CODE, tailnet_machines};
use serde::Serialize;
use tokio::time;
use tokio_tungstenite::tungstenite::Message;

use super::address::{names_machine, socket_url_of};
use super::frames::{ServerFrame, parse_frame};

const PROBE_TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Probe {
    Hive,
    NeedsToken,
    NoHive,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredMachine {
    name: String,
    dns_name: String,
    os: String,
    probe: Probe,
}

async fn first_answer(url: String) -> Probe {
    let Ok((mut socket, _)) = tokio_tungstenite::connect_async(url.as_str()).await else { return Probe::NoHive };
    let probe = match socket.next().await {
        Some(Ok(Message::Text(text))) if matches!(parse_frame(text.as_str()), Some(ServerFrame::Hello(_))) => {
            Probe::Hive
        }
        Some(Ok(Message::Close(Some(frame)))) if u16::from(frame.code) == UNAUTHORIZED_CLOSE_CODE => Probe::NeedsToken,
        _ => Probe::NoHive,
    };
    let _ = socket.close(None).await;
    probe
}

pub async fn probe(address: &str) -> Probe {
    let Ok(url) = socket_url_of(address) else { return Probe::NoHive };
    time::timeout(PROBE_TIMEOUT, first_answer(url)).await.unwrap_or(Probe::NoHive)
}

fn is_candidate(machine: &Machine, saved_addresses: &[String]) -> bool {
    let is_saved = saved_addresses.iter().any(|address| names_machine(address, machine));
    !machine.is_self && machine.online && !is_saved
}

pub async fn discover(saved_addresses: Vec<String>) -> Result<Vec<DiscoveredMachine>, String> {
    let machines =
        tauri::async_runtime::spawn_blocking(tailnet_machines).await.map_err(|error| error.to_string())??;
    let probes: Vec<_> = machines
        .into_iter()
        .filter(|machine| is_candidate(machine, &saved_addresses))
        .map(|machine| {
            tauri::async_runtime::spawn(async move {
                let probe = probe(&machine.dns_name).await;
                DiscoveredMachine { name: machine.name, dns_name: machine.dns_name, os: machine.os, probe }
            })
        })
        .collect();
    let mut discovered = Vec::with_capacity(probes.len());
    for probe in probes {
        discovered.push(probe.await.map_err(|error| error.to_string())?);
    }
    Ok(discovered)
}
