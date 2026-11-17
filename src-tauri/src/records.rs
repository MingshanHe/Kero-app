//! Markdown "records" with a small front-matter header, used for kanban cards
//! and paper submissions:
//!
//! ```text
//! ---
//! title: "Write the introduction"
//! column: "todo"
//! labels: ["paper", "urgent"]
//! ---
//!
//! Free-form Markdown body…
//! ```
//!
//! Every front-matter value is a JSON value on one line, which is also valid
//! YAML, so the files stay readable and hand-editable.
//!
//! Layout inside the data folder:
//! ```text
//! projects/<projectId>/project.json
//! projects/<projectId>/cards/<cardId>.md
//! submissions/<id>.md
//! submissions/<id>/files/…        attached manuscript versions etc.
//! ```

use crate::commands::{to_err, CmdResult};
use crate::fsutil::write_atomic;
use crate::state::AppState;
use crate::vault::{is_paper_id, META_DIR};
use anyhow::{anyhow, bail, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

static RECORD_WRITE: std::sync::Mutex<()> = std::sync::Mutex::new(());

pub const PROJECTS_DIR: &str = "projects";
pub const SUBMISSIONS_DIR: &str = "submissions";

// ---------------------------------------------------------------- front matter

/// Split a document into (front matter, body).
pub fn parse(text: &str) -> (Map<String, Value>, String) {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut meta = Map::new();
    let normalized = text.replace("\r\n", "\n");
    let Some(rest) = normalized.strip_prefix("---\n") else {
        return (meta, normalized);
    };
    // Empty front matter ("---\n---") or the usual "\n---" terminator.
    let (head, mut body) = if let Some(after) = rest.strip_prefix("---") {
        ("", after)
    } else if let Some(end) = rest.find("\n---") {
        (&rest[..end], &rest[end + 4..])
    } else {
        return (meta, normalized);
    };
    body = body.strip_prefix('\n').unwrap_or(body);
    body = body.strip_prefix('\n').unwrap_or(body);
    for line in head.lines() {
        let Some((k, v)) = line.split_once(':') else { continue };
        let key = k.trim();
        if key.is_empty() {
            continue;
        }
        let raw = v.trim();
        let value = serde_json::from_str::<Value>(raw).unwrap_or_else(|_| Value::String(raw.to_string()));
        meta.insert(key.to_string(), value);
    }
    (meta, body.to_string())
}

pub fn serialize(meta: &Map<String, Value>, body: &str) -> String {
    let mut out = String::from("---\n");
    for (k, v) in meta {
        let key: String = k
            .chars()
            .filter(|c| c.is_alphanumeric() || *c == '_' || *c == '-')
            .collect();
        if key.is_empty() {
            continue;
        }
        out.push_str(&format!(
            "{key}: {}\n",
            serde_json::to_string(v).unwrap_or_else(|_| "null".into())
        ));
    }
    out.push_str("---\n\n");
    out.push_str(body.trim_end());
    out.push('\n');
    out
}

// ---------------------------------------------------------------- generic records

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    pub id: String,
    pub meta: Map<String, Value>,
    pub body: String,
}

/// Resolve a record directory requested by the UI, allowing only known places.
fn record_dir(root: &Path, dir: &str) -> Result<PathBuf> {
    let parts: Vec<&str> = dir.split('/').collect();
    match parts.as_slice() {
        [SUBMISSIONS_DIR] => Ok(root.join(SUBMISSIONS_DIR)),
        [PROJECTS_DIR, pid, "cards"] if is_paper_id(pid) => Ok(root.join(PROJECTS_DIR).join(pid).join("cards")),
        // Project notebook pages (incl. experiments).
        [PROJECTS_DIR, pid, "pages"] if is_paper_id(pid) => Ok(root.join(PROJECTS_DIR).join(pid).join("pages")),
        // The project's own papers (versions in manuscripts/<id>/v<N>/, see manuscripts.rs).
        [PROJECTS_DIR, pid, "manuscripts"] if is_paper_id(pid) => Ok(root.join(PROJECTS_DIR).join(pid).join("manuscripts")),
        ["ideas"] => Ok(root.join("ideas")),
        ["reviews"] => Ok(root.join("reviews")),
        // Reimbursements (attachments in expenses/<id>/assets/).
        ["expenses"] => Ok(root.join("expenses")),
        // Courses: courses/<id>.md, with notes, assignments and files in courses/<id>/.
        ["courses"] => Ok(root.join("courses")),
        ["courses", cid, "pages"] if is_paper_id(cid) => Ok(root.join("courses").join(cid).join("pages")),
        ["courses", cid, "tasks"] if is_paper_id(cid) => Ok(root.join("courses").join(cid).join("tasks")),
        // Job postings (招聘, a test feature).
        ["jobs"] => Ok(root.join("jobs")),
        _ => bail!("不允许的目录：{dir}"),
    }
}

fn check_id(id: &str) -> Result<()> {
    if is_paper_id(id) {
        Ok(())
    } else {
        Err(anyhow!("无效的 ID：{id}"))
    }
}

pub fn list_records(dir: &Path) -> Vec<Record> {
    let mut out = Vec::new();
    if let Ok(rd) = std::fs::read_dir(dir) {
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            let Some(id) = name.strip_suffix(".md") else { continue };
            if !is_paper_id(id) {
                continue;
            }
            if let Ok(text) = std::fs::read_to_string(e.path()) {
                let (meta, body) = parse(&text);
                out.push(Record {
                    id: id.to_string(),
                    meta,
                    body,
                });
            }
        }
    }
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out
}

pub(crate) fn trash(root: &Path, src: &Path, name: &str) -> Result<()> {
    let t = root.join(META_DIR).join("trash");
    std::fs::create_dir_all(&t)?;
    let stamp = chrono::Local::now().format("%Y%m%d%H%M%S").to_string();
    // Two things trashed in the same second don't collide.
    let mut target = t.join(format!("{stamp}-{name}"));
    let mut n = 2;
    while target.exists() {
        target = t.join(format!("{stamp}-{name}-{n}"));
        n += 1;
    }
    std::fs::rename(src, &target).with_context(|| format!("无法移动到回收站：{}", src.display()))
}

#[tauri::command(async)]
pub fn records_list(state: State<'_, AppState>, dir: String) -> CmdResult<Vec<Record>> {
    (|| -> Result<_> {
        let root = state.require_root()?;
        Ok(list_records(&record_dir(&root, &dir)?))
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn record_save(state: State<'_, AppState>, dir: String, record: Record) -> CmdResult<()> {
    (|| -> Result<_> {
        check_id(&record.id)?;
        let root = state.require_root()?;
        let d = record_dir(&root, &dir)?;
        std::fs::create_dir_all(&d)?;
        // One write at a time (two saves of the same note can arrive together).
        let _guard = RECORD_WRITE.lock().unwrap_or_else(|e| e.into_inner());
        write_atomic(
            &d.join(format!("{}.md", record.id)),
            serialize(&record.meta, &record.body).as_bytes(),
        )
    })()
    .map_err(to_err)
}

/// Move a record (and its attachment folder, if any) to `.kero/trash/`.
#[tauri::command(async)]
pub fn record_delete(state: State<'_, AppState>, dir: String, id: String) -> CmdResult<()> {
    (|| -> Result<_> {
        check_id(&id)?;
        let root = state.require_root()?;
        let d = record_dir(&root, &dir)?;
        let file = d.join(format!("{id}.md"));
        if file.exists() {
            trash(&root, &file, &format!("{id}.md"))?;
        }
        let folder = d.join(&id);
        if folder.is_dir() {
            trash(&root, &folder, &id)?;
        }
        Ok(())
    })()
    .map_err(to_err)
}

// ---------------------------------------------------------------- projects

#[tauri::command(async)]
pub fn projects_list(state: State<'_, AppState>) -> CmdResult<Vec<Value>> {
    (|| -> Result<_> {
        let dir = state.require_root()?.join(PROJECTS_DIR);
        let mut out = Vec::new();
        if let Ok(rd) = std::fs::read_dir(&dir) {
            for e in rd.flatten() {
                let id = e.file_name().to_string_lossy().to_string();
                if !is_paper_id(&id) || !e.path().is_dir() {
                    continue;
                }
                let Ok(text) = std::fs::read_to_string(e.path().join("project.json")) else {
                    continue;
                };
                let Ok(mut v) = serde_json::from_str::<Value>(&text) else {
                    continue;
                };
                if let Some(obj) = v.as_object_mut() {
                    obj.insert("id".into(), Value::String(id));
                    out.push(v);
                }
            }
        }
        out.sort_by(|a, b| {
            let k = |v: &Value| v.get("createdAt").and_then(|x| x.as_str()).unwrap_or("").to_string();
            k(a).cmp(&k(b))
        });
        Ok(out)
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn project_save(state: State<'_, AppState>, project: Value) -> CmdResult<()> {
    (|| -> Result<_> {
        let id = project.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string();
        check_id(&id)?;
        let dir = state.require_root()?.join(PROJECTS_DIR).join(&id);
        std::fs::create_dir_all(dir.join("cards"))?;
        write_atomic(
            &dir.join("project.json"),
            serde_json::to_string_pretty(&project)?.as_bytes(),
        )
    })()
    .map_err(to_err)
}

/// The project's research notebook (projects/<id>/notes.md).
#[tauri::command(async)]
pub fn project_notes_read(state: State<'_, AppState>, id: String) -> CmdResult<String> {
    (|| -> Result<_> {
        check_id(&id)?;
        let p = state.require_root()?.join(PROJECTS_DIR).join(&id).join("notes.md");
        Ok(std::fs::read_to_string(p).unwrap_or_default())
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn project_notes_write(state: State<'_, AppState>, id: String, content: String) -> CmdResult<()> {
    (|| -> Result<_> {
        check_id(&id)?;
        let dir = state.require_root()?.join(PROJECTS_DIR).join(&id);
        std::fs::create_dir_all(&dir)?;
        write_atomic(&dir.join("notes.md"), content.as_bytes())
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn project_delete(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    (|| -> Result<_> {
        check_id(&id)?;
        let root = state.require_root()?;
        let dir = root.join(PROJECTS_DIR).join(&id);
        if dir.is_dir() {
            trash(&root, &dir, &format!("project-{id}"))?;
        }
        Ok(())
    })()
    .map_err(to_err)
}

// ---------------------------------------------------------------- submission files

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub name: String,
    pub size: u64,
    pub modified: String,
}

fn files_dir(state: &AppState, id: &str) -> Result<PathBuf> {
    check_id(id)?;
    Ok(state.require_root()?.join(SUBMISSIONS_DIR).join(id).join("files"))
}

fn safe_name(name: &str) -> Result<()> {
    if name.is_empty() || name.contains('/') || name.contains('\\') || name.starts_with('.') || name.contains("..") {
        bail!("无效的文件名：{name}");
    }
    Ok(())
}

#[tauri::command(async)]
pub fn submission_files(state: State<'_, AppState>, id: String) -> CmdResult<Vec<FileEntry>> {
    (|| -> Result<_> {
        let dir = files_dir(&state, &id)?;
        let mut out = Vec::new();
        if let Ok(rd) = std::fs::read_dir(&dir) {
            for e in rd.flatten() {
                let name = e.file_name().to_string_lossy().to_string();
                if name.starts_with('.') {
                    continue;
                }
                let meta = e.metadata()?;
                if !meta.is_file() {
                    continue;
                }
                let modified = meta
                    .modified()
                    .ok()
                    .map(|t| chrono::DateTime::<chrono::Local>::from(t).to_rfc3339())
                    .unwrap_or_default();
                out.push(FileEntry {
                    name,
                    size: meta.len(),
                    modified,
                });
            }
        }
        out.sort_by(|a, b| b.modified.cmp(&a.modified));
        Ok(out)
    })()
    .map_err(to_err)
}

/// Copy files into the submission's folder (keeps existing names unique).
#[tauri::command]
pub async fn submission_attach(app: AppHandle, id: String, paths: Vec<String>) -> CmdResult<()> {
    tauri::async_runtime::spawn_blocking(move || -> Result<()> {
        let state = app.state::<AppState>();
        let dir = files_dir(&state, &id)?;
        std::fs::create_dir_all(&dir)?;
        for p in paths {
            let src = PathBuf::from(&p);
            let name = src
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .ok_or_else(|| anyhow!("无效路径：{p}"))?;
            let mut target = dir.join(&name);
            let mut n = 2;
            while target.exists() {
                let stem = src
                    .file_stem()
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or_default();
                let ext = src
                    .extension()
                    .map(|s| format!(".{}", s.to_string_lossy()))
                    .unwrap_or_default();
                target = dir.join(format!("{stem} ({n}){ext}"));
                n += 1;
            }
            std::fs::copy(&src, &target).with_context(|| format!("复制失败：{p}"))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(to_err)
}

/// Open an attached file with the system's default app (or reveal it).
#[cfg(desktop)]
#[tauri::command(async)]
pub fn submission_open_file(app: AppHandle, id: String, name: String, reveal: bool) -> CmdResult<()> {
    (|| -> Result<_> {
        let state = app.state::<AppState>();
        safe_name(&name)?;
        let path = files_dir(&state, &id)?.join(&name);
        if !path.exists() {
            bail!("文件不存在：{name}");
        }
        if reveal {
            app.opener().reveal_item_in_dir(&path).map_err(|e| anyhow!("{e}"))?;
        } else {
            app.opener()
                .open_path(path.to_string_lossy().to_string(), None::<&str>)
                .map_err(|e| anyhow!("{e}"))?;
        }
        Ok(())
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn submission_remove_file(state: State<'_, AppState>, id: String, name: String) -> CmdResult<()> {
    (|| -> Result<_> {
        safe_name(&name)?;
        let path = files_dir(&state, &id)?.join(&name);
        let root = state.require_root()?;
        if path.exists() {
            trash(&root, &path, &name)?;
        }
        Ok(())
    })()
    .map_err(to_err)
}

// ---------------------------------------------------------------- overview (all projects)

/// A task or an experiment of some project, without its text (the overview board and timeline).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverviewRecord {
    pub project: String,
    /// "cards" or "pages".
    pub dir: String,
    pub id: String,
    pub meta: Map<String, Value>,
}

fn project_archived(dir: &Path) -> bool {
    std::fs::read_to_string(dir.join("project.json"))
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .and_then(|v| v.get("archived").and_then(|a| a.as_bool()))
        .unwrap_or(false)
}

fn overview_of(root: &Path) -> Vec<OverviewRecord> {
    let mut out = Vec::new();
    let Ok(rd) = std::fs::read_dir(root.join(PROJECTS_DIR)) else { return out };
    for e in rd.flatten() {
        let pid = e.file_name().to_string_lossy().to_string();
        let dir = e.path();
        if !is_paper_id(&pid) || !dir.is_dir() || !dir.join("project.json").exists() || project_archived(&dir) {
            continue;
        }
        for r in list_records(&dir.join("cards")) {
            out.push(OverviewRecord { project: pid.clone(), dir: "cards".into(), id: r.id, meta: r.meta });
        }
        for r in list_records(&dir.join("pages")) {
            if r.meta.get("type").and_then(|t| t.as_str()) == Some("experiment") {
                out.push(OverviewRecord { project: pid.clone(), dir: "pages".into(), id: r.id, meta: r.meta });
            }
        }
    }
    out
}

/// Every task and experiment of the projects that aren't archived.
#[tauri::command(async)]
pub fn overview(state: State<'_, AppState>) -> CmdResult<Vec<OverviewRecord>> {
    (|| -> Result<_> { Ok(overview_of(&state.require_root()?)) })().map_err(to_err)
}

/// Change some fields of a record and keep the rest (and its text). "a.b" sets a field inside
/// an object (the experiment's "exp.status"); null removes the field.
fn apply_patch(meta: &mut Map<String, Value>, patch: &Map<String, Value>) {
    for (k, v) in patch {
        if let Some((a, b)) = k.split_once('.') {
            let entry = meta.entry(a.to_string()).or_insert_with(|| Value::Object(Map::new()));
            if !entry.is_object() {
                *entry = Value::Object(Map::new());
            }
            let obj = entry.as_object_mut().expect("object");
            if v.is_null() {
                obj.remove(b);
            } else {
                obj.insert(b.to_string(), v.clone());
            }
        } else if v.is_null() {
            meta.remove(k);
        } else {
            meta.insert(k.clone(), v.clone());
        }
    }
}

#[tauri::command(async)]
pub fn record_patch(state: State<'_, AppState>, dir: String, id: String, patch: Map<String, Value>) -> CmdResult<()> {
    (|| -> Result<_> {
        check_id(&id)?;
        let root = state.require_root()?;
        let file = record_dir(&root, &dir)?.join(format!("{id}.md"));
        let _guard = RECORD_WRITE.lock().unwrap_or_else(|e| e.into_inner());
        let text = std::fs::read_to_string(&file).with_context(|| format!("找不到 {dir}/{id}"))?;
        let (mut meta, body) = parse(&text);
        apply_patch(&mut meta, &patch);
        meta.insert("updatedAt".into(), Value::String(chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)));
        write_atomic(&file, serialize(&meta, &body).as_bytes())
    })()
    .map_err(to_err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn roundtrip() {
        let mut meta = Map::new();
        meta.insert("title".into(), json!("写引言: 第一版"));
        meta.insert("labels".into(), json!(["paper", "urgent"]));
        meta.insert("order".into(), json!(1000.5));
        let text = serialize(&meta, "Some **body**\n\n- item");
        let (m2, body) = parse(&text);
        assert_eq!(m2, meta);
        assert_eq!(body, "Some **body**\n\n- item\n");
    }

    #[test]
    fn tolerant_parsing() {
        let (m, body) = parse("---\r\ntitle: hello world\r\ndue: \"2026-10-20\"\r\n---\r\n\r\nbody");
        assert_eq!(m["title"], json!("hello world"));
        assert_eq!(m["due"], json!("2026-10-20"));
        assert_eq!(body, "body");
        let (m, body) = parse("---\n---\n\nonly body");
        assert!(m.is_empty());
        assert_eq!(body, "only body");
        let (m, body) = parse("no front matter");
        assert!(m.is_empty());
        assert_eq!(body, "no front matter");
    }

    #[test]
    fn patch_keeps_other_fields() {
        let mut m: Map<String, Value> = serde_json::from_value(json!({
            "title": "Run",
            "start": "2026-11-01",
            "exp": { "status": "planned", "date": "2026-11-02", "goal": "g" }
        }))
        .unwrap();
        let patch: Map<String, Value> = serde_json::from_value(json!({ "start": null, "due": "2026-11-09", "exp.status": "running", "exp.end": "2026-11-20" })).unwrap();
        apply_patch(&mut m, &patch);
        assert!(m.get("start").is_none());
        assert_eq!(m["due"], json!("2026-11-09"));
        assert_eq!(m["exp"], json!({ "status": "running", "date": "2026-11-02", "goal": "g", "end": "2026-11-20" }));
        assert_eq!(m["title"], json!("Run"));
    }

    #[test]
    fn overview_reads_cards_and_experiments_of_active_projects() {
        let root = std::env::temp_dir().join(format!("kero-ov-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let p = root.join("projects/pa");
        std::fs::create_dir_all(p.join("cards")).unwrap();
        std::fs::create_dir_all(p.join("pages")).unwrap();
        std::fs::write(p.join("project.json"), r#"{"name":"A"}"#).unwrap();
        std::fs::write(p.join("cards/c1.md"), "---\ntitle: T\ncolumn: doing\n---\n\nbody").unwrap();
        std::fs::write(p.join("pages/e1.md"), "---\ntitle: E\ntype: experiment\n---\n\nx").unwrap();
        std::fs::write(p.join("pages/n1.md"), "---\ntitle: N\ntype: page\n---\n\nx").unwrap();
        let q = root.join("projects/pb");
        std::fs::create_dir_all(q.join("cards")).unwrap();
        std::fs::write(q.join("project.json"), r#"{"name":"B","archived":true}"#).unwrap();
        std::fs::write(q.join("cards/c2.md"), "---\ntitle: Old\n---\n").unwrap();
        let mut v = overview_of(&root);
        v.sort_by(|a, b| a.id.cmp(&b.id));
        assert_eq!(v.iter().map(|r| (r.dir.as_str(), r.id.as_str())).collect::<Vec<_>>(), vec![("cards", "c1"), ("pages", "e1")]);
        assert_eq!(v[0].project, "pa");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn record_dirs_are_restricted() {
        let root = Path::new("/data");
        assert!(record_dir(root, "submissions").is_ok());
        assert!(record_dir(root, "projects/pr-1/cards").is_ok());
        assert!(record_dir(root, "projects/../cards").is_err());
        assert!(record_dir(root, "journal").is_err());
        assert!(record_dir(root, "expenses").is_ok());
        assert!(record_dir(root, "expenses/x").is_err());
        assert!(record_dir(root, "projects/pr-1/manuscripts").is_ok());
    }
}
