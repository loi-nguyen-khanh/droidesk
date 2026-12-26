//! Records the device screen (and optionally the Mac microphone) into a session folder.

use crate::logcat::{recording_log, LogFormat, Logcat};
use crate::process::{ffmpeg_path, file_timestamp, screenrecord, wait_or_kill, Supervisor};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Read, Write};
use std::os::fd::{AsFd, OwnedFd};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

const EXIT_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    pub record_laptop_mic: bool,
    pub auto_export_logcat: bool,
    #[serde(default)]
    pub log_format: LogFormat,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RecordingResult {
    pub success: bool,
    pub folder_path: PathBuf,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub video_path: Option<PathBuf>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub logcat_path: Option<PathBuf>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

pub struct Recording {
    folder: PathBuf,
    capture: Arc<Supervisor>,
    worker: JoinHandle<()>,
    video: Child,
    audio: Option<Child>,
}

impl Recording {
    pub fn start(device_id: String, options: &Options, downloads: &Path, logcat: &Logcat) -> Result<Self, String> {
        let folder = downloads.join(format!("Android_Record_{}", file_timestamp()));
        fs::create_dir_all(&folder).map_err(|e| format!("Cannot create {}: {e}", folder.display()))?;

        // Fragmented MP4 stays playable even if the app or FFmpeg is killed mid-recording.
        let mut video = ffmpeg()
            .args(["-use_wallclock_as_timestamps", "1", "-r", "30", "-f", "h264", "-i", "pipe:0"])
            .args(["-c:v", "copy", "-movflags", "+frag_keyframe+empty_moov", "-y"])
            .arg(folder.join("raw_video.mp4"))
            .stdin(Stdio::piped())
            .spawn()
            .map_err(|e| {
                let _ = fs::remove_dir(&folder);
                format!("Cannot start FFmpeg ({e}). Install it with: brew install ffmpeg")
            })?;
        let sink = video.stdin.take().expect("stdin is piped");

        let audio = options.record_laptop_mic.then(|| {
            ffmpeg()
                .args(["-nostdin", "-f", "avfoundation", "-i", ":1", "-ar", "44100", "-ac", "2"])
                .args(["-c:a", "aac", "-b:a", "128k", "-y"])
                .arg(folder.join("raw_audio.aac"))
                .stdin(Stdio::null())
                .spawn()
        });
        let audio = audio.and_then(|r| r.map_err(|e| eprintln!("microphone recording: {e}")).ok());

        if options.auto_export_logcat {
            match recording_log(&folder.join("logcat.logcat.gz"), options.log_format) {
                Ok(log) => drop(logcat.set_recording(Some(log))),
                Err(e) => eprintln!("recording log: {e}"),
            }
        }

        let capture = Arc::new(Supervisor::default());
        let supervisor = capture.clone();
        let worker = std::thread::spawn(move || capture_loop(&supervisor, &device_id, sink));
        Ok(Self { folder, capture, worker, video, audio })
    }

    pub fn stop(mut self, logcat: &Logcat) -> RecordingResult {
        // Ending the capture loop drops the last handle to FFmpeg's stdin, so FFmpeg sees EOF and finishes.
        self.capture.stop();
        let _ = self.worker.join();
        if let Some(audio) = &self.audio {
            // SAFETY: the child has not been waited on, so its pid is still ours.
            unsafe { libc::kill(audio.id() as i32, libc::SIGINT) };
        }
        wait_or_kill(&mut self.video, EXIT_TIMEOUT);
        if let Some(audio) = &mut self.audio {
            wait_or_kill(audio, EXIT_TIMEOUT);
        }

        let logcat_path = logcat.set_recording(None).and_then(|log| {
            let path = self.folder.join("logcat.logcat.gz");
            if log.lines == 0 {
                let _ = fs::remove_file(path);
                return None;
            }
            let done = log.finish().and_then(|gz| gz.finish()).and_then(|mut f| f.flush());
            done.map_err(|e| eprintln!("recording log: {e}")).ok().map(|_| path)
        });
        let video_path = finalize_video(&self.folder);
        RecordingResult {
            success: video_path.is_some(),
            error: video_path.is_none().then(|| "No video was received from the device".into()),
            folder_path: self.folder,
            video_path,
            logcat_path,
        }
    }
}

fn ffmpeg() -> Command {
    let mut cmd = Command::new(ffmpeg_path());
    cmd.args(["-hide_banner", "-loglevel", "error"]).stdout(Stdio::null());
    cmd
}

/// adb writes straight into FFmpeg's stdin; the video never passes through this process.
fn capture_loop(supervisor: &Supervisor, device_id: &str, sink: ChildStdin) {
    while !supervisor.is_stopped() {
        let started = Instant::now();
        let Ok(fd): Result<OwnedFd, _> = sink.as_fd().try_clone_to_owned() else { break };
        let mut cmd = screenrecord(device_id, "6000000");
        cmd.stdin(Stdio::null()).stdout(fd).stderr(Stdio::piped());
        let stderr = supervisor.spawn(&mut cmd, |c| c.stderr.take());
        drop(cmd); // closes our copy of the FFmpeg pipe
        if let Some(Some(mut stderr)) = stderr {
            // Blocks until adb exits.
            let _ = stderr.read_to_end(&mut Vec::new());
            supervisor.reap();
        }
        supervisor.pause_before_restart(started);
    }
}

fn finalize_video(folder: &Path) -> Option<PathBuf> {
    let (video, audio, output) = (folder.join("raw_video.mp4"), folder.join("raw_audio.aac"), folder.join("video.mp4"));
    let size = |p: &Path| fs::metadata(p).map_or(0, |m| m.len());
    if size(&video) == 0 {
        return None;
    }
    if size(&audio) > 100 {
        let merged = ffmpeg()
            .arg("-i")
            .arg(&video)
            .arg("-i")
            .arg(&audio)
            // No -shortest: a still screen sends no frames, and that must not cut off the narration.
            .args(["-c:v", "copy", "-c:a", "aac", "-y"])
            .arg(&output)
            .stdin(Stdio::null())
            .status();
        if merged.is_ok_and(|s| s.success()) && size(&output) > 0 {
            let _ = fs::remove_file(&video);
            let _ = fs::remove_file(&audio);
            return Some(output);
        }
        // Keep the separate tracks: the raw video becomes the result, the audio stays next to it.
    }
    match fs::rename(&video, &output) {
        Ok(()) => Some(output),
        Err(_) => Some(video),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn generate(args: &[&str], output: PathBuf) {
        assert!(ffmpeg().args(["-f", "lavfi", "-i"]).args(args).arg(output).status().unwrap().success());
    }

    #[test]
    fn merges_narration_that_outlasts_the_video() {
        if Command::new(ffmpeg_path()).arg("-version").output().is_err() {
            eprintln!("skipped: FFmpeg is not installed");
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        generate(&["testsrc=size=64x64:duration=1", "-c:v", "mpeg4"], dir.path().join("raw_video.mp4"));
        generate(&["sine=duration=3", "-c:a", "aac"], dir.path().join("raw_audio.aac"));

        let output = finalize_video(dir.path()).unwrap();

        assert_eq!(output, dir.path().join("video.mp4"));
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
        let info = Command::new(ffmpeg_path()).arg("-i").arg(&output).output().unwrap();
        let info = String::from_utf8_lossy(&info.stderr).into_owned();
        assert!(info.contains("Duration: 00:00:03"), "{info}");
    }

    #[test]
    fn unusable_audio_does_not_lose_the_video() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("raw_video.mp4"), b"video").unwrap();
        fs::write(dir.path().join("raw_audio.aac"), [0; 200]).unwrap();
        assert_eq!(finalize_video(dir.path()), Some(dir.path().join("video.mp4")));
        assert_eq!(fs::read(dir.path().join("video.mp4")).unwrap(), b"video");
    }

    #[test]
    fn no_video_is_reported() {
        assert_eq!(finalize_video(tempfile::tempdir().unwrap().path()), None);
    }
}
