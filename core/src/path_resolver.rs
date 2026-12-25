use std::path::{Path, PathBuf};

/// Resolves a request path to a real file under `root`.
/// Returns None when it points outside the root (prevents directory traversal).
pub fn resolve_content_path(root: &Path, request_path: &str) -> Option<PathBuf> {
    let relative = request_path.strip_prefix('/').unwrap_or(request_path);
    let target = lexically_normalize(&root.join(relative));
    let root_normalized = lexically_normalize(root);

    if target != root_normalized && !target.starts_with(&root_normalized) {
        return None;
    }

    // Even when the lexical check passes, a symbolic link can still lead outside.
    // Check once more with the real paths (a path that does not exist cannot escape
    // through a symlink, so it is allowed).
    match (root.canonicalize(), target.canonicalize()) {
        (Ok(real_root), Ok(real_target)) => {
            if real_target != real_root && !real_target.starts_with(&real_root) {
                return None;
            }
        }
        _ => {}
    }

    Some(target)
}

/// Collapses `..` and `.` lexically (whether the file actually exists does not matter).
fn lexically_normalize(path: &Path) -> PathBuf {
    use std::path::Component;

    let mut result = PathBuf::new();
    for component in path.components() {
        match component {
            Component::ParentDir => {
                if !result.pop() {
                    result.push(component);
                }
            }
            Component::CurDir => {}
            other => result.push(other),
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn resolves_normal_path() {
        let root = Path::new("/tmp/repo");
        assert_eq!(
            resolve_content_path(root, "/docs/index.html"),
            Some(PathBuf::from("/tmp/repo/docs/index.html"))
        );
    }

    #[test]
    fn rejects_escape_to_parent() {
        let root = Path::new("/tmp/repo");
        assert_eq!(resolve_content_path(root, "/../etc/passwd"), None);
    }

    #[test]
    fn rejects_dotdot_in_middle() {
        let root = Path::new("/tmp/repo");
        assert_eq!(resolve_content_path(root, "/docs/../../etc/passwd"), None);
    }

    #[test]
    fn rejects_sibling_dir_with_same_prefix() {
        let root = Path::new("/tmp/repo");
        assert_eq!(resolve_content_path(root, "/../repo-evil/secret.txt"), None);
    }

    #[test]
    fn allows_dotdot_that_stays_inside_root() {
        let root = Path::new("/tmp/repo");
        assert_eq!(
            resolve_content_path(root, "/app/ui/../../docs/index.html"),
            Some(PathBuf::from("/tmp/repo/docs/index.html"))
        );
    }

    #[test]
    fn rejects_symlink_escape() {
        let tmp_root = std::env::temp_dir().join(format!("pathresolver-test-{}", std::process::id()));
        let outside = tmp_root.join("outside");
        let inside = tmp_root.join("inside");
        fs::create_dir_all(&outside).unwrap();
        fs::create_dir_all(&inside).unwrap();
        fs::write(outside.join("secret.txt"), "secret").unwrap();
        std::os::unix::fs::symlink(&outside, inside.join("escape")).unwrap();

        let result = resolve_content_path(&inside, "/escape/secret.txt");

        fs::remove_dir_all(&tmp_root).unwrap();
        assert_eq!(result, None);
    }
}
