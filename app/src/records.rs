//! The learner's records: one row for each finished section, in an append-only file.

use serde_json::{Map, Value};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

pub const EXAMS_FILE: &str = "exams.jsonl";

/// Handles `{action: "loadAll"}` and `{action: "saveAttempt", attempt: {...}}`.
pub fn handle_records(payload: &Map<String, Value>, log: &JsonLinesFile) -> Result<Option<Value>, String> {
    match payload.get("action").and_then(Value::as_str).unwrap_or("") {
        "loadAll" => Ok(Some(Value::Array(log.load_all().into_iter().map(Value::Object).collect()))),
        "saveAttempt" => {
            let row = payload.get("attempt").and_then(Value::as_object).ok_or("attempt is missing")?;
            log.append(row).map_err(|e| format!("Could not write the file: {e}"))?;
            Ok(None)
        }
        action => Err(format!("unknown action: {action}")),
    }
}

/// Parses JSON Lines data one line at a time.
/// A broken line is dropped on its own; the other lines are not lost.
fn parse_json_lines(data: &[u8]) -> Vec<Map<String, Value>> {
    data.split(|&b| b == 0x0A)
        .filter_map(|line| match serde_json::from_slice::<Value>(line) {
            Ok(Value::Object(map)) => Some(map),
            _ => None,
        })
        .collect()
}

/// An append-only JSON Lines file.
pub struct JsonLinesFile {
    path: PathBuf,
}

impl JsonLinesFile {
    pub fn new(directory: &Path, filename: &str) -> Self {
        Self {
            path: directory.join(filename),
        }
    }

    /// Returns an empty list when the file does not exist yet. Being unreadable is not
    /// an error in itself.
    pub fn load_all(&self) -> Vec<Map<String, Value>> {
        match fs::read(&self.path) {
            Ok(data) => parse_json_lines(&data),
            Err(_) => Vec::new(),
        }
    }

    /// Only adds one line at the end. Existing lines are never read or rewritten.
    pub fn append(&self, row: &Map<String, Value>) -> io::Result<()> {
        use std::io::Write;

        let mut line = serde_json::to_vec(row)?;
        line.push(0x0A);

        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent)?;
        }

        let mut file = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.path)?;
        file.write_all(&line)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;
    use serde_json::json;

    #[test]
    fn a_write_cut_off_midway_loses_only_that_line() {
        let complete = b"{\"examId\":\"reading_001\"}\n{\"examId\":\"reading_002\"}\n";
        // Cut off inside the JSON, and inside a 3-byte UTF-8 character.
        for tail in [&b"{\"examId\":\"reading_003\","[..], &[0xE6, 0x97][..]] {
            let rows = parse_json_lines(&[&complete[..], tail].concat());
            assert_eq!(rows.len(), 2, "tail={tail:?}");
            assert_eq!(rows[0].get("examId"), Some(&json!("reading_001")));
        }
    }

    fn row(pairs: &[(&str, Value)]) -> Map<String, Value> {
        pairs.iter().map(|(k, v)| (k.to_string(), v.clone())).collect()
    }

    #[test]
    fn file_roundtrip() {
        let temp_dir = TestDir::new();
        // The first append also creates a missing directory.
        let directory = temp_dir.path().join("not-created-yet");

        let log = JsonLinesFile::new(&directory, "rows.jsonl");

        assert!(log.load_all().is_empty());

        log.append(&row(&[("id", json!("a")), ("score", json!(1))])).unwrap();
        let after_first = log.load_all();
        assert_eq!(after_first.len(), 1);
        assert_eq!(after_first[0].get("id"), Some(&json!("a")));

        // The point: adding a second line keeps the first (append, not overwrite).
        log.append(&row(&[("id", json!("b")), ("score", json!(2))])).unwrap();
        log.append(&row(&[("id", json!("c")), ("score", json!(3))])).unwrap();
        let after_third = log.load_all();
        let ids: Vec<_> = after_third.iter().map(|r| r.get("id").unwrap().clone()).collect();
        assert_eq!(ids, vec![json!("a"), json!("b"), json!("c")]);

        // Each line ends with a newline. Without it the next read would see one merged line.
        let raw = fs::read_to_string(directory.join("rows.jsonl")).unwrap();
        assert!(raw.ends_with('\n'));
        assert_eq!(raw.split('\n').filter(|l| !l.is_empty()).count(), 3);
    }
}
