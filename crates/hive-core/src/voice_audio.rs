use std::io::Cursor;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use symphonia::core::codecs::CodecParameters;
use symphonia::core::codecs::audio::{AudioDecoder, AudioDecoderOptions};
use symphonia::core::errors::Error as MediaError;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, FormatReader, TrackType};
use symphonia::core::io::{MediaSourceStream, MediaSourceStreamOptions};
use symphonia::core::meta::MetadataOptions;

use crate::error::{AppError, AppResult};

pub const WHISPER_SAMPLE_RATE: u32 = 16_000;
pub const MAX_CLIP_SECONDS: usize = 300;
pub const MAX_CLIP_BYTES: usize = 10 * 1024 * 1024;
const MAX_ENCODED_CLIP_BYTES: usize = MAX_CLIP_BYTES.div_ceil(3) * 4;
const MAX_WHISPER_SAMPLES: usize = WHISPER_SAMPLE_RATE as usize * MAX_CLIP_SECONDS;
const CLIP_EXTENSIONS: [(&str, &str); 7] = [
    ("audio/mp4", "m4a"),
    ("audio/m4a", "m4a"),
    ("audio/x-m4a", "m4a"),
    ("audio/aac", "aac"),
    ("audio/wav", "wav"),
    ("audio/x-wav", "wav"),
    ("audio/wave", "wav"),
];

#[derive(Debug, Clone)]
pub struct VoiceClip {
    pub audio_base64: String,
    pub mime_type: String,
}

struct DecodedAudio {
    mono: Vec<f32>,
    sample_rate: u32,
}

impl VoiceClip {
    pub fn whisper_samples(&self) -> AppResult<Vec<f32>> {
        let extension = clip_extension(&self.mime_type)?;
        let bytes = clip_bytes(&self.audio_base64)?;
        let audio = decode_mono(bytes, extension)?;
        whisper_ready(resample_to_whisper(&audio.mono, audio.sample_rate))
    }
}

pub fn clip_extension(mime_type: &str) -> AppResult<&'static str> {
    let essence = mime_type.split(';').next().unwrap_or_default().trim().to_ascii_lowercase();
    CLIP_EXTENSIONS
        .iter()
        .find(|(known, _)| *known == essence)
        .map(|(_, extension)| *extension)
        .ok_or_else(|| AppError::Invalid(format!("{mime_type:?} is not a supported voice clip type")))
}

fn clip_bytes(audio_base64: &str) -> AppResult<Vec<u8>> {
    if audio_base64.len() > MAX_ENCODED_CLIP_BYTES {
        return Err(clip_too_large());
    }
    let bytes =
        STANDARD.decode(audio_base64).map_err(|_| AppError::Invalid("the voice clip is not valid base64".into()))?;
    if bytes.len() > MAX_CLIP_BYTES {
        return Err(clip_too_large());
    }
    Ok(bytes)
}

fn clip_too_large() -> AppError {
    AppError::Invalid(format!("the voice clip is larger than {} MB", MAX_CLIP_BYTES / (1024 * 1024)))
}

pub fn whisper_ready(samples: Vec<f32>) -> AppResult<Vec<f32>> {
    if samples.is_empty() {
        return Err(AppError::Invalid("the voice clip has no sound".into()));
    }
    if samples.len() > MAX_WHISPER_SAMPLES {
        return Err(clip_too_long());
    }
    Ok(samples)
}

fn clip_too_long() -> AppError {
    AppError::Invalid(format!("the voice clip is longer than {} minutes", MAX_CLIP_SECONDS / 60))
}

fn unreadable(error: MediaError) -> AppError {
    AppError::Invalid(format!("the voice clip could not be read: {error}"))
}

fn open_audio_track(bytes: Vec<u8>, extension: &str) -> AppResult<(Box<dyn FormatReader>, Box<dyn AudioDecoder>)> {
    let source = MediaSourceStream::new(Box::new(Cursor::new(bytes)), MediaSourceStreamOptions::default());
    let mut hint = Hint::new();
    hint.with_extension(extension);
    let probe = symphonia::default::get_probe();
    let reader =
        probe.probe(&hint, source, FormatOptions::default(), MetadataOptions::default()).map_err(unreadable)?;
    let track = reader.default_track(TrackType::Audio).ok_or_else(|| AppError::Invalid("no audio track".into()))?;
    let Some(CodecParameters::Audio(parameters)) = &track.codec_params else {
        return Err(AppError::Invalid("the voice clip has no audio codec".into()));
    };
    let codecs = symphonia::default::get_codecs();
    let decoder = codecs.make_audio_decoder(parameters, &AudioDecoderOptions::default()).map_err(unreadable)?;
    Ok((reader, decoder))
}

fn decode_mono(bytes: Vec<u8>, extension: &str) -> AppResult<DecodedAudio> {
    let (mut reader, mut decoder) = open_audio_track(bytes, extension)?;
    let mut audio = DecodedAudio { mono: Vec::new(), sample_rate: WHISPER_SAMPLE_RATE };
    let mut interleaved: Vec<f32> = Vec::new();
    while let Some(packet) = reader.next_packet().map_err(unreadable)? {
        let decoded = match decoder.decode(&packet) {
            Ok(decoded) => decoded,
            Err(MediaError::DecodeError(_)) => continue,
            Err(error) => return Err(unreadable(error)),
        };
        audio.sample_rate = decoded.spec().rate();
        decoded.copy_to_vec_interleaved(&mut interleaved);
        audio.mono.extend(mixed_to_mono(&interleaved, decoded.spec().channels().count()));
        if audio.mono.len() > audio.sample_rate as usize * MAX_CLIP_SECONDS {
            return Err(clip_too_long());
        }
    }
    Ok(audio)
}

pub fn mixed_to_mono(interleaved: &[f32], channels: usize) -> impl Iterator<Item = f32> + '_ {
    interleaved.chunks(channels.max(1)).map(mean)
}

fn mean(samples: &[f32]) -> f32 {
    samples.iter().sum::<f32>() / samples.len().max(1) as f32
}

pub fn resample_to_whisper(samples: &[f32], source_rate: u32) -> Vec<f32> {
    if source_rate == WHISPER_SAMPLE_RATE || source_rate == 0 {
        return samples.to_vec();
    }
    let step = f64::from(source_rate) / f64::from(WHISPER_SAMPLE_RATE);
    let output_length = (samples.len() as f64 / step) as usize;
    (0..output_length)
        .map(|index| {
            let start = (index as f64 * step) as usize;
            let end = (((index + 1) as f64 * step) as usize).clamp(start + 1, samples.len());
            mean(&samples[start..end])
        })
        .collect()
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub(crate) const HELLO_HIVE_M4A: &[u8] = include_bytes!("fixtures/hello_hive.m4a");
    const TONE_RATE: u32 = 48_000;
    const TONE_HERTZ: f32 = 440.0;
    const TONE_AMPLITUDE: f32 = 0.5;

    pub(crate) fn hello_hive_clip() -> VoiceClip {
        VoiceClip { audio_base64: STANDARD.encode(HELLO_HIVE_M4A), mime_type: "audio/mp4".into() }
    }

    fn stereo_tone_wav(seconds: f32) -> Vec<u8> {
        let frames = (TONE_RATE as f32 * seconds) as u32;
        let data_bytes = frames * 2 * 2;
        let mut wav = Vec::new();
        wav.extend(b"RIFF");
        wav.extend((36 + data_bytes).to_le_bytes());
        wav.extend(b"WAVEfmt ");
        wav.extend(16u32.to_le_bytes());
        wav.extend(1u16.to_le_bytes());
        wav.extend(2u16.to_le_bytes());
        wav.extend(TONE_RATE.to_le_bytes());
        wav.extend((TONE_RATE * 4).to_le_bytes());
        wav.extend(4u16.to_le_bytes());
        wav.extend(16u16.to_le_bytes());
        wav.extend(b"data");
        wav.extend(data_bytes.to_le_bytes());
        for frame in 0..frames {
            let phase = 2.0 * std::f32::consts::PI * TONE_HERTZ * frame as f32 / TONE_RATE as f32;
            let sample = (phase.sin() * TONE_AMPLITUDE * f32::from(i16::MAX)) as i16;
            wav.extend(sample.to_le_bytes());
            wav.extend(sample.to_le_bytes());
        }
        wav
    }

    fn wav_clip(seconds: f32) -> VoiceClip {
        VoiceClip { audio_base64: STANDARD.encode(stereo_tone_wav(seconds)), mime_type: "audio/wav".into() }
    }

    fn peak(samples: &[f32]) -> f32 {
        samples.iter().fold(0.0, |loudest, sample| loudest.max(sample.abs()))
    }

    #[test]
    fn accepts_only_known_voice_clip_types_ignoring_case_and_parameters() {
        assert_eq!(clip_extension("audio/mp4").unwrap(), "m4a");
        assert_eq!(clip_extension("Audio/X-M4A; codecs=mp4a.40.2").unwrap(), "m4a");
        assert_eq!(clip_extension("audio/wav").unwrap(), "wav");
        for refused in ["audio/webm", "video/mp4", "", "audio/mp4x"] {
            assert!(clip_extension(refused).unwrap_err().to_string().starts_with("invalid input"), "{refused}");
        }
    }

    #[test]
    fn refuses_clips_that_are_not_base64_or_larger_than_the_limit() {
        assert!(clip_bytes("not base64!").is_err());
        let oversized = "A".repeat(MAX_ENCODED_CLIP_BYTES + 4);
        assert_eq!(
            clip_bytes(&oversized).unwrap_err().to_string(),
            "invalid input: the voice clip is larger than 10 MB"
        );
        assert_eq!(clip_bytes(&STANDARD.encode(b"tiny")).unwrap(), b"tiny");
    }

    #[test]
    fn refuses_silent_or_overlong_whisper_input() {
        assert!(whisper_ready(Vec::new()).is_err());
        let too_long = whisper_ready(vec![0.0; MAX_WHISPER_SAMPLES + 1]).unwrap_err();
        assert_eq!(too_long.to_string(), "invalid input: the voice clip is longer than 5 minutes");
        assert_eq!(whisper_ready(vec![0.0; MAX_WHISPER_SAMPLES]).unwrap().len(), MAX_WHISPER_SAMPLES);
    }

    #[test]
    fn decodes_the_spoken_m4a_fixture_to_sixteen_kilohertz_mono() {
        let samples = hello_hive_clip().whisper_samples().unwrap();
        let seconds = samples.len() as f32 / WHISPER_SAMPLE_RATE as f32;
        assert!((0.8..1.1).contains(&seconds), "{seconds}s");
        assert!(peak(&samples) > 0.05);
    }

    #[test]
    fn decodes_a_stereo_wav_and_resamples_it_to_sixteen_kilohertz() {
        let samples = wav_clip(0.5).whisper_samples().unwrap();
        assert_eq!(samples.len(), WHISPER_SAMPLE_RATE as usize / 2);
        assert!((peak(&samples) - TONE_AMPLITUDE).abs() < 0.05, "{}", peak(&samples));
    }

    #[test]
    fn refuses_garbage_that_claims_to_be_audio() {
        let garbage = VoiceClip { audio_base64: STANDARD.encode([7u8; 256]), mime_type: "audio/mp4".into() };
        assert!(garbage.whisper_samples().unwrap_err().to_string().starts_with("invalid input"));
    }

    #[test]
    fn mixes_channels_by_averaging_each_frame() {
        let mixed: Vec<f32> = mixed_to_mono(&[1.0, 0.0, -1.0, -1.0], 2).collect();
        assert_eq!(mixed, vec![0.5, -1.0]);
    }

    #[test]
    fn resamples_by_averaging_each_output_window() {
        let source: Vec<f32> = (0..9).map(|index| index as f32).collect();
        assert_eq!(resample_to_whisper(&source, 48_000), vec![1.0, 4.0, 7.0]);
        assert_eq!(resample_to_whisper(&[0.25, 0.5], 8_000), vec![0.25, 0.25, 0.5, 0.5]);
        assert_eq!(resample_to_whisper(&[0.1, 0.2], WHISPER_SAMPLE_RATE), vec![0.1, 0.2]);
    }
}
