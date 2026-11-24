use std::io::Write;
use std::process::{Command, Stdio};

pub const KEYCHAIN_SERVICE: &str = "io.github.shutouyusei.toefl-study";

/// Abstraction over OS secret storage so unit tests can verify Keychain-backed
/// config flows without touching the real login keychain.
pub trait SecretStore {
    fn is_available(&self) -> bool;
    fn get(&self, account: &str) -> Result<Option<String>, String>;
    fn set(&self, account: &str, secret: &str) -> Result<(), String>;
    fn delete(&self, account: &str) -> Result<(), String>;
}

/// Builds a safe, deterministic Keychain account name for a profile and field.
pub fn keychain_account(profile: &str, field: &str) -> String {
    let sanitize = |s: &str| -> String {
        s.chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                    c
                } else {
                    '_'
                }
            })
            .collect()
    };
    format!("{}:{}", sanitize(profile), sanitize(field))
}

pub fn format_keychain_ref(account: &str) -> String {
    format!("keychain:{account}")
}

pub fn parse_keychain_ref(reference: &str) -> Option<&str> {
    reference
        .strip_prefix("keychain:")
        .map(str::trim)
        .filter(|s| !s.is_empty())
}

pub fn hex_encode(text: &str) -> String {
    let mut out = String::with_capacity(text.len() * 2);
    for b in text.as_bytes() {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

/// Builds a single `security -i` stdin command line using hex encoding (`-X`) so
/// the secret never appears in process arguments (`ps`) and cannot break on quotes.
pub fn build_security_add_command(account: &str, secret: &str) -> String {
    let hex = hex_encode(secret);
    format!(
        "add-generic-password -U -s {KEYCHAIN_SERVICE} -a {account} -l \"TOEFL Study API Key\" -X {hex}\n"
    )
}

#[derive(Debug, Default, Clone, Copy)]
pub struct SystemSecretStore;

impl SecretStore for SystemSecretStore {
    #[cfg(target_os = "macos")]
    fn is_available(&self) -> bool {
        std::env::var("TOEFL_DISABLE_KEYCHAIN")
            .map(|v| v.trim().is_empty() || v == "0")
            .unwrap_or(true)
            && std::path::Path::new("/usr/bin/security").exists()
    }

    #[cfg(not(target_os = "macos"))]
    fn is_available(&self) -> bool {
        false
    }

    #[cfg(target_os = "macos")]
    fn get(&self, account: &str) -> Result<Option<String>, String> {
        if !self.is_available() {
            return Ok(None);
        }
        let output = Command::new("/usr/bin/security")
            .args([
                "find-generic-password",
                "-s",
                KEYCHAIN_SERVICE,
                "-a",
                account,
                "-w",
            ])
            .stdin(Stdio::null())
            .output()
            .map_err(|e| format!("could not run macOS security tool: {e}"))?;

        if output.status.success() {
            let value = String::from_utf8_lossy(&output.stdout).trim().to_string();
            return Ok((!value.is_empty()).then_some(value));
        }

        // Exit code 44 is errSecItemNotFound on macOS Keychain.
        if output.status.code() == Some(44) {
            return Ok(None);
        }

        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        if err.contains("could not be found") {
            return Ok(None);
        }
        Err(if err.is_empty() {
            format!("macOS Keychain lookup failed (exit {:?})", output.status.code())
        } else {
            err
        })
    }

    #[cfg(not(target_os = "macos"))]
    fn get(&self, _account: &str) -> Result<Option<String>, String> {
        Ok(None)
    }

    #[cfg(target_os = "macos")]
    fn set(&self, account: &str, secret: &str) -> Result<(), String> {
        if !self.is_available() {
            return Err("macOS Keychain is not available".to_string());
        }
        let mut child = Command::new("/usr/bin/security")
            .arg("-i")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("could not start macOS security tool: {e}"))?;

        if let Some(mut stdin) = child.stdin.take() {
            let line = build_security_add_command(account, secret);
            stdin
                .write_all(line.as_bytes())
                .map_err(|e| format!("could not write to macOS security tool: {e}"))?;
        }

        let output = child
            .wait_with_output()
            .map_err(|e| format!("macOS security tool failed: {e}"))?;

        if output.status.success() {
            Ok(())
        } else {
            let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
            Err(if err.is_empty() {
                format!("macOS Keychain save failed (exit {:?})", output.status.code())
            } else {
                err
            })
        }
    }

    #[cfg(not(target_os = "macos"))]
    fn set(&self, _account: &str, _secret: &str) -> Result<(), String> {
        Err("OS Keychain is only supported on macOS".to_string())
    }

    #[cfg(target_os = "macos")]
    fn delete(&self, account: &str) -> Result<(), String> {
        if !self.is_available() {
            return Ok(());
        }
        let output = Command::new("/usr/bin/security")
            .args([
                "delete-generic-password",
                "-s",
                KEYCHAIN_SERVICE,
                "-a",
                account,
            ])
            .stdin(Stdio::null())
            .output()
            .map_err(|e| format!("could not run macOS security tool: {e}"))?;

        if output.status.success() || output.status.code() == Some(44) {
            return Ok(());
        }
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        if err.contains("could not be found") {
            return Ok(());
        }
        Err(if err.is_empty() {
            format!("macOS Keychain delete failed (exit {:?})", output.status.code())
        } else {
            err
        })
    }

    #[cfg(not(target_os = "macos"))]
    fn delete(&self, _account: &str) -> Result<(), String> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn account_and_ref_helpers_sanitize_and_roundtrip() {
        let acct = keychain_account("gemini-api/v1", "api_key");
        assert_eq!(acct, "gemini-api_v1:api_key");
        let r = format_keychain_ref(&acct);
        assert_eq!(parse_keychain_ref(&r), Some("gemini-api_v1:api_key"));
        assert_eq!(parse_keychain_ref("plain"), None);
    }

    #[test]
    fn add_command_hex_encodes_secret_for_stdin() {
        let cmd = build_security_add_command("gemini-api:api_key", "AIza\"' ");
        assert!(cmd.starts_with("add-generic-password -U -s io.github.shutouyusei.toefl-study "));
        assert!(cmd.contains("-a gemini-api:api_key "));
        assert!(cmd.contains("-X 41497a61222720\n"));
        assert!(!cmd.contains("AIza"));
    }
}
