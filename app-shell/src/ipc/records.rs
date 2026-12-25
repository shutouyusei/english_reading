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

    #[test]
    fn saving_a_text_tags_it_and_keeps_earlier_results() {
        for (spec, result_kind) in [(ESSAYS, "grade"), (SUMMARIES, "analysis")] {
            let dir = std::env::temp_dir().join(format!("records-test-{}", crate::ipc::tests::uuid_like()));
            let log = JsonLinesFile::new(&dir, spec.file_name);
            log.append(json!({"kind": result_kind, "score": 8}).as_object().unwrap()).unwrap();

            let mut save = Map::new();
            save.insert("action".into(), json!(spec.save_action));
            save.insert(spec.row_field.into(), json!({"text": "Peat stores carbon."}));
            assert_eq!(handle_records(&save, &spec, &log), Ok(None));

            let kinds: Vec<_> = log.load_all().iter().map(|row| row["kind"].clone()).collect();
            assert_eq!(kinds, [json!(result_kind), json!(spec.row_field)]);
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}
