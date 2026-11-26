//! Paper radar, the parts that need the backend: the AI calls (scoring new papers, writing the
//! daily reports, splitting "what I work on" into directions, text vectors), and the optional keys
//! for OpenAlex and Semantic Scholar. Fetching, ranking and the pages are in src/lib/radar/.
//!
//! The radar uses the assistant's AI service unless it has its own (Settings → AI → Paper radar),
//! e.g. Claude for the assistant and a cheaper model for scoring. Keys stay in the keychain.

use crate::commands::{to_err, AppInfo, CmdResult};
use crate::config::Config;
use crate::llm::{self, Msg, Provider};
use crate::state::AppState;
use anyhow::{anyhow, bail, Result};
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

const KEYRING: &str = "app.kero.desktop.radar";
/// Keys the radar keeps: its own AI service, OpenAlex, Semantic Scholar.
const KEY_NAMES: &[&str] = &["ai", "openalex", "s2"];

fn entry(name: &str) -> Result<keyring::Entry> {
    keyring::Entry::new(KEYRING, name).map_err(|e| anyhow!("无法访问系统钥匙串：{e}"))
}

/// Read once per run of Kero (the keychain can be slow, and every OpenAlex request asks).
static KEYS: Mutex<Option<HashMap<String, Option<String>>>> = Mutex::new(None);

/// A stored key ("openalex", "s2", "ai"), if any.
pub fn service_key(name: &str) -> Option<String> {
    let mut g = KEYS.lock().unwrap_or_else(|e| e.into_inner());
    let map = g.get_or_insert_with(HashMap::new);
    if let Some(v) = map.get(name) {
        return v.clone();
    }
    let v = entry(name).ok().and_then(|e| e.get_password().ok()).map(|k| k.trim().to_string()).filter(|k| !k.is_empty());
    map.insert(name.to_string(), v.clone());
    v
}

fn set_key(name: &str, key: &str) -> Result<()> {
    if !KEY_NAMES.contains(&name) {
        bail!("unknown key {name}");
    }
    let k = key.trim();
    if k.is_empty() {
        let _ = entry(name)?.delete_credential();
    } else {
        entry(name)?.set_password(k).map_err(|e| anyhow!("无法保存密钥：{e}"))?;
    }
    KEYS.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashMap::new).insert(name.to_string(), (!k.is_empty()).then(|| k.to_string()));
    Ok(())
}

// ---------------------------------------------------------------- settings

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RadarSettingsInput {
    pub own: bool,
    #[serde(default)]
    pub provider: String,
    #[serde(default)]
    pub base_url: String,
    #[serde(default)]
    pub score_model: String,
    #[serde(default)]
    pub report_model: String,
    #[serde(default)]
    pub embed_model: String,
    /// The own service's key: None = keep, "" = delete.
    #[serde(default)]
    pub api_key: Option<String>,
}

#[tauri::command(async)]
pub fn radar_set_config(state: State<'_, AppState>, input: RadarSettingsInput) -> CmdResult<AppInfo> {
    (|| -> Result<_> {
        if let Some(k) = input.api_key.as_deref() {
            set_key("ai", k)?;
        }
        let has_key = service_key("ai").is_some();
        let cfg = state.update_config(|c| {
            let r = &mut c.radar;
            r.own = input.own;
            r.provider = if input.provider == "anthropic" { "anthropic".into() } else { "openai".into() };
            r.base_url = input.base_url.trim().to_string();
            if r.base_url.is_empty() {
                r.base_url = if r.provider == "anthropic" { llm::DEFAULT_ANTHROPIC_URL.into() } else { "https://api.openai.com/v1".into() };
            }
            r.score_model = input.score_model.trim().to_string();
            r.report_model = input.report_model.trim().to_string();
            r.embed_model = input.embed_model.trim().to_string();
            r.has_key = has_key;
        })?;
        Ok(AppInfo::from_config(&cfg))
    })()
    .map_err(to_err)
}

#[derive(Debug, Serialize)]
pub struct KeyStatus {
    pub openalex: bool,
    pub s2: bool,
}

#[tauri::command(async)]
pub fn radar_keys() -> KeyStatus {
    KeyStatus { openalex: service_key("openalex").is_some(), s2: service_key("s2").is_some() }
}

/// Save ("" = delete) the OpenAlex or Semantic Scholar key.
#[tauri::command(async)]
pub fn radar_key_set(name: String, key: String) -> CmdResult<KeyStatus> {
    (|| -> Result<_> {
        if name != "openalex" && name != "s2" {
            bail!("unknown key {name}");
        }
        set_key(&name, &key)?;
        Ok(radar_keys())
    })()
    .map_err(to_err)
}

// ---------------------------------------------------------------- AI

/// The service the radar talks to: its own, or the assistant's.
fn endpoint(cfg: &Config) -> Result<llm::Endpoint> {
    if cfg.radar.own {
        let key = service_key("ai").ok_or_else(|| anyhow!("论文雷达单独的 AI 还没有填 API Key（设置 → AI → 论文雷达）"))?;
        return Ok(llm::Endpoint { provider: Provider::from_config(&cfg.radar.provider, &cfg.radar.base_url), base_url: cfg.radar.base_url.clone(), key });
    }
    crate::ai::endpoint(&cfg.ai)
}

/// The model for a task: "score" (scoring and short summaries; also "summary", summaries only),
/// "report" (daily and weekly
/// reports, splitting a paragraph into directions) or "embed" (vectors, "" = none). An empty
/// score / report model means the other one, then the assistant's model (when the radar uses the
/// assistant's service).
pub fn model_for(cfg: &Config, task: &str) -> String {
    let r = &cfg.radar;
    let fallback = if r.own { "" } else { cfg.ai.model.trim() };
    let pick = |a: &str, b: &str| -> String {
        [a.trim(), b.trim(), fallback].into_iter().find(|m| !m.is_empty()).unwrap_or("").to_string()
    };
    match task {
        "embed" => r.embed_model.trim().to_string(),
        "report" => pick(&r.report_model, &r.score_model),
        _ => pick(&r.score_model, &r.report_model),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RadarAiInput {
    pub request_id: String,
    /// "score", "summary" (both use the scoring model), "report" or "plan" (a paragraph →
    /// directions; uses the report model).
    pub task: String,
    pub system: String,
    pub prompt: String,
    #[serde(default)]
    pub max_tokens: Option<u32>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RadarAiOut {
    pub text: String,
    pub model: String,
    pub input: u64,
    pub output: u64,
    /// The answer was cut off by the length limit.
    pub cut: bool,
}

/// One request to the radar's model (no tools, nothing streamed to the page). What is sent is
/// what the page passes: public papers' titles and abstracts, and the user's direction texts.
#[tauri::command]
pub async fn radar_ai(app: AppHandle, input: RadarAiInput) -> CmdResult<RadarAiOut> {
    let st = app.state::<AppState>();
    crate::license::require_pro(&st).map_err(to_err)?;
    let run = async {
        let cfg = st.config_snapshot();
        let ep = endpoint(&cfg)?;
        let model = model_for(&cfg, if input.task == "score" || input.task == "summary" { "score" } else { "report" });
        if model.is_empty() {
            bail!("论文雷达还没有选模型（设置 → AI → 论文雷达）");
        }
        let messages = vec![Msg::User { text: input.prompt.clone(), images: vec![] }];
        let req = llm::Request {
            model: &model,
            system_stable: &input.system,
            system_dynamic: "",
            messages: &messages,
            tools: &[],
            max_tokens: input.max_tokens.unwrap_or(6000).clamp(256, 16000),
        };
        let id = input.request_id.clone();
        let cancelled = || st.ai_cancelled.lock().unwrap_or_else(|e| e.into_inner()).contains(&id);
        let started = std::time::Instant::now();
        let reply = llm::stream(&ep, &req, |_| {}, cancelled).await?;
        crate::kinfo!(
            "radar_ai {} {} done in {:.1}s: in {} out {}",
            input.task,
            model,
            started.elapsed().as_secs_f32(),
            reply.usage.input,
            reply.usage.output
        );
        Ok::<_, anyhow::Error>(RadarAiOut {
            text: reply.text,
            model: model.clone(),
            input: reply.usage.input + reply.usage.cache_read,
            output: reply.usage.output,
            cut: reply.stop == llm::Stop::Length,
        })
    };
    let out = run.await;
    st.ai_cancelled.lock().unwrap_or_else(|e| e.into_inner()).remove(&input.request_id);
    out.map_err(to_err)
}

// ---------------------------------------------------------------- old days

/// Whether a file name in feeds/days/ is a day file ("2026-11-24.json").
fn is_day_file(name: &str) -> Option<chrono::NaiveDate> {
    let stem = name.strip_suffix(".json")?;
    if stem.len() != 10 {
        return None;
    }
    chrono::NaiveDate::parse_from_str(stem, "%Y-%m-%d").ok()
}

/// Delete the radar's day files (feeds/days/YYYY-MM-DD.json) older than `keep_days`; returns how
/// many. Nothing else in the data folder can be touched by this.
#[tauri::command(async)]
pub fn radar_prune(state: State<'_, AppState>, keep_days: u32) -> CmdResult<usize> {
    (|| -> Result<usize> {
        let root = state.require_root()?;
        let dir = root.join("feeds").join("days");
        let cutoff = chrono::Local::now().date_naive() - chrono::Duration::days(keep_days.max(7) as i64);
        let mut n = 0;
        for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if let Some(d) = is_day_file(&name) {
                if d < cutoff && e.file_type().map(|t| t.is_file()).unwrap_or(false) && std::fs::remove_file(e.path()).is_ok() {
                    n += 1;
                }
            }
        }
        Ok(n)
    })()
    .map_err(to_err)
}

// ---------------------------------------------------------------- arXiv PDFs

/// "2611.01234" (new style, optional version) or "cs/0601001" (old style).
fn arxiv_id_ok(id: &str) -> bool {
    let id = id.trim();
    let new_style = {
        let (a, b) = id.split_once('.').unwrap_or(("", ""));
        let b = b.split('v').next().unwrap_or("");
        a.len() == 4 && a.chars().all(|c| c.is_ascii_digit()) && (4..=5).contains(&b.len()) && b.chars().all(|c| c.is_ascii_digit())
    };
    let old_style = id.split_once('/').is_some_and(|(a, b)| a.chars().next().is_some_and(|c| c.is_ascii_lowercase()) && a.len() < 20 && a.chars().all(|c| c.is_ascii_lowercase() || c == '-' || c == '.') && b.len() == 7 && b.chars().all(|c| c.is_ascii_digit()));
    new_style || old_style
}

/// Download a paper's PDF from arXiv into its library entry (adding a radar paper to the library).
#[tauri::command]
pub async fn paper_fetch_arxiv_pdf(app: AppHandle, id: String, arxiv: String) -> CmdResult<crate::library::PaperMeta> {
    let run = async {
        if !crate::vault::is_paper_id(&id) || !arxiv_id_ok(&arxiv) {
            bail!("无效的编号");
        }
        crate::workbench::wait_turn("arxiv.org").await;
        let url = format!("https://arxiv.org/pdf/{}", arxiv.trim());
        let resp = reqwest::Client::builder()
            .user_agent(concat!("Kero/", env!("CARGO_PKG_VERSION"), " (research desktop app)"))
            .timeout(std::time::Duration::from_secs(120))
            .build()?
            .get(&url)
            .send()
            .await
            .map_err(|e| anyhow!("无法连接 arXiv：{e}"))?;
        if !resp.status().is_success() {
            bail!("arXiv HTTP {}", resp.status());
        }
        let bytes = resp.bytes().await?;
        if bytes.len() > 80 << 20 {
            bail!("PDF 太大");
        }
        if bytes.len() < 5 || &bytes[..5] != b"%PDF-" {
            bail!("下载到的不是 PDF");
        }
        let st = app.state::<AppState>();
        let dir = crate::library::library_root(&st)?.join(&id);
        let mut meta = crate::library::read_meta(&dir).ok_or_else(|| anyhow!("文献不存在：{id}"))?;
        crate::fsutil::write_atomic(&dir.join(crate::library::PDF_NAME), &bytes)?;
        meta.pdf = Some(crate::library::PDF_NAME.into());
        meta.sha256 = format!("{:x}", Sha256::digest(&bytes));
        meta.original_name = format!("{}.pdf", arxiv.trim().replace('/', "_"));
        meta.updated_at = crate::library::now();
        crate::library::write_meta(&dir, &meta)?;
        Ok::<_, anyhow::Error>(meta)
    };
    run.await.map_err(to_err)
}

// ---------------------------------------------------------------- for the assistant (and agents)
//
// The radar's data are plain JSON in the data folder (docs/RADAR.md): feeds/profile.json,
// feeds/days/YYYY-MM-DD.json. An update is asked for by writing feeds/request.json; Kero, when
// open, notices it and runs one.

fn read_json(path: &std::path::Path) -> Option<serde_json::Value> {
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

/// Direction id → name (enabled ones).
fn directions(root: &std::path::Path) -> Vec<(String, String)> {
    read_json(&root.join("feeds").join("profile.json"))
        .and_then(|p| p.get("directions").and_then(|d| d.as_array()).cloned())
        .unwrap_or_default()
        .iter()
        .filter(|d| d.get("off").and_then(|o| o.as_bool()) != Some(true))
        .filter_map(|d| Some((d.get("id")?.as_str()?.to_string(), d.get("name")?.as_str()?.to_string())))
        .collect()
}

fn pick_dir(dirs: &[(String, String)], name: Option<&str>) -> Result<Option<String>> {
    let Some(n) = name else { return Ok(None) };
    let n = n.to_lowercase();
    dirs.iter()
        .find(|(_, d)| d.to_lowercase() == n)
        .or_else(|| dirs.iter().find(|(_, d)| d.to_lowercase().contains(&n)))
        .map(|(id, _)| Some(id.clone()))
        .ok_or_else(|| anyhow!("no direction named {name:?}; directions: {}", dirs.iter().map(|d| d.1.as_str()).collect::<Vec<_>>().join(", ")))
}

/// A paper's final score in a direction (or its best).
fn score(p: &serde_json::Value, dir: Option<&str>) -> f64 {
    let d = p.get("d").and_then(|d| d.as_object());
    match (d, dir) {
        (Some(m), Some(id)) => m.get(id).and_then(|s| s.get("f")).and_then(|f| f.as_f64()).unwrap_or(-1.0),
        (Some(m), None) => m.values().filter_map(|s| s.get("f").and_then(|f| f.as_f64())).fold(0.0, f64::max),
        _ => 0.0,
    }
}

fn paper_line(p: &serde_json::Value, dir: Option<&str>) -> String {
    let s = |k: &str| p.get(k).and_then(|v| v.as_str()).unwrap_or("");
    let authors: Vec<&str> = p.get("authors").and_then(|a| a.as_array()).map(|a| a.iter().filter_map(|x| x.as_str()).take(4).collect()).unwrap_or_default();
    let tags: Vec<&str> = p.get("tags").and_then(|a| a.as_array()).map(|a| a.iter().filter_map(|x| x.as_str()).collect()).unwrap_or_default();
    let mut line = format!("- [{:.1}] {} — {}{}", score(p, dir), s("title"), authors.join(", "), if authors.len() >= 4 { " et al." } else { "" });
    if !s("venue").is_empty() {
        line.push_str(&format!(" ({})", s("venue")));
    }
    if !s("url").is_empty() {
        line.push_str(&format!(" {}", s("url")));
    }
    if !s("sum").is_empty() {
        line.push_str(&format!("\n  {}", s("sum")));
    }
    if !s("why").is_empty() {
        line.push_str(&format!("\n  why: {}", s("why")));
    }
    if !tags.is_empty() {
        line.push_str(&format!("\n  tags: {}", tags.join(", ")));
    }
    line
}

fn day_path(root: &std::path::Path, date: &str) -> std::path::PathBuf {
    root.join("feeds").join("days").join(format!("{date}.json"))
}

pub fn tool_today(root: &std::path::Path, date: Option<&str>, direction: Option<&str>, limit: usize) -> Result<String> {
    let date = match date {
        Some(d) => crate::vault::parse_date(d)?.format("%Y-%m-%d").to_string(),
        None => chrono::Local::now().format("%Y-%m-%d").to_string(),
    };
    let dirs = directions(root);
    if dirs.is_empty() {
        return Ok("The paper radar has no research directions yet (Library → Paper radar → Directions).".into());
    }
    let Some(day) = read_json(&day_path(root, &date)) else {
        return Ok(format!("The paper radar has nothing for {date} (it updates after arXiv's daily announcement while Kero is open)."));
    };
    let only = pick_dir(&dirs, direction)?;
    let papers: Vec<serde_json::Value> = day.get("papers").and_then(|p| p.as_array()).cloned().unwrap_or_default();
    let mut out = format!("Paper radar, {date}: {} papers fetched, {} after the first pass.\n", day.get("fetched").and_then(|f| f.as_u64()).unwrap_or(0), papers.len());
    for (id, name) in dirs.iter().filter(|(id, _)| only.as_deref().map_or(true, |o| o == id.as_str())) {
        out.push_str(&format!("\n## {name}\n"));
        if let Some(md) = day.get("reports").and_then(|r| r.get(id)).and_then(|r| r.get("md")).and_then(|m| m.as_str()) {
            out.push_str(md.trim());
            out.push('\n');
        }
        let mut list: Vec<&serde_json::Value> = papers.iter().filter(|p| score(p, Some(id.as_str())) >= 0.0).collect();
        list.sort_by(|a, b| score(b, Some(id.as_str())).partial_cmp(&score(a, Some(id.as_str()))).unwrap_or(std::cmp::Ordering::Equal));
        out.push_str("\nPapers (score 0-10):\n");
        for p in list.into_iter().take(limit.clamp(1, 50)) {
            out.push_str(&paper_line(p, Some(id.as_str())));
            out.push('\n');
        }
    }
    Ok(out)
}

pub fn tool_search(root: &std::path::Path, query: &str, direction: Option<&str>, min_score: f64, tag: Option<&str>, limit: usize) -> Result<String> {
    let dirs = directions(root);
    let only = pick_dir(&dirs, direction)?;
    let words: Vec<String> = query.to_lowercase().split_whitespace().map(|w| w.to_string()).collect();
    let mut hits: Vec<(String, f64, serde_json::Value)> = vec![];
    let today = chrono::Local::now().date_naive();
    for k in 0..60 {
        let date = (today - chrono::Duration::days(k)).format("%Y-%m-%d").to_string();
        let Some(day) = read_json(&day_path(root, &date)) else { continue };
        for p in day.get("papers").and_then(|p| p.as_array()).cloned().unwrap_or_default() {
            let sc = score(&p, only.as_deref());
            if sc < min_score || (only.is_some() && sc < 0.0) {
                continue;
            }
            if let Some(t) = tag {
                if !p.get("tags").and_then(|a| a.as_array()).is_some_and(|a| a.iter().any(|x| x.as_str() == Some(t))) {
                    continue;
                }
            }
            let text = ["title", "abstract", "sum", "venue"].iter().map(|k| p.get(*k).and_then(|v| v.as_str()).unwrap_or("")).collect::<Vec<_>>().join(" ").to_lowercase()
                + " "
                + &p.get("authors").and_then(|a| a.as_array()).map(|a| a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(" ")).unwrap_or_default().to_lowercase();
            if words.iter().all(|w| text.contains(w.as_str())) {
                hits.push((date.clone(), sc, p));
            }
        }
    }
    if hits.is_empty() {
        return Ok("No papers found by the paper radar for that.".into());
    }
    hits.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal).then(b.0.cmp(&a.0)));
    let n = hits.len();
    let mut out = format!("{n} paper(s):\n");
    for (date, _, p) in hits.into_iter().take(limit.clamp(1, 60)) {
        out.push_str(&format!("{date} {}\n", paper_line(&p, only.as_deref())));
    }
    Ok(out)
}

/// Ask for an update: Kero (when open) sees feeds/request.json change and runs one.
pub fn tool_request(root: &std::path::Path) -> Result<String> {
    let dir = root.join("feeds");
    std::fs::create_dir_all(&dir)?;
    crate::fsutil::write_atomic(&dir.join("request.json"), serde_json::json!({ "at": chrono::Utc::now().to_rfc3339(), "by": "assistant" }).to_string().as_bytes())?;
    Ok("Asked the paper radar to update. It runs in the background while Kero is open; new papers appear in a few minutes.".into())
}

// ---------------------------------------------------------------- vectors

/// Vectors already computed, on this computer only (app cache, not synced): the same paper text
/// with the same model is never sent twice. Kept to the most recently used entries.
#[derive(Default, Serialize, Deserialize)]
struct EmbCache {
    /// hash(model, text) → (vector as base64 f32 little-endian, day last used).
    entries: HashMap<String, (String, u32)>,
}

const EMB_KEEP: usize = 6000;
static EMB: Mutex<Option<EmbCache>> = Mutex::new(None);

fn emb_path(app: &AppHandle) -> Result<std::path::PathBuf> {
    let dir = app.path().app_cache_dir().map_err(|e| anyhow!("{e}"))?;
    std::fs::create_dir_all(&dir)?;
    Ok(dir.join("radar-vectors.json"))
}

fn emb_hash(model: &str, text: &str) -> String {
    let mut h = Sha256::new();
    h.update(model.as_bytes());
    h.update([0u8]);
    h.update(text.as_bytes());
    h.finalize().iter().take(16).map(|b| format!("{b:02x}")).collect()
}

fn pack(v: &[f32]) -> String {
    let bytes: Vec<u8> = v.iter().flat_map(|x| x.to_le_bytes()).collect();
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

fn unpack(s: &str) -> Option<Vec<f32>> {
    let b = base64::engine::general_purpose::STANDARD.decode(s).ok()?;
    if b.len() % 4 != 0 {
        return None;
    }
    Some(b.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect())
}

fn today_num() -> u32 {
    (chrono::Utc::now().timestamp() / 86400) as u32
}

/// Vectors for `texts` (in order) from the radar's vector model; cached ones aren't asked again.
#[tauri::command]
pub async fn radar_embed(app: AppHandle, texts: Vec<String>) -> CmdResult<Vec<Vec<f32>>> {
    let run = async {
        if texts.len() > 2000 {
            bail!("too many texts");
        }
        let st = app.state::<AppState>();
        let cfg = st.config_snapshot();
        let model = model_for(&cfg, "embed");
        if model.is_empty() {
            bail!("还没有填写向量模型");
        }
        let path = emb_path(&app)?;
        let day = today_num();
        let hashes: Vec<String> = texts.iter().map(|t| emb_hash(&model, t)).collect();
        // What's cached already.
        let mut out: Vec<Option<Vec<f32>>> = {
            let mut g = EMB.lock().unwrap_or_else(|e| e.into_inner());
            let cache = g.get_or_insert_with(|| std::fs::read_to_string(&path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default());
            hashes
                .iter()
                .map(|h| {
                    let hit = cache.entries.get_mut(h)?;
                    hit.1 = day;
                    unpack(&hit.0)
                })
                .collect()
        };
        let missing: Vec<usize> = (0..texts.len()).filter(|&i| out[i].is_none()).collect();
        if !missing.is_empty() {
            let ep = endpoint(&cfg)?;
            let ask: Vec<String> = missing.iter().map(|&i| texts[i].chars().take(6000).collect()).collect();
            let got = llm::embed(&ep, &model, &ask).await?;
            let mut g = EMB.lock().unwrap_or_else(|e| e.into_inner());
            let cache = g.get_or_insert_with(EmbCache::default);
            for (k, v) in missing.iter().zip(got) {
                cache.entries.insert(hashes[*k].clone(), (pack(&v), day));
                out[*k] = Some(v);
            }
            if cache.entries.len() > EMB_KEEP {
                let mut by_age: Vec<(String, u32)> = cache.entries.iter().map(|(h, (_, d))| (h.clone(), *d)).collect();
                by_age.sort_by_key(|x| x.1);
                let drop = cache.entries.len() - EMB_KEEP;
                for (h, _) in by_age.into_iter().take(drop) {
                    cache.entries.remove(&h);
                }
            }
        }
        // Save (also the "last used" days of cache hits).
        {
            let g = EMB.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(cache) = g.as_ref() {
                if let Ok(s) = serde_json::to_string(cache) {
                    let _ = crate::fsutil::write_atomic(&path, s.as_bytes());
                }
            }
        }
        Ok::<_, anyhow::Error>(out.into_iter().map(|v| v.unwrap_or_default()).collect())
    };
    run.await.map_err(to_err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn models_fall_back() {
        let mut c = Config::default();
        c.ai.model = "assistant".into();
        assert_eq!(model_for(&c, "score"), "assistant");
        assert_eq!(model_for(&c, "report"), "assistant");
        assert_eq!(model_for(&c, "embed"), "");
        c.radar.score_model = "cheap".into();
        assert_eq!(model_for(&c, "score"), "cheap");
        assert_eq!(model_for(&c, "report"), "cheap");
        c.radar.report_model = "strong".into();
        assert_eq!(model_for(&c, "report"), "strong");
        // Its own service never borrows the assistant's model name.
        let mut o = Config::default();
        o.ai.model = "assistant".into();
        o.radar.own = true;
        assert_eq!(model_for(&o, "score"), "");
        o.radar.report_model = "gemini-2.5-flash".into();
        assert_eq!(model_for(&o, "score"), "gemini-2.5-flash");
    }

    #[test]
    fn arxiv_ids() {
        assert!(arxiv_id_ok("2611.01234"));
        assert!(arxiv_id_ok("2611.01234v2"));
        assert!(arxiv_id_ok("2401.1234"));
        assert!(arxiv_id_ok("cs/0601001"));
        assert!(!arxiv_id_ok("../etc/passwd"));
        assert!(!arxiv_id_ok("../0601001"));
        assert!(!arxiv_id_ok("2611.01234?x=1"));
        assert!(!arxiv_id_ok("https://evil.example/2611.01234"));
        assert!(!arxiv_id_ok(""));
    }

    #[test]
    fn assistant_tools() {
        let root = std::env::temp_dir().join(format!("kero-radar-{}", std::process::id()));
        let days = root.join("feeds").join("days");
        std::fs::create_dir_all(&days).unwrap();
        std::fs::write(
            root.join("feeds").join("profile.json"),
            r#"{"v":1,"directions":[{"id":"d1","name":"VLA / world models"},{"id":"d2","name":"Bio-inspired","off":true}]}"#,
        )
        .unwrap();
        let today = chrono::Local::now().format("%Y-%m-%d").to_string();
        std::fs::write(
            days.join(format!("{today}.json")),
            r####"{"v":1,"fetched":300,"papers":[
              {"key":"arxiv:1","title":"Compact VLA policies","authors":["A B"],"abstract":"vision language action","url":"https://arxiv.org/abs/1","d":{"d1":{"l":0.8,"ai":9,"f":9}},"sum":"small VLA","tags":["code","real"]},
              {"key":"arxiv:2","title":"Medical segmentation","authors":["C D"],"abstract":"ct scans","d":{"d1":{"l":0.1,"ai":1,"f":1}}}
            ],"reports":{"d1":{"md":"### Headline\n#### Today\nGood day [P1]","papers":["arxiv:1"]}}}"####,
        )
        .unwrap();
        let out = tool_today(&root, None, None, 10).unwrap();
        assert!(out.contains("300 papers fetched"), "{out}");
        assert!(out.contains("## VLA / world models"));
        assert!(!out.contains("Bio-inspired"), "directions that are off are left out");
        assert!(out.find("Compact VLA").unwrap() < out.find("Medical").unwrap(), "sorted by score");
        assert!(out.contains("Headline"));
        assert!(tool_today(&root, None, Some("nothing like it"), 10).is_err());
        let found = tool_search(&root, "vla", None, 5.0, Some("real"), 10).unwrap();
        assert!(found.contains("Compact VLA") && !found.contains("Medical"), "{found}");
        assert!(tool_search(&root, "vla", None, 9.5, None, 10).unwrap().starts_with("No papers"));
        tool_request(&root).unwrap();
        let req: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(root.join("feeds").join("request.json")).unwrap()).unwrap();
        assert!(req.get("at").and_then(|a| a.as_str()).is_some());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn day_files() {
        assert!(is_day_file("2026-11-24.json").is_some());
        assert!(is_day_file("2026-11-24.json.bak").is_none());
        assert!(is_day_file("profile.json").is_none());
        assert!(is_day_file("2026-13-01.json").is_none());
        assert!(is_day_file("../2026-11-24.json").is_none());
    }

    #[test]
    fn vectors_round_trip() {
        let v = vec![0.5f32, -1.25, 3.0e-7, 42.0];
        assert_eq!(unpack(&pack(&v)).unwrap(), v);
        assert_ne!(emb_hash("a", "text"), emb_hash("b", "text"));
        assert_eq!(emb_hash("a", "text").len(), 32);
    }
}
