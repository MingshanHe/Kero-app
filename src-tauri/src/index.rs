//! Local, per-machine SQLite index of the vault. It is a cache only:
//! deleting index.db loses nothing — it is rebuilt from the files.

use crate::fsutil::rel_string;
use crate::records;
use crate::vault::{classify, DocKind, JOURNAL_DIR, LIBRARY_DIR, WEEKLY_DIR};
use anyhow::Result;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const SCHEMA_VERSION: &str = "4";
const SEARCH_KINDS: &str = "('journal', 'weekly', 'paper', 'paper-notes', 'paper-annotations', 'project', 'card', 'submission', 'page', 'idea', 'review', 'manuscript')";
/// Notes whose plain text can mention something without linking it.
const MENTION_KINDS: &str = "('journal', 'weekly', 'page', 'idea', 'card', 'review', 'paper-notes')";

pub struct Index {
    conn: Connection,
    root: PathBuf,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub kind: String,
    pub key: String,
    pub title: String,
    pub path: String,
    /// Matched text is wrapped in \u{1} ... \u{2}.
    pub snippet: String,
}

impl Index {
    pub fn open(db_path: &Path, root: &Path) -> Result<Self> {
        let conn = Connection::open(db_path)?;
        conn.execute_batch(
            "PRAGMA journal_mode=WAL;
             CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);",
        )?;
        let version: Option<String> = conn
            .query_row("SELECT v FROM meta WHERE k = 'schema'", [], |r| r.get(0))
            .optional()?;
        if version.as_deref() != Some(SCHEMA_VERSION) {
            // The index is only a cache: rebuild it from scratch on schema changes.
            conn.execute_batch(
                "DROP TABLE IF EXISTS docs;
                 DROP TABLE IF EXISTS docs_fts;
                 DROP TABLE IF EXISTS links;
                 DELETE FROM meta;",
            )?;
            conn.execute("INSERT INTO meta(k, v) VALUES ('schema', ?1)", params![SCHEMA_VERSION])?;
        }
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS docs(
                path TEXT PRIMARY KEY,
                kind TEXT NOT NULL,
                key TEXT NOT NULL,
                mtime INTEGER NOT NULL,
                size INTEGER NOT NULL,
                node TEXT NOT NULL DEFAULT '',
                info TEXT NOT NULL DEFAULT ''
             );
             CREATE TABLE IF NOT EXISTS links(
                path TEXT NOT NULL,
                src TEXT NOT NULL,
                dst TEXT NOT NULL,
                kind TEXT NOT NULL
             );
             CREATE INDEX IF NOT EXISTS links_path ON links(path);
             CREATE INDEX IF NOT EXISTS links_dst ON links(dst);
             CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(
                path UNINDEXED, kind UNINDEXED, key UNINDEXED, title UNINDEXED, body,
                tokenize = 'trigram'
             );",
        )?;
        let root_s = root.to_string_lossy().to_string();
        let prev: Option<String> = conn
            .query_row("SELECT v FROM meta WHERE k = 'root'", [], |r| r.get(0))
            .optional()?;
        if prev.as_deref() != Some(root_s.as_str()) {
            conn.execute_batch("DELETE FROM docs; DELETE FROM docs_fts; DELETE FROM links;")?;
            conn.execute("INSERT OR REPLACE INTO meta(k, v) VALUES ('root', ?1)", params![root_s])?;
        }
        Ok(Self {
            conn,
            root: root.to_path_buf(),
        })
    }

    pub fn rel(&self, path: &Path) -> Option<String> {
        rel_string(&self.root, path)
    }

    /// Walk the vault and bring the index up to date.
    pub fn full_scan(&mut self) -> Result<usize> {
        let mut seen = HashSet::new();
        let mut changed = 0;
        for dir in [
            JOURNAL_DIR,
            WEEKLY_DIR,
            LIBRARY_DIR,
            records::PROJECTS_DIR,
            records::SUBMISSIONS_DIR,
            "ideas",
            "reviews",
        ] {
            let base = self.root.join(dir);
            if !base.is_dir() {
                continue;
            }
            for entry in walkdir::WalkDir::new(&base).into_iter().filter_map(|e| e.ok()) {
                if !entry.file_type().is_file() {
                    continue;
                }
                let path = entry.path().to_path_buf();
                if let Some(rel) = self.rel(&path) {
                    if classify(&rel).is_some() {
                        if self.index_file(&path)? {
                            changed += 1;
                        }
                        seen.insert(rel);
                    }
                }
            }
        }
        let existing: Vec<String> = {
            let mut stmt = self.conn.prepare("SELECT path FROM docs")?;
            let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
            rows.filter_map(|r| r.ok()).collect()
        };
        for rel in existing {
            if !seen.contains(&rel) {
                self.remove_rel(&rel)?;
                changed += 1;
            }
        }
        Ok(changed)
    }

    /// (Re)index one file. Returns true if the index changed.
    pub fn index_file(&mut self, path: &Path) -> Result<bool> {
        let Some(rel) = self.rel(path) else { return Ok(false) };
        let Some(kind) = classify(&rel) else { return Ok(false) };
        let meta = match std::fs::metadata(path) {
            Ok(m) => m,
            Err(_) => {
                self.remove_rel(&rel)?;
                return Ok(true);
            }
        };
        let mtime = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let size = meta.len() as i64;
        let current: Option<(i64, i64)> = self
            .conn
            .query_row("SELECT mtime, size FROM docs WHERE path = ?1", params![rel], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .optional()?;
        if current == Some((mtime, size)) {
            return Ok(false);
        }
        let raw = std::fs::read_to_string(path).unwrap_or_default();
        let (title, body) = extract_text(&kind, &raw);
        let body = strip_color_tags(&body);
        let graph = crate::kgraph::analyze(&kind, &rel, &raw);
        let (node, info) = match &graph {
            Some(g) => (g.node.clone(), g.info.as_ref().map(|v| v.to_string()).unwrap_or_default()),
            None => (String::new(), String::new()),
        };
        let tx = self.conn.transaction()?;
        tx.execute("DELETE FROM docs_fts WHERE path = ?1", params![rel])?;
        tx.execute(
            "INSERT INTO docs_fts(path, kind, key, title, body) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![rel, kind.kind_str(), kind.key(), title, body],
        )?;
        tx.execute(
            "INSERT OR REPLACE INTO docs(path, kind, key, mtime, size, node, info) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![rel, kind.kind_str(), kind.key(), mtime, size, node, info],
        )?;
        tx.execute("DELETE FROM links WHERE path = ?1", params![rel])?;
        if let Some(g) = &graph {
            for (dst, k) in &g.links {
                tx.execute(
                    "INSERT INTO links(path, src, dst, kind) VALUES (?1, ?2, ?3, ?4)",
                    params![rel, g.node, dst, k],
                )?;
            }
        }
        tx.commit()?;
        Ok(true)
    }

    pub fn remove_path(&mut self, path: &Path) -> Result<()> {
        if let Some(rel) = self.rel(path) {
            self.remove_rel(&rel)?;
        }
        Ok(())
    }

    fn remove_rel(&mut self, rel: &str) -> Result<()> {
        self.conn.execute("DELETE FROM docs WHERE path = ?1", params![rel])?;
        self.conn.execute("DELETE FROM links WHERE path = ?1", params![rel])?;
        self.conn
            .execute("DELETE FROM docs_fts WHERE path = ?1", params![rel])?;
        Ok(())
    }

    /// The whole knowledge graph: one node per paper / page / idea / journal
    /// day / …, and the links between them.
    pub fn graph(&self) -> Result<crate::kgraph::GraphData> {
        use crate::kgraph::{GraphData, GraphEdge, GraphNode};
        let mut nodes = Vec::new();
        let mut ids = HashSet::new();
        {
            let mut stmt = self.conn.prepare("SELECT node, info FROM docs WHERE node != '' AND info != ''")?;
            let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
            for (id, info) in rows.flatten() {
                if !ids.insert(id.clone()) {
                    continue;
                }
                let kind = id.split(':').next().unwrap_or("").to_string();
                let info: serde_json::Value = serde_json::from_str(&info).unwrap_or(serde_json::Value::Null);
                nodes.push(GraphNode { id, kind, info });
            }
        }
        let mut edges = Vec::new();
        let mut seen = HashSet::new();
        {
            let mut stmt = self.conn.prepare("SELECT src, dst, kind FROM links")?;
            let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?)))?;
            for (s, t, kind) in rows.flatten() {
                if s == t || !ids.contains(&s) || !ids.contains(&t) {
                    continue;
                }
                let pair = if s < t { (s.clone(), t.clone()) } else { (t.clone(), s.clone()) };
                if !seen.insert(pair) {
                    continue;
                }
                edges.push(GraphEdge { s, t, kind });
            }
        }
        Ok(GraphData { nodes, edges })
    }

    /// (kind, title) of a graph node.
    pub fn node_title(&self, id: &str) -> Result<Option<(String, String)>> {
        let info: Option<String> = self
            .conn
            .query_row("SELECT info FROM docs WHERE node = ?1 AND info != '' LIMIT 1", params![id], |r| r.get(0))
            .optional()?;
        Ok(info.map(|i| {
            let v: serde_json::Value = serde_json::from_str(&i).unwrap_or(serde_json::Value::Null);
            let kind = id.split(':').next().unwrap_or("").to_string();
            (kind, v.get("title").and_then(|t| t.as_str()).unwrap_or("").to_string())
        }))
    }

    /// Notes that contain one of `phrases` but don't link to node `id`.
    pub fn mentions(&self, id: &str, phrases: &[String], limit: usize) -> Result<Vec<crate::kgraph::Mention>> {
        let linked: HashSet<String> = {
            let mut stmt = self.conn.prepare("SELECT src FROM links WHERE dst = ?1")?;
            let rows = stmt.query_map(params![id], |r| r.get::<_, String>(0))?;
            rows.flatten().collect()
        };
        let mut out = Vec::new();
        let mut seen = HashSet::new();
        for phrase in phrases {
            let like = format!("%{}%", phrase.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"));
            let sql = format!(
                "SELECT d.path, d.node, d.kind, t.title, t.body FROM docs_fts t JOIN docs d ON d.path = t.path
                 WHERE t.body LIKE ?1 ESCAPE '\\' AND d.kind IN {MENTION_KINDS}
                 ORDER BY d.key DESC LIMIT 200"
            );
            let mut stmt = self.conn.prepare(&sql)?;
            let rows = stmt.query_map(params![like], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                ))
            })?;
            for (path, node, kind, title, body) in rows.flatten() {
                if node == id || linked.contains(&node) || !seen.insert(path.clone()) {
                    continue;
                }
                let title = if kind == "paper-notes" {
                    self.node_title(&node)?.map(|(_, t)| t).unwrap_or(title)
                } else {
                    title
                };
                out.push(crate::kgraph::Mention {
                    path,
                    node,
                    kind,
                    title,
                    phrase: phrase.clone(),
                    snippet: make_snippet(&body, phrase),
                });
                if out.len() >= limit {
                    return Ok(out);
                }
            }
        }
        Ok(out)
    }

    pub fn search(&self, query: &str, limit: usize) -> Result<Vec<SearchHit>> {
        let q = query.trim();
        if q.is_empty() {
            return Ok(vec![]);
        }
        let mut hits = Vec::new();
        if q.chars().count() >= 3 {
            // Trigram FTS: works for Chinese/Japanese/English alike.
            let phrase = format!("\"{}\"", q.replace('"', "\"\""));
            let sql = format!(
                "SELECT kind, key, title, path, snippet(docs_fts, 4, char(1), char(2), '…', 16)
                 FROM docs_fts
                 WHERE docs_fts MATCH ?1 AND kind IN {SEARCH_KINDS}
                 ORDER BY rank LIMIT ?2"
            );
            let mut stmt = self.conn.prepare(&sql)?;
            let rows = stmt.query_map(params![phrase, limit as i64], |r| {
                Ok(SearchHit {
                    kind: r.get(0)?,
                    key: r.get(1)?,
                    title: r.get(2)?,
                    path: r.get(3)?,
                    snippet: r.get(4)?,
                })
            })?;
            hits.extend(rows.filter_map(|r| r.ok()));
        } else {
            // 1–2 characters: trigram can't match, fall back to LIKE.
            let like = format!("%{}%", q.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"));
            let sql = format!(
                "SELECT kind, key, title, path, body FROM docs_fts
                 WHERE body LIKE ?1 ESCAPE '\\' AND kind IN {SEARCH_KINDS}
                 ORDER BY key DESC LIMIT ?2"
            );
            let mut stmt = self.conn.prepare(&sql)?;
            let rows = stmt.query_map(params![like, limit as i64], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                ))
            })?;
            for (kind, key, title, path, body) in rows.filter_map(|r| r.ok()) {
                hits.push(SearchHit {
                    kind,
                    key,
                    title,
                    path,
                    snippet: make_snippet(&body, q),
                });
            }
        }
        // Notes / highlights show their paper's title.
        for h in hits.iter_mut() {
            if h.kind == "paper-notes" || h.kind == "paper-annotations" {
                let t: Option<String> = self
                    .conn
                    .query_row(
                        "SELECT title FROM docs_fts WHERE kind = 'paper' AND key = ?1",
                        params![h.key],
                        |r| r.get(0),
                    )
                    .optional()?;
                if let Some(t) = t {
                    h.title = t;
                }
            }
        }
        Ok(hits)
    }
}

/// (title, searchable text) for a file.
/// Removes the colour tags notes use for text colour and highlight (`<span style="color: …">`,
/// `<mark …>` and their closing tags), so search and the AI see only the words.
pub(crate) fn strip_color_tags(s: &str) -> String {
    if !s.contains('<') {
        return s.to_string();
    }
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('<') {
        out.push_str(&rest[..i]);
        let tail = &rest[i..];
        let lower: String = tail.chars().take(80).collect::<String>().to_ascii_lowercase();
        let tag_len = if lower.starts_with("</span>") {
            Some(7)
        } else if lower.starts_with("</mark>") {
            Some(7)
        } else if lower.starts_with("<span ") || lower.starts_with("<mark") {
            // up to the closing '>' of the tag, if it's one of ours
            tail.find('>').filter(|&end| {
                let t = &lower[..end.min(lower.len())];
                (t.starts_with("<span ") && t.contains("color")) || t == "<mark" || (t.starts_with("<mark ") && t.contains("background"))
            }).map(|end| end + 1)
        } else {
            None
        };
        match tag_len {
            Some(n) => rest = &tail[n..],
            None => {
                out.push('<');
                rest = &tail[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

pub(crate) fn extract_text(kind: &DocKind, raw: &str) -> (String, String) {
    match kind {
        DocKind::PaperMeta(id) => {
            let v: serde_json::Value = serde_json::from_str(raw).unwrap_or(serde_json::Value::Null);
            let s = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
            let list = |k: &str| {
                v.get(k)
                    .and_then(|x| x.as_array())
                    .map(|a| a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(", "))
                    .unwrap_or_default()
            };
            let title = s("title");
            let year = v
                .get("year")
                .map(|y| y.to_string().trim_matches('"').to_string())
                .unwrap_or_default();
            let body = [
                title.clone(),
                list("authors"),
                format!("{} {}", s("venue"), year),
                list("tags"),
                s("doi"),
                s("abstract"),
            ]
            .into_iter()
            .filter(|x| !x.trim().is_empty())
            .collect::<Vec<_>>()
            .join("\n");
            (if title.is_empty() { id.clone() } else { title }, body)
        }
        DocKind::PaperAnnotations(id) => {
            let v: serde_json::Value = serde_json::from_str(raw).unwrap_or(serde_json::Value::Null);
            let mut parts = Vec::new();
            if let Some(items) = v.get("highlights").and_then(|x| x.as_array()) {
                for h in items {
                    for k in ["text", "note"] {
                        if let Some(t) = h.get(k).and_then(|x| x.as_str()) {
                            if !t.trim().is_empty() {
                                parts.push(t.to_string());
                            }
                        }
                    }
                }
            }
            (id.clone(), parts.join("\n"))
        }
        DocKind::Project(id) => match serde_json::from_str::<serde_json::Value>(raw) {
            Ok(v) if v.is_object() => {
                let s = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
                let name = Some(s("name")).filter(|n| !n.is_empty()).unwrap_or_else(|| id.clone());
                let keywords = v
                    .get("keywords")
                    .and_then(|x| x.as_array())
                    .map(|a| a.iter().filter_map(|k| k.as_str()).collect::<Vec<_>>().join(" "))
                    .unwrap_or_default();
                (name.clone(), format!("{name}\n{}\n{}\n{keywords}", s("description"), s("question")))
            }
            // projects/<id>/notes.md — the research notebook.
            _ => {
                let title: String = raw
                    .lines()
                    .map(|l| l.trim_start_matches('#').trim())
                    .find(|l| !l.is_empty())
                    .unwrap_or("Notes")
                    .chars()
                    .take(60)
                    .collect();
                (title, raw.to_string())
            }
        },
        DocKind::Page(key) | DocKind::Idea(key) | DocKind::Review(key) => {
            let (meta, body) = records::parse(raw);
            let title = meta.get("title").and_then(|x| x.as_str()).filter(|t| !t.is_empty()).unwrap_or(key).to_string();
            let mut parts = vec![title.clone()];
            for (k, v) in &meta {
                if matches!(k.as_str(), "title" | "parent" | "order" | "icon" | "createdAt" | "updatedAt") {
                    continue;
                }
                match v {
                    serde_json::Value::String(s) => parts.push(s.clone()),
                    serde_json::Value::Array(_) | serde_json::Value::Object(_) => parts.push(v.to_string()),
                    _ => {}
                }
            }
            parts.push(body);
            (title, parts.join("\n"))
        }
        DocKind::Card(key) | DocKind::Submission(key) => {
            let (meta, body) = records::parse(raw);
            let title = meta.get("title").and_then(|x| x.as_str()).unwrap_or(key).to_string();
            let mut parts = vec![title.clone()];
            for (k, v) in &meta {
                if k == "title" {
                    continue;
                }
                match v {
                    serde_json::Value::String(s) => parts.push(s.clone()),
                    serde_json::Value::Array(a) => {
                        for x in a {
                            if let Some(s) = x.as_str() {
                                parts.push(s.to_string());
                            } else if x.is_object() {
                                for (_, y) in x.as_object().into_iter().flatten() {
                                    if let Some(s) = y.as_str() {
                                        parts.push(s.to_string());
                                    }
                                }
                            }
                        }
                    }
                    _ => {}
                }
            }
            parts.push(body);
            (title, parts.join("\n"))
        }
        // A paper of the project: title, venue, authors, each version's name and change notes,
        // and the notes body.
        DocKind::Manuscript(key) => {
            let (meta, body) = records::parse(raw);
            let s = |k: &str| meta.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
            let title = Some(s("title")).filter(|t| !t.is_empty()).unwrap_or_else(|| key.clone());
            let mut parts = vec![title.clone(), s("venue")];
            if let Some(a) = meta.get("authors").and_then(|x| x.as_array()) {
                parts.push(a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(", "));
            }
            if let Some(vs) = meta.get("versions").and_then(|x| x.as_array()) {
                for v in vs {
                    for k in ["label", "notes", "arxiv", "doi"] {
                        if let Some(t) = v.get(k).and_then(|x| x.as_str()).filter(|t| !t.trim().is_empty()) {
                            parts.push(t.to_string());
                        }
                    }
                }
            }
            parts.push(body);
            (title, parts.into_iter().filter(|p| !p.trim().is_empty()).collect::<Vec<_>>().join("\n"))
        }
        other => (other.key().to_string(), raw.to_string()),
    }
}

fn make_snippet(body: &str, q: &str) -> String {
    let chars: Vec<char> = body.chars().collect();
    let qc: Vec<char> = q.chars().collect();
    let lower: Vec<char> = chars.iter().flat_map(|c| c.to_lowercase()).collect();
    let ql: Vec<char> = qc.iter().flat_map(|c| c.to_lowercase()).collect();
    // Only trust the lower-cased positions when lower-casing kept lengths equal.
    let found = if lower.len() == chars.len() && ql.len() == qc.len() {
        (0..lower.len().saturating_sub(ql.len().saturating_sub(1)))
            .find(|&i| i + ql.len() <= lower.len() && lower[i..i + ql.len()] == ql[..])
    } else {
        None
    };
    let pos = found.unwrap_or(0);
    let start = pos.saturating_sub(24);
    let end = (pos + qc.len() + 40).min(chars.len());
    let mut s = String::new();
    if start > 0 {
        s.push('…');
    }
    for (i, c) in chars[start..end].iter().enumerate() {
        let idx = start + i;
        if found.is_some() && idx == pos {
            s.push('\u{1}');
        }
        s.push(*c);
        if found.is_some() && idx + 1 == pos + qc.len() {
            s.push('\u{2}');
        }
    }
    if end < chars.len() {
        s.push('…');
    }
    s.replace('\n', " ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn index_and_search() {
        let tmp = std::env::temp_dir().join(format!("kero-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        let root = tmp.join("vault");
        std::fs::create_dir_all(root.join("journal/2026/10")).unwrap();
        std::fs::write(
            root.join("journal/2026/10/2026-10-11.md"),
            "# 今天\n完成了强化学习实验的数据整理",
        )
        .unwrap();
        std::fs::write(root.join("journal/2026/10/2026-10-12.md"), "Reviewed the PPO paper").unwrap();
        let mut idx = Index::open(&tmp.join("index.db"), &root).unwrap();
        assert_eq!(idx.full_scan().unwrap(), 2);
        assert_eq!(idx.full_scan().unwrap(), 0);

        let hits = idx.search("强化学习", 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].key, "2026-10-11");

        let hits = idx.search("实验", 10).unwrap();
        assert_eq!(hits.len(), 1);

        let hits = idx.search("PPO paper", 10).unwrap();
        assert_eq!(hits[0].key, "2026-10-12");

        std::fs::remove_file(root.join("journal/2026/10/2026-10-12.md")).unwrap();
        assert_eq!(idx.full_scan().unwrap(), 1);
        assert!(idx.search("PPO paper", 10).unwrap().is_empty());
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn indexes_papers() {
        let tmp = std::env::temp_dir().join(format!("kero-test-papers-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        let root = tmp.join("vault");
        std::fs::create_dir_all(root.join("library/p-1")).unwrap();
        std::fs::write(
            root.join("library/p-1/meta.json"),
            r#"{"title":"Proximal Policy Optimization Algorithms","authors":["John Schulman"],"year":2017,"tags":["强化学习"]}"#,
        )
        .unwrap();
        std::fs::write(
            root.join("library/p-1/annotations.json"),
            r#"{"highlights":[{"text":"clipped surrogate objective","note":"核心公式"}]}"#,
        )
        .unwrap();
        let mut idx = Index::open(&tmp.join("index.db"), &root).unwrap();
        assert_eq!(idx.full_scan().unwrap(), 2);
        let hits = idx.search("Schulman", 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].title, "Proximal Policy Optimization Algorithms");
        let hits = idx.search("核心公式", 10).unwrap();
        assert_eq!(hits[0].kind, "paper-annotations");
        assert_eq!(hits[0].title, "Proximal Policy Optimization Algorithms");
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn color_tags_are_stripped() {
        assert_eq!(
            strip_color_tags(r#"a <span style="color: #D44C47">red</span> <mark style="background: #FBF3DB">hl</mark> <mark>x</mark> b < c <b>"#),
            "a red hl x b < c <b>"
        );
        assert_eq!(strip_color_tags("no tags"), "no tags");
        assert_eq!(strip_color_tags("中文<span style=\"color: #337EA9\">蓝</span>"), "中文蓝");
    }

    #[test]
    fn snippet_marks_match() {
        let s = make_snippet("abc 实验 def", "实验");
        assert!(s.contains("\u{1}实验\u{2}"));
    }
}
