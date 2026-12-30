//! Streams the device screen to the webview as H.264 access units.
//!
//! The webview decodes them with the hardware decoder (WebCodecs), so frames are
//! never re-encoded on the way. Message layout: one key-frame flag byte, then Annex B data.

use crate::h264::{AccessUnit, Splitter};
use crate::process::{screenrecord, Supervisor};
use std::io::Read;
use std::os::fd::AsRawFd;
use std::process::{ChildStdout, Stdio};
use std::sync::Arc;
use std::time::Instant;
use tauri::ipc::{Channel, InvokeResponseBody};

/// A frame's end is only known once the next one starts. When the screen goes
/// still there is no next one, so it is released after this much silence.
const IDLE_FLUSH_MS: i32 = 100;

pub fn start(device_id: String, channel: Channel<InvokeResponseBody>) -> Arc<Supervisor> {
    let supervisor = Arc::new(Supervisor::default());
    let worker = supervisor.clone();
    std::thread::spawn(move || {
        while !worker.is_stopped() {
            let started = Instant::now();
            let mut cmd = screenrecord(&device_id, "4000000");
            cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
            if let Some(Some(stdout)) = worker.spawn(&mut cmd, |c| c.stdout.take()) {
                pump(stdout, &channel);
                worker.reap();
            }
            worker.pause_before_restart(started);
        }
    });
    supervisor
}

fn pump(mut stdout: ChildStdout, channel: &Channel<InvokeResponseBody>) {
    let send = |au: AccessUnit| {
        let mut msg = Vec::with_capacity(au.data.len() + 1);
        msg.push(au.key as u8);
        msg.extend_from_slice(&au.data);
        let _ = channel.send(InvokeResponseBody::Raw(msg));
    };
    let mut splitter = Splitter::default();
    let mut chunk = vec![0u8; 64 * 1024];
    loop {
        if splitter.has_frame() && !readable_within(&stdout, IDLE_FLUSH_MS) {
            splitter.flush(send);
        }
        match stdout.read(&mut chunk) {
            Ok(n) if n > 0 => splitter.push(&chunk[..n], send),
            _ => break,
        }
    }
    splitter.flush(send);
}

fn readable_within(stdout: &ChildStdout, timeout_ms: i32) -> bool {
    let mut fd = libc::pollfd { fd: stdout.as_raw_fd(), events: libc::POLLIN, revents: 0 };
    // SAFETY: `fd` is a valid pollfd for the duration of the call.
    unsafe { libc::poll(&mut fd, 1, timeout_ms) != 0 }
}
