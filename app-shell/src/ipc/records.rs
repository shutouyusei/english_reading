use serde_json::{Map, Value};
use toefl_core::jsonlines_log::JsonLinesFile;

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

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::fs;
    use std::path::PathBuf;

    fn temp_log(spec: &RecordLog) -> (JsonLinesFile, PathBuf) {
        let dir = std::env::temp_dir().join(format!("records-test-{}", crate::ipc::tests::uuid_like()));
        (JsonLinesFile::new(&dir, spec.file_name), dir)
    }

    fn object(value: Value) -> Map<String, Value> {
        value.as_object().unwrap().clone()
    }

    #[test]
    fn save_attempt_then_load_all_returns_it() {
        let (log, dir) = temp_log(&READING);
        let save = object(json!({
            "action": "saveAttempt",
            "attempt": {"passageId": "p1", "finishedAt": "2026-09-03T00:00:00Z"}
        }));
        assert_eq!(handle_records(&save, &READING, &log), Ok(None));

        let loaded = handle_records(&object(json!({"action": "loadAll"})), &READING, &log).unwrap().unwrap();
        assert_eq!(loaded.as_array().unwrap().len(), 1);
        assert_eq!(loaded[0]["passageId"], "p1");
        assert!(loaded[0].get("kind").is_none());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn save_essay_tags_row_with_kind_essay() {
        let (log, dir) = temp_log(&ESSAYS);
        let save = object(json!({
            "action": "saveEssay",
            "essay": {"essayId": "e1", "promptId": "p1", "writtenAt": "2026-09-03T00:00:00Z"}
        }));
        assert_eq!(handle_records(&save, &ESSAYS, &log), Ok(None));

        let rows = log.load_all();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].get("kind").unwrap(), "essay");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn save_summary_keeps_earlier_analysis_rows() {
        let (log, dir) = temp_log(&SUMMARIES);
        log.append(&object(json!({"kind": "analysis", "summaryId": "s0", "score": 8}))).unwrap();
        let save = object(json!({
            "action": "saveSummary",
            "summary": {"summaryId": "s1", "passageId": "passage_001", "text": "Peat stores carbon."}
        }));
        assert_eq!(handle_records(&save, &SUMMARIES, &log), Ok(None));

        let loaded = handle_records(&object(json!({"action": "loadAll"})), &SUMMARIES, &log).unwrap().unwrap();
        assert_eq!(loaded[0]["kind"], "analysis");
        assert_eq!(loaded[1]["kind"], "summary");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_save_action_of_another_record_kind_is_rejected() {
        let (log, dir) = temp_log(&READING);
        let save = object(json!({"action": "saveEssay", "essay": {"essayId": "e1"}}));
        assert_eq!(handle_records(&save, &READING, &log), Err("unknown action: saveEssay".to_string()));
        assert!(log.load_all().is_empty());
        let _ = fs::remove_dir_all(&dir);
    }
}
