use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::path::Path;
use toefl_core::llm_config::{
    load_editable_settings_with_store, load_existing_providers, parse_single_provider_config,
    resolve_config_path, save_settings_file_with_store,
};
use toefl_core::llm_runner::test_provider_connection;
use toefl_core::secret_store::{SecretStore, SystemSecretStore};

/// Handles in-app LLM settings requests:
/// - `load`: returns the current `llm.json` merged with presets (secrets redacted).
/// - `save`: validates and writes `llm.json` (storing secrets in macOS Keychain when available).
/// - `test`: sends a small JSON ping to the provided (possibly unsaved) provider entry,
///           reusing any existing stored secret if the user left the input blank.
pub fn handle_settings(payload: &Map<String, Value>, data_dir: &Path) -> Result<Value, String> {
    let env: HashMap<String, String> = std::env::vars().collect();
    handle_settings_with_store(payload, data_dir, &env, &SystemSecretStore)
}

pub fn handle_settings_with_store(
    payload: &Map<String, Value>,
    data_dir: &Path,
    env: &HashMap<String, String>,
    store: &dyn SecretStore,
) -> Result<Value, String> {
    let action = payload.get("action").and_then(Value::as_str).unwrap_or("");
    match action {
        "load" => Ok(load_editable_settings_with_store(data_dir, env, store)),
        "save" => {
            let bad_shape = || "The settings payload is malformed".to_string();
            let active = payload.get("active").and_then(Value::as_str).ok_or_else(bad_shape)?;
            let providers = payload
                .get("providers")
                .and_then(Value::as_object)
                .ok_or_else(bad_shape)?;
            let empty_tasks = Map::new();
            let tasks = payload
                .get("tasks")
                .and_then(Value::as_object)
                .unwrap_or(&empty_tasks);

            save_settings_file_with_store(data_dir, env, store, active, tasks, providers)
                .map_err(|e| e.user_message())?;
            Ok(load_editable_settings_with_store(data_dir, env, store))
        }
        "test" => {
            let bad_shape = || "The test request is malformed".to_string();
            let profile = payload
                .get("profile")
                .and_then(Value::as_str)
                .unwrap_or("test");
            let provider_obj = payload
                .get("provider")
                .and_then(Value::as_object)
                .ok_or_else(bad_shape)?;
            let (config_path, _) = resolve_config_path(data_dir, env);
            let mut cfg = parse_single_provider_config(profile, provider_obj, &config_path, env)
                .map_err(|e| e.user_message())?;

            // If the user left the secret input blank because a key is already saved, reuse it
            // for the connection test unless they explicitly marked it cleared.
            let clear_api_key = provider_obj
                .get("clear_api_key")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let clear_access_token = provider_obj
                .get("clear_access_token")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            if let Some(prev) = load_existing_providers(&config_path).get(profile) {
                if !clear_api_key && cfg.api_key.is_none() && cfg.api_key_ref.is_none() {
                    cfg.api_key = prev.api_key.clone();
                    cfg.api_key_ref = prev.api_key_ref.clone();
                }
                if !clear_access_token && cfg.access_token.is_none() && cfg.access_token_ref.is_none() {
                    cfg.access_token = prev.access_token.clone();
                    cfg.access_token_ref = prev.access_token_ref.clone();
                }
            }

            let latency_ms =
                test_provider_connection(&cfg, env).map_err(|e| e.user_message())?;
            Ok(json!({
                "ok": true,
                "provider": cfg.display_label(),
                "providerType": cfg.kind.as_str(),
                "model": cfg.model,
                "latencyMs": latency_ms,
            }))
        }
        other => Err(format!("unknown action: {other}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    struct MemorySecretStore {
        available: bool,
        items: RefCell<HashMap<String, String>>,
    }

    impl MemorySecretStore {
        fn new(available: bool) -> Self {
            Self {
                available,
                items: RefCell::new(HashMap::new()),
            }
        }
    }

    impl SecretStore for MemorySecretStore {
        fn is_available(&self) -> bool {
            self.available
        }
        fn get(&self, account: &str) -> Result<Option<String>, String> {
            Ok(self.items.borrow().get(account).cloned())
        }
        fn set(&self, account: &str, secret: &str) -> Result<(), String> {
            self.items.borrow_mut().insert(account.to_string(), secret.to_string());
            Ok(())
        }
        fn delete(&self, account: &str) -> Result<(), String> {
            self.items.borrow_mut().remove(account);
            Ok(())
        }
    }

    fn temp_dir() -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("settings-ipc-test-{}-{nanos}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn load_and_save_stores_secret_in_keychain_and_redacts_response() {
        let dir = temp_dir();
        let env = HashMap::new();
        let store = MemorySecretStore::new(true);

        let initial = handle_settings_with_store(
            json!({"action": "load"}).as_object().unwrap(),
            &dir,
            &env,
            &store,
        )
        .unwrap();
        assert_eq!(initial.get("exists"), Some(&json!(false)));
        assert_eq!(initial.get("active"), Some(&json!("claude-cli")));
        assert_eq!(initial.get("keychainAvailable"), Some(&json!(true)));

        let save_req = json!({
            "action": "save",
            "active": "gemini-api",
            "tasks": {"grade": "gemini-api", "advise": "claude-cli"},
            "providers": {
                "gemini-api": {
                    "type": "gemini_api",
                    "label": "Gemini",
                    "model": "gemini-2.5-pro",
                    "api_key": "secret-123"
                },
                "claude-cli": {
                    "type": "claude_cli",
                    "label": "Claude"
                }
            }
        });
        let saved =
            handle_settings_with_store(save_req.as_object().unwrap(), &dir, &env, &store).unwrap();
        assert_eq!(saved.get("exists"), Some(&json!(true)));
        assert_eq!(saved.get("active"), Some(&json!("gemini-api")));
        assert_eq!(saved["resolved"]["grade"]["provider"], json!("Gemini"));
        assert_eq!(saved["resolved"]["advise"]["provider"], json!("Claude"));
        // Raw key must not be returned to the WebView or written to llm.json.
        assert!(saved["providers"]["gemini-api"].get("api_key").is_none());
        assert_eq!(saved["providers"]["gemini-api"]["apiKeyStorage"], json!("keychain"));
        assert_eq!(saved["providers"]["gemini-api"]["hasStoredApiKey"], json!(true));
        let raw = std::fs::read_to_string(dir.join("llm.json")).unwrap();
        assert!(!raw.contains("secret-123"));

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(dir.join("llm.json"))
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600);
        }

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn save_rejects_unknown_active_profile() {
        let dir = temp_dir();
        let store = MemorySecretStore::new(false);
        let req = json!({
            "action": "save",
            "active": "nope",
            "providers": {
                "gemini-api": {"type": "gemini_api"}
            }
        });
        let err = handle_settings_with_store(
            req.as_object().unwrap(),
            &dir,
            &HashMap::new(),
            &store,
        )
        .unwrap_err();
        assert!(err.contains("Unknown LLM provider"), "err={err}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
