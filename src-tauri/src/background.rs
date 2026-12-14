use hive_core::error::{AppError, AppResult};
use hive_core::hive::Hive;

pub async fn in_background<T: Send + 'static>(work: impl FnOnce() -> AppResult<T> + Send + 'static) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|error| AppError::Agent(error.to_string()))?
}

pub async fn on_hive<T: Send + 'static>(
    hive: &Hive,
    work: impl FnOnce(&Hive) -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    let hive = hive.clone();
    in_background(move || work(&hive)).await
}
