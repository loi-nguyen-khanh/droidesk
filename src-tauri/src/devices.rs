use crate::process::{adb, adb_path};
use serde::Serialize;
use std::collections::HashMap;
use std::process::Command;
use std::sync::Mutex;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub model: String,
    pub is_wifi: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub screen_width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub screen_height: Option<u32>,
}

#[derive(Serialize)]
pub struct ConnectResult {
    success: bool,
    message: String,
}

/// Screen sizes of connected devices, so the 4s poll costs one adb call, not one per device.
#[derive(Default)]
pub struct Devices(Mutex<HashMap<String, (u32, u32)>>);

impl Devices {
    pub fn list(&self) -> Vec<Device> {
        let Ok(out) = Command::new(adb_path()).args(["devices", "-l"]).output() else { return vec![] };
        let mut devices = parse_devices(&String::from_utf8_lossy(&out.stdout));

        let known = self.0.lock().unwrap().clone();
        let mut sizes = HashMap::new();
        for d in devices.iter_mut().filter(|d| d.kind == "device") {
            let size = known.get(&d.id).copied().or_else(|| {
                let out = adb(&d.id).args(["shell", "wm", "size"]).output().ok()?;
                parse_size(&String::from_utf8_lossy(&out.stdout))
            });
            if let Some((w, h)) = size {
                (d.screen_width, d.screen_height) = (Some(w), Some(h));
                sizes.insert(d.id.clone(), (w, h));
            }
        }
        *self.0.lock().unwrap() = sizes;
        devices
    }
}

pub fn connect_wifi(ip_port: &str) -> ConnectResult {
    match Command::new(adb_path()).args(["connect", ip_port]).output() {
        Ok(out) => {
            let raw = if out.stdout.is_empty() { &out.stderr } else { &out.stdout };
            let message = String::from_utf8_lossy(raw).trim().to_string();
            ConnectResult { success: message.contains("connected to"), message }
        }
        Err(e) => ConnectResult { success: false, message: e.to_string() },
    }
}

fn parse_devices(output: &str) -> Vec<Device> {
    output
        .lines()
        .skip_while(|l| !l.starts_with("List of devices"))
        .skip(1)
        .filter_map(|line| {
            let mut parts = line.split_whitespace();
            let id = parts.next()?.to_string();
            let kind = parts.next()?.to_string();
            let model = parts.find_map(|p| p.strip_prefix("model:")).unwrap_or(&id).to_string();
            Some(Device { is_wifi: id.contains(':'), id, kind, model, screen_width: None, screen_height: None })
        })
        .collect()
}

/// First `<w>x<h>` in e.g. `Physical size: 1024x600`.
fn parse_size(output: &str) -> Option<(u32, u32)> {
    output.split_whitespace().find_map(|word| {
        let (w, h) = word.split_once('x')?;
        Some((w.parse().ok()?, h.parse().ok()?))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_device_list() {
        let out = "* daemon started successfully\nList of devices attached\n\
                   192.168.1.56:5555      device product:rk3368 model:rk3368 device:rk3368\n\
                   ABC123 unauthorized usb:1-1\n\n";
        let d = parse_devices(out);
        assert_eq!(d.len(), 2);
        assert_eq!((d[0].model.as_str(), d[0].is_wifi, d[0].kind.as_str()), ("rk3368", true, "device"));
        assert_eq!((d[1].model.as_str(), d[1].is_wifi, d[1].kind.as_str()), ("ABC123", false, "unauthorized"));
    }

    #[test]
    fn parses_screen_size() {
        assert_eq!(parse_size("Physical size: 1024x600\n"), Some((1024, 600)));
        assert_eq!(parse_size("error: closed"), None);
    }
}
