use serde_json::{json, Map, Value};
use std::path::Path;
use toefl_core::advise::{advisor_provider, study_advice};
use toefl_core::jsonlines_log::JsonLinesFile;

/// Study advice from the configured LLM provider. Each answer is appended to advice.jsonl
/// together with the statistics it was based on and the provider label, so the dashboard
/// can show the latest one without asking again.
pub fn handle_advisor(
    payload: &Map<String, Value>,
    root: &Path,
    data_dir: &Path,
    log: &JsonLinesFile,
) -> Result<Value, String> {
    let action = payload.get("action").and_then(Value::as_str).unwrap_or("");
    match action {
        "info" => advisor_provider(data_dir)
            .map(|cfg| cfg.to_info_json())
            .map_err(|e| e.user_message()),
        "latest" => Ok(log.load_all().pop().map(Value::Object).unwrap_or(Value::Null)),
        "advise" => {
            let bad_shape = || "The advice request is malformed".to_string();
            let stats = payload.get("stats").and_then(Value::as_object).ok_or_else(bad_shape)?;
            let created_at = payload.get("createdAt").and_then(Value::as_str).ok_or_else(bad_shape)?;

            let (advice, provider) =
                study_advice(root, data_dir, stats).map_err(|e| e.user_message())?;
            let row = json!({
                "createdAt": created_at,
                "provider": provider.display_label(),
                "stats": stats,
                "advice": advice,
            });
            let Value::Object(row) = row else { unreachable!("json! built an object") };
            log.append(&row).map_err(|e| format!("Could not write the file: {e}"))?;
            Ok(Value::Object(row))
        }
        other => Err(format!("unknown action: {other}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_log() -> (JsonLinesFile, PathBuf) {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("advisor-test-{}-{nanos}", std::process::id()));
        (JsonLinesFile::new(&dir, "advice.jsonl"), dir)
    }

    fn payload(value: Value) -> Map<String, Value> {
        value.as_object().unwrap().clone()
    }

    #[test]
    fn advise_without_stats_is_rejected_before_provider_is_started() {
        let (log, dir) = temp_log();
        let request = payload(json!({"action": "advise", "createdAt": "2026-11-20T00:00:00Z"}));
        let result = handle_advisor(&request, &PathBuf::from("/tmp"), &dir, &log);
        assert_eq!(result, Err("The advice request is malformed".to_string()));
    }

    #[test]
    fn info_reports_configured_provider_from_data_dir() {
        let (log, dir) = temp_log();
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("llm.json"),
            r#"{"active":"g","providers":{"g":{"type":"gemini_api","label":"Gemini","model":"gemini-2.5-flash"}}}"#,
        )
        .unwrap();
        let request = payload(json!({"action": "info"}));
        let info = handle_advisor(&request, &PathBuf::from("/tmp"), &dir, &log).unwrap();
        assert_eq!(info.get("provider"), Some(&json!("Gemini")));
        assert_eq!(info.get("providerType"), Some(&json!("gemini_api")));
        assert_eq!(info.get("model"), Some(&json!("gemini-2.5-flash")));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
