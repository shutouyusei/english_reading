use crate::claude_runner::{
    claude_arguments, default_claude_binary_candidates, is_executable_file, parse_grade_body,
    render_template, resolve_claude_binary, split_prompt_file, UnreadableStage,
};
use crate::llm_config::{
    non_empty_env, resolve_access_token, resolve_api_key, resolve_provider_config, LlmConfigError,
    LlmTask, ProviderConfig, ProviderKind, VertexAuth, DEFAULT_GEMINI_API_BASE_URL,
    DEFAULT_GEMINI_MODEL, DEFAULT_OPENAI_BASE_URL, DEFAULT_VERTEX_LOCATION,
};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const GCLOUD_TOKEN_TIMEOUT_SECONDS: u64 = 30;

/// Failure reasons shared across all LLM providers (CLI and HTTP).
#[derive(Debug)]
pub enum LlmRunnerError {
    Config(String),
    BinaryNotFound { provider: String, hint: String },
    PromptUnavailable(String),
    LaunchFailed { provider: String, detail: String },
    TimedOut { provider: String, seconds: u64 },
    ProviderError { provider: String, detail: String },
    UnreadableOutput {
        provider: String,
        stage: UnreadableStage,
        excerpt: String,
    },
}

impl From<LlmConfigError> for LlmRunnerError {
    fn from(err: LlmConfigError) -> Self {
        LlmRunnerError::Config(err.user_message())
    }
}

impl LlmRunnerError {
    pub fn user_message(&self) -> String {
        match self {
            LlmRunnerError::Config(detail) => detail.clone(),
            LlmRunnerError::BinaryNotFound { provider, hint } => {
                format!("{provider} was not found. {hint}")
            }
            LlmRunnerError::PromptUnavailable(detail) => {
                format!("Could not prepare the prompt: {detail}")
            }
            LlmRunnerError::LaunchFailed { provider, detail } => {
                format!("Could not contact {provider}: {detail}")
            }
            LlmRunnerError::TimedOut { provider, seconds } => {
                format!("{provider} did not finish within {seconds} seconds. Please try again.")
            }
            LlmRunnerError::ProviderError { provider, detail } => {
                format!("{provider} returned an error: {detail}")
            }
            LlmRunnerError::UnreadableOutput {
                provider,
                stage,
                excerpt,
            } => {
                let stage_description = match stage {
                    UnreadableStage::OuterWrapper => format!("the response from {provider}"),
                    UnreadableStage::InnerResult => "the JSON part of the result".to_string(),
                };
                format!(
                    "Could not read the result ({stage_description} is not valid JSON: {excerpt}). \
                     Please try again."
                )
            }
        }
    }
}

/// Loads `app/prompts/<template_name>.md`, resolves the active provider from `<data_dir>/llm.json`
/// and environment variables, fills in `{{placeholders}}`, and runs the provider.
pub fn run_prompt_template(
    root: &Path,
    data_dir: &Path,
    task: LlmTask,
    template_name: &str,
    values: &HashMap<String, String>,
    default_timeout_seconds: u64,
) -> Result<(Map<String, Value>, ProviderConfig), LlmRunnerError> {
    let env: HashMap<String, String> = std::env::vars().collect();
    let config = resolve_provider_config(data_dir, task, &env)?;

    let template_failure = || {
        LlmRunnerError::PromptUnavailable(format!(
            "the prompt template app/prompts/{template_name}.md could not be read"
        ))
    };
    let template_path = root.join(format!("app/prompts/{template_name}.md"));
    let template_text = std::fs::read_to_string(&template_path).map_err(|_| template_failure())?;
    let (system, user_template) = split_prompt_file(&template_text).ok_or_else(template_failure)?;
    let user_prompt = render_template(&user_template, values);

    let result = run_llm_with_env(&config, &system, &user_prompt, default_timeout_seconds, &env)?;
    Ok((result, config))
}

/// Runs a single system + user prompt against the configured provider using the process environment.
pub fn run_llm(
    config: &ProviderConfig,
    system_prompt: &str,
    user_prompt: &str,
    default_timeout_seconds: u64,
) -> Result<Map<String, Value>, LlmRunnerError> {
    let env: HashMap<String, String> = std::env::vars().collect();
    run_llm_with_env(config, system_prompt, user_prompt, default_timeout_seconds, &env)
}

/// Sends a minimal JSON round-trip prompt to verify that a provider config is reachable
/// and returns valid JSON. Returns elapsed milliseconds on success.
pub fn test_provider_connection(
    config: &ProviderConfig,
    env: &HashMap<String, String>,
) -> Result<u64, LlmRunnerError> {
    let started = std::time::Instant::now();
    let system = "Reply with ONLY a single JSON object and nothing else: {\"ok\": true}";
    let user = "Respond with {\"ok\": true}.";
    let timeout = config.timeout_seconds.unwrap_or(45).min(60);
    run_llm_with_env(config, system, user, timeout, env)?;
    Ok(started.elapsed().as_millis() as u64)
}

pub fn run_llm_with_env(
    config: &ProviderConfig,
    system_prompt: &str,
    user_prompt: &str,
    default_timeout_seconds: u64,
    env: &HashMap<String, String>,
) -> Result<Map<String, Value>, LlmRunnerError> {
    let timeout_seconds = config.timeout_seconds.unwrap_or(default_timeout_seconds);
    match config.kind {
        ProviderKind::ClaudeCli => {
            run_claude_cli(config, system_prompt, user_prompt, timeout_seconds, env)
        }
        ProviderKind::AgyCli => {
            run_agy_cli(config, system_prompt, user_prompt, timeout_seconds, env)
        }
        ProviderKind::GeminiCli => {
            run_gemini_cli(config, system_prompt, user_prompt, timeout_seconds, env)
        }
        ProviderKind::GeminiApi => {
            run_gemini_api(config, system_prompt, user_prompt, timeout_seconds, env)
        }
        ProviderKind::GeminiVertex => {
            run_gemini_vertex(config, system_prompt, user_prompt, timeout_seconds, env)
        }
        ProviderKind::OpenAiCompatible => {
            run_openai_compatible(config, system_prompt, user_prompt, timeout_seconds, env)
        }
    }
}

// ---------------------------------------------------------------------------
// Shared subprocess & binary resolution helpers
// ---------------------------------------------------------------------------

struct SubprocessOutput {
    status: std::process::ExitStatus,
    stdout: Vec<u8>,
    stderr: Vec<u8>,
}

fn run_subprocess(
    provider_label: &str,
    binary: &str,
    args: &[String],
    extra_env: &[(&str, &str)],
    current_dir: Option<&Path>,
    stdin_data: Option<&[u8]>,
    timeout_seconds: u64,
) -> Result<SubprocessOutput, LlmRunnerError> {
    let mut cmd = Command::new(binary);
    cmd.args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(dir) = current_dir {
        cmd.current_dir(dir);
    }
    if stdin_data.is_some() {
        cmd.stdin(Stdio::piped());
    } else {
        cmd.stdin(Stdio::null());
    }
    for (k, v) in extra_env {
        cmd.env(k, v);
    }

    let mut child = cmd.spawn().map_err(|e| LlmRunnerError::LaunchFailed {
        provider: provider_label.to_string(),
        detail: e.to_string(),
    })?;

    let stdin = child.stdin.take();
    let mut stdout = child.stdout.take().expect("stdout was opened as a pipe");
    let mut stderr = child.stderr.take().expect("stderr was opened as a pipe");

    let child = std::sync::Arc::new(std::sync::Mutex::new(child));
    let child_kill = std::sync::Arc::clone(&child);

    let writer = stdin_data.map(|bytes| {
        let payload = bytes.to_vec();
        std::thread::spawn(move || {
            if let Some(mut pipe) = stdin {
                let _ = pipe.write_all(&payload);
            }
        })
    });

    let stdout_reader = std::thread::spawn(move || {
        let mut out_buf = Vec::new();
        let _ = stdout.read_to_end(&mut out_buf);
        out_buf
    });
    let stderr_reader = std::thread::spawn(move || {
        let mut err_buf = Vec::new();
        let _ = stderr.read_to_end(&mut err_buf);
        err_buf
    });

    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let out_buf = stdout_reader.join().unwrap_or_default();
        let err_buf = stderr_reader.join().unwrap_or_default();
        let status = child.lock().map(|mut c| c.wait());
        let status = match status {
            Ok(status) => status,
            Err(_) => Err(std::io::Error::other("could not lock the child process")),
        };
        let _ = tx.send((status, out_buf, err_buf));
    });

    if let Some(handle) = writer {
        let _ = handle.join();
    }

    match rx.recv_timeout(Duration::from_secs(timeout_seconds)) {
        Ok((status, out_buf, err_buf)) => {
            let status = status.map_err(|e| LlmRunnerError::LaunchFailed {
                provider: provider_label.to_string(),
                detail: e.to_string(),
            })?;
            Ok(SubprocessOutput {
                status,
                stdout: out_buf,
                stderr: err_buf,
            })
        }
        Err(_) => {
            let _ = child_kill.lock().map(|mut c| c.kill());
            Err(LlmRunnerError::TimedOut {
                provider: provider_label.to_string(),
                seconds: timeout_seconds,
            })
        }
    }
}

pub fn default_agy_binary_candidates(home: &str) -> Vec<String> {
    vec![
        format!("{home}/.local/bin/agy"),
        "/opt/homebrew/bin/agy".to_string(),
        "/usr/local/bin/agy".to_string(),
        "/usr/bin/agy".to_string(),
    ]
}

pub fn default_gemini_binary_candidates(home: &str) -> Vec<String> {
    vec![
        format!("{home}/.local/bin/gemini"),
        "/opt/homebrew/bin/gemini".to_string(),
        "/usr/local/bin/gemini".to_string(),
        "/usr/bin/gemini".to_string(),
        format!("{home}/.npm-global/bin/gemini"),
    ]
}

pub fn default_gcloud_binary_candidates(home: &str) -> Vec<String> {
    vec![
        format!("{home}/google-cloud-sdk/bin/gcloud"),
        "/opt/homebrew/bin/gcloud".to_string(),
        "/opt/homebrew/share/google-cloud-sdk/bin/gcloud".to_string(),
        "/usr/local/bin/gcloud".to_string(),
        "/usr/bin/gcloud".to_string(),
    ]
}

pub fn resolve_binary(
    config_override: Option<&str>,
    env_var_name: &str,
    binary_name: &str,
    env: &HashMap<String, String>,
    file_exists: impl Fn(&str) -> bool,
    candidates: &[String],
) -> Option<String> {
    if let Some(path) = config_override.filter(|s| !s.trim().is_empty()) {
        return file_exists(path).then(|| path.to_string());
    }
    if let Some(path) = non_empty_env(env, env_var_name) {
        return file_exists(path).then(|| path.to_string());
    }
    if let Some(found) = candidates.iter().find(|c| file_exists(c)) {
        return Some(found.clone());
    }
    if let Some(path_var) = env.get("PATH") {
        for dir in std::env::split_paths(path_var) {
            let candidate = dir.join(binary_name);
            if let Some(candidate_str) = candidate.to_str() {
                if file_exists(candidate_str) {
                    return Some(candidate_str.to_string());
                }
            }
        }
    }
    None
}

fn excerpt_of(bytes: &[u8]) -> String {
    match String::from_utf8(bytes.to_vec()) {
        Ok(text) => text.chars().take(200).collect(),
        Err(_) => "(data that is not valid UTF-8)".to_string(),
    }
}

fn subprocess_error_detail(output: &SubprocessOutput) -> String {
    let err_text = String::from_utf8_lossy(&output.stderr);
    let trimmed = err_text.trim();
    if !trimmed.is_empty() {
        return trimmed.chars().take(200).collect();
    }
    let out_text = String::from_utf8_lossy(&output.stdout);
    let trimmed_out = out_text.trim();
    if !trimmed_out.is_empty() {
        return trimmed_out.chars().take(200).collect();
    }
    format!("exit code {}", output.status.code().unwrap_or(-1))
}

/// Parses JSON from a CLI stdout buffer, tolerating leading non-JSON log lines if needed.
fn parse_json_object_tolerant(data: &[u8]) -> Option<Map<String, Value>> {
    if let Ok(Value::Object(map)) = serde_json::from_slice(data) {
        return Some(map);
    }
    let text = std::str::from_utf8(data).ok()?;
    for (idx, ch) in text.char_indices() {
        if ch == '{' {
            if let Ok(Value::Object(map)) = serde_json::from_str(&text[idx..]) {
                return Some(map);
            }
        }
    }
    None
}

fn parse_inner_json(provider: &str, body: &str) -> Result<Map<String, Value>, LlmRunnerError> {
    parse_grade_body(body).ok_or_else(|| LlmRunnerError::UnreadableOutput {
        provider: provider.to_string(),
        stage: UnreadableStage::InnerResult,
        excerpt: body.chars().take(200).collect(),
    })
}

// ---------------------------------------------------------------------------
// 1. Claude CLI transport
// ---------------------------------------------------------------------------

/// Builds an augmented PATH for child CLI processes so scripts with `#!/usr/bin/env node`
/// (such as Homebrew's `/opt/homebrew/bin/gemini`) still find `node` when the app is
/// launched from macOS Finder with a minimal PATH.
pub fn augmented_cli_path(binary: &str, env: &HashMap<String, String>) -> String {
    let mut dirs: Vec<PathBuf> = Vec::new();
    let mut push_unique = |p: PathBuf| {
        if !p.as_os_str().is_empty() && !dirs.contains(&p) {
            dirs.push(p);
        }
    };

    if let Some(parent) = Path::new(binary).parent() {
        push_unique(parent.to_path_buf());
    }
    let home = env.get("HOME").map(String::as_str).unwrap_or("");
    for fixed in [
        "/opt/homebrew/bin".to_string(),
        "/usr/local/bin".to_string(),
        format!("{home}/.local/bin"),
        format!("{home}/.npm-global/bin"),
        "/usr/bin".to_string(),
        "/bin".to_string(),
    ] {
        if !fixed.starts_with('/') && home.is_empty() {
            continue;
        }
        push_unique(PathBuf::from(fixed));
    }
    if let Some(existing) = env.get("PATH") {
        for dir in std::env::split_paths(existing) {
            push_unique(dir);
        }
    }
    std::env::join_paths(dirs)
        .map(|os| os.to_string_lossy().into_owned())
        .unwrap_or_else(|_| env.get("PATH").cloned().unwrap_or_default())
}

fn run_claude_cli(
    config: &ProviderConfig,
    system_prompt: &str,
    user_prompt: &str,
    timeout_seconds: u64,
    env: &HashMap<String, String>,
) -> Result<Map<String, Value>, LlmRunnerError> {
    let provider = config.display_label();
    let binary = if let Some(ref custom) = config.binary {
        is_executable_file(custom).then(|| custom.clone())
    } else {
        resolve_claude_binary(env, is_executable_file, &default_claude_binary_candidates())
    }
    .ok_or_else(|| LlmRunnerError::BinaryNotFound {
        provider: provider.to_string(),
        hint: "Check ~/.local/bin/claude, or set TOEFL_CLAUDE_BIN or \"binary\" in llm.json."
            .to_string(),
    })?;

    let mut args = claude_arguments(system_prompt);
    if let Some(ref model) = config.model {
        args.push("--model".to_string());
        args.push(model.clone());
    }
    args.extend(config.extra_args.iter().cloned());

    let cli_path = augmented_cli_path(&binary, env);
    let output = run_subprocess(
        provider,
        &binary,
        &args,
        &[("PATH", cli_path.as_str())],
        None,
        Some(user_prompt.as_bytes()),
        timeout_seconds,
    )?;

    if !output.status.success() {
        return Err(LlmRunnerError::ProviderError {
            provider: provider.to_string(),
            detail: format!(
                "Run claude in a terminal and check that you are logged in. ({})",
                subprocess_error_detail(&output)
            ),
        });
    }

    extract_claude_cli_json(provider, &output.stdout)
}

pub fn extract_claude_cli_json(
    provider: &str,
    data: &[u8],
) -> Result<Map<String, Value>, LlmRunnerError> {
    let wrapper = match serde_json::from_slice::<Value>(data) {
        Ok(Value::Object(map)) => map,
        _ => {
            return Err(LlmRunnerError::UnreadableOutput {
                provider: provider.to_string(),
                stage: UnreadableStage::OuterWrapper,
                excerpt: excerpt_of(data),
            });
        }
    };

    if let Some(true) = wrapper.get("is_error").and_then(Value::as_bool) {
        let detail = wrapper
            .get("result")
            .and_then(Value::as_str)
            .unwrap_or("no details given")
            .to_string();
        return Err(LlmRunnerError::ProviderError {
            provider: provider.to_string(),
            detail,
        });
    }

    let Some(body) = wrapper.get("result").and_then(Value::as_str) else {
        return Err(LlmRunnerError::UnreadableOutput {
            provider: provider.to_string(),
            stage: UnreadableStage::InnerResult,
            excerpt: "the result field is not a string".to_string(),
        });
    };

    parse_inner_json(provider, body)
}

// ---------------------------------------------------------------------------
// 1b. Antigravity CLI (`agy`) transport
// ---------------------------------------------------------------------------

pub fn agy_cli_arguments(
    prompt: &str,
    model: Option<&str>,
    timeout_seconds: u64,
    extra_args: &[String],
) -> Vec<String> {
    let mut args = vec![
        "--output-format".to_string(),
        "json".to_string(),
        "--disable-slash-commands".to_string(),
        "--print-timeout".to_string(),
        format!("{timeout_seconds}s"),
    ];
    let has_effort = extra_args
        .iter()
        .any(|a| a == "--effort" || a.starts_with("--effort="));
    if !has_effort {
        args.push("--effort".to_string());
        args.push("low".to_string());
    }
    if let Some(m) = model.filter(|s| !s.trim().is_empty()) {
        args.push("--model".to_string());
        args.push(m.to_string());
    }
    args.extend(extra_args.iter().cloned());
    // Attach the prompt directly to `--print=...` so agy never misinterprets another
    // flag as the prompt and prompts starting with `-` are never treated as flags.
    args.push(format!("--print={prompt}"));
    args
}

struct TempDirGuard(PathBuf);
impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn create_isolated_workdir(prefix: &str) -> Option<TempDirGuard> {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!(
        "toefl-{prefix}-{}-{nanos}-{}",
        std::process::id(),
        COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::create_dir_all(&dir).ok()?;
    Some(TempDirGuard(dir))
}

fn run_agy_cli(
    config: &ProviderConfig,
    system_prompt: &str,
    user_prompt: &str,
    timeout_seconds: u64,
    env: &HashMap<String, String>,
) -> Result<Map<String, Value>, LlmRunnerError> {
    let provider = config.display_label();
    let home = env.get("HOME").map(String::as_str).unwrap_or("");
    let candidates = default_agy_binary_candidates(home);
    let binary = resolve_binary(
        config.binary.as_deref(),
        "TOEFL_AGY_BIN",
        "agy",
        env,
        is_executable_file,
        &candidates,
    )
    .ok_or_else(|| LlmRunnerError::BinaryNotFound {
        provider: provider.to_string(),
        hint: "Check ~/.local/bin/agy, or set TOEFL_AGY_BIN or \"binary\" in llm.json."
            .to_string(),
    })?;

    let combined_prompt = format!(
        "SYSTEM INSTRUCTIONS (follow strictly; do not call any tools or read/write files; \
         reply with ONLY the requested JSON object):\n{system_prompt}\n\n---\n\n{user_prompt}"
    );
    let args = agy_cli_arguments(
        &combined_prompt,
        config.model.as_deref(),
        timeout_seconds,
        &config.extra_args,
    );
    let cli_path = augmented_cli_path(&binary, env);
    let isolated_dir = create_isolated_workdir("agy");
    let output = run_subprocess(
        provider,
        &binary,
        &args,
        &[("PATH", cli_path.as_str())],
        isolated_dir.as_ref().map(|g| g.0.as_path()),
        None,
        timeout_seconds,
    )?;

    if !output.status.success() {
        return Err(LlmRunnerError::ProviderError {
            provider: provider.to_string(),
            detail: format!(
                "Run agy in a terminal and check that you are logged in. ({})",
                subprocess_error_detail(&output)
            ),
        });
    }

    extract_agy_cli_json(provider, &output.stdout)
}

pub fn extract_agy_cli_json(
    provider: &str,
    data: &[u8],
) -> Result<Map<String, Value>, LlmRunnerError> {
    let Some(wrapper) = parse_json_object_tolerant(data) else {
        return Err(LlmRunnerError::UnreadableOutput {
            provider: provider.to_string(),
            stage: UnreadableStage::OuterWrapper,
            excerpt: excerpt_of(data),
        });
    };

    if let Some(status) = wrapper.get("status").and_then(Value::as_str) {
        if !status.eq_ignore_ascii_case("SUCCESS") {
            let detail = wrapper
                .get("error")
                .and_then(|v| match v {
                    Value::String(s) => Some(s.clone()),
                    Value::Object(o) => o
                        .get("message")
                        .and_then(Value::as_str)
                        .map(String::from)
                        .or_else(|| Some(v.to_string())),
                    _ => None,
                })
                .or_else(|| wrapper.get("response").and_then(Value::as_str).map(String::from))
                .unwrap_or_else(|| format!("status {status}"));
            return Err(LlmRunnerError::ProviderError {
                provider: provider.to_string(),
                detail,
            });
        }
    }

    if let Some(Value::Object(structured)) = wrapper.get("structured_output") {
        return Ok(structured.clone());
    }

    let body = wrapper
        .get("response")
        .and_then(Value::as_str)
        .or_else(|| wrapper.get("result").and_then(Value::as_str));

    let Some(body) = body else {
        return Err(LlmRunnerError::UnreadableOutput {
            provider: provider.to_string(),
            stage: UnreadableStage::InnerResult,
            excerpt: "the response field is missing or not a string".to_string(),
        });
    };

    parse_inner_json(provider, body)
}

// ---------------------------------------------------------------------------
// 2. Gemini CLI transport
// ---------------------------------------------------------------------------

struct TempFileGuard(PathBuf);
impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

fn write_temp_system_prompt(content: &str) -> Result<TempFileGuard, std::io::Error> {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let path = std::env::temp_dir().join(format!(
        "toefl-gemini-system-{}-{nanos}-{}.md",
        std::process::id(),
        COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::write(&path, content)?;
    Ok(TempFileGuard(path))
}

pub fn gemini_cli_arguments(model: Option<&str>, extra_args: &[String]) -> Vec<String> {
    let mut args = vec![
        "-p".to_string(),
        String::new(),
        "--output-format".to_string(),
        "json".to_string(),
    ];
    if let Some(m) = model.filter(|s| !s.trim().is_empty()) {
        args.push("-m".to_string());
        args.push(m.to_string());
    }
    args.extend(extra_args.iter().cloned());
    args
}

fn run_gemini_cli(
    config: &ProviderConfig,
    system_prompt: &str,
    user_prompt: &str,
    timeout_seconds: u64,
    env: &HashMap<String, String>,
) -> Result<Map<String, Value>, LlmRunnerError> {
    let provider = config.display_label();
    let home = env.get("HOME").map(String::as_str).unwrap_or("");
    let candidates = default_gemini_binary_candidates(home);
    let binary = resolve_binary(
        config.binary.as_deref(),
        "TOEFL_GEMINI_BIN",
        "gemini",
        env,
        is_executable_file,
        &candidates,
    )
    .ok_or_else(|| LlmRunnerError::BinaryNotFound {
        provider: provider.to_string(),
        hint: "Install Gemini CLI (`npm i -g @google/gemini-cli`), or set TOEFL_GEMINI_BIN or \
               \"binary\" in llm.json."
            .to_string(),
    })?;

    let args = gemini_cli_arguments(config.model.as_deref(), &config.extra_args);

    let _guard;
    let mut extra_env: Vec<(&str, String)> = vec![("PATH", augmented_cli_path(&binary, env))];
    let stdin_prompt: String;

    if config.use_system_md {
        let guard = write_temp_system_prompt(system_prompt).map_err(|e| {
            LlmRunnerError::LaunchFailed {
                provider: provider.to_string(),
                detail: format!("could not create temporary system prompt file: {e}"),
            }
        })?;
        extra_env.push(("GEMINI_SYSTEM_MD", guard.0.display().to_string()));
        _guard = Some(guard);
        stdin_prompt = user_prompt.to_string();
    } else {
        _guard = None;
        stdin_prompt = format!("SYSTEM INSTRUCTIONS:\n{system_prompt}\n\n{user_prompt}");
    }

    let env_refs: Vec<(&str, &str)> = extra_env
        .iter()
        .map(|(k, v)| (*k, v.as_str()))
        .collect();

    let output = run_subprocess(
        provider,
        &binary,
        &args,
        &env_refs,
        None,
        Some(stdin_prompt.as_bytes()),
        timeout_seconds,
    )?;

    if !output.status.success() {
        return Err(LlmRunnerError::ProviderError {
            provider: provider.to_string(),
            detail: format!(
                "Run gemini in a terminal and check that you are logged in. ({})",
                subprocess_error_detail(&output)
            ),
        });
    }

    extract_gemini_cli_json(provider, &output.stdout)
}

pub fn extract_gemini_cli_json(
    provider: &str,
    data: &[u8],
) -> Result<Map<String, Value>, LlmRunnerError> {
    let Some(wrapper) = parse_json_object_tolerant(data) else {
        return Err(LlmRunnerError::UnreadableOutput {
            provider: provider.to_string(),
            stage: UnreadableStage::OuterWrapper,
            excerpt: excerpt_of(data),
        });
    };

    if let Some(err_val) = wrapper.get("error") {
        if !err_val.is_null() {
            let detail = match err_val {
                Value::String(s) => s.clone(),
                Value::Object(obj) => obj
                    .get("message")
                    .and_then(Value::as_str)
                    .map(String::from)
                    .unwrap_or_else(|| err_val.to_string()),
                other => other.to_string(),
            };
            return Err(LlmRunnerError::ProviderError {
                provider: provider.to_string(),
                detail,
            });
        }
    }

    let body = wrapper
        .get("response")
        .and_then(Value::as_str)
        .or_else(|| wrapper.get("result").and_then(Value::as_str));

    let Some(body) = body else {
        return Err(LlmRunnerError::UnreadableOutput {
            provider: provider.to_string(),
            stage: UnreadableStage::InnerResult,
            excerpt: "the response field is missing or not a string".to_string(),
        });
    };

    parse_inner_json(provider, body)
}

// ---------------------------------------------------------------------------
// 3 & 4. Gemini Developer API & Vertex AI REST transports
// ---------------------------------------------------------------------------

pub fn build_gemini_request_body(system_prompt: &str, user_prompt: &str) -> Value {
    json!({
        "systemInstruction": {
            "parts": [{ "text": system_prompt }]
        },
        "contents": [
            {
                "role": "user",
                "parts": [{ "text": user_prompt }]
            }
        ],
        "generationConfig": {
            "responseMimeType": "application/json"
        }
    })
}

pub fn extract_gemini_api_json(
    provider: &str,
    text: &str,
) -> Result<Map<String, Value>, LlmRunnerError> {
    let payload: Map<String, Value> = match serde_json::from_str(text) {
        Ok(Value::Object(map)) => map,
        _ => {
            return Err(LlmRunnerError::UnreadableOutput {
                provider: provider.to_string(),
                stage: UnreadableStage::OuterWrapper,
                excerpt: text.chars().take(200).collect(),
            });
        }
    };

    if let Some(err_obj) = payload.get("error").and_then(Value::as_object) {
        let message = err_obj
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("unknown API error");
        return Err(LlmRunnerError::ProviderError {
            provider: provider.to_string(),
            detail: message.to_string(),
        });
    }

    if let Some(block_reason) = payload
        .get("promptFeedback")
        .and_then(Value::as_object)
        .and_then(|pf| pf.get("blockReason"))
        .and_then(Value::as_str)
    {
        return Err(LlmRunnerError::ProviderError {
            provider: provider.to_string(),
            detail: format!("request was blocked ({block_reason})"),
        });
    }

    let candidate = payload
        .get("candidates")
        .and_then(Value::as_array)
        .and_then(|arr| arr.first())
        .and_then(Value::as_object)
        .ok_or_else(|| LlmRunnerError::UnreadableOutput {
            provider: provider.to_string(),
            stage: UnreadableStage::InnerResult,
            excerpt: "response contained no candidates".to_string(),
        })?;

    let parts = candidate
        .get("content")
        .and_then(Value::as_object)
        .and_then(|c| c.get("parts"))
        .and_then(Value::as_array);

    let mut combined = String::new();
    if let Some(parts) = parts {
        for part in parts {
            let Some(obj) = part.as_object() else { continue };
            // Thinking models can emit parts marked `thought: true`; skip them so they
            // do not corrupt the JSON answer.
            if obj.get("thought").and_then(Value::as_bool) == Some(true) {
                continue;
            }
            if let Some(t) = obj.get("text").and_then(Value::as_str) {
                combined.push_str(t);
            }
        }
    }

    if combined.trim().is_empty() {
        let reason = candidate
            .get("finishReason")
            .and_then(Value::as_str)
            .unwrap_or("empty response");
        return Err(LlmRunnerError::ProviderError {
            provider: provider.to_string(),
            detail: format!("model returned no text (finishReason: {reason})"),
        });
    }

    parse_inner_json(provider, &combined)
}

fn post_json(
    provider: &str,
    url: &str,
    headers: &[(&str, &str)],
    body: &Value,
    timeout_seconds: u64,
) -> Result<String, LlmRunnerError> {
    let timeout = Duration::from_secs(timeout_seconds);
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(timeout_seconds.min(30)))
        .timeout(timeout)
        .build();

    let payload = body.to_string();
    let max_attempts = 3;
    for attempt in 1..=max_attempts {
        let mut req = agent.post(url).set("Content-Type", "application/json");
        for (k, v) in headers {
            req = req.set(k, v);
        }

        match req.send_string(&payload) {
            Ok(resp) => {
                return resp.into_string().map_err(|e| LlmRunnerError::UnreadableOutput {
                    provider: provider.to_string(),
                    stage: UnreadableStage::OuterWrapper,
                    excerpt: format!("could not read HTTP response body: {e}"),
                });
            }
            Err(ureq::Error::Status(code, resp)) => {
                let err_body = resp.into_string().unwrap_or_default();
                if code == 503 && attempt < max_attempts {
                    std::thread::sleep(Duration::from_secs(attempt as u64));
                    continue;
                }
                let detail = extract_http_error_message(code, &err_body);
                return Err(LlmRunnerError::ProviderError {
                    provider: provider.to_string(),
                    detail,
                });
            }
            Err(ureq::Error::Transport(transport)) => {
                if matches!(transport.kind(), ureq::ErrorKind::Io)
                    && transport.to_string().to_ascii_lowercase().contains("timed out")
                {
                    return Err(LlmRunnerError::TimedOut {
                        provider: provider.to_string(),
                        seconds: timeout_seconds,
                    });
                }
                return Err(LlmRunnerError::LaunchFailed {
                    provider: provider.to_string(),
                    detail: transport.to_string(),
                });
            }
        }
    }
    unreachable!()
}

fn extract_http_error_message(code: u16, body: &str) -> String {
    if let Ok(Value::Object(map)) = serde_json::from_str::<Value>(body) {
        if let Some(msg) = map
            .get("error")
            .and_then(Value::as_object)
            .and_then(|e| e.get("message"))
            .and_then(Value::as_str)
        {
            return format!("HTTP {code}: {msg}");
        }
        if let Some(msg) = map.get("message").and_then(Value::as_str) {
            return format!("HTTP {code}: {msg}");
        }
    }
    let excerpt: String = body.trim().chars().take(200).collect();
    if excerpt.is_empty() {
        format!("HTTP {code}")
    } else {
        format!("HTTP {code}: {excerpt}")
    }
}

fn run_gemini_api(
    config: &ProviderConfig,
    system_prompt: &str,
    user_prompt: &str,
    timeout_seconds: u64,
    env: &HashMap<String, String>,
) -> Result<Map<String, Value>, LlmRunnerError> {
    let provider = config.display_label();
    let api_key = resolve_api_key(config, env).ok_or_else(|| {
        let env_hint = config.api_key_env.as_deref().unwrap_or("GEMINI_API_KEY");
        LlmRunnerError::Config(format!(
            "{provider} needs an API key. Set {env_hint} or add \"api_key\" in {}.",
            config.config_path.display()
        ))
    })?;

    let base_url = config
        .base_url
        .as_deref()
        .unwrap_or(DEFAULT_GEMINI_API_BASE_URL)
        .trim_end_matches('/');
    let model = config.model.as_deref().unwrap_or(DEFAULT_GEMINI_MODEL);
    let url = format!("{base_url}/models/{model}:generateContent");
    let body = build_gemini_request_body(system_prompt, user_prompt);

    let text = post_json(
        provider,
        &url,
        &[("x-goog-api-key", api_key.as_str())],
        &body,
        timeout_seconds,
    )?;
    extract_gemini_api_json(provider, &text)
}

pub fn build_vertex_url(
    base_url: Option<&str>,
    project: &str,
    location: &str,
    model: &str,
) -> String {
    let host = match base_url.map(|s| s.trim_end_matches('/')).filter(|s| !s.is_empty()) {
        Some(custom) => custom.to_string(),
        None if location == "global" => "https://aiplatform.googleapis.com".to_string(),
        None => format!("https://{location}-aiplatform.googleapis.com"),
    };
    format!(
        "{host}/v1/projects/{project}/locations/{location}/publishers/google/models/{model}:generateContent"
    )
}

fn fetch_gcloud_access_token(
    config: &ProviderConfig,
    env: &HashMap<String, String>,
) -> Result<String, LlmRunnerError> {
    let provider = config.display_label();
    let home = env.get("HOME").map(String::as_str).unwrap_or("");
    let candidates = default_gcloud_binary_candidates(home);
    let gcloud = resolve_binary(
        config.gcloud_binary.as_deref(),
        "TOEFL_GCLOUD_BIN",
        "gcloud",
        env,
        is_executable_file,
        &candidates,
    )
    .ok_or_else(|| LlmRunnerError::BinaryNotFound {
        provider: "gcloud CLI".to_string(),
        hint: "Install Google Cloud SDK and run `gcloud auth application-default login` or \
               `gcloud auth login`, or configure \"access_token\" / \"api_key\" in llm.json."
            .to_string(),
    })?;

    let args = vec!["auth".to_string(), "print-access-token".to_string()];
    let output = run_subprocess(
        provider,
        &gcloud,
        &args,
        &[],
        None,
        None,
        GCLOUD_TOKEN_TIMEOUT_SECONDS,
    )?;

    if !output.status.success() {
        return Err(LlmRunnerError::ProviderError {
            provider: provider.to_string(),
            detail: format!(
                "gcloud auth print-access-token failed: {}",
                subprocess_error_detail(&output)
            ),
        });
    }

    let token = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if token.is_empty() {
        return Err(LlmRunnerError::ProviderError {
            provider: provider.to_string(),
            detail: "gcloud auth print-access-token returned an empty token".to_string(),
        });
    }
    Ok(token)
}

fn run_gemini_vertex(
    config: &ProviderConfig,
    system_prompt: &str,
    user_prompt: &str,
    timeout_seconds: u64,
    env: &HashMap<String, String>,
) -> Result<Map<String, Value>, LlmRunnerError> {
    let provider = config.display_label();
    let project = config
        .project
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| {
            LlmRunnerError::Config(format!(
                "{provider} needs a Google Cloud project. Set \"project\" in {} or \
                 TOEFL_VERTEX_PROJECT / GOOGLE_CLOUD_PROJECT.",
                config.config_path.display()
            ))
        })?;
    let location = config
        .location
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(DEFAULT_VERTEX_LOCATION);
    let model = config.model.as_deref().unwrap_or(DEFAULT_GEMINI_MODEL);

    let (header_name, header_value): (&str, String) = match config.vertex_auth {
        VertexAuth::Bearer => {
            let token = resolve_access_token(config, env).ok_or_else(|| {
                LlmRunnerError::Config(format!(
                    "{provider} auth is \"bearer\" but no access token was found. Set \
                     \"access_token\", \"access_token_env\", or GOOGLE_CLOUD_ACCESS_TOKEN."
                ))
            })?;
            ("Authorization", format!("Bearer {token}"))
        }
        VertexAuth::ApiKey => {
            let key = resolve_api_key(config, env).ok_or_else(|| {
                LlmRunnerError::Config(format!(
                    "{provider} auth is \"api_key\" but no API key was found. Set \"api_key\" or \
                     \"api_key_env\"."
                ))
            })?;
            ("x-goog-api-key", key)
        }
        VertexAuth::Gcloud => {
            let token = fetch_gcloud_access_token(config, env)?;
            ("Authorization", format!("Bearer {token}"))
        }
        VertexAuth::Auto => {
            if let Some(token) = resolve_access_token(config, env) {
                ("Authorization", format!("Bearer {token}"))
            } else if let Some(key) = resolve_api_key(config, env) {
                ("x-goog-api-key", key)
            } else {
                let token = fetch_gcloud_access_token(config, env)?;
                ("Authorization", format!("Bearer {token}"))
            }
        }
    };

    let url = build_vertex_url(config.base_url.as_deref(), project, location, model);
    let body = build_gemini_request_body(system_prompt, user_prompt);

    let text = post_json(
        provider,
        &url,
        &[(header_name, header_value.as_str())],
        &body,
        timeout_seconds,
    )?;
    extract_gemini_api_json(provider, &text)
}

// ---------------------------------------------------------------------------
// 5. OpenAI-compatible HTTP transport (Gemini OpenAI endpoint, LiteLLM, OpenRouter, local)
// ---------------------------------------------------------------------------

pub fn build_openai_request_body(model: &str, system_prompt: &str, user_prompt: &str) -> Value {
    json!({
        "model": model,
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user", "content": user_prompt }
        ],
        "response_format": { "type": "json_object" }
    })
}

pub fn extract_openai_json(
    provider: &str,
    text: &str,
) -> Result<Map<String, Value>, LlmRunnerError> {
    let payload: Map<String, Value> = match serde_json::from_str(text) {
        Ok(Value::Object(map)) => map,
        _ => {
            return Err(LlmRunnerError::UnreadableOutput {
                provider: provider.to_string(),
                stage: UnreadableStage::OuterWrapper,
                excerpt: text.chars().take(200).collect(),
            });
        }
    };

    if let Some(err_obj) = payload.get("error").and_then(Value::as_object) {
        let message = err_obj
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("unknown API error");
        return Err(LlmRunnerError::ProviderError {
            provider: provider.to_string(),
            detail: message.to_string(),
        });
    }

    let message = payload
        .get("choices")
        .and_then(Value::as_array)
        .and_then(|arr| arr.first())
        .and_then(Value::as_object)
        .and_then(|c| c.get("message"))
        .and_then(Value::as_object)
        .ok_or_else(|| LlmRunnerError::UnreadableOutput {
            provider: provider.to_string(),
            stage: UnreadableStage::InnerResult,
            excerpt: "response contained no choices[0].message".to_string(),
        })?;

    let content_str = match message.get("content") {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Array(parts)) => parts
            .iter()
            .filter_map(|p| p.as_object().and_then(|o| o.get("text")).and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join(""),
        _ => {
            return Err(LlmRunnerError::UnreadableOutput {
                provider: provider.to_string(),
                stage: UnreadableStage::InnerResult,
                excerpt: "choices[0].message.content is missing".to_string(),
            });
        }
    };

    parse_inner_json(provider, &content_str)
}

fn run_openai_compatible(
    config: &ProviderConfig,
    system_prompt: &str,
    user_prompt: &str,
    timeout_seconds: u64,
    env: &HashMap<String, String>,
) -> Result<Map<String, Value>, LlmRunnerError> {
    let provider = config.display_label();
    let base_url = config
        .base_url
        .as_deref()
        .unwrap_or(DEFAULT_OPENAI_BASE_URL)
        .trim_end_matches('/');
    let model = config.model.as_deref().unwrap_or(DEFAULT_GEMINI_MODEL);
    let url = format!("{base_url}/chat/completions");

    let api_key = resolve_api_key(config, env);
    let is_local = base_url.starts_with("http://127.0.0.1")
        || base_url.starts_with("http://localhost");
    if api_key.is_none() && !is_local {
        let env_hint = config
            .api_key_env
            .as_deref()
            .unwrap_or("TOEFL_OPENAI_API_KEY or GEMINI_API_KEY");
        return Err(LlmRunnerError::Config(format!(
            "{provider} needs an API key. Set {env_hint} or add \"api_key\" in {}.",
            config.config_path.display()
        )));
    }

    let auth_header = api_key.map(|k| format!("Bearer {k}"));
    let mut headers: Vec<(&str, &str)> = Vec::new();
    if let Some(ref auth) = auth_header {
        headers.push(("Authorization", auth.as_str()));
    }

    let body = build_openai_request_body(model, system_prompt, user_prompt);
    let text = post_json(provider, &url, &headers, &body, timeout_seconds)?;
    extract_openai_json(provider, &text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::process::Child;

    struct StubServer {
        child: Child,
        port: u16,
    }
    impl Drop for StubServer {
        fn drop(&mut self) {
            let _ = self.child.kill();
        }
    }

    fn start_stub_server(script: &str) -> StubServer {
        let mut child = Command::new("python3")
            .args(["-c", script])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .expect("failed to start python3 stub server");
        let mut line = String::new();
        BufReader::new(child.stdout.take().expect("stub server has no stdout"))
            .read_line(&mut line)
            .expect("failed to read stub server port");
        let port = line.trim().parse().expect("invalid port from stub server");
        StubServer { child, port }
    }

    fn temp_dir(prefix: &str) -> PathBuf {
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "toefl-llm-runner-{prefix}-{}-{nanos}-{}",
            std::process::id(),
            COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_executable(path: &Path, contents: &str) {
        std::fs::write(path, contents).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
    }

    #[test]
    fn gemini_api_sends_request_and_skips_thought_parts() {
        let server = start_stub_server(
            r#"
import http.server, json
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0))
        req = json.loads(self.rfile.read(n).decode())
        assert self.path == "/v1beta/models/gemini-3.8-flash:generateContent", self.path
        assert self.headers.get("x-goog-api-key") == "test-key"
        assert req["systemInstruction"]["parts"][0]["text"] == "SYS"
        assert req["contents"][0]["parts"][0]["text"] == "USER"
        assert req["generationConfig"]["responseMimeType"] == "application/json"
        out = json.dumps({
            "candidates": [{
                "content": {
                    "parts": [
                        {"text": "thinking...", "thought": True},
                        {"text": "{\"overall\": 4, \"summary\": \"Good\"}"}
                    ]
                }
            }]
        }).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)
    def log_message(self, *a): pass
s = http.server.HTTPServer(("127.0.0.1", 0), H)
print(s.server_address[1], flush=True)
s.serve_forever()
"#,
        );

        let mut cfg = ProviderConfig::default_for(
            ProviderKind::GeminiApi,
            "gemini-api",
            PathBuf::from("/tmp/llm.json"),
        );
        cfg.base_url = Some(format!("http://127.0.0.1:{}/v1beta", server.port));
        cfg.api_key = Some("test-key".to_string());

        let result = run_llm_with_env(&cfg, "SYS", "USER", 10, &HashMap::new()).unwrap();
        assert_eq!(result.get("overall"), Some(&json!(4)));
        assert_eq!(result.get("summary"), Some(&json!("Good")));
    }

    #[test]
    fn gemini_api_surfaces_http_error_message() {
        let server = start_stub_server(
            r#"
import http.server, json
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0))
        self.rfile.read(n)
        out = json.dumps({"error": {"code": 400, "message": "API key not valid"}}).encode()
        self.send_response(400)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)
    def log_message(self, *a): pass
s = http.server.HTTPServer(("127.0.0.1", 0), H)
print(s.server_address[1], flush=True)
s.serve_forever()
"#,
        );

        let mut cfg = ProviderConfig::default_for(
            ProviderKind::GeminiApi,
            "gemini-api",
            PathBuf::from("/tmp/llm.json"),
        );
        cfg.base_url = Some(format!("http://127.0.0.1:{}/v1beta", server.port));
        cfg.api_key = Some("bad-key".to_string());

        let err = run_llm_with_env(&cfg, "SYS", "USER", 10, &HashMap::new()).unwrap_err();
        match err {
            LlmRunnerError::ProviderError { detail, .. } => {
                assert!(detail.contains("400"));
                assert!(detail.contains("API key not valid"));
            }
            other => panic!("expected ProviderError, got {other:?}"),
        }
    }

    #[test]
    fn gemini_vertex_uses_gcloud_token_and_builds_global_and_regional_urls() {
        assert_eq!(
            build_vertex_url(None, "proj", "global", "gemini-3.8-flash"),
            "https://aiplatform.googleapis.com/v1/projects/proj/locations/global/publishers/google/models/gemini-3.8-flash:generateContent"
        );
        assert_eq!(
            build_vertex_url(None, "proj", "us-central1", "gemini-3.8-flash"),
            "https://us-central1-aiplatform.googleapis.com/v1/projects/proj/locations/us-central1/publishers/google/models/gemini-3.8-flash:generateContent"
        );

        let server = start_stub_server(
            r#"
import http.server, json
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0))
        self.rfile.read(n)
        assert self.path == "/v1/projects/my-proj/locations/us-central1/publishers/google/models/gemini-3.8-flash:generateContent", self.path
        assert self.headers.get("Authorization") == "Bearer fake-gcloud-token"
        out = json.dumps({
            "candidates": [{"content": {"parts": [{"text": "{\"overall\": 5}"}]}}]
        }).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)
    def log_message(self, *a): pass
s = http.server.HTTPServer(("127.0.0.1", 0), H)
print(s.server_address[1], flush=True)
s.serve_forever()
"#,
        );

        let dir = temp_dir("vertex");
        let fake_gcloud = dir.join("gcloud");
        write_executable(&fake_gcloud, "#!/bin/sh\necho fake-gcloud-token\n");

        let mut cfg = ProviderConfig::default_for(
            ProviderKind::GeminiVertex,
            "vertex",
            PathBuf::from("/tmp/llm.json"),
        );
        cfg.base_url = Some(format!("http://127.0.0.1:{}", server.port));
        cfg.project = Some("my-proj".to_string());
        cfg.location = Some("us-central1".to_string());
        cfg.vertex_auth = VertexAuth::Gcloud;
        cfg.gcloud_binary = Some(fake_gcloud.to_str().unwrap().to_string());

        let result = run_llm_with_env(&cfg, "SYS", "USER", 10, &HashMap::new()).unwrap();
        assert_eq!(result.get("overall"), Some(&json!(5)));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn openai_compatible_sends_chat_completions_and_parses_json() {
        let server = start_stub_server(
            r#"
import http.server, json
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0))
        req = json.loads(self.rfile.read(n).decode())
        assert self.path == "/v1beta/openai/chat/completions", self.path
        assert self.headers.get("Authorization") == "Bearer openai-key"
        assert req["model"] == "gemini-3.8-flash"
        assert req["messages"][0]["role"] == "system"
        assert req["messages"][1]["content"] == "USER"
        out = json.dumps({
            "choices": [{
                "message": {"content": "```json\n{\"summary\": \"Keep going\"}\n```"}
            }]
        }).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)
    def log_message(self, *a): pass
s = http.server.HTTPServer(("127.0.0.1", 0), H)
print(s.server_address[1], flush=True)
s.serve_forever()
"#,
        );

        let mut cfg = ProviderConfig::default_for(
            ProviderKind::OpenAiCompatible,
            "gemini-openai",
            PathBuf::from("/tmp/llm.json"),
        );
        cfg.base_url = Some(format!("http://127.0.0.1:{}/v1beta/openai", server.port));
        cfg.api_key = Some("openai-key".to_string());

        let result = run_llm_with_env(&cfg, "SYS", "USER", 10, &HashMap::new()).unwrap();
        assert_eq!(result.get("summary"), Some(&json!("Keep going")));
    }

    #[test]
    fn gemini_cli_sets_system_md_pipes_stdin_and_parses_json_with_noise() {
        let dir = temp_dir("gemini-cli");
        let fake_gemini = dir.join("gemini");
        write_executable(
            &fake_gemini,
            r#"#!/bin/sh
SYS=$(cat "$GEMINI_SYSTEM_MD")
USER=$(cat)
if [ "$SYS" != "SYS_PROMPT" ]; then
  echo "bad system prompt: $SYS" >&2
  exit 1
fi
if [ "$USER" != "USER_PROMPT" ]; then
  echo "bad user prompt: $USER" >&2
  exit 1
fi
echo "Loaded cached credentials."
echo '{"response": "{\"overall\": 3, \"summary\": \"Solid\"}"}'
"#,
        );

        let mut cfg = ProviderConfig::default_for(
            ProviderKind::GeminiCli,
            "gemini-cli",
            PathBuf::from("/tmp/llm.json"),
        );
        cfg.binary = Some(fake_gemini.to_str().unwrap().to_string());
        cfg.model = Some("gemini-2.5-flash".to_string());

        let result =
            run_llm_with_env(&cfg, "SYS_PROMPT", "USER_PROMPT", 10, &HashMap::new()).unwrap();
        assert_eq!(result.get("overall"), Some(&json!(3)));
        assert_eq!(result.get("summary"), Some(&json!("Solid")));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn gemini_cli_error_field_becomes_provider_error() {
        let data = br#"{"error": {"message": "Quota exceeded"}}"#;
        let err = extract_gemini_cli_json("Gemini CLI", data).unwrap_err();
        match err {
            LlmRunnerError::ProviderError { detail, .. } => assert_eq!(detail, "Quota exceeded"),
            other => panic!("expected ProviderError, got {other:?}"),
        }
    }

    #[test]
    fn agy_cli_attaches_prompt_to_print_flag_and_parses_json_envelope() {
        let args = agy_cli_arguments("HELLO", Some("gemini-3.8-flash"), 60, &[]);
        assert_eq!(args[0], "--output-format");
        assert_eq!(args[1], "json");
        assert_eq!(args.last().map(String::as_str), Some("--print=HELLO"));

        let dir = temp_dir("agy-cli");
        let fake_agy = dir.join("agy");
        write_executable(
            &fake_agy,
            r#"#!/bin/sh
FOUND=0
for arg in "$@"; do
  case "$arg" in
    --print=*)
      echo "$arg" | grep -q "SYS_PROMPT" || exit 1
      echo "$arg" | grep -q "USER_PROMPT" || exit 1
      FOUND=1
      ;;
  esac
done
[ "$FOUND" -eq 1 ] || exit 2
printf '%s\n' '{"status":"SUCCESS","response":"```json\n{\"ok\": true, \"score\": 5}\n```"}'
"#,
        );

        let mut cfg = ProviderConfig::default_for(
            ProviderKind::AgyCli,
            "agy-cli",
            PathBuf::from("/tmp/llm.json"),
        );
        cfg.binary = Some(fake_agy.to_str().unwrap().to_string());

        let result =
            run_llm_with_env(&cfg, "SYS_PROMPT", "USER_PROMPT", 10, &HashMap::new()).unwrap();
        assert_eq!(result.get("ok"), Some(&json!(true)));
        assert_eq!(result.get("score"), Some(&json!(5)));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn agy_cli_non_success_status_becomes_provider_error() {
        let data = br#"{"status":"ERROR","error":"Not authenticated"}"#;
        let err = extract_agy_cli_json("Antigravity (agy)", data).unwrap_err();
        match err {
            LlmRunnerError::ProviderError { detail, .. } => assert_eq!(detail, "Not authenticated"),
            other => panic!("expected ProviderError, got {other:?}"),
        }
    }
}
