//! Touch, key and text input through one persistent `adb shell`.
//!
//! Touches go through `sendevent` because `input tap` starts a Java VM on every
//! call (~2.7s on the target rk3368 hardware, against ~0.1s here).

use crate::process::adb;
use std::fmt::Write as _;
use std::io::Write;
use std::process::{Child, Stdio};
use std::sync::mpsc::{channel, Sender};

const INPUT_DEV: &str = "/dev/input/event0";

/// Commands are queued to a single thread, which keeps them ordered and keeps the UI unblocked.
pub struct Input(Sender<(String, String)>);

impl Input {
    pub fn new() -> Self {
        let (tx, rx) = channel::<(String, String)>();
        std::thread::spawn(move || {
            let mut shell: Option<(String, Child)> = None;
            for (device, cmd) in rx {
                // A shell that died (device unplugged) is replaced and the command retried once.
                for _ in 0..2 {
                    let alive = shell.as_mut().is_some_and(|(d, c)| *d == device && matches!(c.try_wait(), Ok(None)));
                    if !alive {
                        close(&mut shell);
                        shell = adb(&device)
                            .arg("shell")
                            .stdin(Stdio::piped())
                            .stdout(Stdio::null())
                            .stderr(Stdio::null())
                            .spawn()
                            .ok()
                            .map(|c| (device.clone(), c));
                    }
                    let Some(stdin) = shell.as_mut().and_then(|(_, c)| c.stdin.as_mut()) else { break };
                    if writeln!(stdin, "{cmd}").is_ok() {
                        break;
                    }
                    close(&mut shell);
                }
            }
            close(&mut shell);
        });
        Self(tx)
    }

    pub fn send(&self, device_id: String, cmd: String) {
        let _ = self.0.send((device_id, cmd));
    }
}

fn close(shell: &mut Option<(String, Child)>) {
    if let Some((_, mut child)) = shell.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// Linux multi-touch protocol B events: (type, code, value).
fn sendevents(events: &[(u8, u8, i64)]) -> String {
    let mut out = String::with_capacity(events.len() * 44);
    for (i, (kind, code, value)) in events.iter().enumerate() {
        let sep = if i == 0 { "" } else { " && " };
        let _ = write!(out, "{sep}sendevent {INPUT_DEV} {kind} {code} {value}");
    }
    out
}

const SYN: (u8, u8, i64) = (0, 0, 0);
const TRACKING_ID: u8 = 57;
const POSITION_X: u8 = 53;
const POSITION_Y: u8 = 54;
const TOUCH_MAJOR: u8 = 48;
const RELEASED: i64 = 4294967295; // -1 as u32

fn finger_down(x: f64, y: f64) -> [(u8, u8, i64); 5] {
    [
        (3, TRACKING_ID, 0),
        (3, POSITION_X, x.round() as i64),
        (3, POSITION_Y, y.round() as i64),
        (3, TOUCH_MAJOR, 1),
        SYN,
    ]
}

pub fn tap(x: f64, y: f64) -> String {
    let mut ev = finger_down(x, y).to_vec();
    ev.extend([(3, TRACKING_ID, RELEASED), SYN]);
    sendevents(&ev)
}

pub fn swipe(x1: f64, y1: f64, x2: f64, y2: f64, duration_ms: f64) -> String {
    let steps = ((duration_ms / 16.0).round() as usize).max(5);
    let mut ev = finger_down(x1, y1).to_vec();
    for i in 1..=steps {
        let t = i as f64 / steps as f64;
        ev.push((3, POSITION_X, (x1 + (x2 - x1) * t).round() as i64));
        ev.push((3, POSITION_Y, (y1 + (y2 - y1) * t).round() as i64));
        ev.push(SYN);
    }
    ev.extend([(3, TRACKING_ID, RELEASED), SYN]);
    sendevents(&ev)
}

pub fn key(keycode: &str) -> String {
    format!("input keyevent {keycode}")
}

/// `input text` reads `%s` as a space. Single quotes stop the device shell expanding `$`, `` ` `` etc.
pub fn text(text: &str) -> String {
    let spaced: String = text.chars().map(|c| if c.is_whitespace() { "%s".into() } else { c.to_string() }).collect();
    format!("input text '{}'", spaced.replace('\'', r"'\''"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tap_sequence() {
        let d = "sendevent /dev/input/event0";
        assert_eq!(
            tap(10.4, 20.6),
            format!("{d} 3 57 0 && {d} 3 53 10 && {d} 3 54 21 && {d} 3 48 1 && {d} 0 0 0 && {d} 3 57 4294967295 && {d} 0 0 0")
        );
    }

    #[test]
    fn swipe_interpolates_to_the_end_point() {
        let s = swipe(0.0, 0.0, 100.0, 50.0, 160.0);
        assert_eq!(s.matches("sendevent").count(), 5 + 10 * 3 + 2);
        assert!(s.contains("3 53 100 && sendevent /dev/input/event0 3 54 50"));
        assert_eq!(swipe(0.0, 0.0, 9.0, 9.0, 0.0).matches("sendevent").count(), 5 + 5 * 3 + 2);
    }

    #[test]
    fn text_is_quoted_for_the_shell() {
        assert_eq!(text("a b"), "input text 'a%sb'");
        assert_eq!(text("it's $HOME\"\n"), r#"input text 'it'\''s%s$HOME"%s'"#);
    }
}
