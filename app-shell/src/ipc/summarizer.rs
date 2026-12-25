use serde_json::{Map, Value};
use std::path::Path;
use toefl_core::jsonlines_log::JsonLinesFile;
use toefl_core::summarize::analyze_reading_summary;

pub fn handle_summarizer(
    payload: &Map<String, Value>,
    root: &Path,
    data_dir: &Path,
    log: &JsonLinesFile,
) -> Result<Option<Value>, String> {
    let action = payload.get("action").and_then(Value::as_str).unwrap_or("");
    match action {
        "loadAll" => {
            let rows = log.load_all();
            Ok(Some(Value::Array(rows.into_iter().map(Value::Object).collect())))
        }
        "saveSummary" => save_row(payload, "summary", log),
        "saveAnalysis" => save_row(payload, "analysis", log),
        "analyze" => {
            let bad_shape = || "The summary analysis request is malformed".to_string();
            let passage_id = payload
                .get("passageId")
                .and_then(Value::as_str)
                .ok_or_else(bad_shape)?;
            let summary_text = payload
                .get("summaryText")
                .and_then(Value::as_str)
                .ok_or_else(bad_shape)?;

            analyze_reading_summary(root, data_dir, passage_id, summary_text)
                .map(|map| Some(Value::Object(map)))
                .map_err(|e| e.user_message())
        }
        other => Err(format!("unknown action: {other}")),
    }
}

fn save_row(
    payload: &Map<String, Value>,
    kind: &str,
    log: &JsonLinesFile,
) -> Result<Option<Value>, String> {
    let mut row = payload
        .get(kind)
        .and_then(Value::as_object)
        .cloned()
        .ok_or_else(|| format!("{kind} is missing"))?;
    row.insert("kind".to_string(), Value::String(kind.to_string()));
    log.append(&row)
        .map_err(|e| format!("Could not write the file: {e}"))?;
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::fs;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_log() -> (JsonLinesFile, PathBuf) {
        let dir = std::env::temp_dir().join(format!("summarizer-test-{}", uuid_like()));
        (JsonLinesFile::new(&dir, "summaries.jsonl"), dir)
    }

    fn uuid_like() -> String {
        use std::sync::atomic::{AtomicU64, Ordering};
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        format!(
            "{}-{:?}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos(),
            COUNTER.fetch_add(1, Ordering::Relaxed)
        )
    }

    #[test]
    fn save_summary_and_analysis_then_load_all() {
        let (log, dir) = temp_log();
        let save_summary = json!({
            "action": "saveSummary",
            "summary": {"summaryId": "s1", "passageId": "passage_001", "text": "Peat stores carbon.", "writtenAt": "2026-11-25T00:00:00Z"}
        })
        .as_object()
        .unwrap()
        .clone();
        assert_eq!(handle_summarizer(&save_summary, &dir, &dir, &log), Ok(None));

        let save_analysis = json!({
            "action": "saveAnalysis",
            "analysis": {"summaryId": "s1", "score": 8, "analyzedAt": "2026-11-25T00:00:05Z"}
        })
        .as_object()
        .unwrap()
        .clone();
        assert_eq!(handle_summarizer(&save_analysis, &dir, &dir, &log), Ok(None));

        let load_all = json!({"action": "loadAll"}).as_object().unwrap().clone();
        let rows = handle_summarizer(&load_all, &dir, &dir, &log)
            .unwrap()
            .unwrap();
        let arr = rows.as_array().unwrap();
        assert_eq!(arr.len(), 2);
        assert_eq!(arr[0]["kind"], "summary");
        assert_eq!(arr[1]["kind"], "analysis");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn analyze_rejects_missing_fields() {
        let (log, dir) = temp_log();
        let payload = json!({"action": "analyze", "passageId": "passage_001"})
            .as_object()
            .unwrap()
            .clone();
        let result = handle_summarizer(&payload, &dir, &dir, &log);
        assert_eq!(
            result,
            Err("The summary analysis request is malformed".to_string())
        );
        let _ = fs::remove_dir_all(&dir);
    }
}
