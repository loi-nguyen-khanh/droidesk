//! Vysor-compatible button and key configuration.

use crate::process::home;
use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::path::PathBuf;

#[derive(Serialize, Default, Debug)]
pub struct ConfigResult {
    success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    config: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

impl ConfigResult {
    fn ok(config: Value) -> Self {
        Self { success: true, config: Some(config), error: None }
    }
    pub fn err(error: impl Into<String>) -> Self {
        Self { error: Some(error.into()), ..Self::default() }
    }
}

/// Same location the Electron version used, so existing configurations carry over.
fn path() -> PathBuf {
    home().join("Library/Application Support/droid-desk/vysor_custom_config.json")
}

pub fn load() -> ConfigResult {
    match fs::read_to_string(path()) {
        Ok(text) => serde_json::from_str(&text).map_or_else(|e| ConfigResult::err(e.to_string()), ConfigResult::ok),
        Err(_) => ConfigResult::default(),
    }
}

pub fn save(text: &str) -> ConfigResult {
    let config: Value = match serde_json::from_str(text) {
        Ok(config) => config,
        Err(e) => return ConfigResult::err(format!("Invalid JSON format: {e}")),
    };
    let path = path();
    let written = fs::create_dir_all(path.parent().expect("path has a parent"))
        .and_then(|_| fs::write(&path, serde_json::to_string_pretty(&config)?));
    match written {
        Ok(()) => ConfigResult::ok(config),
        Err(e) => ConfigResult::err(format!("Cannot save config: {e}")),
    }
}

pub fn clear() {
    let _ = fs::remove_file(path());
}
