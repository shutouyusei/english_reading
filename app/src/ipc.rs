//! The requests from the screens: reads a message, runs it, and builds the reply script.

use crate::recordings::handle_recordings;
use crate::records::{handle_records, JsonLinesFile, EXAMS_FILE};
use serde_json::{Map, Value};
use std::path::Path;

#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Handler {
    Exams,
    Recordings,
}

#[derive(Debug, PartialEq)]
pub enum IpcParseError {
    InvalidJson,
    MissingRequestId,
    MissingHandler,
    UnknownHandler(String),
}

#[derive(Debug, PartialEq)]
pub struct IpcRequest {
    pub request_id: String,
    pub handler: Handler,
    pub payload: Map<String, Value>,
}

/// Parses the `{handler, requestId, ...payload}` message received from JS.
pub fn parse_ipc_request(raw: &str) -> Result<IpcRequest, IpcParseError> {
    let value: Value = serde_json::from_str(raw).map_err(|_| IpcParseError::InvalidJson)?;
    let mut object = match value {
        Value::Object(map) => map,
        _ => return Err(IpcParseError::InvalidJson),
    };

    let request_id = match object.remove("requestId") {
        Some(Value::String(s)) if !s.is_empty() => s,
        _ => return Err(IpcParseError::MissingRequestId),
    };

    let handler_name = match object.remove("handler") {
        Some(Value::String(s)) => s,
        _ => return Err(IpcParseError::MissingHandler),
    };

    let handler = match handler_name.as_str() {
        "exams" => Handler::Exams,
        "recordings" => Handler::Recordings,
        other => return Err(IpcParseError::UnknownHandler(other.to_string())),
    };

    Ok(IpcRequest { request_id, handler, payload: object })
}

/// Builds the JS that calls `window.__toeflIpcResolve(requestId, result, error)`.
/// The `Display` impl of `Value` JSON-encodes, so quotes, backslashes and the like are
/// not escaped by hand here.
pub fn format_resolve_script(request_id: &str, result: Option<&Value>, error: Option<&str>) -> String {
    let request_id_json = Value::String(request_id.to_string());
    let result_json = result.cloned().unwrap_or(Value::Null);
    let error_json = match error {
        Some(message) => Value::String(message.to_string()),
        None => Value::Null,
    };
    format!("window.__toeflIpcResolve({request_id_json}, {result_json}, {error_json})")
}

/// For a message `parse_ipc_request` rejected: builds the JS that rejects the waiting
/// promise, so the screen shows an error instead of waiting forever. Returns None when
/// the message carries no usable requestId, because then no promise can be found.
pub fn format_parse_failure_script(raw: &str, error: &IpcParseError) -> Option<String> {
    let value: Value = serde_json::from_str(raw).ok()?;
    let request_id = value.get("requestId")?.as_str().filter(|id| !id.is_empty())?;
    let message = match error {
        IpcParseError::UnknownHandler(name) => format!("The app does not support \"{name}\" requests"),
        _ => "The app could not read this request".to_string(),
    };
    Some(format_resolve_script(request_id, None, Some(&message)))
}

/// Runs the request and returns the JS string that calls `window.__toeflIpcResolve(...)`.
/// Handlers run synchronously. The caller (main.rs) always calls this from a background
/// thread, so the UI thread is not blocked.
pub fn dispatch(request: &IpcRequest, data_dir: &Path) -> String {
    let result = match request.handler {
        Handler::Exams => handle_records(&request.payload, &JsonLinesFile::new(data_dir, EXAMS_FILE)),
        Handler::Recordings => handle_recordings(&request.payload, &data_dir.join("recordings")),
    };

    match result {
        Ok(value) => format_resolve_script(&request.request_id, value.as_ref(), None),
        Err(message) => format_resolve_script(&request.request_id, None, Some(&message)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;

    #[test]
    fn rejected_message_with_a_request_id_still_gets_an_error_reply() {
        let raw = r#"{"requestId":"7","handler":"dictionary"}"#;
        let error = parse_ipc_request(raw).unwrap_err();
        let script = format_parse_failure_script(raw, &error).unwrap();
        assert!(script.starts_with(r#"window.__toeflIpcResolve("7", null, "#), "script={script}");
        assert!(script.contains("dictionary"));

        let without_id = r#"{"handler":"exams"}"#;
        let error = parse_ipc_request(without_id).unwrap_err();
        assert_eq!(format_parse_failure_script(without_id, &error), None);
    }

    #[test]
    fn error_message_is_valid_json_encoded() {
        let message = "quote\" and \\backslash";
        let script = format_resolve_script("1", None, Some(message));
        // Parse the generated fragment back instead of comparing with a hand-escaped string.
        let error_part = script
            .strip_prefix("window.__toeflIpcResolve(\"1\", null, ")
            .and_then(|s| s.strip_suffix(')'))
            .expect("prefix/suffix should match");
        let parsed: Value = serde_json::from_str(error_part).unwrap();
        assert_eq!(parsed, Value::String(message.to_string()));
    }

    #[test]
    fn a_saved_attempt_is_loaded_again() {
        let dir = TestDir::new();
        let run = |raw: &str| dispatch(&parse_ipc_request(raw).unwrap(), dir.path());
        let load = r#"{"requestId":"2","handler":"exams","action":"loadAll"}"#;
        assert_eq!(run(load), r#"window.__toeflIpcResolve("2", [], null)"#);

        let save = r#"{"requestId":"1","handler":"exams","action":"saveAttempt","attempt":{"examId":"reading_001"}}"#;
        assert_eq!(run(save), r#"window.__toeflIpcResolve("1", null, null)"#);
        assert_eq!(run(load), r#"window.__toeflIpcResolve("2", [{"examId":"reading_001"}], null)"#);
    }
}
