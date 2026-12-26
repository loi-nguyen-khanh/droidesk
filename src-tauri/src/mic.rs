use serde::Serialize;

#[derive(Serialize)]
pub struct MicPermission {
    pub status: &'static str,
    pub granted: bool,
}

/// Reports microphone access, showing the system prompt (and waiting for it) if it was never answered.
#[cfg(target_os = "macos")]
pub fn check() -> MicPermission {
    use objc2::runtime::Bool;
    use objc2_av_foundation::{AVAuthorizationStatus, AVCaptureDevice, AVMediaTypeAudio};

    // SAFETY: AVMediaTypeAudio is a constant exported by AVFoundation, and the calls are thread-safe.
    unsafe {
        let Some(audio) = AVMediaTypeAudio else { return MicPermission { status: "error", granted: false } };
        let status = match AVCaptureDevice::authorizationStatusForMediaType(audio) {
            AVAuthorizationStatus::Authorized => "granted",
            AVAuthorizationStatus::Denied => "denied",
            AVAuthorizationStatus::Restricted => "restricted",
            _ => {
                let (tx, rx) = std::sync::mpsc::channel();
                let handler = block2::RcBlock::new(move |granted: Bool| {
                    let _ = tx.send(granted.as_bool());
                });
                AVCaptureDevice::requestAccessForMediaType_completionHandler(audio, &handler);
                if rx.recv().unwrap_or(false) {
                    "granted"
                } else {
                    "denied"
                }
            }
        };
        MicPermission { status, granted: status == "granted" }
    }
}

#[cfg(not(target_os = "macos"))]
pub fn check() -> MicPermission {
    MicPermission { status: "granted", granted: true }
}
