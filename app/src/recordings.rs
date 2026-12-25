//! The recorded answers of the speaking tests: one sound file per answer.

use base64::Engine;
use serde_json::{Map, Value};
use std::fs;
use std::path::{Path, PathBuf};

const FILE_TYPES: [&str; 2] = ["m4a", "webm"];

/// Handles `{action: "save", name: "<test run>/<answer>.m4a", data: <base64>}`. The same name
/// can be saved again, because the screen repeats a run of files when one of them failed.
pub fn handle_recordings(payload: &Map<String, Value>, directory: &Path) -> Result<Option<Value>, String> {
    let text = |field: &str| payload.get(field).and_then(Value::as_str).unwrap_or("");
    if text("action") != "save" {
        return Err(format!("unknown action: {}", text("action")));
    }
    let path = recording_path(directory, text("name")).ok_or("The name of the recording is not valid")?;
    let sound = base64::engine::general_purpose::STANDARD
        .decode(text("data"))
        .map_err(|_| "The recording could not be read")?;
    if sound.is_empty() {
        return Err("The recording is empty".to_string());
    }
    write_whole(&path, &sound).map_err(|e| format!("Could not write the file: {e}"))?;
    Ok(None)
}

/// Only `<folder>/<file>.<known type>` with plain names, so nothing outside of `directory` can
/// be written.
fn recording_path(directory: &Path, name: &str) -> Option<PathBuf> {
    let plain = |part: &str| {
        !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    };
    let (folder, file) = name.split_once('/')?;
    let (stem, file_type) = file.split_once('.')?;
    let valid = plain(folder) && plain(stem) && FILE_TYPES.contains(&file_type);
    valid.then(|| directory.join(folder).join(file))
}

/// Under the final name there is never half a file.
fn write_whole(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    let unfinished = path.with_extension("part");
    fs::write(&unfinished, bytes)?;
    fs::rename(&unfinished, path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;
    use serde_json::json;

    fn save(directory: &Path, name: &str, data: &str) -> Result<Option<Value>, String> {
        let payload = json!({"action": "save", "name": name, "data": data});
        handle_recordings(payload.as_object().unwrap(), directory)
    }

    #[test]
    fn a_recording_is_written_and_can_be_written_again() {
        let dir = TestDir::new();
        save(dir.path(), "s_1/01.m4a", "AAEC").unwrap();
        save(dir.path(), "s_1/01.m4a", "AAECAw==").unwrap();
        assert_eq!(fs::read(dir.path().join("s_1/01.m4a")).unwrap(), [0, 1, 2, 3]);
        assert_eq!(fs::read_dir(dir.path().join("s_1")).unwrap().count(), 1);
    }

    #[test]
    fn names_that_lead_elsewhere_are_refused() {
        let dir = TestDir::new();
        for name in ["../01.m4a", "a/../01.m4a", "/etc/01.m4a", "a/b/01.m4a", "a/01.sh", "a/.m4a", "01.m4a", "a\\b/1.m4a", ""] {
            assert!(save(dir.path(), name, "AAEC").is_err(), "name={name}");
        }
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[test]
    fn empty_and_damaged_recordings_are_refused() {
        let dir = TestDir::new();
        assert!(save(dir.path(), "a/1.m4a", "").is_err());
        assert!(save(dir.path(), "a/1.m4a", "%%%").is_err());
    }
}
