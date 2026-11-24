use serde_json::{Map, Value};
use std::path::Path;
use toefl_core::generate::{generate_problem, GenerateRequest, SkillKind};

/// Generates a new Reading, Writing, or Listening problem using the configured LLM provider
/// (Gemini API or Claude CLI), validates it, saves it under `docs/data/<skill>/`, and rebuilds
/// `index.json`.
pub fn handle_generator(
    payload: &Map<String, Value>,
    root: &Path,
    data_dir: &Path,
) -> Result<Value, String> {
    let action = payload.get("action").and_then(Value::as_str).unwrap_or("");
    if action != "generate" {
        return Err(format!("unknown action: {action}"));
    }

    let skill_raw = payload
        .get("skill")
        .and_then(Value::as_str)
        .ok_or_else(|| "The generation request is missing a skill".to_string())?;
    let skill = SkillKind::parse(skill_raw)
        .ok_or_else(|| format!("unknown skill: {skill_raw}"))?;

    let opt_str = |key: &str| {
        payload
            .get(key)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
    };

    let req = GenerateRequest {
        skill,
        subtype: opt_str("subtype"),
        topic: opt_str("topic"),
        theme: opt_str("theme"),
    };

    generate_problem(root, data_dir, &req)
        .map(Value::Object)
        .map_err(|e| e.user_message())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::path::PathBuf;

    #[test]
    fn rejects_unknown_skill() {
        let payload = json!({"action": "generate", "skill": "speaking"})
            .as_object()
            .unwrap()
            .clone();
        let err = handle_generator(&payload, &PathBuf::from("/tmp"), &PathBuf::from("/tmp"))
            .unwrap_err();
        assert_eq!(err, "unknown skill: speaking");
    }
}
