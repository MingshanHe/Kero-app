//! Local, per-machine SQLite index of the vault. It is a cache only:
//! deleting index.db loses nothing — it is rebuilt from the files.

use crate::fsutil::rel_string;
use crate::vault::{classify, JOURNAL_DIR, WEEKLY_DIR};
use anyhow::Result;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

pub struct Index {
    conn: Connection,
    root: PathBuf,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub kind: String,
    pub key: String,
    pub path: String,
    /// Matched text is wrapped in \u{1} ... \u{2}.
    pub snippet: String,
}

impl Index {
    pub fn open(db_path: &Path, root: &Path) -> Result<Self> {
        let conn = Connection::open(db_path)?;
        conn.execute_batch(
            "PRAGMA journal_mode=WAL;
             CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS docs(
                path TEXT PRIMARY KEY,
                kind TEXT NOT NULL,
                key TEXT NOT NULL,
                mtime INTEGER NOT NULL,
                size INTEGER NOT NULL
             );
             CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(
                path UNINDEXED, kind UNINDEXED, key UNINDEXED, body,
                tokenize = 'trigram'
             );",
        )?;
        let root_s = root.to_string_lossy().to_string();
        let prev: Option<String> = conn
            .query_row("SELECT v FROM meta WHERE k = 'root'", [], |r| r.get(0))
            .optional()?;
        if prev.as_deref() != Some(root_s.as_str()) {
            conn.execute_batch("DELETE FROM docs; DELETE FROM docs_fts;")?;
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
        for dir in [JOURNAL_DIR, WEEKLY_DIR] {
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
        let body = std::fs::read_to_string(path).unwrap_or_default();
        let tx = self.conn.transaction()?;
        tx.execute("DELETE FROM docs_fts WHERE path = ?1", params![rel])?;
        tx.execute(
            "INSERT INTO docs_fts(path, kind, key, body) VALUES (?1, ?2, ?3, ?4)",
            params![rel, kind.kind_str(), kind.key(), body],
        )?;
        tx.execute(
            "INSERT OR REPLACE INTO docs(path, kind, key, mtime, size) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![rel, kind.kind_str(), kind.key(), mtime, size],
        )?;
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
        self.conn
            .execute("DELETE FROM docs_fts WHERE path = ?1", params![rel])?;
        Ok(())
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
            let mut stmt = self.conn.prepare(
                "SELECT kind, key, path, snippet(docs_fts, 3, char(1), char(2), '…', 16)
                 FROM docs_fts
                 WHERE docs_fts MATCH ?1 AND kind IN ('journal', 'weekly')
                 ORDER BY rank LIMIT ?2",
            )?;
            let rows = stmt.query_map(params![phrase, limit as i64], |r| {
                Ok(SearchHit {
                    kind: r.get(0)?,
                    key: r.get(1)?,
                    path: r.get(2)?,
                    snippet: r.get(3)?,
                })
            })?;
            hits.extend(rows.filter_map(|r| r.ok()));
        } else {
            // 1–2 characters: trigram can't match, fall back to LIKE.
            let like = format!("%{}%", q.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"));
            let mut stmt = self.conn.prepare(
                "SELECT kind, key, path, body FROM docs_fts
                 WHERE body LIKE ?1 ESCAPE '\\' AND kind IN ('journal', 'weekly')
                 ORDER BY key DESC LIMIT ?2",
            )?;
            let rows = stmt.query_map(params![like, limit as i64], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                ))
            })?;
            for (kind, key, path, body) in rows.filter_map(|r| r.ok()) {
                hits.push(SearchHit {
                    kind,
                    key,
                    path,
                    snippet: make_snippet(&body, q),
                });
            }
        }
        Ok(hits)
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
    fn snippet_marks_match() {
        let s = make_snippet("abc 实验 def", "实验");
        assert!(s.contains("\u{1}实验\u{2}"));
    }
}
