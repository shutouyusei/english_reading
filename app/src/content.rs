//! Serves files to the screens: app:// for this repository, audio:// for the audio folder.

use crate::byte_range::{parse_byte_range, ByteRangeRequest};
use crate::path_resolver::resolve_content_path;
use std::path::Path;

struct ContentResponse {
    status: u16,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

fn mime_type_for(extension: &str) -> &'static str {
    match extension.to_lowercase().as_str() {
        "html" => "text/html",
        "js" => "text/javascript",
        "css" => "text/css",
        "json" => "application/json",
        "png" => "image/png",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "m4a" => "audio/mp4",
        "mp3" => "audio/mpeg",
        _ => "application/octet-stream",
    }
}

/// Reads a real file under the given root, taking any Range request into account.
/// resolve_content_path rejects escapes outside the root.
///
/// <audio> reads audio files with Range requests. If the whole body keeps coming
/// back as 200, the audio element drops to networkState=3 (NETWORK_NO_SOURCE) and
/// never plays (see byte_range.rs for the details).
///
/// Returns None when the file cannot be resolved or read (respond makes it a 404).
fn build_content_response(
    root: &Path,
    request_path: &str,
    range_header: Option<&str>,
) -> Option<ContentResponse> {
    let file = resolve_content_path(root, request_path)?;
    let data = std::fs::read(&file).ok()?;

    let extension = file
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("");
    let mime = mime_type_for(extension);

    let mut headers = vec![
        ("Content-Type".to_string(), format!("{mime}; charset=utf-8")),
        ("Accept-Ranges".to_string(), "bytes".to_string()),
    ];

    let range = parse_byte_range(range_header, data.len() as i64);
    let (status, body) = match range {
        ByteRangeRequest::Whole => (200, data.clone()),
        ByteRangeRequest::Partial { start, end } => {
            headers.push((
                "Content-Range".to_string(),
                format!("bytes {start}-{end}/{}", data.len()),
            ));
            (206, data[start as usize..=end as usize].to_vec())
        }
        ByteRangeRequest::Unsatisfiable => {
            headers.push((
                "Content-Range".to_string(),
                format!("bytes */{}", data.len()),
            ));
            (416, Vec::new())
        }
    };
    headers.push(("Content-Length".to_string(), body.len().to_string()));

    Some(ContentResponse {
        status,
        headers,
        body,
    })
}

/// Status, headers and body for one request. A file that cannot be found or read is a 404.
pub fn respond(root: &Path, request_path: &str, range_header: Option<&str>) -> (u16, Vec<(String, String)>, Vec<u8>) {
    match build_content_response(root, request_path, range_header) {
        Some(response) => (response.status, response.headers, response.body),
        None => (404, Vec::new(), b"not found".to_vec()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;
    use std::fs;

    #[test]
    fn escaping_the_root_returns_404() {
        let dir = TestDir::new();
        let (status, _, _) = respond(dir.path(), "/../../etc/passwd", None);
        assert_eq!(status, 404);
    }

    #[test]
    fn whole_file_is_200_with_content_type() {
        let dir = TestDir::new();
        fs::write(dir.path().join("index.html"), "<html></html>").unwrap();

        let response = build_content_response(dir.path(), "/index.html", None).unwrap();

        assert_eq!(response.status, 200);
        assert_eq!(response.body, b"<html></html>");
        assert!(response
            .headers
            .iter()
            .any(|(k, v)| k == "Content-Type" && v == "text/html; charset=utf-8"));
        assert!(response
            .headers
            .iter()
            .any(|(k, v)| k == "Content-Length" && v == "13"));
    }

    #[test]
    fn partial_range_is_206_with_content_range() {
        let dir = TestDir::new();
        fs::write(dir.path().join("audio.m4a"), b"0123456789").unwrap();

        let response = build_content_response(dir.path(), "/audio.m4a", Some("bytes=2-4")).unwrap();

        assert_eq!(response.status, 206);
        assert_eq!(response.body, b"234");
        assert!(response
            .headers
            .iter()
            .any(|(k, v)| k == "Content-Range" && v == "bytes 2-4/10"));
        assert!(response
            .headers
            .iter()
            .any(|(k, v)| k == "Content-Type" && v == "audio/mp4; charset=utf-8"));
    }
}
