//! Live logcat with three consumers: the UI, "log to file" and the active recording.
//! File consumers are written as lines arrive, so memory use does not grow with session length.

use crate::process::{adb, file_timestamp, Supervisor};
use chrono::{Datelike, Local, NaiveDateTime, TimeZone};
use flate2::{write::GzEncoder, Compression};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::VecDeque;
use std::fs::File;
use std::io::{self, BufRead, BufReader, BufWriter, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::ipc::Channel;

/// The UI shows at most this many lines, so older unsent ones are dropped.
const UI_LINES: usize = 500;
const UI_INTERVAL: Duration = Duration::from_millis(250);

#[derive(Clone, Copy, Default, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum LogFormat {
    #[default]
    Text,
    Json,
}

/// Writes lines either verbatim or as an Android Studio `.logcat` JSON document.
pub struct LogWriter<W: Write> {
    out: W,
    format: LogFormat,
    pub lines: usize,
}

impl<W: Write> LogWriter<W> {
    pub fn new(mut out: W, format: LogFormat) -> io::Result<Self> {
        if format == LogFormat::Json {
            let head = serde_json::to_string_pretty(&metadata())?;
            write!(out, "{{\n  \"metadata\": {},\n  \"logcatMessages\": [", head.replace('\n', "\n  "))?;
        }
        Ok(Self { out, format, lines: 0 })
    }

    pub fn line(&mut self, line: &str) -> io::Result<()> {
        match self.format {
            LogFormat::Text if self.lines == 0 => self.out.write_all(line.as_bytes())?,
            LogFormat::Text => write!(self.out, "\n{line}")?,
            LogFormat::Json => {
                let message = serde_json::to_string_pretty(&parse_line(line))?.replace('\n', "\n    ");
                write!(self.out, "{}\n    {message}", if self.lines == 0 { "" } else { "," })?;
            }
        }
        self.lines += 1;
        Ok(())
    }

    pub fn finish(mut self) -> io::Result<W> {
        if self.format == LogFormat::Json {
            self.out.write_all(if self.lines == 0 { b"]\n}" } else { b"\n  ]\n}" })?;
        }
        self.out.flush()?;
        Ok(self.out)
    }
}

pub type RecordingLog = LogWriter<GzEncoder<BufWriter<File>>>;

pub fn recording_log(path: &Path, format: LogFormat) -> io::Result<RecordingLog> {
    LogWriter::new(GzEncoder::new(BufWriter::new(File::create(path)?), Compression::default()), format)
}

#[derive(Default)]
struct Sinks {
    ui: VecDeque<String>,
    file: Option<(PathBuf, LogWriter<BufWriter<File>>)>,
    recording: Option<RecordingLog>,
}

#[derive(Default, Clone)]
pub struct Logcat(Arc<Mutex<Sinks>>);

impl Logcat {
    pub fn start(&self, device_id: String, channel: Channel<Vec<String>>) -> Arc<Supervisor> {
        let supervisor = Arc::new(Supervisor::default());
        self.0.lock().unwrap().ui.clear();

        let (reader, sinks) = (supervisor.clone(), self.0.clone());
        std::thread::spawn(move || {
            let _ = adb(&device_id).args(["logcat", "-c"]).stdin(Stdio::null()).output();
            let mut cmd = adb(&device_id);
            cmd.args(["logcat", "-v", "threadtime"]);
            cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
            let Some(Some(stdout)) = reader.spawn(&mut cmd, |c| c.stdout.take()) else { return };

            let mut input = BufReader::with_capacity(64 * 1024, stdout);
            let mut raw = Vec::new();
            while matches!(input.read_until(b'\n', &mut raw), Ok(n) if n > 0) {
                if raw.last() == Some(&b'\n') {
                    raw.pop();
                }
                let line = String::from_utf8_lossy(&raw).into_owned();
                raw.clear();
                if reader.is_stopped() {
                    break;
                }
                sinks.lock().unwrap().add(line);
            }
            reader.reap();
        });

        let (ticker, sinks) = (supervisor.clone(), self.0.clone());
        std::thread::spawn(move || loop {
            std::thread::sleep(UI_INTERVAL);
            if ticker.is_stopped() {
                break;
            }
            let batch: Vec<String> = {
                let mut sinks = sinks.lock().unwrap();
                if let Some((_, file)) = &mut sinks.file {
                    let _ = file.out.flush();
                }
                sinks.ui.drain(..).collect()
            };
            if !batch.is_empty() && channel.send(batch).is_err() {
                break;
            }
        });
        supervisor
    }

    pub fn start_file(&self, dir: &Path, format: LogFormat) -> io::Result<PathBuf> {
        let path = dir.join(format!("logcat_{}.logcat", file_timestamp()));
        let writer = LogWriter::new(BufWriter::new(File::create(&path)?), format)?;
        let _ = self.stop_file();
        self.0.lock().unwrap().file = Some((path.clone(), writer));
        Ok(path)
    }

    pub fn stop_file(&self) -> Option<PathBuf> {
        let (path, writer) = self.0.lock().unwrap().file.take()?;
        if let Err(e) = writer.finish() {
            eprintln!("failed to finish {}: {e}", path.display());
        }
        Some(path)
    }

    pub fn set_recording(&self, log: Option<RecordingLog>) -> Option<RecordingLog> {
        std::mem::replace(&mut self.0.lock().unwrap().recording, log)
    }
}

impl Sinks {
    fn add(&mut self, line: String) {
        if let Some((_, file)) = &mut self.file {
            if let Err(e) = file.line(&line) {
                eprintln!("log to file: {e}");
            }
        }
        if let Some(recording) = &mut self.recording {
            if let Err(e) = recording.line(&line) {
                eprintln!("recording log: {e}");
            }
        }
        if self.ui.len() == UI_LINES {
            self.ui.pop_front();
        }
        self.ui.push_back(line);
    }
}

pub fn export(dir: &Path, lines: &[String], format: LogFormat) -> io::Result<PathBuf> {
    let path = dir.join(format!("logcat_{}.logcat", file_timestamp()));
    let mut writer = LogWriter::new(BufWriter::new(File::create(&path)?), format)?;
    for line in lines {
        writer.line(line)?;
    }
    writer.finish()?;
    Ok(path)
}

fn metadata() -> serde_json::Value {
    json!({
        "device": {
            "deviceId": "192.168.1.56:5555",
            "name": "rockchip rk3368",
            "serialNumber": "192.168.1.56:5555",
            "isOnline": true,
            "release": "8.1",
            "apiLevel": { "majorVersion": 27, "minorVersion": 0 },
            "featureLevel": 27,
            "model": "rk3368",
            "type": "HANDHELD",
            "isEmulator": false
        },
        "filter": "",
        "projectApplicationIds": []
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Message<'a> {
    header: Header<'a>,
    message: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Header<'a> {
    log_level: &'static str,
    pid: u64,
    tid: u64,
    application_id: &'a str,
    process_name: &'a str,
    tag: &'a str,
    timestamp: Timestamp,
}

#[derive(Serialize)]
struct Timestamp {
    seconds: i64,
    nanos: i64,
}

fn parse_line(line: &str) -> Message<'_> {
    let line = line.trim();
    let (level, pid, tid, tag, millis, message) =
        parse_threadtime(line).unwrap_or_else(|| ("INFO", 0, 0, "System", chrono::Utc::now().timestamp_millis(), line));
    Message {
        header: Header {
            log_level: level,
            pid,
            tid,
            application_id: tag,
            process_name: tag,
            tag,
            timestamp: Timestamp { seconds: millis.div_euclid(1000), nanos: millis.rem_euclid(1000) * 1_000_000 },
        },
        message,
    }
}

/// `MM-DD HH:MM:SS.mmm PID TID LEVEL TAG: MESSAGE`
fn parse_threadtime(line: &str) -> Option<(&'static str, u64, u64, &str, i64, &str)> {
    let (date, rest) = word(line)?;
    let (time, rest) = word(rest)?;
    let (pid, rest) = word(rest)?;
    let (tid, rest) = word(rest)?;
    let (level, rest) = word(rest)?;
    let level = match level {
        "V" => "VERBOSE",
        "D" => "DEBUG",
        "I" => "INFO",
        "W" => "WARN",
        "E" => "ERROR",
        "F" => "FATAL",
        _ => return None,
    };
    let (tag, message) = rest.split_once(':')?;
    let year = Local::now().year();
    let time = NaiveDateTime::parse_from_str(&format!("{year}-{date} {time}"), "%Y-%m-%d %H:%M:%S%.3f").ok()?;
    let millis = Local.from_local_datetime(&time).earliest()?.timestamp_millis();
    Some((level, pid.parse().ok()?, tid.parse().ok()?, tag.trim(), millis, message.trim_start()))
}

fn word(s: &str) -> Option<(&str, &str)> {
    s.trim_start().split_once(char::is_whitespace)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn parses_threadtime() {
        let m = parse_line("08-06 17:50:00.123  1569  5691 W Render Thread : a: b");
        assert_eq!((m.header.log_level, m.header.pid, m.header.tid), ("WARN", 1569, 5691));
        assert_eq!((m.header.tag, m.message), ("Render Thread", "a: b"));
        assert_eq!(m.header.timestamp.nanos, 123_000_000);
    }

    #[test]
    fn other_lines_are_kept_whole() {
        let m = parse_line("--------- beginning of main");
        assert_eq!((m.header.tag, m.message), ("System", "--------- beginning of main"));
    }

    #[test]
    fn json_document_is_valid_with_and_without_lines() {
        for n in [0, 1, 3] {
            let mut w = LogWriter::new(Vec::new(), LogFormat::Json).unwrap();
            for _ in 0..n {
                w.line("08-06 17:50:00.123 1 2 I T: \"quoted\"\tx").unwrap();
            }
            let doc: serde_json::Value = serde_json::from_slice(&w.finish().unwrap()).unwrap();
            assert_eq!(doc["logcatMessages"].as_array().unwrap().len(), n);
            assert_eq!(doc["metadata"]["device"]["featureLevel"], 27);
        }
    }

    #[test]
    fn recording_log_round_trips_through_gzip() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("l.gz");
        let mut w = recording_log(&path, LogFormat::Text).unwrap();
        w.line("one").unwrap();
        w.line("two").unwrap();
        w.finish().unwrap().finish().unwrap().flush().unwrap();
        let mut s = String::new();
        flate2::read::GzDecoder::new(File::open(path).unwrap()).read_to_string(&mut s).unwrap();
        assert_eq!(s, "one\ntwo");
    }

    #[test]
    fn ui_backlog_is_bounded() {
        let mut s = Sinks::default();
        for i in 0..UI_LINES + 10 {
            s.add(i.to_string());
        }
        assert_eq!((s.ui.len(), s.ui[0].as_str()), (UI_LINES, "10"));
    }
}
