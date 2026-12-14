use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use sha2::{Digest, Sha256};

use crate::error::{AppError, AppResult};

pub const VOICE_MODEL_SETTING: &str = "voiceModel";
pub const DEFAULT_VOICE_MODEL: &str = "base";
pub const VOICE_MODEL_NAMES: &[&str] = &["tiny", "base", "small"];
const MODELS_FOLDER: &str = "models";
const PARTIAL_SUFFIX: &str = "part";
const DOWNLOAD_BASE_URL: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main";
const PROGRESS_INTERVAL: Duration = Duration::from_millis(250);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(60 * 60);
const CATALOG: [ModelFile; 3] = [
    ModelFile {
        name: "tiny",
        bytes: 77_691_713,
        sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21",
    },
    ModelFile {
        name: "base",
        bytes: 147_951_465,
        sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
    },
    ModelFile {
        name: "small",
        bytes: 487_601_967,
        sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
    },
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ModelFile {
    pub name: &'static str,
    pub bytes: u64,
    sha256: &'static str,
}

pub fn model_file(name: &str) -> AppResult<ModelFile> {
    CATALOG
        .into_iter()
        .find(|model| model.name == name)
        .ok_or_else(|| AppError::Invalid(format!("{name:?} is not a known voice model")))
}

impl ModelFile {
    fn file_name(&self) -> String {
        format!("ggml-{}.bin", self.name)
    }

    fn url(&self) -> String {
        format!("{DOWNLOAD_BASE_URL}/{}", self.file_name())
    }

    pub fn path_in(&self, data_dir: &Path) -> PathBuf {
        data_dir.join(MODELS_FOLDER).join(self.file_name())
    }

    pub fn is_downloaded_in(&self, data_dir: &Path) -> bool {
        fs::metadata(self.path_in(data_dir)).is_ok_and(|metadata| metadata.len() == self.bytes)
    }
}

pub fn download_model(model: ModelFile, data_dir: &Path, on_progress: &dyn Fn(u64)) -> AppResult<PathBuf> {
    let destination = model.path_in(data_dir);
    let partial = destination.with_extension(PARTIAL_SUFFIX);
    fs::create_dir_all(destination.parent().unwrap_or(data_dir))?;
    let outcome = fetch(&model.url(), &partial, on_progress).and_then(|()| verify(model, &partial));
    if let Err(error) = outcome {
        let _ = fs::remove_file(&partial);
        return Err(error);
    }
    fs::rename(&partial, &destination)?;
    Ok(destination)
}

fn start_curl(url: &str, destination: &Path) -> AppResult<Child> {
    Command::new("curl")
        .args(["--fail", "--location", "--silent", "--show-error", "--proto", "=https", "--proto-redir", "=https"])
        .arg("--output")
        .arg(destination)
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| AppError::Voice(format!("curl is needed to download the voice model: {error}")))
}

fn received_bytes(partial: &Path) -> u64 {
    fs::metadata(partial).map(|metadata| metadata.len()).unwrap_or(0)
}

fn fetch(url: &str, partial: &Path, on_progress: &dyn Fn(u64)) -> AppResult<()> {
    let mut curl = start_curl(url, partial)?;
    let deadline = Instant::now() + DOWNLOAD_TIMEOUT;
    loop {
        if let Some(status) = curl.try_wait()? {
            on_progress(received_bytes(partial));
            return if status.success() { Ok(()) } else { Err(download_failed(&mut curl)) };
        }
        if Instant::now() >= deadline {
            let _ = curl.kill();
            let _ = curl.wait();
            return Err(AppError::TimedOut("voice model download"));
        }
        on_progress(received_bytes(partial));
        thread::sleep(PROGRESS_INTERVAL);
    }
}

fn download_failed(curl: &mut Child) -> AppError {
    let mut reason = String::new();
    if let Some(stderr) = curl.stderr.as_mut() {
        let _ = stderr.read_to_string(&mut reason);
    }
    AppError::Voice(format!("the voice model download failed: {}", reason.trim()))
}

fn sha256_of(path: &Path) -> AppResult<String> {
    let mut hasher = Sha256::new();
    io::copy(&mut File::open(path)?, &mut hasher)?;
    Ok(format!("{:x}", hasher.finalize()))
}

fn verify(model: ModelFile, partial: &Path) -> AppResult<()> {
    if received_bytes(partial) != model.bytes {
        return Err(AppError::Voice(format!("the {} voice model download has the wrong size", model.name)));
    }
    if sha256_of(partial)? != model.sha256 {
        return Err(AppError::Voice(format!("the {} voice model download failed its checksum", model.name)));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const HELLO_SHA256: &str = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";

    fn scratch_file(contents: &[u8]) -> PathBuf {
        let path = std::env::temp_dir().join(format!("onyx-hive-voice-model-{}", uuid::Uuid::new_v4()));
        fs::write(&path, contents).unwrap();
        path
    }

    #[test]
    fn offers_a_catalog_entry_for_every_allowed_model_setting() {
        for name in VOICE_MODEL_NAMES {
            assert_eq!(model_file(name).unwrap().name, *name);
        }
        assert!(VOICE_MODEL_NAMES.contains(&DEFAULT_VOICE_MODEL));
        assert!(model_file("large").is_err());
    }

    #[test]
    fn stores_models_under_the_data_folder_and_fetches_them_over_https() {
        let base = model_file(DEFAULT_VOICE_MODEL).unwrap();
        assert_eq!(base.path_in(Path::new("/data")), Path::new("/data/models/ggml-base.bin"));
        assert_eq!(base.url(), "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin");
        assert!(!base.is_downloaded_in(Path::new("/nonexistent")));
    }

    #[test]
    fn accepts_a_download_only_with_the_expected_size_and_checksum() {
        let file = scratch_file(b"hello");
        let model = ModelFile { name: "test", bytes: 5, sha256: HELLO_SHA256 };
        assert!(verify(model, &file).is_ok());
        let wrong_size = ModelFile { bytes: 6, ..model };
        assert!(verify(wrong_size, &file).unwrap_err().to_string().contains("wrong size"));
        let wrong_hash = ModelFile { sha256: "00", ..model };
        assert!(verify(wrong_hash, &file).unwrap_err().to_string().contains("checksum"));
        fs::remove_file(file).unwrap();
    }
}
