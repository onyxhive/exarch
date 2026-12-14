use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{Device, FromSample, SampleFormat, SizedSample, Stream, StreamConfig};
use hive_core::error::{AppError, AppResult};
use hive_core::hive::Hive;
use hive_core::voice::{Transcript, VoiceStatus};
use hive_core::voice_audio::{MAX_CLIP_SECONDS, mixed_to_mono, resample_to_whisper};
use tauri::State;

use crate::background::{in_background, on_hive};

const MAX_RECORDING: Duration = Duration::from_secs(MAX_CLIP_SECONDS as u64);
const ALREADY_RECORDING: &str = "already recording a voice message";
const NOT_RECORDING: &str = "no voice message is being recorded";

type Samples = Arc<Mutex<Vec<f32>>>;
type Readiness = Sender<Result<(), String>>;

struct Captured {
    mono: Vec<f32>,
    sample_rate: u32,
}

struct Microphone {
    stream: Stream,
    mono: Samples,
    sample_rate: u32,
}

struct Recording {
    stop: Sender<()>,
    worker: JoinHandle<AppResult<Captured>>,
}

#[derive(Default)]
pub struct VoiceRecorder {
    recording: Mutex<Option<Recording>>,
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn microphone_failed(error: impl ToString) -> AppError {
    AppError::Voice(format!("the microphone could not record: {}", error.to_string()))
}

fn capture_stream<T>(device: &Device, config: StreamConfig, mono: Samples) -> AppResult<Stream>
where
    T: SizedSample,
    f32: FromSample<T>,
{
    let channels = usize::from(config.channels);
    let on_audio = move |data: &[T], _: &cpal::InputCallbackInfo| {
        let frames: Vec<f32> = data.iter().map(|sample| f32::from_sample_(*sample)).collect();
        locked(&mono).extend(mixed_to_mono(&frames, channels));
    };
    device.build_input_stream(config, on_audio, |_| {}, None).map_err(microphone_failed)
}

impl Microphone {
    fn open() -> AppResult<Microphone> {
        let device = cpal::default_host().default_input_device().ok_or_else(|| microphone_failed("none found"))?;
        let supported = device.default_input_config().map_err(microphone_failed)?;
        let mono = Samples::default();
        let config = supported.config();
        let stream = match supported.sample_format() {
            SampleFormat::F32 => capture_stream::<f32>(&device, config, Arc::clone(&mono)),
            SampleFormat::I16 => capture_stream::<i16>(&device, config, Arc::clone(&mono)),
            SampleFormat::I32 => capture_stream::<i32>(&device, config, Arc::clone(&mono)),
            other => Err(microphone_failed(format!("unsupported sample format {other}"))),
        }?;
        stream.play().map_err(microphone_failed)?;
        Ok(Microphone { stream, mono, sample_rate: supported.sample_rate() })
    }

    fn finish(self) -> Captured {
        drop(self.stream);
        Captured { mono: std::mem::take(&mut *locked(&self.mono)), sample_rate: self.sample_rate }
    }
}

fn record(stop: Receiver<()>, readiness: Readiness) -> AppResult<Captured> {
    let microphone = Microphone::open();
    let _ = readiness.send(microphone.as_ref().map(|_| ()).map_err(ToString::to_string));
    let microphone = microphone?;
    let _ = stop.recv_timeout(MAX_RECORDING);
    Ok(microphone.finish())
}

impl Recording {
    fn start() -> AppResult<Recording> {
        let (stop, stop_signal) = mpsc::channel();
        let (readiness, ready) = mpsc::channel();
        let worker = thread::spawn(move || record(stop_signal, readiness));
        ready.recv().map_err(microphone_failed)?.map_err(AppError::Voice)?;
        Ok(Recording { stop, worker })
    }

    fn finish(self) -> AppResult<Captured> {
        let _ = self.stop.send(());
        self.worker.join().map_err(|_| microphone_failed("the recorder stopped unexpectedly"))?
    }
}

impl VoiceRecorder {
    fn begin(&self, recording: Recording) -> AppResult<()> {
        let mut current = locked(&self.recording);
        if current.is_some() {
            drop(current);
            let _ = recording.finish();
            return Err(AppError::Invalid(ALREADY_RECORDING.into()));
        }
        *current = Some(recording);
        Ok(())
    }

    fn take(&self) -> Option<Recording> {
        locked(&self.recording).take()
    }

    fn take_current(&self) -> AppResult<Recording> {
        self.take().ok_or_else(|| AppError::Invalid(NOT_RECORDING.into()))
    }
}

fn whisper_samples(recording: Recording) -> AppResult<Vec<f32>> {
    let captured = recording.finish()?;
    Ok(resample_to_whisper(&captured.mono, captured.sample_rate))
}

#[tauri::command]
pub fn voice_status(hive: State<'_, Hive>) -> AppResult<VoiceStatus> {
    hive.voice_status()
}

#[tauri::command]
pub fn prepare_voice(hive: State<'_, Hive>) -> AppResult<VoiceStatus> {
    hive.prepare_voice()
}

#[tauri::command]
pub async fn start_voice_recording(recorder: State<'_, VoiceRecorder>) -> AppResult<()> {
    let recording = in_background(Recording::start).await?;
    recorder.begin(recording)
}

#[tauri::command]
pub async fn cancel_voice_recording(recorder: State<'_, VoiceRecorder>) -> AppResult<()> {
    let Some(recording) = recorder.take() else { return Ok(()) };
    in_background(move || recording.finish().map(|_| ())).await
}

#[tauri::command]
pub async fn send_voice_recording(
    hive: State<'_, Hive>,
    recorder: State<'_, VoiceRecorder>,
    chat_id: String,
) -> AppResult<Transcript> {
    let recording = recorder.take_current()?;
    on_hive(&hive, move |hive| hive.send_spoken_message(&chat_id, whisper_samples(recording)?)).await
}

#[tauri::command]
pub async fn transcribe_voice_recording(
    hive: State<'_, Hive>,
    recorder: State<'_, VoiceRecorder>,
) -> AppResult<Transcript> {
    let recording = recorder.take_current()?;
    on_hive(&hive, move |hive| hive.transcribe_samples(whisper_samples(recording)?)).await
}
