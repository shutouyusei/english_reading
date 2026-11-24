use crate::secret_store::{
    format_keychain_ref, keychain_account, parse_keychain_ref, SecretStore, SystemSecretStore,
};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

pub const CONFIG_FILENAME: &str = "llm.json";
pub const DEFAULT_GEMINI_MODEL: &str = "gemini-3.8-flash";
pub const DEFAULT_GEMINI_API_BASE_URL: &str = "https://generativelanguage.googleapis.com/v1beta";
pub const DEFAULT_OPENAI_BASE_URL: &str = "https://generativelanguage.googleapis.com/v1beta/openai";
pub const DEFAULT_VERTEX_LOCATION: &str = "us-central1";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LlmTask {
    Grade,
    Advise,
    Generate,
}

impl LlmTask {
    pub fn key(&self) -> &'static str {
        match self {
            LlmTask::Grade => "grade",
            LlmTask::Advise => "advise",
            LlmTask::Generate => "generate",
        }
    }

    pub fn env_var(&self) -> &'static str {
        match self {
            LlmTask::Grade => "TOEFL_LLM_GRADE_PROVIDER",
            LlmTask::Advise => "TOEFL_LLM_ADVISE_PROVIDER",
            LlmTask::Generate => "TOEFL_LLM_GENERATE_PROVIDER",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProviderKind {
    ClaudeCli,
    AgyCli,
    GeminiApi,
    GeminiCli,
    GeminiVertex,
    OpenAiCompatible,
}

impl ProviderKind {
    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "claude_cli" | "claude-cli" | "claude" => Some(ProviderKind::ClaudeCli),
            "agy_cli" | "agy-cli" | "agy" | "antigravity" | "antigravity_cli"
            | "antigravity-cli" => Some(ProviderKind::AgyCli),
            "gemini_api" | "gemini-api" | "gemini" => Some(ProviderKind::GeminiApi),
            "gemini_cli" | "gemini-cli" => Some(ProviderKind::GeminiCli),
            "gemini_vertex" | "gemini-vertex" | "vertex" | "vertex_ai" | "vertex-ai" => {
                Some(ProviderKind::GeminiVertex)
            }
            "openai_compatible" | "openai-compatible" | "openai" => {
                Some(ProviderKind::OpenAiCompatible)
            }
            _ => None,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            ProviderKind::ClaudeCli => "claude_cli",
            ProviderKind::AgyCli => "agy_cli",
            ProviderKind::GeminiApi => "gemini_api",
            ProviderKind::GeminiCli => "gemini_cli",
            ProviderKind::GeminiVertex => "gemini_vertex",
            ProviderKind::OpenAiCompatible => "openai_compatible",
        }
    }

    pub fn default_label(&self) -> &'static str {
        match self {
            ProviderKind::ClaudeCli => "Claude",
            ProviderKind::AgyCli => "Antigravity (agy)",
            ProviderKind::GeminiApi => "Gemini",
            ProviderKind::GeminiCli => "Gemini CLI",
            ProviderKind::GeminiVertex => "Gemini (Vertex AI)",
            ProviderKind::OpenAiCompatible => "AI",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VertexAuth {
    Auto,
    Gcloud,
    Bearer,
    ApiKey,
}

impl VertexAuth {
    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "" | "auto" => Some(VertexAuth::Auto),
            "gcloud" => Some(VertexAuth::Gcloud),
            "bearer" | "access_token" | "token" => Some(VertexAuth::Bearer),
            "api_key" | "api-key" | "apikey" => Some(VertexAuth::ApiKey),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProviderConfig {
    pub profile: String,
    pub label: String,
    pub kind: ProviderKind,
    pub model: Option<String>,
    pub api_key: Option<String>,
    pub api_key_ref: Option<String>,
    pub api_key_env: Option<String>,
    pub base_url: Option<String>,
    pub binary: Option<String>,
    pub extra_args: Vec<String>,
    pub project: Option<String>,
    pub location: Option<String>,
    pub vertex_auth: VertexAuth,
    pub access_token: Option<String>,
    pub access_token_ref: Option<String>,
    pub access_token_env: Option<String>,
    pub gcloud_binary: Option<String>,
    pub use_system_md: bool,
    pub timeout_seconds: Option<u64>,
    pub config_path: PathBuf,
}

impl ProviderConfig {
    pub fn default_for(kind: ProviderKind, profile: impl Into<String>, config_path: PathBuf) -> Self {
        let model = match kind {
            ProviderKind::GeminiApi | ProviderKind::GeminiVertex | ProviderKind::OpenAiCompatible => {
                Some(DEFAULT_GEMINI_MODEL.to_string())
            }
            ProviderKind::ClaudeCli | ProviderKind::AgyCli | ProviderKind::GeminiCli => None,
        };
        let base_url = match kind {
            ProviderKind::GeminiApi => Some(DEFAULT_GEMINI_API_BASE_URL.to_string()),
            ProviderKind::OpenAiCompatible => Some(DEFAULT_OPENAI_BASE_URL.to_string()),
            _ => None,
        };
        let location = match kind {
            ProviderKind::GeminiVertex => Some(DEFAULT_VERTEX_LOCATION.to_string()),
            _ => None,
        };
        Self {
            profile: profile.into(),
            label: kind.default_label().to_string(),
            kind,
            model,
            api_key: None,
            api_key_ref: None,
            api_key_env: None,
            base_url,
            binary: None,
            extra_args: Vec::new(),
            project: None,
            location,
            vertex_auth: VertexAuth::Auto,
            access_token: None,
            access_token_ref: None,
            access_token_env: None,
            gcloud_binary: None,
            use_system_md: true,
            timeout_seconds: None,
            config_path,
        }
    }

    pub fn display_label(&self) -> &str {
        &self.label
    }

    pub fn to_info_json(&self) -> Value {
        json!({
            "provider": self.label,
            "profile": self.profile,
            "providerType": self.kind.as_str(),
            "model": self.model,
            "configPath": self.config_path.display().to_string(),
        })
    }

    pub fn to_config_entry_json(&self) -> Value {
        let mut map = Map::new();
        map.insert("type".to_string(), Value::String(self.kind.as_str().to_string()));
        map.insert("label".to_string(), Value::String(self.label.clone()));
        if let Some(ref model) = self.model {
            map.insert("model".to_string(), Value::String(model.clone()));
        }
        if let Some(ref api_key) = self.api_key {
            map.insert("api_key".to_string(), Value::String(api_key.clone()));
        }
        if let Some(ref api_key_ref) = self.api_key_ref {
            map.insert("api_key_ref".to_string(), Value::String(api_key_ref.clone()));
        }
        if let Some(ref api_key_env) = self.api_key_env {
            map.insert("api_key_env".to_string(), Value::String(api_key_env.clone()));
        }
        if let Some(ref base_url) = self.base_url {
            map.insert("base_url".to_string(), Value::String(base_url.clone()));
        }
        if let Some(ref binary) = self.binary {
            map.insert("binary".to_string(), Value::String(binary.clone()));
        }
        if !self.extra_args.is_empty() {
            map.insert(
                "extra_args".to_string(),
                Value::Array(self.extra_args.iter().cloned().map(Value::String).collect()),
            );
        }
        if let Some(ref project) = self.project {
            map.insert("project".to_string(), Value::String(project.clone()));
        }
        if let Some(ref location) = self.location {
            map.insert("location".to_string(), Value::String(location.clone()));
        }
        if self.kind == ProviderKind::GeminiVertex {
            let auth_str = match self.vertex_auth {
                VertexAuth::Auto => "auto",
                VertexAuth::Gcloud => "gcloud",
                VertexAuth::Bearer => "bearer",
                VertexAuth::ApiKey => "api_key",
            };
            map.insert("auth".to_string(), Value::String(auth_str.to_string()));
        }
        if let Some(ref token) = self.access_token {
            map.insert("access_token".to_string(), Value::String(token.clone()));
        }
        if let Some(ref token_ref) = self.access_token_ref {
            map.insert("access_token_ref".to_string(), Value::String(token_ref.clone()));
        }
        if let Some(ref token_env) = self.access_token_env {
            map.insert("access_token_env".to_string(), Value::String(token_env.clone()));
        }
        if let Some(ref gcloud_bin) = self.gcloud_binary {
            map.insert("gcloud_binary".to_string(), Value::String(gcloud_bin.clone()));
        }
        if self.kind == ProviderKind::GeminiCli {
            map.insert("use_system_md".to_string(), Value::Bool(self.use_system_md));
        }
        if let Some(timeout) = self.timeout_seconds {
            map.insert("timeout_seconds".to_string(), Value::from(timeout));
        }
        Value::Object(map)
    }

    /// Serializes this provider for the WebView Settings UI, stripping raw secrets
    /// (`api_key` and `access_token`) and replacing them with safe storage status metadata.
    pub fn to_redacted_ui_json(&self, env: &HashMap<String, String>) -> Value {
        let Value::Object(mut map) = self.to_config_entry_json() else {
            unreachable!()
        };
        map.remove("api_key");
        map.remove("api_key_ref");
        map.remove("access_token");
        map.remove("access_token_ref");

        let api_key_storage = if self.api_key_ref.is_some() {
            "keychain"
        } else if self.api_key.is_some() {
            "file"
        } else if resolve_env_api_key(self, env).is_some() {
            "env"
        } else {
            "none"
        };
        let access_token_storage = if self.access_token_ref.is_some() {
            "keychain"
        } else if self.access_token.is_some() {
            "file"
        } else if resolve_env_access_token(self, env).is_some() {
            "env"
        } else {
            "none"
        };

        map.insert(
            "hasStoredApiKey".to_string(),
            Value::Bool(self.api_key_ref.is_some() || self.api_key.is_some()),
        );
        map.insert(
            "apiKeyStorage".to_string(),
            Value::String(api_key_storage.to_string()),
        );
        map.insert(
            "hasStoredAccessToken".to_string(),
            Value::Bool(self.access_token_ref.is_some() || self.access_token.is_some()),
        );
        map.insert(
            "accessTokenStorage".to_string(),
            Value::String(access_token_storage.to_string()),
        );
        Value::Object(map)
    }
}

/// Built-in preset profiles shown in the in-app AI Settings UI.
pub fn default_preset_providers(config_path: &Path) -> Map<String, Value> {
    let mut map = Map::new();
    let presets = [
        ("agy-cli", ProviderKind::AgyCli, "Antigravity (agy)"),
        ("gemini-api", ProviderKind::GeminiApi, "Gemini"),
        ("claude-cli", ProviderKind::ClaudeCli, "Claude"),
    ];
    for (profile, kind, label) in presets {
        let mut cfg = ProviderConfig::default_for(kind, profile, config_path.to_path_buf());
        cfg.label = label.to_string();
        if kind == ProviderKind::GeminiApi {
            cfg.api_key_env = Some("GEMINI_API_KEY".to_string());
        }
        map.insert(profile.to_string(), cfg.to_config_entry_json());
    }
    map
}

fn default_profile_for_kind(kind: ProviderKind) -> &'static str {
    match kind {
        ProviderKind::ClaudeCli => "claude-cli",
        ProviderKind::AgyCli => "agy-cli",
        ProviderKind::GeminiApi => "gemini-api",
        ProviderKind::GeminiCli => "gemini-cli",
        ProviderKind::GeminiVertex => "gemini-vertex",
        ProviderKind::OpenAiCompatible => "gemini-openai",
    }
}

/// Parses a single provider entry JSON object into a `ProviderConfig` with env overrides applied.
pub fn parse_single_provider_config(
    profile: &str,
    entry: &Map<String, Value>,
    config_path: &Path,
    env: &HashMap<String, String>,
) -> Result<ProviderConfig, LlmConfigError> {
    let mut cfg = parse_provider_entry(profile, entry, config_path)?;
    apply_env_overrides(&mut cfg, env);
    Ok(cfg)
}

/// Loads existing parsed providers from `config_path` (best-effort, used to preserve
/// secrets that are omitted from redacted UI saves or connection tests).
pub fn load_existing_providers(config_path: &Path) -> HashMap<String, ProviderConfig> {
    let mut existing = HashMap::new();
    let Ok(text) = std::fs::read_to_string(config_path) else {
        return existing;
    };
    let Ok(Value::Object(obj)) = serde_json::from_str::<Value>(&text) else {
        return existing;
    };
    if obj.contains_key("type") && !obj.contains_key("providers") {
        if let Ok(cfg) = parse_provider_entry("default", &obj, config_path) {
            let key = default_profile_for_kind(cfg.kind).to_string();
            existing.insert(key, cfg);
        }
        return existing;
    }
    if let Some(providers) = obj.get("providers").and_then(Value::as_object) {
        for (name, val) in providers {
            if let Some(entry_obj) = val.as_object() {
                if let Ok(cfg) = parse_provider_entry(name, entry_obj, config_path) {
                    existing.insert(name.clone(), cfg);
                }
            }
        }
    }
    existing
}

/// Loads the configuration state for the in-app Settings UI, merging saved profiles with
/// the built-in presets. Raw secrets (`api_key`, `access_token`) are NEVER sent to the UI.
pub fn load_editable_settings(
    data_dir: &Path,
    env: &HashMap<String, String>,
) -> Value {
    load_editable_settings_with_store(data_dir, env, &SystemSecretStore)
}

pub fn load_editable_settings_with_store(
    data_dir: &Path,
    env: &HashMap<String, String>,
    store: &dyn SecretStore,
) -> Value {
    let (config_path, _) = resolve_config_path(data_dir, env);
    let mut parsed_providers: HashMap<String, ProviderConfig> = HashMap::new();
    for (name, val) in default_preset_providers(&config_path) {
        if let Some(obj) = val.as_object() {
            if let Ok(cfg) = parse_provider_entry(&name, obj, &config_path) {
                parsed_providers.insert(name, cfg);
            }
        }
    }

    let mut active = "claude-cli".to_string();
    let mut task_grade = String::new();
    let mut task_advise = String::new();
    let mut task_generate = String::new();
    let mut config_error: Option<String> = None;
    let exists = config_path.exists();

    if exists {
        match std::fs::read_to_string(&config_path) {
            Ok(text) => match serde_json::from_str::<Value>(&text) {
                Ok(Value::Object(obj)) => {
                    if obj.contains_key("type") && !obj.contains_key("providers") {
                        match parse_provider_entry("default", &obj, &config_path) {
                            Ok(cfg) => {
                                let key = default_profile_for_kind(cfg.kind).to_string();
                                parsed_providers.insert(key.clone(), cfg);
                                active = key;
                            }
                            Err(err) => config_error = Some(err.user_message()),
                        }
                    } else {
                        if let Some(a) = obj.get("active").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
                            active = a.trim().to_string();
                        }
                        if let Some(tasks) = obj.get("tasks").and_then(Value::as_object) {
                            if let Some(g) = tasks.get("grade").and_then(Value::as_str) {
                                task_grade = g.trim().to_string();
                            }
                            if let Some(a) = tasks.get("advise").and_then(Value::as_str) {
                                task_advise = a.trim().to_string();
                            }
                            if let Some(gen) = tasks.get("generate").and_then(Value::as_str) {
                                task_generate = gen.trim().to_string();
                            }
                        }
                        if let Some(saved_providers) = obj.get("providers").and_then(Value::as_object) {
                            for (name, val) in saved_providers {
                                if let Some(entry_obj) = val.as_object() {
                                    match parse_provider_entry(name, entry_obj, &config_path) {
                                        Ok(cfg) => {
                                            parsed_providers.insert(name.clone(), cfg);
                                        }
                                        Err(err) => {
                                            if config_error.is_none() {
                                                config_error = Some(err.user_message());
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        if !parsed_providers.contains_key(&active) {
                            if let Some(kind) = ProviderKind::parse(&active) {
                                active = default_profile_for_kind(kind).to_string();
                            }
                        }
                    }
                }
                Ok(_) => {
                    config_error = Some(format!(
                        "{} must contain a JSON object",
                        config_path.display()
                    ));
                }
                Err(e) => {
                    config_error = Some(format!(
                        "LLM config file {} is not valid JSON: {e}",
                        config_path.display()
                    ));
                }
            },
            Err(e) => {
                config_error = Some(format!(
                    "Could not read LLM config file {}: {e}",
                    config_path.display()
                ));
            }
        }
    }

    let mut ui_providers = Map::new();
    for (name, cfg) in &parsed_providers {
        ui_providers.insert(name.clone(), cfg.to_redacted_ui_json(env));
    }

    let resolved_grade = resolve_provider_config(data_dir, LlmTask::Grade, env)
        .map(|c| c.to_info_json())
        .unwrap_or(Value::Null);
    let resolved_advise = resolve_provider_config(data_dir, LlmTask::Advise, env)
        .map(|c| c.to_info_json())
        .unwrap_or(Value::Null);
    let resolved_generate = resolve_provider_config(data_dir, LlmTask::Generate, env)
        .map(|c| c.to_info_json())
        .unwrap_or(Value::Null);

    json!({
        "configPath": config_path.display().to_string(),
        "exists": exists,
        "keychainAvailable": store.is_available(),
        "active": active,
        "tasks": {
            "grade": task_grade,
            "advise": task_advise,
            "generate": task_generate,
        },
        "providers": Value::Object(ui_providers),
        "configError": config_error,
        "resolved": {
            "grade": resolved_grade,
            "advise": resolved_advise,
            "generate": resolved_generate,
        },
        "env": {
            "provider": non_empty_env(env, "TOEFL_LLM_PROVIDER"),
            "gradeProvider": non_empty_env(env, "TOEFL_LLM_GRADE_PROVIDER"),
            "adviseProvider": non_empty_env(env, "TOEFL_LLM_ADVISE_PROVIDER"),
            "generateProvider": non_empty_env(env, "TOEFL_LLM_GENERATE_PROVIDER"),
            "model": non_empty_env(env, "TOEFL_LLM_MODEL").or_else(|| non_empty_env(env, "TOEFL_GEMINI_MODEL")),
            "hasGeminiApiKey": non_empty_env(env, "GEMINI_API_KEY").is_some() || non_empty_env(env, "GOOGLE_API_KEY").is_some(),
        }
    })
}

/// Validates and atomically writes `llm.json`. On macOS, API keys and access tokens are
/// stored encrypted in the macOS Keychain and referenced via `api_key_ref` / `access_token_ref`
/// instead of being written in plaintext to `llm.json`.
pub fn save_settings_file(
    data_dir: &Path,
    env: &HashMap<String, String>,
    active: &str,
    tasks: &Map<String, Value>,
    providers: &Map<String, Value>,
) -> Result<PathBuf, LlmConfigError> {
    save_settings_file_with_store(data_dir, env, &SystemSecretStore, active, tasks, providers)
}

pub fn save_settings_file_with_store(
    data_dir: &Path,
    env: &HashMap<String, String>,
    store: &dyn SecretStore,
    active: &str,
    tasks: &Map<String, Value>,
    providers: &Map<String, Value>,
) -> Result<PathBuf, LlmConfigError> {
    let (config_path, _) = resolve_config_path(data_dir, env);
    let active = active.trim();
    if active.is_empty() {
        return Err(LlmConfigError::InvalidConfig(
            "an active provider profile must be selected".to_string(),
        ));
    }

    let existing_providers = load_existing_providers(&config_path);

    let mut clean_providers = Map::new();
    for (name, val) in providers {
        let entry_obj = val.as_object().ok_or_else(|| {
            LlmConfigError::InvalidConfig(format!("provider \"{name}\" must be a JSON object"))
        })?;
        let mut parsed = parse_provider_entry(name, entry_obj, &config_path)?;
        let prev = existing_providers.get(name);

        // Handle API key: clear, save new (preferring Keychain), or preserve existing.
        let clear_api_key = entry_obj
            .get("clear_api_key")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        if clear_api_key {
            if let Some(acct) = prev
                .and_then(|p| p.api_key_ref.as_deref())
                .and_then(parse_keychain_ref)
            {
                let _ = store.delete(acct);
            }
            parsed.api_key = None;
            parsed.api_key_ref = None;
        } else if let Some(new_key) = parsed.api_key.clone() {
            if store.is_available() {
                let acct = keychain_account(name, "api_key");
                store
                    .set(&acct, &new_key)
                    .map_err(|e| LlmConfigError::InvalidConfig(format!("Keychain error: {e}")))?;
                parsed.api_key = None;
                parsed.api_key_ref = Some(format_keychain_ref(&acct));
            } else {
                parsed.api_key_ref = None;
            }
        } else if parsed.api_key_ref.is_none() {
            if let Some(prev_cfg) = prev {
                parsed.api_key = prev_cfg.api_key.clone();
                parsed.api_key_ref = prev_cfg.api_key_ref.clone();
            }
        }

        // Handle access token: clear, save new (preferring Keychain), or preserve existing.
        let clear_access_token = entry_obj
            .get("clear_access_token")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        if clear_access_token {
            if let Some(acct) = prev
                .and_then(|p| p.access_token_ref.as_deref())
                .and_then(parse_keychain_ref)
            {
                let _ = store.delete(acct);
            }
            parsed.access_token = None;
            parsed.access_token_ref = None;
        } else if let Some(new_token) = parsed.access_token.clone() {
            if store.is_available() {
                let acct = keychain_account(name, "access_token");
                store
                    .set(&acct, &new_token)
                    .map_err(|e| LlmConfigError::InvalidConfig(format!("Keychain error: {e}")))?;
                parsed.access_token = None;
                parsed.access_token_ref = Some(format_keychain_ref(&acct));
            } else {
                parsed.access_token_ref = None;
            }
        } else if parsed.access_token_ref.is_none() {
            if let Some(prev_cfg) = prev {
                parsed.access_token = prev_cfg.access_token.clone();
                parsed.access_token_ref = prev_cfg.access_token_ref.clone();
            }
        }

        clean_providers.insert(name.clone(), parsed.to_config_entry_json());
    }

    if !clean_providers.contains_key(active) && ProviderKind::parse(active).is_none() {
        let mut available: Vec<String> = clean_providers.keys().cloned().collect();
        available.sort();
        return Err(LlmConfigError::UnknownProvider {
            requested: active.to_string(),
            available,
        });
    }

    let mut clean_tasks = Map::new();
    for task_key in ["grade", "advise", "generate"] {
        if let Some(target) = tasks
            .get(task_key)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if !clean_providers.contains_key(target) && ProviderKind::parse(target).is_none() {
                let mut available: Vec<String> = clean_providers.keys().cloned().collect();
                available.sort();
                return Err(LlmConfigError::UnknownProvider {
                    requested: target.to_string(),
                    available,
                });
            }
            clean_tasks.insert(task_key.to_string(), Value::String(target.to_string()));
        }
    }

    let mut doc = Map::new();
    doc.insert("active".to_string(), Value::String(active.to_string()));
    if !clean_tasks.is_empty() {
        doc.insert("tasks".to_string(), Value::Object(clean_tasks));
    }
    doc.insert("providers".to_string(), Value::Object(clean_providers));

    let serialized = serde_json::to_string_pretty(&Value::Object(doc))
        .map_err(|e| LlmConfigError::InvalidConfig(e.to_string()))?
        + "\n";

    if let Some(parent) = config_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| LlmConfigError::FileRead {
            path: config_path.clone(),
            detail: e.to_string(),
        })?;
    }

    let tmp_path = config_path.with_extension(format!("json.tmp.{}", std::process::id()));
    std::fs::write(&tmp_path, serialized.as_bytes()).map_err(|e| LlmConfigError::FileRead {
        path: config_path.clone(),
        detail: e.to_string(),
    })?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp_path, std::fs::Permissions::from_mode(0o600));
    }
    std::fs::rename(&tmp_path, &config_path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp_path);
        LlmConfigError::FileRead {
            path: config_path.clone(),
            detail: e.to_string(),
        }
    })?;

    Ok(config_path)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LlmConfigError {
    FileRead { path: PathBuf, detail: String },
    InvalidJson { path: PathBuf, detail: String },
    InvalidConfig(String),
    UnknownProvider { requested: String, available: Vec<String> },
}

impl LlmConfigError {
    pub fn user_message(&self) -> String {
        match self {
            LlmConfigError::FileRead { path, detail } => {
                format!(
                    "Could not read LLM config file {}: {detail}",
                    path.display()
                )
            }
            LlmConfigError::InvalidJson { path, detail } => {
                format!(
                    "LLM config file {} is not valid JSON: {detail}",
                    path.display()
                )
            }
            LlmConfigError::InvalidConfig(detail) => {
                format!("Invalid LLM configuration: {detail}")
            }
            LlmConfigError::UnknownProvider {
                requested,
                available,
            } => {
                let mut hints = vec![
                    "claude_cli",
                    "agy_cli",
                    "gemini_api",
                    "gemini_cli",
                    "gemini_vertex",
                    "openai_compatible",
                ]
                .into_iter()
                .map(String::from)
                .collect::<Vec<_>>();
                for name in available {
                    if !hints.contains(name) {
                        hints.push(name.clone());
                    }
                }
                format!(
                    "Unknown LLM provider \"{requested}\". Available providers: {}.",
                    hints.join(", ")
                )
            }
        }
    }
}

/// Resolves the config file path and whether its presence is required.
/// If `TOEFL_LLM_CONFIG` is set and non-empty, it is required (missing file is an error).
/// Otherwise `<data_dir>/llm.json` is used if it exists.
pub fn resolve_config_path(
    data_dir: &Path,
    env: &HashMap<String, String>,
) -> (PathBuf, bool) {
    if let Some(explicit) = non_empty_env(env, "TOEFL_LLM_CONFIG") {
        return (PathBuf::from(explicit), true);
    }
    (data_dir.join(CONFIG_FILENAME), false)
}

/// Loads and resolves the active `ProviderConfig` for the given task.
/// Precedence for selecting which provider profile/type to use:
///   1. Task env var (`TOEFL_LLM_GRADE_PROVIDER` or `TOEFL_LLM_ADVISE_PROVIDER`)
///   2. Global env var (`TOEFL_LLM_PROVIDER`)
///   3. Task entry in `llm.json` (`tasks.grade` / `tasks.advise`)
///   4. `active` in `llm.json` (or flat top-level `{ "type": "..." }`)
///   5. Default fallback: `claude_cli`
pub fn resolve_provider_config(
    data_dir: &Path,
    task: LlmTask,
    env: &HashMap<String, String>,
) -> Result<ProviderConfig, LlmConfigError> {
    let (config_path, required) = resolve_config_path(data_dir, env);

    let root_obj: Option<Map<String, Value>> = if config_path.exists() {
        let text = std::fs::read_to_string(&config_path).map_err(|e| LlmConfigError::FileRead {
            path: config_path.clone(),
            detail: e.to_string(),
        })?;
        let value: Value = serde_json::from_str(&text).map_err(|e| LlmConfigError::InvalidJson {
            path: config_path.clone(),
            detail: e.to_string(),
        })?;
        match value {
            Value::Object(map) => Some(map),
            _ => {
                return Err(LlmConfigError::InvalidConfig(format!(
                    "{} must contain a JSON object",
                    config_path.display()
                )));
            }
        }
    } else if required {
        return Err(LlmConfigError::FileRead {
            path: config_path,
            detail: "file does not exist (set via TOEFL_LLM_CONFIG)".to_string(),
        });
    } else {
        None
    };

    let mut config = match root_obj {
        Some(obj) => resolve_from_config_object(&obj, task, env, &config_path)?,
        None => resolve_without_config_file(task, env, &config_path)?,
    };

    apply_env_overrides(&mut config, env);
    Ok(config)
}

fn resolve_without_config_file(
    task: LlmTask,
    env: &HashMap<String, String>,
    config_path: &Path,
) -> Result<ProviderConfig, LlmConfigError> {
    let requested = non_empty_env(env, task.env_var())
        .or_else(|| non_empty_env(env, "TOEFL_LLM_PROVIDER"));

    match requested {
        None => Ok(ProviderConfig::default_for(
            ProviderKind::ClaudeCli,
            "claude_cli",
            config_path.to_path_buf(),
        )),
        Some(name) => {
            let kind = ProviderKind::parse(name).ok_or_else(|| LlmConfigError::UnknownProvider {
                requested: name.to_string(),
                available: Vec::new(),
            })?;
            Ok(ProviderConfig::default_for(
                kind,
                name,
                config_path.to_path_buf(),
            ))
        }
    }
}

fn resolve_from_config_object(
    obj: &Map<String, Value>,
    task: LlmTask,
    env: &HashMap<String, String>,
    config_path: &Path,
) -> Result<ProviderConfig, LlmConfigError> {
    let env_override = non_empty_env(env, task.env_var())
        .or_else(|| non_empty_env(env, "TOEFL_LLM_PROVIDER"));

    // Flat shorthand: top-level object has a "type" field and no "providers" map.
    if obj.contains_key("type") && !obj.contains_key("providers") {
        if let Some(requested) = env_override {
            let kind = ProviderKind::parse(requested).ok_or_else(|| {
                LlmConfigError::UnknownProvider {
                    requested: requested.to_string(),
                    available: Vec::new(),
                }
            })?;
            return Ok(ProviderConfig::default_for(
                kind,
                requested,
                config_path.to_path_buf(),
            ));
        }
        return parse_provider_entry("default", obj, config_path);
    }

    let providers_map = match obj.get("providers") {
        Some(Value::Object(map)) => map,
        Some(_) => {
            return Err(LlmConfigError::InvalidConfig(
                "\"providers\" must be a JSON object".to_string(),
            ));
        }
        None => {
            // No "providers" and no "type": treat as empty config with optional active/env selector.
            static EMPTY: std::sync::OnceLock<Map<String, Value>> = std::sync::OnceLock::new();
            EMPTY.get_or_init(Map::new)
        }
    };

    let task_profile = obj
        .get("tasks")
        .and_then(Value::as_object)
        .and_then(|tasks| tasks.get(task.key()))
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty());

    let active_profile = obj
        .get("active")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty());

    let selected = env_override.or(task_profile).or(active_profile);

    match selected {
        None => Ok(ProviderConfig::default_for(
            ProviderKind::ClaudeCli,
            "claude_cli",
            config_path.to_path_buf(),
        )),
        Some(name) => {
            if let Some(entry_value) = providers_map.get(name) {
                let entry_obj = entry_value.as_object().ok_or_else(|| {
                    LlmConfigError::InvalidConfig(format!(
                        "provider \"{name}\" must be a JSON object"
                    ))
                })?;
                return parse_provider_entry(name, entry_obj, config_path);
            }
            if let Some(kind) = ProviderKind::parse(name) {
                return Ok(ProviderConfig::default_for(
                    kind,
                    name,
                    config_path.to_path_buf(),
                ));
            }
            let mut available: Vec<String> = providers_map.keys().cloned().collect();
            available.sort();
            Err(LlmConfigError::UnknownProvider {
                requested: name.to_string(),
                available,
            })
        }
    }
}

fn parse_provider_entry(
    profile: &str,
    entry: &Map<String, Value>,
    config_path: &Path,
) -> Result<ProviderConfig, LlmConfigError> {
    let type_str = entry
        .get("type")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| {
            LlmConfigError::InvalidConfig(format!(
                "provider \"{profile}\" is missing a \"type\" field"
            ))
        })?;

    let kind = ProviderKind::parse(type_str).ok_or_else(|| {
        LlmConfigError::InvalidConfig(format!(
            "provider \"{profile}\" has unknown type \"{type_str}\" \
             (expected claude_cli, gemini_api, gemini_cli, gemini_vertex, or openai_compatible)"
        ))
    })?;

    let mut cfg = ProviderConfig::default_for(kind, profile, config_path.to_path_buf());

    if let Some(label) = non_empty_str(entry, "label") {
        cfg.label = label;
    }
    if let Some(model) = non_empty_str(entry, "model") {
        cfg.model = Some(model);
    }
    if let Some(api_key) = non_empty_str(entry, "api_key") {
        cfg.api_key = Some(api_key);
    }
    if let Some(api_key_ref) = non_empty_str(entry, "api_key_ref") {
        cfg.api_key_ref = Some(api_key_ref);
    }
    if let Some(api_key_env) = non_empty_str(entry, "api_key_env") {
        cfg.api_key_env = Some(api_key_env);
    }
    if let Some(base_url) = non_empty_str(entry, "base_url") {
        cfg.base_url = Some(base_url);
    }
    if let Some(binary) = non_empty_str(entry, "binary") {
        cfg.binary = Some(binary);
    }
    if let Some(args_val) = entry.get("extra_args") {
        let Some(arr) = args_val.as_array() else {
            return Err(LlmConfigError::InvalidConfig(format!(
                "provider \"{profile}\": \"extra_args\" must be an array of strings"
            )));
        };
        let mut args = Vec::with_capacity(arr.len());
        for item in arr {
            let Some(s) = item.as_str() else {
                return Err(LlmConfigError::InvalidConfig(format!(
                    "provider \"{profile}\": \"extra_args\" entries must be strings"
                )));
            };
            args.push(s.to_string());
        }
        cfg.extra_args = args;
    }
    if let Some(project) = non_empty_str(entry, "project") {
        cfg.project = Some(project);
    }
    if let Some(location) = non_empty_str(entry, "location") {
        cfg.location = Some(location);
    }
    if let Some(auth_str) = non_empty_str(entry, "auth") {
        cfg.vertex_auth = VertexAuth::parse(&auth_str).ok_or_else(|| {
            LlmConfigError::InvalidConfig(format!(
                "provider \"{profile}\" has unknown vertex auth \"{auth_str}\" \
                 (expected auto, gcloud, bearer, or api_key)"
            ))
        })?;
    }
    if let Some(token) = non_empty_str(entry, "access_token") {
        cfg.access_token = Some(token);
    }
    if let Some(token_ref) = non_empty_str(entry, "access_token_ref") {
        cfg.access_token_ref = Some(token_ref);
    }
    if let Some(token_env) = non_empty_str(entry, "access_token_env") {
        cfg.access_token_env = Some(token_env);
    }
    if let Some(gcloud_bin) = non_empty_str(entry, "gcloud_binary") {
        cfg.gcloud_binary = Some(gcloud_bin);
    }
    if let Some(use_system_md) = entry.get("use_system_md").and_then(Value::as_bool) {
        cfg.use_system_md = use_system_md;
    }
    if let Some(timeout_val) = entry.get("timeout_seconds") {
        let Some(secs) = timeout_val.as_u64().filter(|&n| n > 0) else {
            return Err(LlmConfigError::InvalidConfig(format!(
                "provider \"{profile}\": \"timeout_seconds\" must be a positive integer"
            )));
        };
        cfg.timeout_seconds = Some(secs);
    }

    Ok(cfg)
}

fn apply_env_overrides(cfg: &mut ProviderConfig, env: &HashMap<String, String>) {
    if let Some(model) = non_empty_env(env, "TOEFL_LLM_MODEL") {
        cfg.model = Some(model.to_string());
    } else if matches!(
        cfg.kind,
        ProviderKind::GeminiApi | ProviderKind::GeminiCli | ProviderKind::GeminiVertex
    ) {
        if let Some(model) = non_empty_env(env, "TOEFL_GEMINI_MODEL") {
            cfg.model = Some(model.to_string());
        }
    }

    match cfg.kind {
        ProviderKind::GeminiVertex => {
            if cfg.project.is_none() {
                if let Some(project) = non_empty_env(env, "TOEFL_VERTEX_PROJECT")
                    .or_else(|| non_empty_env(env, "GOOGLE_CLOUD_PROJECT"))
                {
                    cfg.project = Some(project.to_string());
                }
            }
            if let Some(location) = non_empty_env(env, "TOEFL_VERTEX_LOCATION")
                .or_else(|| non_empty_env(env, "GOOGLE_CLOUD_LOCATION"))
            {
                if cfg.location.as_deref() == Some(DEFAULT_VERTEX_LOCATION) || cfg.location.is_none() {
                    cfg.location = Some(location.to_string());
                }
            }
        }
        ProviderKind::OpenAiCompatible => {
            if let Some(base_url) = non_empty_env(env, "TOEFL_OPENAI_BASE_URL") {
                if cfg.base_url.as_deref() == Some(DEFAULT_OPENAI_BASE_URL) || cfg.base_url.is_none() {
                    cfg.base_url = Some(base_url.to_string());
                }
            }
        }
        _ => {}
    }
}

fn resolve_env_api_key(
    cfg: &ProviderConfig,
    env: &HashMap<String, String>,
) -> Option<String> {
    if let Some(ref env_name) = cfg.api_key_env {
        return non_empty_env(env, env_name).map(|s| s.trim().to_string());
    }
    match cfg.kind {
        ProviderKind::GeminiApi => non_empty_env(env, "GEMINI_API_KEY")
            .or_else(|| non_empty_env(env, "GOOGLE_API_KEY"))
            .map(|s| s.trim().to_string()),
        ProviderKind::GeminiVertex => non_empty_env(env, "VERTEX_API_KEY")
            .or_else(|| non_empty_env(env, "GOOGLE_API_KEY"))
            .map(|s| s.trim().to_string()),
        ProviderKind::OpenAiCompatible => non_empty_env(env, "TOEFL_OPENAI_API_KEY")
            .or_else(|| non_empty_env(env, "GEMINI_API_KEY"))
            .or_else(|| non_empty_env(env, "OPENAI_API_KEY"))
            .map(|s| s.trim().to_string()),
        _ => None,
    }
}

fn resolve_env_access_token(
    cfg: &ProviderConfig,
    env: &HashMap<String, String>,
) -> Option<String> {
    if let Some(ref env_name) = cfg.access_token_env {
        return non_empty_env(env, env_name).map(|s| s.trim().to_string());
    }
    non_empty_env(env, "GOOGLE_CLOUD_ACCESS_TOKEN").map(|s| s.trim().to_string())
}

/// Resolves an API key from config `api_key`, Keychain `api_key_ref`, `api_key_env`, or defaults.
pub fn resolve_api_key(
    cfg: &ProviderConfig,
    env: &HashMap<String, String>,
) -> Option<String> {
    resolve_api_key_with_store(cfg, env, &SystemSecretStore)
}

pub fn resolve_api_key_with_store(
    cfg: &ProviderConfig,
    env: &HashMap<String, String>,
    store: &dyn SecretStore,
) -> Option<String> {
    if let Some(ref key) = cfg.api_key {
        if !key.trim().is_empty() {
            return Some(key.trim().to_string());
        }
    }
    if let Some(acct) = cfg.api_key_ref.as_deref().and_then(parse_keychain_ref) {
        if let Ok(Some(secret)) = store.get(acct) {
            if !secret.trim().is_empty() {
                return Some(secret.trim().to_string());
            }
        }
    }
    resolve_env_api_key(cfg, env)
}

/// Resolves a bearer access token for Vertex AI from config, Keychain ref, or env.
pub fn resolve_access_token(
    cfg: &ProviderConfig,
    env: &HashMap<String, String>,
) -> Option<String> {
    resolve_access_token_with_store(cfg, env, &SystemSecretStore)
}

pub fn resolve_access_token_with_store(
    cfg: &ProviderConfig,
    env: &HashMap<String, String>,
    store: &dyn SecretStore,
) -> Option<String> {
    if let Some(ref token) = cfg.access_token {
        if !token.trim().is_empty() {
            return Some(token.trim().to_string());
        }
    }
    if let Some(acct) = cfg.access_token_ref.as_deref().and_then(parse_keychain_ref) {
        if let Ok(Some(secret)) = store.get(acct) {
            if !secret.trim().is_empty() {
                return Some(secret.trim().to_string());
            }
        }
    }
    resolve_env_access_token(cfg, env)
}

fn non_empty_str(map: &Map<String, Value>, key: &str) -> Option<String> {
    map.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
}

pub(crate) fn non_empty_env<'a>(env: &'a HashMap<String, String>, key: &str) -> Option<&'a str> {
    env.get(key).map(String::as_str).filter(|s| !s.trim().is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir() -> PathBuf {
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "toefl-llm-config-test-{}-{nanos}-{}",
            std::process::id(),
            COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn env_of(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect()
    }

    #[test]
    fn defaults_to_claude_cli_when_no_config_file_exists() {
        let dir = temp_dir();
        let cfg = resolve_provider_config(&dir, LlmTask::Grade, &HashMap::new()).unwrap();
        assert_eq!(cfg.kind, ProviderKind::ClaudeCli);
        assert_eq!(cfg.label, "Claude");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn env_var_selects_builtin_gemini_without_config_file() {
        let dir = temp_dir();
        let env = env_of(&[
            ("TOEFL_LLM_PROVIDER", "gemini_api"),
            ("TOEFL_GEMINI_MODEL", "gemini-2.5-pro"),
            ("GEMINI_API_KEY", "secret-key"),
        ]);
        let cfg = resolve_provider_config(&dir, LlmTask::Advise, &env).unwrap();
        assert_eq!(cfg.kind, ProviderKind::GeminiApi);
        assert_eq!(cfg.model.as_deref(), Some("gemini-2.5-pro"));
        assert_eq!(resolve_api_key(&cfg, &env).as_deref(), Some("secret-key"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn multi_provider_config_supports_active_tasks_and_env_override() {
        let dir = temp_dir();
        std::fs::write(
            dir.join(CONFIG_FILENAME),
            r#"{
              "active": "my-gemini-api",
              "tasks": {
                "advise": "my-gemini-cli"
              },
              "providers": {
                "my-gemini-api": {
                  "type": "gemini_api",
                  "label": "Gemini 2.5 Pro",
                  "model": "gemini-2.5-pro",
                  "api_key_env": "CUSTOM_GEMINI_KEY"
                },
                "my-gemini-cli": {
                  "type": "gemini_cli",
                  "label": "Local Gemini",
                  "model": "gemini-2.5-flash",
                  "extra_args": ["--sandbox"]
                },
                "my-vertex": {
                  "type": "gemini_vertex",
                  "project": "demo-proj",
                  "location": "global",
                  "auth": "gcloud"
                }
              }
            }"#,
        )
        .unwrap();

        let grade_cfg = resolve_provider_config(&dir, LlmTask::Grade, &HashMap::new()).unwrap();
        assert_eq!(grade_cfg.profile, "my-gemini-api");
        assert_eq!(grade_cfg.kind, ProviderKind::GeminiApi);
        assert_eq!(grade_cfg.label, "Gemini 2.5 Pro");
        assert_eq!(grade_cfg.model.as_deref(), Some("gemini-2.5-pro"));

        let advise_cfg = resolve_provider_config(&dir, LlmTask::Advise, &HashMap::new()).unwrap();
        assert_eq!(advise_cfg.profile, "my-gemini-cli");
        assert_eq!(advise_cfg.kind, ProviderKind::GeminiCli);
        assert_eq!(advise_cfg.label, "Local Gemini");
        assert_eq!(advise_cfg.extra_args, vec!["--sandbox"]);

        let env = env_of(&[("TOEFL_LLM_PROVIDER", "my-vertex")]);
        let vertex_cfg = resolve_provider_config(&dir, LlmTask::Grade, &env).unwrap();
        assert_eq!(vertex_cfg.kind, ProviderKind::GeminiVertex);
        assert_eq!(vertex_cfg.project.as_deref(), Some("demo-proj"));
        assert_eq!(vertex_cfg.location.as_deref(), Some("global"));
        assert_eq!(vertex_cfg.vertex_auth, VertexAuth::Gcloud);

        let task_env = env_of(&[
            ("TOEFL_LLM_PROVIDER", "my-vertex"),
            ("TOEFL_LLM_ADVISE_PROVIDER", "claude_cli"),
        ]);
        let overridden = resolve_provider_config(&dir, LlmTask::Advise, &task_env).unwrap();
        assert_eq!(overridden.kind, ProviderKind::ClaudeCli);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn flat_single_provider_config_is_supported() {
        let dir = temp_dir();
        std::fs::write(
            dir.join(CONFIG_FILENAME),
            r#"{"type": "openai_compatible", "model": "gemini-2.5-flash", "api_key": "k123"}"#,
        )
        .unwrap();
        let cfg = resolve_provider_config(&dir, LlmTask::Grade, &HashMap::new()).unwrap();
        assert_eq!(cfg.kind, ProviderKind::OpenAiCompatible);
        assert_eq!(cfg.base_url.as_deref(), Some(DEFAULT_OPENAI_BASE_URL));
        assert_eq!(resolve_api_key(&cfg, &HashMap::new()).as_deref(), Some("k123"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_explicit_config_path_returns_error() {
        let dir = temp_dir();
        let env = env_of(&[("TOEFL_LLM_CONFIG", "/nonexistent/path/llm.json")]);
        let err = resolve_provider_config(&dir, LlmTask::Grade, &env).unwrap_err();
        assert!(matches!(err, LlmConfigError::FileRead { .. }));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn unknown_profile_returns_clear_error() {
        let dir = temp_dir();
        std::fs::write(
            dir.join(CONFIG_FILENAME),
            r#"{"active": "missing", "providers": {"gemini-api": {"type": "gemini_api"}}}"#,
        )
        .unwrap();
        let err = resolve_provider_config(&dir, LlmTask::Grade, &HashMap::new()).unwrap_err();
        match err {
            LlmConfigError::UnknownProvider { requested, available } => {
                assert_eq!(requested, "missing");
                assert_eq!(available, vec!["gemini-api"]);
            }
            other => panic!("expected UnknownProvider, got {other:?}"),
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn editable_settings_merges_flat_config_into_presets_and_redacts_secrets() {
        let dir = temp_dir();
        std::fs::write(
            dir.join(CONFIG_FILENAME),
            r#"{"type": "gemini_api", "model": "gemini-2.5-pro", "api_key": "abc-secret"}"#,
        )
        .unwrap();
        let state = load_editable_settings(&dir, &HashMap::new());
        assert_eq!(state["exists"], json!(true));
        assert_eq!(state["active"], json!("gemini-api"));
        assert_eq!(state["providers"]["gemini-api"]["model"], json!("gemini-2.5-pro"));
        // Secret must never be sent back to the WebView.
        assert!(state["providers"]["gemini-api"].get("api_key").is_none());
        assert_eq!(state["providers"]["gemini-api"]["hasStoredApiKey"], json!(true));
        assert_eq!(state["providers"]["gemini-api"]["apiKeyStorage"], json!("file"));
        assert!(state["providers"].get("agy-cli").is_some());
        assert!(state["providers"].get("claude-cli").is_some());
        assert_eq!(state["providers"].as_object().unwrap().len(), 3);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn keychain_save_keeps_plaintext_out_of_llm_json_and_supports_preserve_and_clear() {
        use std::cell::RefCell;

        struct MockKeychain(RefCell<HashMap<String, String>>);
        impl SecretStore for MockKeychain {
            fn is_available(&self) -> bool {
                true
            }
            fn get(&self, account: &str) -> Result<Option<String>, String> {
                Ok(self.0.borrow().get(account).cloned())
            }
            fn set(&self, account: &str, secret: &str) -> Result<(), String> {
                self.0.borrow_mut().insert(account.to_string(), secret.to_string());
                Ok(())
            }
            fn delete(&self, account: &str) -> Result<(), String> {
                self.0.borrow_mut().remove(account);
                Ok(())
            }
        }

        let dir = temp_dir();
        let store = MockKeychain(RefCell::new(HashMap::new()));
        let env = HashMap::new();

        let providers = json!({
            "gemini-api": {
                "type": "gemini_api",
                "model": "gemini-2.5-flash",
                "api_key": "super-secret-key"
            }
        });
        save_settings_file_with_store(
            &dir,
            &env,
            &store,
            "gemini-api",
            &Map::new(),
            providers.as_object().unwrap(),
        )
        .unwrap();

        // Plaintext secret must NOT appear in llm.json.
        let raw_file = std::fs::read_to_string(dir.join(CONFIG_FILENAME)).unwrap();
        assert!(!raw_file.contains("super-secret-key"), "raw_file={raw_file}");
        assert!(raw_file.contains("keychain:gemini-api:api_key"), "raw_file={raw_file}");

        // Resolving via the store returns the secret.
        let cfg = resolve_provider_config(&dir, LlmTask::Grade, &env).unwrap();
        assert_eq!(
            resolve_api_key_with_store(&cfg, &env, &store).as_deref(),
            Some("super-secret-key")
        );

        // Editable UI state reports keychain storage without exposing the key.
        let ui = load_editable_settings_with_store(&dir, &env, &store);
        assert!(ui["providers"]["gemini-api"].get("api_key").is_none());
        assert_eq!(ui["providers"]["gemini-api"]["apiKeyStorage"], json!("keychain"));
        assert_eq!(ui["providers"]["gemini-api"]["hasStoredApiKey"], json!(true));

        // Saving again with blank api_key preserves the Keychain reference.
        let update_model = json!({
            "gemini-api": {
                "type": "gemini_api",
                "model": "gemini-2.5-pro"
            }
        });
        save_settings_file_with_store(
            &dir,
            &env,
            &store,
            "gemini-api",
            &Map::new(),
            update_model.as_object().unwrap(),
        )
        .unwrap();
        let cfg2 = resolve_provider_config(&dir, LlmTask::Grade, &env).unwrap();
        assert_eq!(cfg2.model.as_deref(), Some("gemini-2.5-pro"));
        assert_eq!(
            resolve_api_key_with_store(&cfg2, &env, &store).as_deref(),
            Some("super-secret-key")
        );

        // Clearing deletes from Keychain and removes ref.
        let cleared = json!({
            "gemini-api": {
                "type": "gemini_api",
                "model": "gemini-2.5-pro",
                "clear_api_key": true
            }
        });
        save_settings_file_with_store(
            &dir,
            &env,
            &store,
            "gemini-api",
            &Map::new(),
            cleared.as_object().unwrap(),
        )
        .unwrap();
        let cfg3 = resolve_provider_config(&dir, LlmTask::Grade, &env).unwrap();
        assert_eq!(resolve_api_key_with_store(&cfg3, &env, &store), None);
        assert!(store.0.borrow().is_empty());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
