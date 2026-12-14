use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;

use serde::Serialize;
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters, WhisperError};

use crate::error::{AppError, AppResult};
use crate::hive::Hive;
use crate::voice_audio::{VoiceClip, whisper_ready};
use crate::voice_model::{DEFAULT_VOICE_MODEL, ModelFile, VOICE_MODEL_SETTING, download_model, model_file};

pub const VOICE_STATUS_UPDATED: &str = "voice-status";
const AUTO_DETECT_LANGUAGE: &str = "auto";
const BLANK_AUDIO_MARKER: &str = "[BLANK_AUDIO]";
const MAX_WHISPER_THREADS: usize = 8;
const NOTHING_HEARD: &str = "no speech was heard in the voice message";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum VoiceStatus {
    NotDownloaded { model: &'static str },
    Downloading { model: &'static str, received_bytes: u64, total_bytes: u64 },
    Ready { model: &'static str },
    Failed { model: &'static str, error: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Transcript {
    pub text: String,
}

struct LoadedModel {
    name: &'static str,
    context: Arc<WhisperContext>,
}

#[derive(Default)]
pub(crate) struct Voice {
    loaded: Mutex<Option<LoadedModel>>,
    preparing: Mutex<()>,
    transient: Mutex<Option<VoiceStatus>>,
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn whisper_failed(error: WhisperError) -> AppError {
    AppError::Voice(format!("transcription failed: {error}"))
}

fn whisper_threads() -> i32 {
    let available = thread::available_parallelism().map_or(1, usize::from);
    available.min(MAX_WHISPER_THREADS) as i32
}

fn load_whisper(path: &Path) -> AppResult<WhisperContext> {
    whisper_rs::install_logging_hooks();
    WhisperContext::new_with_params(path, WhisperContextParameters::default()).map_err(whisper_failed)
}

fn transcription_params() -> FullParams<'static, 'static> {
    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    params.set_language(Some(AUTO_DETECT_LANGUAGE));
    params.set_n_threads(whisper_threads());
    params.set_no_context(true);
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);
    params
}

fn spoken_text(segments: impl Iterator<Item = String>) -> String {
    let joined: String = segments.collect();
    joined.replace(BLANK_AUDIO_MARKER, "").split_whitespace().collect::<Vec<_>>().join(" ")
}

fn transcribe_with(context: &WhisperContext, samples: &[f32]) -> AppResult<String> {
    let mut state = context.create_state().map_err(whisper_failed)?;
    state.full(transcription_params(), samples).map_err(whisper_failed)?;
    Ok(spoken_text(state.as_iter().map(|segment| segment.to_string())))
}

impl Hive {
    fn voice_model(&self) -> AppResult<ModelFile> {
        let name = self.stored_setting(VOICE_MODEL_SETTING)?;
        model_file(name.as_deref().unwrap_or(DEFAULT_VOICE_MODEL))
    }

    pub fn voice_status(&self) -> AppResult<VoiceStatus> {
        let model = self.voice_model()?;
        let transient = locked(&self.voice().transient).clone();
        if let Some(status) = transient.filter(|status| status.model() == model.name) {
            return Ok(status);
        }
        if model.is_downloaded_in(self.data_dir()) {
            return Ok(VoiceStatus::Ready { model: model.name });
        }
        Ok(VoiceStatus::NotDownloaded { model: model.name })
    }

    pub fn prepare_voice(&self) -> AppResult<VoiceStatus> {
        let status = self.voice_status()?;
        if matches!(status, VoiceStatus::NotDownloaded { .. } | VoiceStatus::Failed { .. }) {
            let hive = self.clone();
            thread::spawn(move || hive.whisper_context());
        }
        Ok(status)
    }

    pub fn transcribe_samples(&self, samples: Vec<f32>) -> AppResult<Transcript> {
        let samples = whisper_ready(samples)?;
        let context = self.whisper_context()?;
        Ok(Transcript { text: transcribe_with(&context, &samples)? })
    }

    pub fn transcribe_audio(&self, clip: &VoiceClip) -> AppResult<Transcript> {
        self.transcribe_samples(clip.whisper_samples()?)
    }

    pub fn send_spoken_message(&self, chat_id: &str, samples: Vec<f32>) -> AppResult<Transcript> {
        let transcript = self.transcribe_samples(samples)?;
        if transcript.text.is_empty() {
            return Err(AppError::Invalid(NOTHING_HEARD.into()));
        }
        self.send_message(chat_id, &transcript.text, None)?;
        Ok(transcript)
    }

    pub fn send_voice_message(&self, chat_id: &str, clip: &VoiceClip) -> AppResult<Transcript> {
        self.send_spoken_message(chat_id, clip.whisper_samples()?)
    }

    fn whisper_context(&self) -> AppResult<Arc<WhisperContext>> {
        let model = self.voice_model()?;
        let _preparing = locked(&self.voice().preparing);
        if let Some(loaded) = locked(&self.voice().loaded).as_ref().filter(|loaded| loaded.name == model.name) {
            return Ok(Arc::clone(&loaded.context));
        }
        let context = Arc::new(load_whisper(&self.downloaded_model(model)?)?);
        *locked(&self.voice().loaded) = Some(LoadedModel { name: model.name, context: Arc::clone(&context) });
        Ok(context)
    }

    fn downloaded_model(&self, model: ModelFile) -> AppResult<PathBuf> {
        if model.is_downloaded_in(self.data_dir()) {
            return Ok(model.path_in(self.data_dir()));
        }
        let announce_progress = |received_bytes| {
            self.announce_voice(VoiceStatus::Downloading {
                model: model.name,
                received_bytes,
                total_bytes: model.bytes,
            })
        };
        announce_progress(0);
        let downloaded = download_model(model, self.data_dir(), &announce_progress);
        match &downloaded {
            Ok(_) => self.announce_voice(VoiceStatus::Ready { model: model.name }),
            Err(error) => self.announce_voice(VoiceStatus::Failed { model: model.name, error: error.to_string() }),
        }
        downloaded
    }

    fn announce_voice(&self, status: VoiceStatus) {
        let is_settled = matches!(status, VoiceStatus::Ready { .. });
        *locked(&self.voice().transient) = (!is_settled).then(|| status.clone());
        self.emit(VOICE_STATUS_UPDATED, &status);
    }
}

impl VoiceStatus {
    fn model(&self) -> &'static str {
        match self {
            VoiceStatus::NotDownloaded { model }
            | VoiceStatus::Downloading { model, .. }
            | VoiceStatus::Ready { model }
            | VoiceStatus::Failed { model, .. } => model,
        }
    }
}

#[cfg(test)]
mod tests {
    use std::time::Instant;

    use serde_json::json;

    use super::*;
    use crate::voice_audio::tests::hello_hive_clip;

    fn scratch_hive() -> Hive {
        let folder = std::env::temp_dir().join(format!("onyx-hive-voice-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&folder).unwrap();
        Hive::in_memory(&folder).unwrap()
    }

    #[test]
    fn reports_the_chosen_model_as_not_downloaded_on_a_fresh_hive() {
        let hive = scratch_hive();
        assert_eq!(hive.voice_status().unwrap(), VoiceStatus::NotDownloaded { model: "base" });
        hive.set_setting(VOICE_MODEL_SETTING, "tiny").unwrap();
        assert_eq!(hive.voice_status().unwrap(), VoiceStatus::NotDownloaded { model: "tiny" });
        assert!(hive.set_setting(VOICE_MODEL_SETTING, "large").is_err());
    }

    #[test]
    fn serializes_the_status_as_a_tagged_camel_case_object() {
        let downloading = VoiceStatus::Downloading { model: "base", received_bytes: 10, total_bytes: 20 };
        assert_eq!(
            serde_json::to_value(downloading).unwrap(),
            json!({"state": "downloading", "model": "base", "receivedBytes": 10, "totalBytes": 20})
        );
        assert_eq!(
            serde_json::to_value(VoiceStatus::NotDownloaded { model: "base" }).unwrap(),
            json!({"state": "notDownloaded", "model": "base"})
        );
    }

    #[test]
    fn rejects_bad_voice_requests_before_touching_the_model() {
        let hive = scratch_hive();
        let wrong_type = hive.dispatch("transcribe_audio", &json!({"audioBase64": "aGk=", "mimeType": "audio/ogg"}));
        assert!(wrong_type.unwrap_err().starts_with("invalid input"));
        let missing = hive.dispatch("send_voice_message", &json!({"audioBase64": "aGk=", "mimeType": "audio/mp4"}));
        assert!(missing.unwrap_err().starts_with("invalid argument `chatId`"));
        let silent = hive.dispatch("transcribe_audio", &json!({"audioBase64": "", "mimeType": "audio/wav"}));
        assert!(silent.unwrap_err().starts_with("invalid input"));
        assert_eq!(hive.dispatch("voice_status", &json!({})).unwrap()["state"], "notDownloaded");
    }

    #[test]
    fn keeps_only_spoken_words_from_whisper_segments() {
        let segments = [" Hello", " hive.  ", "[BLANK_AUDIO]"].map(String::from).into_iter();
        assert_eq!(spoken_text(segments), "Hello hive.");
        assert_eq!(spoken_text(std::iter::once(" [BLANK_AUDIO]".to_string())), "");
    }

    #[test]
    #[ignore = "downloads the base whisper model (148 MB) and runs it"]
    fn transcribes_the_spoken_fixture_with_the_downloaded_model() {
        let folder = std::env::temp_dir().join("onyx-hive-voice-live");
        std::fs::create_dir_all(&folder).unwrap();
        let hive = Hive::in_memory(&folder).unwrap();
        let preparing = Instant::now();
        hive.whisper_context().unwrap();
        let prepared_in = preparing.elapsed();
        let transcribing = Instant::now();
        let transcript = hive.transcribe_audio(&hello_hive_clip()).unwrap();
        eprintln!("model ready in {prepared_in:?}; transcribed {:?} in {:?}", transcript.text, transcribing.elapsed());
        assert!(transcript.text.to_lowercase().contains("hello"), "{}", transcript.text);
        assert_eq!(hive.voice_status().unwrap(), VoiceStatus::Ready { model: "base" });
    }
}
