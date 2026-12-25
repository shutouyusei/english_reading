//! The learner's records: which kinds there are, and the append-only files that hold them.

use serde_json::{Map, Value};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

/// How one kind of learner record is saved: which file it goes to, which action saves it,
/// and which payload field holds the row.
pub struct RecordLog {
    pub file_name: &'static str,
    save_action: &'static str,
    row_field: &'static str,
    /// Adds `"kind": <row_field>` to each row. essays.jsonl and summaries.jsonl need it
    /// because they also hold rows of another kind (grades and analyses).
    tag_kind: bool,
}

pub const READING: RecordLog =
    RecordLog { file_name: "attempts.jsonl", save_action: "saveAttempt", row_field: "attempt", tag_kind: false };
pub const LISTENING: RecordLog =
    RecordLog { file_name: "listening.jsonl", save_action: "saveAttempt", row_field: "attempt", tag_kind: false };
pub const EXAMS: RecordLog =
    RecordLog { file_name: "exams.jsonl", save_action: "saveAttempt", row_field: "attempt", tag_kind: false };
pub const ESSAYS: RecordLog =
    RecordLog { file_name: "essays.jsonl", save_action: "saveEssay", row_field: "essay", tag_kind: true };
pub const SUMMARIES: RecordLog =
    RecordLog { file_name: "summaries.jsonl", save_action: "saveSummary", row_field: "summary", tag_kind: true };

/// Handles `loadAll` and the save action of one record file.
pub fn handle_records(
    payload: &Map<String, Value>,
    spec: &RecordLog,
    log: &JsonLinesFile,
) -> Result<Option<Value>, String> {
    let action = payload.get("action").and_then(Value::as_str).unwrap_or("");
    if action == "loadAll" {
        let rows = log.load_all();
        return Ok(Some(Value::Array(rows.into_iter().map(Value::Object).collect())));
    }
    if action != spec.save_action {
        return Err(format!("unknown action: {action}"));
    }

    let mut row = payload
        .get(spec.row_field)
        .and_then(Value::as_object)
        .cloned()
        .ok_or_else(|| format!("{} is missing", spec.row_field))?;
    if spec.tag_kind {
        row.insert("kind".to_string(), Value::String(spec.row_field.to_string()));
    }
    log.append(&row).map_err(|e| format!("Could not write the file: {e}"))?;
    Ok(None)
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

/// An append-only JSON Lines file. Every kind of record is read and written through this.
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
        let complete = b"{\"passageId\":\"passage_001\"}\n{\"passageId\":\"passage_002\"}\n";
        // Cut off inside the JSON, and inside a 3-byte UTF-8 character.
        for tail in [&b"{\"passageId\":\"passage_003\","[..], &[0xE6, 0x97][..]] {
            let rows = parse_json_lines(&[&complete[..], tail].concat());
            assert_eq!(rows.len(), 2, "tail={tail:?}");
            assert_eq!(rows[0].get("passageId"), Some(&json!("passage_001")));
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

    #[test]
    fn saving_a_text_tags_it_and_keeps_earlier_results() {
        for (spec, result_kind) in [(ESSAYS, "grade"), (SUMMARIES, "analysis")] {
            let dir = TestDir::new();
            let log = JsonLinesFile::new(dir.path(), spec.file_name);
            log.append(json!({"kind": result_kind, "score": 8}).as_object().unwrap()).unwrap();

            let mut save = Map::new();
            save.insert("action".into(), json!(spec.save_action));
            save.insert(spec.row_field.into(), json!({"text": "Peat stores carbon."}));
            assert_eq!(handle_records(&save, &spec, &log), Ok(None));

            let kinds: Vec<_> = log.load_all().iter().map(|row| row["kind"].clone()).collect();
            assert_eq!(kinds, [json!(result_kind), json!(spec.row_field)]);
        }
    }
}
