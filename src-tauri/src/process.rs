//! Locating external tools and supervising child processes.

use std::path::{Path, PathBuf};
use std::process::{Child, Command, ExitStatus};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

pub fn home() -> PathBuf {
    std::env::var_os("HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("/"))
}

pub fn downloads() -> PathBuf {
    home().join("Downloads")
}

/// `2026-12-26T10-20-30-123Z`, safe to use in file names.
pub fn file_timestamp() -> String {
    chrono::Utc::now().format("%Y-%m-%dT%H-%M-%S-%3fZ").to_string()
}

/// Apps started from Finder do not inherit the shell PATH, so known install
/// locations are tried before falling back to a PATH lookup.
fn locate(name: &str, candidates: &[PathBuf]) -> PathBuf {
    candidates.iter().find(|p| p.exists()).cloned().unwrap_or_else(|| PathBuf::from(name))
}

pub fn adb_path() -> &'static Path {
    static PATH: OnceLock<PathBuf> = OnceLock::new();
    PATH.get_or_init(|| {
        locate(
            "adb",
            &[
                home().join("Library/Android/sdk/platform-tools/adb"),
                "/opt/homebrew/bin/adb".into(),
                "/usr/local/bin/adb".into(),
            ],
        )
    })
}

pub fn ffmpeg_path() -> &'static Path {
    static PATH: OnceLock<PathBuf> = OnceLock::new();
    PATH.get_or_init(|| locate("ffmpeg", &["/opt/homebrew/bin/ffmpeg".into(), "/usr/local/bin/ffmpeg".into()]))
}

pub fn adb(device_id: &str) -> Command {
    let mut cmd = Command::new(adb_path());
    cmd.args(["-s", device_id]);
    cmd
}

pub fn screenrecord(device_id: &str, bit_rate: &str) -> Command {
    let mut cmd = adb(device_id);
    // Android caps a single screenrecord run at 180s; callers restart it in a loop.
    cmd.args(["exec-out", "screenrecord", "--time-limit", "180", "--bit-rate", bit_rate, "--output-format=h264", "-"]);
    cmd
}

/// Holds the current child of a worker thread so that another thread can stop it.
/// Spawning happens under the lock, so `stop` can never miss a child.
#[derive(Default)]
pub struct Supervisor {
    stopped: AtomicBool,
    child: Mutex<Option<Child>>,
}

impl Supervisor {
    pub fn is_stopped(&self) -> bool {
        self.stopped.load(Ordering::SeqCst)
    }

    /// Spawns `cmd` unless stopped; `take` extracts the pipes the worker needs.
    pub fn spawn<T>(&self, cmd: &mut Command, take: impl FnOnce(&mut Child) -> T) -> Option<T> {
        let mut slot = self.child.lock().unwrap();
        if self.is_stopped() {
            return None;
        }
        match cmd.spawn() {
            Ok(mut child) => {
                let pipes = take(&mut child);
                *slot = Some(child);
                Some(pipes)
            }
            Err(e) => {
                eprintln!("failed to start {:?}: {e}", cmd.get_program());
                None
            }
        }
    }

    /// Collects the exit status once the worker has seen the child's pipe close.
    pub fn reap(&self) {
        if let Some(mut child) = self.child.lock().unwrap().take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    pub fn stop(&self) {
        self.stopped.store(true, Ordering::SeqCst);
        self.reap();
    }

    /// Avoids a busy loop when a segment ends immediately, e.g. an offline device.
    pub fn pause_before_restart(&self, segment_started: Instant) {
        if segment_started.elapsed() < Duration::from_secs(1) {
            for _ in 0..10 {
                if self.is_stopped() {
                    return;
                }
                std::thread::sleep(Duration::from_millis(100));
            }
        }
    }
}

pub fn wait_or_kill(child: &mut Child, timeout: Duration) -> Option<ExitStatus> {
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        match child.try_wait() {
            Ok(None) => std::thread::sleep(Duration::from_millis(20)),
            Ok(status) => return status,
            Err(_) => break,
        }
    }
    let _ = child.kill();
    child.wait().ok()
}
