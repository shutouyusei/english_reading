use crate::claude_runner::{is_executable_file, render_template, split_prompt_file};
use crate::llm_config::{resolve_provider_config, LlmTask, ProviderConfig};
use crate::llm_runner::{resolve_binary, run_llm_with_env, LlmRunnerError};
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

const GENERATE_TIMEOUT_SECONDS: u64 = 240;
const MAX_READING_VOCAB_WORDS: usize = 20;
const TOPICS: [&str; 5] = ["Science", "Society", "History", "Arts", "Environment"];
const WRITING_TYPES: [&str; 2] = ["email", "discussion"];
const LISTENING_TYPES: [&str; 2] = ["lecture", "conversation"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SkillKind {
    Reading,
    Writing,
    Listening,
}

impl SkillKind {
    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "reading" => Some(SkillKind::Reading),
            "writing" => Some(SkillKind::Writing),
            "listening" => Some(SkillKind::Listening),
            _ => None,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            SkillKind::Reading => "reading",
            SkillKind::Writing => "writing",
            SkillKind::Listening => "listening",
        }
    }

    fn file_prefix(&self) -> &'static str {
        match self {
            SkillKind::Reading => "passage",
            SkillKind::Writing => "writing",
            SkillKind::Listening => "listening",
        }
    }

    fn index_list_key(&self) -> &'static str {
        match self {
            SkillKind::Reading => "passages",
            SkillKind::Writing => "prompts",
            SkillKind::Listening => "items",
        }
    }

    fn validator_script(&self) -> &'static str {
        match self {
            SkillKind::Reading => "scripts/validate_passage.py",
            SkillKind::Writing => "scripts/validate_writing.py",
            SkillKind::Listening => "scripts/validate_listening.py",
        }
    }
}

#[derive(Debug, Clone)]
pub struct GenerateRequest {
    pub skill: SkillKind,
    pub subtype: Option<String>,
    pub topic: Option<String>,
    pub theme: Option<String>,
}

/// Counts words matching Python's `WORD_RE = r"[A-Za-z]+(?:['-][A-Za-z]+)*"`.
pub fn count_words_ascii(text: &str) -> usize {
    let bytes = text.as_bytes();
    let mut i = 0;
    let mut count = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_alphabetic() {
            count += 1;
            i += 1;
            while i < bytes.len() {
                if bytes[i].is_ascii_alphabetic() {
                    i += 1;
                } else if (bytes[i] == b'\'' || bytes[i] == b'-')
                    && i + 1 < bytes.len()
                    && bytes[i + 1].is_ascii_alphabetic()
                {
                    i += 2;
                } else {
                    break;
                }
            }
        } else {
            i += 1;
        }
    }
    count
}

/// Formats the current UTC date as `YYYY-MM-DD` without external date crates.
pub fn today_iso_date() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    format_unix_days_iso((secs / 86_400) as i64)
}

fn format_unix_days_iso(days_since_epoch: i64) -> String {
    // Howard Hinnant's civil-from-days algorithm.
    let z = days_since_epoch + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    format!("{year:04}-{m:02}-{d:02}")
}

/// Scans `dir` for `<prefix>_NNN.json` files and returns `<prefix>_<max+1:03>`.
pub fn next_sequential_id(dir: &Path, prefix: &str) -> String {
    let mut max_num: u32 = 0;
    if let Ok(entries) = std::fs::read_dir(dir) {
        let full_prefix = format!("{prefix}_");
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(name_str) = name.to_str() else { continue };
            let Some(rest) = name_str
                .strip_prefix(&full_prefix)
                .and_then(|s| s.strip_suffix(".json"))
            else {
                continue;
            };
            if let Ok(num) = rest.parse::<u32>() {
                if num > max_num {
                    max_num = num;
                }
            }
        }
    }
    format!("{prefix}_{:03}", max_num + 1)
}

/// Picks the candidate with the lowest occurrence count in `counts` (preserving candidate order on ties).
pub fn choose_least_used(counts: &HashMap<String, usize>, candidates: &[&str]) -> String {
    candidates
        .iter()
        .min_by_key(|&&cand| counts.get(cand).copied().unwrap_or(0))
        .copied()
        .unwrap_or(candidates[0])
        .to_string()
}

fn read_index_rows(root: &Path, skill: SkillKind) -> Vec<Map<String, Value>> {
    let index_path = root.join(format!("docs/data/{}/index.json", skill.as_str()));
    let Ok(text) = std::fs::read_to_string(&index_path) else {
        return Vec::new();
    };
    let Ok(Value::Object(obj)) = serde_json::from_str::<Value>(&text) else {
        return Vec::new();
    };
    obj.get(skill.index_list_key())
        .and_then(Value::as_array)
        .map(|arr| arr.iter().filter_map(Value::as_object).cloned().collect())
        .unwrap_or_default()
}

fn default_python_candidates() -> Vec<String> {
    vec![
        "/opt/homebrew/bin/python3".to_string(),
        "/usr/local/bin/python3".to_string(),
        "/usr/bin/python3".to_string(),
    ]
}

fn resolve_python(env: &HashMap<String, String>) -> Result<String, LlmRunnerError> {
    resolve_binary(
        None,
        "TOEFL_PYTHON_BIN",
        "python3",
        env,
        is_executable_file,
        &default_python_candidates(),
    )
    .ok_or_else(|| LlmRunnerError::BinaryNotFound {
        provider: "python3".to_string(),
        hint: "Install Python 3 or set TOEFL_PYTHON_BIN to its full path.".to_string(),
    })
}

fn run_python_script(
    python: &str,
    root: &Path,
    script_rel: &str,
    args: &[&str],
) -> Result<(bool, String, String), LlmRunnerError> {
    let script_path = root.join(script_rel);
    let output = Command::new(python)
        .arg(&script_path)
        .args(args)
        .current_dir(root)
        .stdin(Stdio::null())
        .output()
        .map_err(|e| LlmRunnerError::LaunchFailed {
            provider: script_rel.to_string(),
            detail: e.to_string(),
        })?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
    Ok((output.status.success(), stdout, stderr))
}

struct TempDirGuard(PathBuf);
impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn make_temp_dir(prefix: &str) -> Result<TempDirGuard, LlmRunnerError> {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!(
        "toefl-gen-{prefix}-{}-{nanos}-{}",
        std::process::id(),
        COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::create_dir_all(&dir).map_err(|e| LlmRunnerError::LaunchFailed {
        provider: "generator".to_string(),
        detail: format!("could not create temporary directory: {e}"),
    })?;
    Ok(TempDirGuard(dir))
}

fn load_prompt_template(
    root: &Path,
    template_name: &str,
    values: &HashMap<String, String>,
) -> Result<(String, String), LlmRunnerError> {
    let failure = || {
        LlmRunnerError::PromptUnavailable(format!(
            "the prompt template app/prompts/{template_name}.md could not be read"
        ))
    };
    let path = root.join(format!("app/prompts/{template_name}.md"));
    let text = std::fs::read_to_string(&path).map_err(|_| failure())?;
    let (system, user_template) = split_prompt_file(&text).ok_or_else(failure)?;
    Ok((system, render_template(&user_template, values)))
}

fn normalize_item(
    skill: SkillKind,
    item: &mut Map<String, Value>,
    id: &str,
    added: &str,
    topic: Option<&str>,
    subtype: Option<&str>,
) {
    item.insert("id".to_string(), Value::String(id.to_string()));
    item.insert("added".to_string(), Value::String(added.to_string()));

    match skill {
        SkillKind::Reading => {
            if let Some(t) = topic {
                item.insert("topic".to_string(), Value::String(t.to_string()));
            }
            if let Some(body) = item.get("body").and_then(Value::as_str) {
                let words = count_words_ascii(body);
                item.insert("word_count".to_string(), Value::from(words as i64));
            }
            if !item.get("vocab").map(Value::is_object).unwrap_or(false) {
                item.insert("vocab".to_string(), Value::Object(Map::new()));
            }
        }
        SkillKind::Writing => {
            if let Some(st) = subtype {
                item.insert("type".to_string(), Value::String(st.to_string()));
                let mins = if st == "discussion" { 10 } else { 7 };
                item.insert("target_minutes".to_string(), Value::from(mins));
                if st == "email" {
                    item.insert("discussion".to_string(), Value::Null);
                } else if st == "discussion" {
                    item.insert("situation".to_string(), Value::Null);
                    item.insert("recipient".to_string(), Value::Null);
                    item.insert("must_include".to_string(), Value::Null);
                }
            }
        }
        SkillKind::Listening => {
            if let Some(st) = subtype {
                item.insert("type".to_string(), Value::String(st.to_string()));
            }
            if let Some(t) = topic {
                item.insert("topic".to_string(), Value::String(t.to_string()));
            }
            if let Some(script) = item.get("script").and_then(Value::as_array) {
                let joined = script
                    .iter()
                    .filter_map(|line| line.as_object()?.get("text")?.as_str())
                    .collect::<Vec<_>>()
                    .join(" ");
                let words = count_words_ascii(&joined);
                item.insert("word_count".to_string(), Value::from(words as i64));
            }
        }
    }
}

/// Keeps only well-formed reading vocab entries whose `context_sentence` actually contains the word.
fn sanitize_reading_vocab(raw_vocab: Map<String, Value>) -> Map<String, Value> {
    let required = [
        "etymology",
        "definition",
        "usage_in_passage",
        "related_terms",
        "context_sentence",
    ];
    let mut clean = Map::new();
    for (word, entry_val) in raw_vocab {
        let key = word.trim().to_ascii_lowercase();
        if key.is_empty() {
            continue;
        }
        let Some(entry) = entry_val.as_object() else {
            continue;
        };
        if !required.iter().all(|f| entry.contains_key(*f)) {
            continue;
        }
        let Some(sentence) = entry.get("context_sentence").and_then(Value::as_str) else {
            continue;
        };
        if !sentence.to_ascii_lowercase().contains(&key) {
            continue;
        }
        clean.insert(key, Value::Object(entry.clone()));
    }
    clean
}

fn validate_with_repair(
    root: &Path,
    python: &str,
    config: &ProviderConfig,
    env: &HashMap<String, String>,
    skill: SkillKind,
    id: &str,
    added: &str,
    topic: Option<&str>,
    subtype: Option<&str>,
    tmp_dir: &Path,
    item: &mut Map<String, Value>,
) -> Result<(), LlmRunnerError> {
    let candidate_path = tmp_dir.join(format!("{id}.json"));
    let write_candidate = |map: &Map<String, Value>| -> Result<(), LlmRunnerError> {
        let text = serde_json::to_string_pretty(&Value::Object(map.clone()))
            .map_err(|e| LlmRunnerError::LaunchFailed {
                provider: "generator".to_string(),
                detail: e.to_string(),
            })?
            + "\n";
        std::fs::write(&candidate_path, text).map_err(|e| LlmRunnerError::LaunchFailed {
            provider: "generator".to_string(),
            detail: format!("could not write temporary file: {e}"),
        })
    };

    for attempt in 0..=1 {
        normalize_item(skill, item, id, added, topic, subtype);
        write_candidate(item)?;

        let (ok, stdout, stderr) = run_python_script(
            python,
            root,
            skill.validator_script(),
            &[candidate_path.to_str().unwrap_or("")],
        )?;
        if ok {
            return Ok(());
        }

        let err_detail = if !stderr.is_empty() { stderr } else { stdout };
        if attempt == 1 {
            return Err(LlmRunnerError::ProviderError {
                provider: config.display_label().to_string(),
                detail: format!("Generated problem failed validation: {err_detail}"),
            });
        }

        let repair_system = "You fix invalid TOEFL JSON problem files. \
            Return ONLY the complete repaired JSON object and nothing else. No markdown fence.";
        let current_json = serde_json::to_string_pretty(&Value::Object(item.clone()))
            .unwrap_or_else(|_| "{}".to_string());
        let repair_user = format!(
            "The JSON problem below failed automated validation with these errors:\n{err_detail}\n\n\
             Fix EVERY error while keeping all required fields and content intact. \
             Remember: in explanations, double quotes (\"...\") may ONLY be used for verbatim quotes \
             that appear word-for-word in the passage/script; use single quotes ('...') for paraphrases or terms.\n\n\
             CURRENT JSON:\n{current_json}"
        );
        let mut repaired = run_llm_with_env(
            config,
            repair_system,
            &repair_user,
            GENERATE_TIMEOUT_SECONDS,
            env,
        )?;
        if skill == SkillKind::Reading {
            if let Some(Value::Object(v)) = repaired.remove("vocab") {
                repaired.insert("vocab".to_string(), Value::Object(sanitize_reading_vocab(v)));
            }
        }
        *item = repaired;
    }

    unreachable!()
}

/// Generates one new validated problem for `reading`, `writing`, or `listening` using the
/// configured LLM provider (Gemini API or Claude CLI), saves it under `docs/data/<skill>/`,
/// and updates `docs/data/<skill>/index.json`.
pub fn generate_problem(
    root: &Path,
    data_dir: &Path,
    req: &GenerateRequest,
) -> Result<Map<String, Value>, LlmRunnerError> {
    let env: HashMap<String, String> = std::env::vars().collect();
    generate_problem_with_env(root, data_dir, req, &env)
}

pub fn generate_problem_with_env(
    root: &Path,
    data_dir: &Path,
    req: &GenerateRequest,
    env: &HashMap<String, String>,
) -> Result<Map<String, Value>, LlmRunnerError> {
    let started = Instant::now();
    let config = resolve_provider_config(data_dir, LlmTask::Generate, env)?;
    let python = resolve_python(env)?;

    let skill_dir = root.join(format!("docs/data/{}", req.skill.as_str()));
    std::fs::create_dir_all(&skill_dir).map_err(|e| LlmRunnerError::LaunchFailed {
        provider: "generator".to_string(),
        detail: format!("could not access {}: {e}", skill_dir.display()),
    })?;

    let id = next_sequential_id(&skill_dir, req.skill.file_prefix());
    let added = today_iso_date();
    let existing_rows = read_index_rows(root, req.skill);

    let mut titles: Vec<String> = existing_rows
        .iter()
        .filter_map(|r| r.get("title").and_then(Value::as_str).map(String::from))
        .collect();
    if req.skill == SkillKind::Listening {
        for r in read_index_rows(root, SkillKind::Reading) {
            if let Some(t) = r.get("title").and_then(Value::as_str) {
                titles.push(format!("{t} (reading)"));
            }
        }
    }
    let existing_titles = if titles.is_empty() {
        "(none yet)".to_string()
    } else {
        titles
            .iter()
            .map(|t| format!("- {t}"))
            .collect::<Vec<_>>()
            .join("\n")
    };

    let custom_theme = req
        .theme
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("Focus on this theme/topic requested by the learner: {s}"))
        .unwrap_or_else(|| "None — pick a fresh, engaging academic or everyday TOEFL theme.".to_string());

    // Choose topic (for reading & listening) and subtype (for writing & listening).
    let topic = match req.skill {
        SkillKind::Reading | SkillKind::Listening => {
            let explicit = req
                .topic
                .as_deref()
                .map(str::trim)
                .filter(|t| TOPICS.contains(t));
            if let Some(t) = explicit {
                Some(t.to_string())
            } else {
                let mut counts = HashMap::new();
                for r in &existing_rows {
                    if let Some(t) = r.get("topic").and_then(Value::as_str) {
                        *counts.entry(t.to_string()).or_insert(0) += 1;
                    }
                }
                Some(choose_least_used(&counts, &TOPICS))
            }
        }
        SkillKind::Writing => None,
    };

    let subtype = match req.skill {
        SkillKind::Writing => {
            let explicit = req
                .subtype
                .as_deref()
                .map(str::trim)
                .filter(|t| WRITING_TYPES.contains(t));
            if let Some(st) = explicit {
                Some(st.to_string())
            } else {
                let mut counts = HashMap::new();
                for r in &existing_rows {
                    if let Some(t) = r.get("type").and_then(Value::as_str) {
                        *counts.entry(t.to_string()).or_insert(0) += 1;
                    }
                }
                Some(choose_least_used(&counts, &WRITING_TYPES))
            }
        }
        SkillKind::Listening => {
            let explicit = req
                .subtype
                .as_deref()
                .map(str::trim)
                .filter(|t| LISTENING_TYPES.contains(t));
            if let Some(st) = explicit {
                Some(st.to_string())
            } else {
                let mut counts = HashMap::new();
                for r in &existing_rows {
                    if let Some(t) = r.get("type").and_then(Value::as_str) {
                        *counts.entry(t.to_string()).or_insert(0) += 1;
                    }
                }
                Some(choose_least_used(&counts, &LISTENING_TYPES))
            }
        }
        SkillKind::Reading => None,
    };

    let mut values = HashMap::new();
    values.insert("id".to_string(), id.clone());
    values.insert("added".to_string(), added.clone());
    values.insert("existing_titles".to_string(), existing_titles);
    values.insert("custom_theme".to_string(), custom_theme);
    if let Some(ref t) = topic {
        values.insert("topic".to_string(), t.clone());
    }
    if let Some(ref st) = subtype {
        values.insert("type".to_string(), st.clone());
        if req.skill == SkillKind::Writing {
            let mins = if st == "discussion" { "10" } else { "7" };
            values.insert("target_minutes".to_string(), mins.to_string());
        }
    }

    let template_name = match req.skill {
        SkillKind::Reading => "generate-reading",
        SkillKind::Writing => "generate-writing",
        SkillKind::Listening => "generate-listening",
    };
    let (system, user) = load_prompt_template(root, template_name, &values)?;
    let mut item = run_llm_with_env(&config, &system, &user, GENERATE_TIMEOUT_SECONDS, env)?;
    normalize_item(
        req.skill,
        &mut item,
        &id,
        &added,
        topic.as_deref(),
        subtype.as_deref(),
    );

    let tmp_dir = make_temp_dir(req.skill.as_str())?;

    // Reading step 2: extract hard words and generate vocabulary notes.
    if req.skill == SkillKind::Reading {
        let draft_path = tmp_dir.0.join(format!("{id}_draft.json"));
        let draft_json = serde_json::to_string_pretty(&Value::Object(item.clone()))
            .unwrap_or_else(|_| "{}".to_string());
        std::fs::write(&draft_path, draft_json).map_err(|e| LlmRunnerError::LaunchFailed {
            provider: "generator".to_string(),
            detail: format!("could not write reading draft: {e}"),
        })?;

        let (ok, words_stdout, _) = run_python_script(
            &python,
            root,
            "scripts/extract_hard_words.py",
            &[draft_path.to_str().unwrap_or("")],
        )?;
        if ok && !words_stdout.trim().is_empty() {
            let mut words_list: Vec<&str> = words_stdout
                .lines()
                .map(str::trim)
                .filter(|w| !w.is_empty())
                .collect();
            // Cap to the most substantial academic words so vocab generation stays fast
            // and well within API/CLI token limits.
            if words_list.len() > MAX_READING_VOCAB_WORDS {
                let mut indexed: Vec<(usize, &str)> =
                    words_list.iter().copied().enumerate().collect();
                indexed.sort_by(|a, b| b.1.len().cmp(&a.1.len()).then_with(|| a.0.cmp(&b.0)));
                indexed.truncate(MAX_READING_VOCAB_WORDS);
                indexed.sort_by_key(|(idx, _)| *idx);
                words_list = indexed.into_iter().map(|(_, w)| w).collect();
            }
            if !words_list.is_empty() {
                let body = item
                    .get("body")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let mut vocab_values = HashMap::new();
                vocab_values.insert("body".to_string(), body);
                vocab_values.insert("words".to_string(), words_list.join(", "));
                let (v_sys, v_user) =
                    load_prompt_template(root, "generate-reading-vocab", &vocab_values)?;
                let raw_vocab = run_llm_with_env(
                    &config,
                    &v_sys,
                    &v_user,
                    GENERATE_TIMEOUT_SECONDS,
                    env,
                )?;
                let clean_vocab = sanitize_reading_vocab(raw_vocab);
                item.insert("vocab".to_string(), Value::Object(clean_vocab));
            }
        }
    }

    // Validate (with 1 automatic self-repair retry if needed).
    validate_with_repair(
        root,
        &python,
        &config,
        env,
        req.skill,
        &id,
        &added,
        topic.as_deref(),
        subtype.as_deref(),
        &tmp_dir.0,
        &mut item,
    )?;

    // Write the validated problem into docs/data/<skill>/<id>.json and rebuild index.json.
    let target_path = skill_dir.join(format!("{id}.json"));
    let final_json = serde_json::to_string_pretty(&Value::Object(item.clone()))
        .map_err(|e| LlmRunnerError::LaunchFailed {
            provider: "generator".to_string(),
            detail: e.to_string(),
        })?
        + "\n";
    std::fs::write(&target_path, final_json).map_err(|e| LlmRunnerError::LaunchFailed {
        provider: "generator".to_string(),
        detail: format!("could not save {}: {e}", target_path.display()),
    })?;

    let (idx_ok, idx_out, idx_err) = run_python_script(
        &python,
        root,
        "scripts/update_index.py",
        &[req.skill.as_str()],
    )?;
    if !idx_ok {
        let detail = if !idx_err.is_empty() { idx_err } else { idx_out };
        return Err(LlmRunnerError::LaunchFailed {
            provider: "update_index.py".to_string(),
            detail,
        });
    }

    let mut summary = Map::new();
    summary.insert("id".to_string(), Value::String(id));
    summary.insert("skill".to_string(), Value::String(req.skill.as_str().to_string()));
    if let Some(title) = item.get("title").cloned() {
        summary.insert("title".to_string(), title);
    }
    if let Some(t) = item.get("topic").cloned() {
        summary.insert("topic".to_string(), t);
    }
    if let Some(st) = item.get("type").cloned() {
        summary.insert("type".to_string(), st);
    }
    if let Some(wc) = item.get("word_count").cloned() {
        summary.insert("wordCount".to_string(), wc);
    }
    if let Some(Value::Object(vocab)) = item.get("vocab") {
        summary.insert("vocabCount".to_string(), Value::from(vocab.len() as i64));
    }
    summary.insert(
        "provider".to_string(),
        Value::String(config.display_label().to_string()),
    );
    summary.insert(
        "elapsedMs".to_string(),
        Value::from(started.elapsed().as_millis() as i64),
    );
    Ok(summary)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn every_generate_prompt_splits_and_keeps_its_placeholders() {
        let prompts = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../app/prompts");
        let expected = [
            (
                "generate-reading",
                vec!["{{id}}", "{{topic}}", "{{added}}", "{{existing_titles}}", "{{custom_theme}}"],
            ),
            ("generate-reading-vocab", vec!["{{body}}", "{{words}}"]),
            (
                "generate-writing",
                vec![
                    "{{id}}",
                    "{{type}}",
                    "{{target_minutes}}",
                    "{{added}}",
                    "{{existing_titles}}",
                    "{{custom_theme}}",
                ],
            ),
            (
                "generate-listening",
                vec![
                    "{{id}}",
                    "{{type}}",
                    "{{topic}}",
                    "{{added}}",
                    "{{existing_titles}}",
                    "{{custom_theme}}",
                ],
            ),
        ];
        for (name, placeholders) in expected {
            let text = std::fs::read_to_string(prompts.join(format!("{name}.md")))
                .unwrap_or_else(|e| panic!("cannot read {name}.md: {e}"));
            let (system, user) =
                split_prompt_file(&text).unwrap_or_else(|| panic!("{name}.md does not split"));
            assert!(!system.trim().is_empty(), "{name}.md has empty system prompt");
            for ph in placeholders {
                assert!(user.contains(ph), "{name}.md lacks {ph}");
            }
        }
    }

    #[test]
    fn word_counter_matches_python_word_re_rules() {
        assert_eq!(count_words_ascii("Let's test self-reinforcing words, 123 and don't!"), 6);
        assert_eq!(count_words_ascii("   "), 0);
    }

    #[test]
    fn next_id_increments_and_zero_pads() {
        let dir = make_temp_dir("nextid").unwrap();
        assert_eq!(next_sequential_id(&dir.0, "passage"), "passage_001");
        std::fs::write(dir.0.join("passage_002.json"), "{}").unwrap();
        std::fs::write(dir.0.join("passage_009.json"), "{}").unwrap();
        std::fs::write(dir.0.join("index.json"), "{}").unwrap();
        assert_eq!(next_sequential_id(&dir.0, "passage"), "passage_010");
    }

    #[test]
    fn choose_least_used_balances_counts() {
        let mut counts = HashMap::new();
        counts.insert("Science".to_string(), 2);
        counts.insert("Society".to_string(), 1);
        counts.insert("History".to_string(), 2);
        counts.insert("Arts".to_string(), 0);
        counts.insert("Environment".to_string(), 3);
        assert_eq!(choose_least_used(&counts, &TOPICS), "Arts");
    }

    #[test]
    fn unix_days_formats_known_iso_dates() {
        assert_eq!(format_unix_days_iso(0), "1970-01-01");
        assert_eq!(format_unix_days_iso(20_454), "2026-01-01");
    }

    #[test]
    fn end_to_end_writing_generation_validates_and_updates_index() {
        let repo_root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..");
        let tmp = make_temp_dir("e2e-writing").unwrap();
        let fake_root = &tmp.0;

        // Mirror prompts and scripts into the temp repo root.
        std::fs::create_dir_all(fake_root.join("app/prompts")).unwrap();
        std::fs::create_dir_all(fake_root.join("scripts")).unwrap();
        std::fs::create_dir_all(fake_root.join("docs/data/writing")).unwrap();
        std::fs::copy(
            repo_root.join("app/prompts/generate-writing.md"),
            fake_root.join("app/prompts/generate-writing.md"),
        )
        .unwrap();
        for script in ["validate_writing.py", "update_index.py"] {
            std::fs::copy(
                repo_root.join("scripts").join(script),
                fake_root.join("scripts").join(script),
            )
            .unwrap();
        }

        // Fake claude binary that returns a valid email prompt JSON wrapped in Claude CLI envelope.
        let fake_claude = fake_root.join("fake_claude.sh");
        let generated_inner = json!({
            "id": "writing_001",
            "type": "email",
            "title": "Missing item from online order",
            "added": "2026-11-24",
            "target_minutes": 7,
            "instructions": "Read the situation and write an email to the person or company indicated.",
            "situation": "Last week you ordered three textbooks from Harbor Books. The parcel arrived yesterday, but one book was missing even though your receipt shows you paid for all three.",
            "recipient": "Harbor Books customer service",
            "must_include": [
                "explain which item was missing from the delivery",
                "state whether you want a replacement or a refund",
                "ask when they can resolve the issue"
            ],
            "discussion": null
        });
        let wrapper = json!({
            "is_error": false,
            "result": generated_inner.to_string(),
        });
        std::fs::write(
            &fake_claude,
            format!("#!/bin/sh\ncat >/dev/null\nprintf '%s' '{}'\n", wrapper.to_string().replace('\'', "'\\''")),
        )
        .unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&fake_claude, std::fs::Permissions::from_mode(0o755)).unwrap();
        }

        let mut env = HashMap::new();
        env.insert(
            "TOEFL_CLAUDE_BIN".to_string(),
            fake_claude.to_str().unwrap().to_string(),
        );
        if let Ok(path) = std::env::var("PATH") {
            env.insert("PATH".to_string(), path);
        }

        let req = GenerateRequest {
            skill: SkillKind::Writing,
            subtype: Some("email".to_string()),
            topic: None,
            theme: Some("missing book".to_string()),
        };
        let result = generate_problem_with_env(fake_root, fake_root, &req, &env).unwrap();
        assert_eq!(result.get("id"), Some(&json!("writing_001")));
        assert_eq!(
            result.get("title"),
            Some(&json!("Missing item from online order"))
        );
        assert!(fake_root.join("docs/data/writing/writing_001.json").exists());
        let index_text =
            std::fs::read_to_string(fake_root.join("docs/data/writing/index.json")).unwrap();
        assert!(index_text.contains("writing_001"));
    }
}
