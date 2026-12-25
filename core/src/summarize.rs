use crate::llm_config::LlmTask;
use crate::llm_runner::{run_prompt_template, LlmRunnerError};
use crate::path_resolver::reading_passage_path;
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::path::Path;
use std::time::Instant;

const SUMMARY_TIMEOUT_SECONDS: u64 = 180;

/// Loads the reading passage JSON and the summary analysis prompt template,
/// then runs the configured LLM provider to analyze the user's summary.
pub fn analyze_reading_summary(
    root: &Path,
    data_dir: &Path,
    passage_id: &str,
    summary_text: &str,
) -> Result<Map<String, Value>, LlmRunnerError> {
    let passage_path = reading_passage_path(root, passage_id).ok_or_else(|| {
        LlmRunnerError::PromptUnavailable(format!("the passage ID \"{passage_id}\" is not valid"))
    })?;
    let passage_failure = || {
        LlmRunnerError::PromptUnavailable(format!(
            "the passage file for \"{passage_id}\" could not be read"
        ))
    };
    let passage_data = std::fs::read(&passage_path).map_err(|_| passage_failure())?;
    let passage: Map<String, Value> = match serde_json::from_slice(&passage_data) {
        Ok(Value::Object(map)) => map,
        _ => return Err(passage_failure()),
    };

    let title = passage
        .get("title")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let body = passage
        .get("body")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();

    let mut values = HashMap::new();
    values.insert("title".to_string(), title);
    values.insert("passage".to_string(), body);
    values.insert("summary".to_string(), summary_text.to_string());

    let started = Instant::now();
    run_prompt_template(
        root,
        data_dir,
        LlmTask::Grade,
        "analyze-reading-summary",
        &values,
        SUMMARY_TIMEOUT_SECONDS,
    )
    .map(|(mut analysis, provider)| {
        analysis.insert(
            "runnerMs".to_string(),
            Value::from(started.elapsed().as_millis() as i64),
        );
        analysis.insert(
            "provider".to_string(),
            Value::from(provider.display_label().to_string()),
        );
        analysis
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_invalid_passage_id() {
        let root = Path::new("/tmp/repo");
        let err = analyze_reading_summary(root, root, "../../etc/passwd", "summary").unwrap_err();
        assert!(matches!(err, LlmRunnerError::PromptUnavailable(_)));
    }
}
