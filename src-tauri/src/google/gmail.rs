//! Gmail: unified thread list across accounts, reading, sending and labels.

use super::oauth::GMAIL_SCOPE;
use super::{access_token, api_error_message, get_json};
use crate::commands::{to_err, CmdResult};
use crate::state::AppState;
use anyhow::{anyhow, bail, Result};
use base64::alphabet;
use base64::engine::general_purpose::{GeneralPurpose, GeneralPurposeConfig, STANDARD, URL_SAFE_NO_PAD};
use base64::engine::DecodePaddingMode;
use base64::Engine;
use futures::stream::{self, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use tauri::State;

pub(super) const GMAIL: &str = "https://gmail.googleapis.com/gmail/v1/users/me";

/// Gmail uses URL-safe base64, with or without padding.
const B64URL: GeneralPurpose = GeneralPurpose::new(
    &alphabet::URL_SAFE,
    GeneralPurposeConfig::new().with_decode_padding_mode(DecodePaddingMode::Indifferent),
);

pub(super) fn gmail_accounts(state: &AppState, only: &[String]) -> Vec<String> {
    state
        .config_snapshot()
        .accounts
        .into_iter()
        .filter(|a| a.scopes.iter().any(|s| s == GMAIL_SCOPE))
        .map(|a| a.email)
        .filter(|e| only.is_empty() || only.contains(e))
        .collect()
}

pub(super) fn header(headers: &Value, name: &str) -> String {
    headers
        .as_array()
        .and_then(|hs| {
            hs.iter().find(|h| {
                h.get("name")
                    .and_then(|n| n.as_str())
                    .map(|n| n.eq_ignore_ascii_case(name))
                    .unwrap_or(false)
            })
        })
        .and_then(|h| h.get("value"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string()
}

/// "Name <a@b.c>" -> ("Name", "a@b.c")
pub fn split_address(s: &str) -> (String, String) {
    let s = s.trim();
    if let (Some(a), Some(b)) = (s.rfind('<'), s.rfind('>')) {
        if a < b {
            let name = s[..a].trim().trim_matches('"').trim().to_string();
            let email = s[a + 1..b].trim().to_string();
            return (if name.is_empty() { email.clone() } else { name }, email);
        }
    }
    (s.to_string(), s.to_string())
}

pub(super) fn labels_of(msg: &Value) -> Vec<String> {
    msg.get("labelIds")
        .and_then(|l| l.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect())
        .unwrap_or_default()
}

pub(super) fn internal_date(msg: &Value) -> i64 {
    msg.get("internalDate")
        .and_then(|d| d.as_str())
        .and_then(|d| d.parse().ok())
        .unwrap_or(0)
}

// ---------------------------------------------------------------- list

/// Headers needed for the thread list and for grouping (see mail/groups.json).
pub(super) const META_HEADERS: [&str; 6] = ["From", "Subject", "Date", "To", "List-Id", "List-Unsubscribe"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadSummary {
    pub account: String,
    pub id: String,
    pub subject: String,
    pub from: String,
    pub from_email: String,
    pub snippet: String,
    /// Milliseconds since epoch of the newest message.
    pub date: i64,
    pub unread: bool,
    pub starred: bool,
    pub count: usize,
    pub labels: Vec<String>,
    pub has_attachment: bool,
    /// To of the newest message.
    pub to: String,
    /// List-Id header (mailing lists).
    pub list: String,
    /// Has a List-Unsubscribe header (newsletters, notifications).
    pub bulk: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListInput {
    /// Accounts to include; empty = every account with Gmail access.
    #[serde(default)]
    pub accounts: Vec<String>,
    /// INBOX, UNREAD, STARRED, SENT … (None = all mail).
    pub label: Option<String>,
    #[serde(default)]
    pub query: String,
    /// Continue from a previous page (per account).
    #[serde(default)]
    pub page_tokens: HashMap<String, String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListOutput {
    pub threads: Vec<ThreadSummary>,
    pub next_page_tokens: HashMap<String, String>,
    pub errors: Vec<String>,
}

fn summarize(account: &str, thread: &Value) -> Option<ThreadSummary> {
    let id = thread.get("id")?.as_str()?.to_string();
    let msgs = thread.get("messages")?.as_array()?;
    let first = msgs.first()?;
    let last = msgs.last()?;
    let mut labels: Vec<String> = Vec::new();
    for m in msgs {
        for l in labels_of(m) {
            if !labels.contains(&l) {
                labels.push(l);
            }
        }
    }
    let subject = header(&first["payload"]["headers"], "Subject");
    let (from, from_email) = split_address(&header(&last["payload"]["headers"], "From"));
    let list = msgs
        .iter()
        .map(|m| header(&m["payload"]["headers"], "List-Id"))
        .find(|l| !l.is_empty())
        .unwrap_or_default();
    let bulk = msgs
        .iter()
        .any(|m| !header(&m["payload"]["headers"], "List-Unsubscribe").is_empty());
    let has_attachment = msgs.iter().any(|m| {
        m.pointer("/payload/mimeType")
            .and_then(|x| x.as_str())
            .map(|t| t.eq_ignore_ascii_case("multipart/mixed"))
            .unwrap_or(false)
    });
    Some(ThreadSummary {
        account: account.to_string(),
        id,
        subject,
        from,
        from_email,
        snippet: html_unescape(last.get("snippet").and_then(|s| s.as_str()).unwrap_or("")),
        date: internal_date(last),
        unread: labels.iter().any(|l| l == "UNREAD"),
        starred: labels.iter().any(|l| l == "STARRED"),
        count: msgs.len(),
        labels,
        has_attachment,
        to: header(&last["payload"]["headers"], "To"),
        list,
        bulk,
    })
}

/// Thread summaries already fetched, keyed by account and thread, with the
/// thread's historyId: unchanged threads aren't fetched again on refresh.
struct SummaryCache {
    map: HashMap<(String, String), (String, ThreadSummary)>,
    order: VecDeque<(String, String)>,
}

const SUMMARY_CACHE_MAX: usize = 5000;
static SUMMARIES: Mutex<Option<SummaryCache>> = Mutex::new(None);

fn cached_summary(account: &str, id: &str, history: &str) -> Option<ThreadSummary> {
    if history.is_empty() {
        return None;
    }
    let g = SUMMARIES.lock().unwrap_or_else(|e| e.into_inner());
    let (h, s) = g.as_ref()?.map.get(&(account.to_string(), id.to_string()))?;
    (h == history).then(|| s.clone())
}

fn remember_summary(account: &str, history: &str, summary: &ThreadSummary) {
    if history.is_empty() {
        return;
    }
    let mut g = SUMMARIES.lock().unwrap_or_else(|e| e.into_inner());
    let c = g.get_or_insert_with(|| SummaryCache { map: HashMap::new(), order: VecDeque::new() });
    let key = (account.to_string(), summary.id.clone());
    if c.map.insert(key.clone(), (history.to_string(), summary.clone())).is_none() {
        c.order.push_back(key);
    }
    while c.order.len() > SUMMARY_CACHE_MAX {
        if let Some(old) = c.order.pop_front() {
            c.map.remove(&old);
        }
    }
}

pub(super) fn html_unescape(s: &str) -> String {
    s.replace("&#39;", "'")
        .replace("&quot;", "\"")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
}

async fn list_account(
    state: &AppState,
    account: &str,
    label: Option<&str>,
    query: &str,
    page_token: Option<&str>,
) -> Result<(Vec<ThreadSummary>, Option<String>)> {
    let mut q: Vec<(&str, String)> = vec![("maxResults", "40".into())];
    if let Some(l) = label {
        q.push(("labelIds", l.to_string()));
    }
    if !query.trim().is_empty() {
        q.push(("q", query.trim().to_string()));
    }
    if let Some(t) = page_token {
        q.push(("pageToken", t.to_string()));
    }
    let list = get_json(state, account, &format!("{GMAIL}/threads"), &q).await?;
    // (thread id, historyId): the historyId changes whenever anything in the thread does.
    let ids: Vec<(String, String)> = list
        .get("threads")
        .and_then(|t| t.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|t| {
                    let id = t.get("id")?.as_str()?.to_string();
                    let h = t.get("historyId").and_then(|h| h.as_str()).unwrap_or("").to_string();
                    Some((id, h))
                })
                .collect()
        })
        .unwrap_or_default();
    let next = list
        .get("nextPageToken")
        .and_then(|t| t.as_str())
        .map(|s| s.to_string());

    let meta_q: Vec<(&str, String)> = META_HEADERS
        .iter()
        .map(|h| ("metadataHeaders", h.to_string()))
        .chain(std::iter::once(("format", "metadata".to_string())))
        .collect();
    let threads: Vec<Option<ThreadSummary>> = stream::iter(ids)
        .map(|(id, history)| {
            let meta_q = meta_q.clone();
            async move {
                if let Some(s) = cached_summary(account, &id, &history) {
                    return Some(s);
                }
                let t = get_json(state, account, &format!("{GMAIL}/threads/{id}"), &meta_q)
                    .await
                    .ok()?;
                let s = summarize(account, &t)?;
                remember_summary(account, &history, &s);
                Some(s)
            }
        })
        .buffered(8)
        .collect()
        .await;
    Ok((threads.into_iter().flatten().collect(), next))
}

#[tauri::command]
pub async fn gmail_list(state: State<'_, AppState>, input: ListInput) -> CmdResult<ListOutput> {
    let accounts = gmail_accounts(&state, &input.accounts);
    // When paging, only continue accounts that still have more results.
    let accounts: Vec<String> = if input.page_tokens.is_empty() {
        accounts
    } else {
        accounts
            .into_iter()
            .filter(|a| input.page_tokens.contains_key(a))
            .collect()
    };
    let results = futures::future::join_all(accounts.iter().map(|a| {
        list_account(
            &state,
            a,
            input.label.as_deref(),
            &input.query,
            input.page_tokens.get(a).map(|s| s.as_str()),
        )
    }))
    .await;
    let mut out = ListOutput {
        threads: vec![],
        next_page_tokens: HashMap::new(),
        errors: vec![],
    };
    for (account, r) in accounts.iter().zip(results) {
        match r {
            Ok((mut threads, next)) => {
                out.threads.append(&mut threads);
                if let Some(n) = next {
                    out.next_page_tokens.insert(account.clone(), n);
                }
            }
            Err(e) => out.errors.push(format!("{account}: {e:#}")),
        }
    }
    out.threads.sort_by(|a, b| b.date.cmp(&a.date));
    Ok(out)
}

/// Unread inbox threads across all Gmail accounts (newest first).
pub async fn unread_threads(state: &AppState, limit: usize) -> Vec<ThreadSummary> {
    let accounts = gmail_accounts(state, &[]);
    let results = futures::future::join_all(
        accounts
            .iter()
            .map(|a| list_account(state, a, Some("INBOX"), "is:unread", None)),
    )
    .await;
    let mut out: Vec<ThreadSummary> = results
        .into_iter()
        .filter_map(|r| r.ok())
        .flat_map(|(t, _)| t)
        .collect();
    out.sort_by(|a, b| b.date.cmp(&a.date));
    out.truncate(limit);
    out
}

#[tauri::command]
pub async fn gmail_unread_counts(state: State<'_, AppState>) -> CmdResult<HashMap<String, i64>> {
    let accounts = gmail_accounts(&state, &[]);
    let url = format!("{GMAIL}/labels/INBOX");
    let results = futures::future::join_all(accounts.iter().map(|a| get_json(&state, a, &url, &[]))).await;
    let mut out = HashMap::new();
    for (a, r) in accounts.iter().zip(results) {
        if let Ok(v) = r {
            out.insert(a.clone(), v.get("threadsUnread").and_then(|n| n.as_i64()).unwrap_or(0));
        }
    }
    Ok(out)
}

// ---------------------------------------------------------------- read

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Attachment {
    pub id: String,
    pub filename: String,
    pub mime_type: String,
    pub size: i64,
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MailMessage {
    pub id: String,
    pub thread_id: String,
    pub from: String,
    pub from_email: String,
    pub to: String,
    pub cc: String,
    pub date: i64,
    pub subject: String,
    /// RFC 822 Message-ID, used for replies.
    pub message_id: String,
    pub references: String,
    pub html: Option<String>,
    pub text: Option<String>,
    pub attachments: Vec<Attachment>,
    pub unread: bool,
    pub labels: Vec<String>,
}

fn charset_of(headers: &Value) -> Option<String> {
    let ct = header(headers, "Content-Type");
    let lower = ct.to_lowercase();
    let pos = lower.find("charset=")?;
    let rest = &ct[pos + 8..];
    let cs: String = rest
        .trim_start_matches(['"', '\''])
        .chars()
        .take_while(|c| !matches!(c, '"' | '\'' | ';' | ' '))
        .collect();
    if cs.is_empty() {
        None
    } else {
        Some(cs)
    }
}

/// Decode a body part using the charset declared in its headers.
pub fn decode_body(data: &str, charset: Option<&str>) -> String {
    let bytes = match B64URL.decode(data.trim()) {
        Ok(b) => b,
        Err(_) => return String::new(),
    };
    let enc = charset
        .and_then(|c| encoding_rs::Encoding::for_label(c.as_bytes()))
        .unwrap_or(encoding_rs::UTF_8);
    let (text, _, _) = enc.decode(&bytes);
    text.into_owned()
}

fn walk_parts(part: &Value, msg: &mut MailMessage) {
    let mime = part
        .get("mimeType")
        .and_then(|m| m.as_str())
        .unwrap_or("")
        .to_lowercase();
    let filename = part.get("filename").and_then(|f| f.as_str()).unwrap_or("");
    let body = &part["body"];
    if !filename.is_empty() {
        if let Some(aid) = body.get("attachmentId").and_then(|a| a.as_str()) {
            msg.attachments.push(Attachment {
                id: aid.to_string(),
                filename: filename.to_string(),
                mime_type: mime.clone(),
                size: body.get("size").and_then(|s| s.as_i64()).unwrap_or(0),
            });
        }
    } else if let Some(data) = body.get("data").and_then(|d| d.as_str()) {
        let charset = charset_of(&part["headers"]);
        if mime == "text/html" && msg.html.is_none() {
            msg.html = Some(decode_body(data, charset.as_deref()));
        } else if mime == "text/plain" && msg.text.is_none() {
            msg.text = Some(decode_body(data, charset.as_deref()));
        }
    }
    if let Some(parts) = part.get("parts").and_then(|p| p.as_array()) {
        for p in parts {
            walk_parts(p, msg);
        }
    }
}

pub fn parse_message(m: &Value) -> MailMessage {
    let headers = &m["payload"]["headers"];
    let (from, from_email) = split_address(&header(headers, "From"));
    let labels = labels_of(m);
    let mut msg = MailMessage {
        id: m.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string(),
        thread_id: m.get("threadId").and_then(|x| x.as_str()).unwrap_or("").to_string(),
        from,
        from_email,
        to: header(headers, "To"),
        cc: header(headers, "Cc"),
        date: internal_date(m),
        subject: header(headers, "Subject"),
        message_id: header(headers, "Message-ID"),
        references: header(headers, "References"),
        unread: labels.iter().any(|l| l == "UNREAD"),
        labels,
        ..Default::default()
    };
    walk_parts(&m["payload"], &mut msg);
    msg
}

#[tauri::command]
pub async fn gmail_thread(
    state: State<'_, AppState>,
    account: String,
    thread_id: String,
) -> CmdResult<Vec<MailMessage>> {
    let t = get_json(
        &state,
        &account,
        &format!("{GMAIL}/threads/{thread_id}"),
        &[("format", "full".into())],
    )
    .await
    .map_err(to_err)?;
    Ok(t.get("messages")
        .and_then(|m| m.as_array())
        .map(|a| a.iter().map(parse_message).collect())
        .unwrap_or_default())
}

// ---------------------------------------------------------------- modify

async fn post(state: &AppState, account: &str, url: &str, body: Value) -> Result<Value> {
    let token = access_token(state, account).await?;
    let resp = state.http.post(url).bearer_auth(token).json(&body).send().await?;
    let status = resp.status();
    let v: Value = resp.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        bail!("Gmail API 错误 {status}: {}", api_error_message(&v));
    }
    Ok(v)
}

/// Add/remove labels on a whole thread (archive = remove INBOX, read = remove UNREAD…).
#[tauri::command]
pub async fn gmail_modify(
    state: State<'_, AppState>,
    account: String,
    thread_id: String,
    add: Vec<String>,
    remove: Vec<String>,
) -> CmdResult<()> {
    post(
        &state,
        &account,
        &format!("{GMAIL}/threads/{thread_id}/modify"),
        json!({ "addLabelIds": add, "removeLabelIds": remove }),
    )
    .await
    .map(|_| ())
    .map_err(to_err)
}

/// Move a thread to Trash (recoverable in Gmail for 30 days).
#[tauri::command]
pub async fn gmail_trash(state: State<'_, AppState>, account: String, thread_id: String) -> CmdResult<()> {
    post(
        &state,
        &account,
        &format!("{GMAIL}/threads/{thread_id}/trash"),
        json!({}),
    )
    .await
    .map(|_| ())
    .map_err(to_err)
}

// ---------------------------------------------------------------- send

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendInput {
    pub account: String,
    pub to: String,
    #[serde(default)]
    pub cc: String,
    #[serde(default)]
    pub bcc: String,
    pub subject: String,
    pub body: String,
    pub thread_id: Option<String>,
    pub in_reply_to: Option<String>,
    pub references: Option<String>,
    /// Files from disk to attach (absolute paths).
    #[serde(default)]
    pub attachments: Vec<String>,
    /// Attachments of another message to send along (forwarding).
    #[serde(default)]
    pub forward: Option<ForwardRef>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForwardRef {
    pub message_id: String,
    #[serde(default)]
    pub attachments: Vec<ForwardAttachment>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForwardAttachment {
    pub id: String,
    pub filename: String,
    pub mime_type: String,
}

/// A file attached to an outgoing message.
pub struct Part {
    pub filename: String,
    pub mime: String,
    pub bytes: Vec<u8>,
}

/// Gmail refuses messages with more than 25 MB of attachments.
const MAX_SEND_BYTES: usize = 25 * 1024 * 1024;

/// The usual type for a file name's extension.
fn mime_for(name: &str) -> &'static str {
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
    match ext.as_str() {
        "pdf" => "application/pdf",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "txt" | "md" => "text/plain",
        "csv" => "text/csv",
        "html" | "htm" => "text/html",
        "zip" => "application/zip",
        "doc" => "application/msword",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xls" => "application/vnd.ms-excel",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "ppt" => "application/vnd.ms-powerpoint",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "tex" => "application/x-tex",
        "bib" => "text/x-bibtex",
        "mp4" => "video/mp4",
        "mov" => "video/quicktime",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "wav" => "audio/wav",
        _ => "application/octet-stream",
    }
}

/// filename="…" for ASCII names; RFC 2231 filename*=UTF-8''… for others (plus an RFC 2047
/// fallback that older mail apps read).
fn filename_params(name: &str) -> String {
    let clean: String = name.chars().filter(|c| !c.is_control() && *c != '"' && *c != '\\').collect();
    if clean.is_ascii() {
        return format!("filename=\"{clean}\"");
    }
    let enc: String = clean
        .bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect();
    format!("filename=\"{}\"; filename*=UTF-8''{enc}", encode_header(&clean))
}

fn encode_header(s: &str) -> String {
    if s.is_ascii() {
        s.to_string()
    } else {
        format!("=?UTF-8?B?{}?=", STANDARD.encode(s.as_bytes()))
    }
}

fn wrap76(s: &str) -> String {
    s.as_bytes()
        .chunks(76)
        .map(|c| String::from_utf8_lossy(c).to_string())
        .collect::<Vec<_>>()
        .join("\r\n")
}

/// Build a minimal RFC 2822 text/plain message.
pub fn build_mime(input: &SendInput) -> String {
    build_mime_with(input, &[])
}

/// The message: text/plain, or multipart/mixed with the attachments after the text.
pub fn build_mime_with(input: &SendInput, parts: &[Part]) -> String {
    let clean = |s: &str| s.replace(['\r', '\n'], " ");
    let mut headers = vec![
        format!("From: {}", clean(&input.account)),
        format!("To: {}", clean(&input.to)),
    ];
    if !input.cc.trim().is_empty() {
        headers.push(format!("Cc: {}", clean(&input.cc)));
    }
    // Gmail takes Bcc from the header and removes it before delivery.
    if !input.bcc.trim().is_empty() {
        headers.push(format!("Bcc: {}", clean(&input.bcc)));
    }
    headers.push(format!("Subject: {}", encode_header(&clean(&input.subject))));
    if let Some(r) = input.in_reply_to.as_deref().filter(|s| !s.is_empty()) {
        headers.push(format!("In-Reply-To: {}", clean(r)));
        let refs = input.references.as_deref().unwrap_or("").trim();
        headers.push(format!(
            "References: {}",
            clean(&format!("{refs} {r}").trim().to_string())
        ));
    }
    headers.push("MIME-Version: 1.0".into());
    let body = input.body.replace("\r\n", "\n").replace('\n', "\r\n");
    let text = wrap76(&STANDARD.encode(body.as_bytes()));
    if parts.is_empty() {
        headers.push("Content-Type: text/plain; charset=\"UTF-8\"".into());
        headers.push("Content-Transfer-Encoding: base64".into());
        return format!("{}\r\n\r\n{}\r\n", headers.join("\r\n"), text);
    }
    let boundary = format!("kero-{:016x}", rand::random::<u64>());
    headers.push(format!("Content-Type: multipart/mixed; boundary=\"{boundary}\""));
    let mut out = format!("{}\r\n\r\n", headers.join("\r\n"));
    out.push_str(&format!(
        "--{boundary}\r\nContent-Type: text/plain; charset=\"UTF-8\"\r\nContent-Transfer-Encoding: base64\r\n\r\n{text}\r\n"
    ));
    for p in parts {
        let params = filename_params(&p.filename);
        out.push_str(&format!(
            "--{boundary}\r\nContent-Type: {}; {}\r\nContent-Disposition: attachment; {}\r\nContent-Transfer-Encoding: base64\r\n\r\n{}\r\n",
            clean(&p.mime),
            params.replace("filename", "name"),
            params,
            wrap76(&STANDARD.encode(&p.bytes))
        ));
    }
    out.push_str(&format!("--{boundary}--\r\n"));
    out
}

/// The attachments to send: files from disk, then the forwarded message's attachments.
async fn collect_parts(state: &AppState, input: &SendInput) -> Result<Vec<Part>> {
    let mut parts = Vec::new();
    let mut total = 0usize;
    for path in &input.attachments {
        let p = std::path::PathBuf::from(path);
        let filename = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "file".into());
        let bytes = std::fs::read(&p).map_err(|e| anyhow!("无法读取附件「{filename}」：{e}"))?;
        total += bytes.len();
        if total > MAX_SEND_BYTES {
            bail!("附件太大：Gmail 每封邮件的附件最多 25 MB");
        }
        let mime = mime_for(&filename).to_string();
        parts.push(Part { filename, mime, bytes });
    }
    if let Some(f) = &input.forward {
        for a in &f.attachments {
            let v = get_json(state, &input.account, &format!("{GMAIL}/messages/{}/attachments/{}", f.message_id, a.id), &[]).await?;
            let data = v.get("data").and_then(|d| d.as_str()).ok_or_else(|| anyhow!("附件为空：{}", a.filename))?;
            let bytes = B64URL.decode(data).map_err(|e| anyhow!("附件解码失败：{e}"))?;
            total += bytes.len();
            if total > MAX_SEND_BYTES {
                bail!("附件太大：Gmail 每封邮件的附件最多 25 MB");
            }
            let mime = if a.mime_type.trim().is_empty() { mime_for(&a.filename).to_string() } else { a.mime_type.clone() };
            parts.push(Part { filename: a.filename.clone(), mime, bytes });
        }
    }
    Ok(parts)
}

/// Send through Gmail's upload endpoint (no JSON size limit, the thread id as metadata).
async fn send_upload(state: &AppState, account: &str, mime: String, thread_id: Option<&str>) -> Result<()> {
    let token = access_token(state, account).await?;
    let boundary = format!("kero-up-{:016x}", rand::random::<u64>());
    let meta = match thread_id {
        Some(t) => json!({ "threadId": t }),
        None => json!({}),
    };
    let mut body = Vec::with_capacity(mime.len() + 512);
    body.extend_from_slice(format!("--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{meta}\r\n--{boundary}\r\nContent-Type: message/rfc822\r\n\r\n").as_bytes());
    body.extend_from_slice(mime.as_bytes());
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    let resp = state
        .http
        .post("https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=multipart")
        .bearer_auth(token)
        .header("Content-Type", format!("multipart/related; boundary={boundary}"))
        .timeout(std::time::Duration::from_secs(300))
        .body(body)
        .send()
        .await?;
    let status = resp.status();
    let v: Value = resp.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        bail!("Gmail API 错误 {status}: {}", api_error_message(&v));
    }
    Ok(())
}

#[tauri::command]
pub async fn gmail_send(state: State<'_, AppState>, input: SendInput) -> CmdResult<()> {
    if input.to.trim().is_empty() {
        return Err("请填写收件人".into());
    }
    let has_files = !input.attachments.is_empty() || input.forward.as_ref().is_some_and(|f| !f.attachments.is_empty());
    if has_files {
        let run = async {
            let parts = collect_parts(&state, &input).await?;
            let mime = build_mime_with(&input, &parts);
            send_upload(&state, &input.account, mime, input.thread_id.as_deref().filter(|s| !s.is_empty())).await
        };
        return run.await.map_err(to_err);
    }
    let raw = URL_SAFE_NO_PAD.encode(build_mime(&input).as_bytes());
    let mut body = json!({ "raw": raw });
    if let Some(t) = input.thread_id.as_deref().filter(|s| !s.is_empty()) {
        body["threadId"] = json!(t);
    }
    post(&state, &input.account, &format!("{GMAIL}/messages/send"), body)
        .await
        .map(|_| ())
        .map_err(to_err)
}

/// The signature set in Gmail for this address (HTML), for importing into Kero's signature.
#[tauri::command]
pub async fn gmail_signature(state: State<'_, AppState>, account: String) -> CmdResult<String> {
    let v = get_json(&state, &account, &format!("{GMAIL}/settings/sendAs"), &[]).await.map_err(to_err)?;
    let list = v.get("sendAs").and_then(|x| x.as_array()).cloned().unwrap_or_default();
    let pick = list
        .iter()
        .find(|s| s.get("sendAsEmail").and_then(|e| e.as_str()).is_some_and(|e| e.eq_ignore_ascii_case(&account)))
        .or_else(|| list.iter().find(|s| s.get("isPrimary").and_then(|p| p.as_bool()).unwrap_or(false)))
        .or(list.first());
    Ok(pick.and_then(|s| s.get("signature")).and_then(|s| s.as_str()).unwrap_or("").to_string())
}

/// Download an attachment to a path the user picked.
#[tauri::command]
pub async fn gmail_save_attachment(
    state: State<'_, AppState>,
    account: String,
    message_id: String,
    attachment_id: String,
    path: String,
) -> CmdResult<()> {
    let v = get_json(
        &state,
        &account,
        &format!("{GMAIL}/messages/{message_id}/attachments/{attachment_id}"),
        &[],
    )
    .await
    .map_err(to_err)?;
    let data = v
        .get("data")
        .and_then(|d| d.as_str())
        .ok_or_else(|| "附件为空".to_string())?;
    let bytes = B64URL
        .decode(data)
        .map_err(|e| anyhow!("附件解码失败：{e}"))
        .map_err(to_err)?;
    std::fs::write(&path, bytes).map_err(|e| format!("保存失败：{e}"))
}

/// Save an attachment into an attachment folder of the data folder (e.g. the
/// receipt of a reimbursement); returns "assets/<file>".
#[tauri::command]
pub async fn gmail_attachment_to_asset(
    state: State<'_, AppState>,
    account: String,
    message_id: String,
    attachment_id: String,
    dir: String,
    filename: String,
) -> CmdResult<String> {
    let root = state.require_root().map_err(to_err)?;
    let folder = crate::workbench::asset_dir(&root, &dir).map_err(to_err)?;
    let v = get_json(
        &state,
        &account,
        &format!("{GMAIL}/messages/{message_id}/attachments/{attachment_id}"),
        &[],
    )
    .await
    .map_err(to_err)?;
    let data = v
        .get("data")
        .and_then(|d| d.as_str())
        .ok_or_else(|| "附件为空".to_string())?;
    let bytes = B64URL.decode(data).map_err(|e| format!("附件解码失败：{e}"))?;
    if bytes.len() as u64 > crate::workbench::MAX_ATTACHMENT {
        return Err(format!("「{filename}」太大（超过 50 MB）"));
    }
    std::fs::create_dir_all(&folder).map_err(|e| format!("无法创建文件夹：{e}"))?;
    let file = crate::workbench::new_asset_path(&folder, &filename, "bin");
    std::fs::write(&file, bytes).map_err(|e| format!("保存失败：{e}"))?;
    Ok(format!(
        "assets/{}",
        file.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses() {
        assert_eq!(
            split_address("\"Yann LeCun\" <yann@nyu.edu>"),
            ("Yann LeCun".into(), "yann@nyu.edu".into())
        );
        assert_eq!(split_address("a@b.c"), ("a@b.c".into(), "a@b.c".into()));
        assert_eq!(split_address("<a@b.c>"), ("a@b.c".into(), "a@b.c".into()));
    }

    #[test]
    fn decodes_japanese_charset() {
        let (bytes, _, _) = encoding_rs::ISO_2022_JP.encode("こんにちは");
        let data = URL_SAFE_NO_PAD.encode(&bytes);
        assert_eq!(decode_body(&data, Some("iso-2022-jp")), "こんにちは");
        assert_eq!(decode_body(&URL_SAFE_NO_PAD.encode("héllo".as_bytes()), None), "héllo");
    }

    #[test]
    fn parses_multipart() {
        let html = URL_SAFE_NO_PAD.encode("<p>Hi</p>");
        let text = URL_SAFE_NO_PAD.encode("Hi");
        let m: Value = serde_json::from_str(&format!(
            r#"{{"id":"m1","threadId":"t1","labelIds":["INBOX","UNREAD"],"internalDate":"1760000000000",
               "payload":{{"mimeType":"multipart/mixed","headers":[{{"name":"From","value":"Ann <ann@x.org>"}},{{"name":"Subject","value":"Hello"}}],
               "parts":[{{"mimeType":"multipart/alternative","parts":[
                   {{"mimeType":"text/plain","headers":[],"body":{{"data":"{text}"}}}},
                   {{"mimeType":"text/html","headers":[{{"name":"Content-Type","value":"text/html; charset=\"UTF-8\""}}],"body":{{"data":"{html}"}}}}]}},
                 {{"mimeType":"application/pdf","filename":"paper.pdf","body":{{"attachmentId":"a1","size":1234}}}}]}}}}"#
        ))
        .unwrap();
        let msg = parse_message(&m);
        assert_eq!(msg.from, "Ann");
        assert_eq!(msg.subject, "Hello");
        assert_eq!(msg.html.as_deref(), Some("<p>Hi</p>"));
        assert_eq!(msg.text.as_deref(), Some("Hi"));
        assert_eq!(msg.attachments.len(), 1);
        assert!(msg.unread);
        assert_eq!(msg.date, 1760000000000);
    }

    #[test]
    fn mime_encodes_subject() {
        let input = SendInput {
            account: "me@x.org".into(),
            to: "you@y.org".into(),
            cc: String::new(),
            bcc: "boss@z.org".into(),
            subject: "论文修改".into(),
            body: "你好\n谢谢".into(),
            thread_id: None,
            in_reply_to: Some("<abc@mail>".into()),
            references: None,
            attachments: vec![],
            forward: None,
        };
        let mime = build_mime(&input);
        assert!(mime.contains("Subject: =?UTF-8?B?"));
        assert!(mime.contains("In-Reply-To: <abc@mail>"));
        assert!(mime.contains("References: <abc@mail>"));
        assert!(mime.contains("Bcc: boss@z.org"));
        assert!(mime.contains("Content-Type: text/plain"));

        let parts = vec![Part { filename: "实验数据.pdf".into(), mime: "application/pdf".into(), bytes: b"%PDF-1.4".to_vec() }];
        let mixed = build_mime_with(&input, &parts);
        assert!(mixed.contains("Content-Type: multipart/mixed; boundary="));
        assert!(mixed.contains("Content-Disposition: attachment; filename=\"=?UTF-8?B?"));
        assert!(mixed.contains("filename*=UTF-8''%E5%AE%9E"));
        assert!(mixed.trim_end().ends_with("--"));
    }
}
