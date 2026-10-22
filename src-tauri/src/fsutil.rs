use anyhow::{bail, Context, Result};
use std::path::{Component, Path, PathBuf};

static TMP_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Write a file by writing a temp sibling and renaming it over the target,
/// so a crash or a sync client never sees a half-written file. Each write gets
/// its own temp name, so two saves of the same file at once (a note's text and
/// its status a moment later) can't trip over each other's temp file.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    let parent = path.parent().context("path has no parent")?;
    std::fs::create_dir_all(parent)?;
    let name = path.file_name().context("path has no file name")?.to_string_lossy();
    let seq = TMP_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let tmp = parent.join(format!(".{name}.{}-{seq}.kero-tmp", std::process::id()));
    std::fs::write(&tmp, bytes).with_context(|| format!("写入失败：{}", tmp.display()))?;
    rename_replace(&tmp, path)
}

/// Rename a finished temp file over its target. Windows can refuse a rename for a moment while
/// another program (an antivirus scan, a sync client, the file watcher) has the target open, so
/// that is retried; on failure the temp file is removed.
pub fn rename_replace(tmp: &Path, path: &Path) -> Result<()> {
    let mut tries = 0;
    loop {
        match std::fs::rename(tmp, path) {
            Ok(()) => return Ok(()),
            Err(e) if tries < 8 && cfg!(windows) && matches!(e.raw_os_error(), Some(5) | Some(32)) => {
                tries += 1;
                std::thread::sleep(std::time::Duration::from_millis(40 * tries));
            }
            Err(e) => {
                let _ = std::fs::remove_file(tmp);
                return Err(e).with_context(|| format!("保存失败：{}", path.display()));
            }
        }
    }
}

/// Join a relative path coming from the UI onto `root`, refusing anything
/// that could escape the root (absolute paths, `..`, drive prefixes).
pub fn safe_join(root: &Path, rel: &str) -> Result<PathBuf> {
    let rel_path = Path::new(rel);
    let mut out = root.to_path_buf();
    for c in rel_path.components() {
        match c {
            Component::Normal(p) => out.push(p),
            Component::CurDir => {}
            _ => bail!("非法路径：{rel}"),
        }
    }
    if out == root {
        bail!("非法路径：{rel}");
    }
    Ok(out)
}

/// Path relative to `root` using forward slashes on every platform.
pub fn rel_string(root: &Path, path: &Path) -> Option<String> {
    let rel = path.strip_prefix(root).ok()?;
    let parts: Vec<String> = rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy().to_string())
        .collect();
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_join_rejects_escape() {
        let root = Path::new("/data");
        assert!(safe_join(root, "../etc/passwd").is_err());
        assert!(safe_join(root, "/etc/passwd").is_err());
        assert!(safe_join(root, "").is_err());
        assert_eq!(
            safe_join(root, "journal/2026/10/a.md").unwrap(),
            PathBuf::from("/data/journal/2026/10/a.md")
        );
    }

    #[test]
    fn rel_string_uses_forward_slashes() {
        let root = Path::new("/data");
        let p = root.join("journal").join("2026").join("x.md");
        assert_eq!(rel_string(root, &p).unwrap(), "journal/2026/x.md");
    }
}
