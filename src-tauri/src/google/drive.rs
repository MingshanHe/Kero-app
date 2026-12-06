//! Google Drive for a project's shared folder: its files and who is invited. Kero lists,
//! creates, uploads and shares; the editing itself happens in Google Docs in the browser.
//! Drive is a permission of its own: nobody is asked for it at sign-in, only by
//! `google_drive_grant` ("Allow Google Drive").
//!
//! Errors are codes the UI translates ("drive:not_found"; see `coded`), not sentences.

use super::{access_token, api_error_message};
use crate::commands::{to_err, AppInfo, CmdResult};
use crate::state::AppState;
use anyhow::{anyhow, Result};
use reqwest::Method;
use serde::Serialize;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::time::Duration;
use tauri::{AppHandle, Manager, State};

/// The Drive permission Kero asks for: the whole Drive, so that a shared folder shows every
/// file in it (also those collaborators add in the browser) and a folder somebody else made
/// can be opened. The app follows what each account was granted (`fullDrive` in src/lib/drive.ts).
pub const DRIVE_SCOPE: &str = "https://www.googleapis.com/auth/drive";
/// What 1.5.0 test version 1 asked for: only what was made through Kero. An account that has
/// only this still works, with that limit, and is asked to allow `DRIVE_SCOPE`.
pub(super) const FILE_SCOPE: &str = "https://www.googleapis.com/auth/drive.file";

/// A granted permission that lets Kero use Drive.
pub(super) fn is_drive(scope: &str) -> bool {
    scope == DRIVE_SCOPE || scope == FILE_SCOPE
}

/// An error the UI translates: "drive:<code>", then, when they help, Google's own words (or a
/// name) on a second line. The codes are listed in src/views/projects/ProjectShare.tsx.
pub(super) fn coded(code: &str, detail: &str) -> anyhow::Error {
    let detail = detail.trim();
    if detail.is_empty() {
        anyhow!("drive:{code}")
    } else {
        anyhow!("drive:{code}\n{detail}")
    }
}

const API: &str = "https://www.googleapis.com/drive/v3";
const UPLOAD: &str = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER_MIME: &str = "application/vnd.google-apps.folder";
const FILE_FIELDS: &str = "id,name,mimeType,modifiedTime,size,webViewLink,iconLink,lastModifyingUser(displayName),owners(displayName,emailAddress),capabilities(canEdit,canShare)";
const PERSON_FIELDS: &str = "id,type,role,emailAddress,displayName,photoLink,domain,deleted";
/// Files up to this size go up in one request; bigger ones in pieces.
const ONE_REQUEST_MAX: u64 = 5 * 1024 * 1024;
/// Size of a piece (Google wants a multiple of 256 KiB).
const PIECE: u64 = 8 * 1024 * 1024;
const UPLOAD_TIMEOUT: Duration = Duration::from_secs(600);

// ---------------------------------------------------------------- access

/// A fresh access token of a connected Google account that may use Drive. Errors:
/// "drive:no_account" (not signed in on this device), "drive:not_granted" (Drive has not been
/// allowed for this account yet), "drive:expired" (sign in again), "drive:network".
pub async fn token(state: &AppState, account: &str) -> Result<String> {
    let cfg = state.config_snapshot();
    let Some(acc) = cfg.accounts.iter().find(|a| a.email == account) else {
        return Err(coded("no_account", ""));
    };
    if !acc.scopes.iter().any(|s| is_drive(s)) {
        return Err(coded("not_granted", ""));
    }
    access_token(state, account).await.map_err(|e| {
        // Google could not be reached, or the sign-in itself no longer works.
        if e.chain().any(|c| c.is::<reqwest::Error>()) {
            coded("network", "")
        } else {
            coded("expired", "")
        }
    })
}

/// Google's permission page again for this account, asking for what it already has plus
/// Drive. Returns the app info with the account's new list of permissions.
#[tauri::command]
pub async fn google_drive_grant(app: AppHandle, account: String) -> CmdResult<AppInfo> {
    let state = app.state::<AppState>();
    super::grant_drive(&app, &state, &account).await.map_err(to_err)
}

// ---------------------------------------------------------------- requests

/// Google's error answer as a code for the UI.
fn explain(status: u16, body: &Value) -> anyhow::Error {
    let message = api_error_message(body);
    let lower = message.to_lowercase();
    let reason = body.pointer("/error/errors/0/reason").and_then(|v| v.as_str()).unwrap_or("");
    let detail = body
        .pointer("/error/details")
        .and_then(|d| d.as_array())
        .and_then(|a| a.iter().find_map(|d| d.get("reason").and_then(|r| r.as_str())))
        .unwrap_or("");
    // The Google Cloud project of this sign-in has not switched the Drive API on.
    if reason == "accessNotConfigured" || detail == "SERVICE_DISABLED" || lower.contains("has not been used in project") || lower.contains("it is disabled") {
        return coded("not_enabled", "");
    }
    if reason == "insufficientPermissions" || detail == "ACCESS_TOKEN_SCOPE_INSUFFICIENT" || lower.contains("insufficient authentication scopes") {
        return coded("not_granted", "");
    }
    if reason == "storageQuotaExceeded" {
        return coded("quota", "");
    }
    if status == 429 || reason.to_lowercase().contains("ratelimit") {
        return coded("rate", "");
    }
    match status {
        401 => coded("expired", ""),
        404 => coded("not_found", ""),
        400 if reason == "invalidSharingRequest" => coded("invite", &message),
        // "Not your file" needs no more words; a sharing rule of an organisation does.
        403 if reason == "insufficientFilePermissions" || reason == "forbidden" => coded("forbidden", ""),
        403 => coded("forbidden", &message),
        _ => coded("other", &format!("{status} {message}")),
    }
}

/// The JSON of an answer (Null when it has none), or Google's error as a code.
async fn answer(resp: reqwest::Response) -> Result<Value> {
    let status = resp.status();
    let body: Value = resp.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        return Err(explain(status.as_u16(), &body));
    }
    Ok(body)
}

/// One Drive API call as `account`.
async fn call(state: &AppState, account: &str, method: Method, url: &str, query: &[(&str, &str)], body: Option<Value>) -> Result<Value> {
    let bearer = token(state, account).await?;
    let mut req = state.http.request(method, url).bearer_auth(bearer).query(&[("supportsAllDrives", "true")]).query(query);
    if let Some(b) = &body {
        req = req.json(b);
    }
    // No text of the request error: it can carry the address, and with it what was asked.
    let resp = req.send().await.map_err(|_| coded("network", ""))?;
    answer(resp).await
}

/// Drive ids are letters, digits, "-" and "_"; nothing else gets into a URL or a search.
fn check_id(id: &str) -> Result<()> {
    if id.is_empty() || id.len() > 200 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err(coded("bad_link", ""));
    }
    Ok(())
}

fn clean_name(name: &str) -> Result<String> {
    let name = name.trim();
    if name.is_empty() {
        return Err(coded("no_name", ""));
    }
    Ok(name.to_string())
}

// ---------------------------------------------------------------- files

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveFile {
    pub id: String,
    pub name: String,
    pub mime_type: String,
    pub folder: bool,
    /// RFC 3339.
    pub modified_time: String,
    /// Bytes; none for folders and Google Docs.
    pub size: Option<u64>,
    pub web_view_link: String,
    pub icon_link: String,
    /// Name of who changed it last.
    pub last_modifying_user: String,
    /// Names (or addresses) of the owners; empty in a shared drive.
    pub owners: Vec<String>,
    pub can_edit: bool,
    /// This account may invite people to it.
    pub can_share: bool,
}

fn parse_file(v: &Value) -> Option<DriveFile> {
    let s = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let can = |k: &str| v.pointer(&format!("/capabilities/{k}")).and_then(|x| x.as_bool()).unwrap_or(false);
    let id = s("id");
    if id.is_empty() {
        return None;
    }
    let mime_type = s("mimeType");
    let folder = mime_type == FOLDER_MIME;
    let link = s("webViewLink");
    Some(DriveFile {
        name: s("name"),
        folder,
        modified_time: s("modifiedTime"),
        size: v.get("size").and_then(|x| x.as_str()).and_then(|x| x.parse().ok()),
        web_view_link: if !link.is_empty() {
            link
        } else if folder {
            format!("https://drive.google.com/drive/folders/{id}")
        } else {
            format!("https://drive.google.com/file/d/{id}/view")
        },
        icon_link: s("iconLink"),
        last_modifying_user: v.pointer("/lastModifyingUser/displayName").and_then(|x| x.as_str()).unwrap_or("").to_string(),
        owners: v
            .get("owners")
            .and_then(|o| o.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|o| o.get("displayName").or_else(|| o.get("emailAddress")).and_then(|x| x.as_str()))
                    .map(|x| x.to_string())
                    .collect()
            })
            .unwrap_or_default(),
        can_edit: can("canEdit"),
        can_share: can("canShare"),
        mime_type,
        id,
    })
}

fn file_of(v: &Value) -> Result<DriveFile> {
    parse_file(v).ok_or_else(|| coded("other", "no file in Google's answer"))
}

async fn create(state: &AppState, account: &str, parent: Option<&str>, mime: &str, name: &str) -> Result<DriveFile> {
    let mut body = json!({ "name": clean_name(name)?, "mimeType": mime });
    if let Some(p) = parent {
        check_id(p)?;
        body["parents"] = json!([p]);
    }
    let v = call(state, account, Method::POST, &format!("{API}/files"), &[("fields", FILE_FIELDS)], Some(body)).await?;
    file_of(&v)
}

/// A new folder at the top of the account's Drive: the project's shared folder.
#[tauri::command]
pub async fn drive_folder_create(state: State<'_, AppState>, account: String, name: String) -> CmdResult<DriveFile> {
    create(&state, &account, None, FOLDER_MIME, &name).await.map_err(to_err)
}

/// Look at a folder: its name today, and what this account may do in it. "drive:not_found"
/// when the account cannot open it (with only `FILE_SCOPE`: any folder Kero did not make).
#[tauri::command]
pub async fn drive_folder_get(state: State<'_, AppState>, account: String, folder_id: String) -> CmdResult<DriveFile> {
    async {
        check_id(&folder_id)?;
        let v = call(&state, &account, Method::GET, &format!("{API}/files/{folder_id}"), &[("fields", FILE_FIELDS)], None).await?;
        let f = file_of(&v)?;
        if !f.folder {
            return Err(coded("not_folder", &f.name));
        }
        Ok(f)
    }
    .await
    .map_err(to_err)
}

/// What is in a folder: subfolders first, then files, newest first: everybody's, also what
/// collaborators added in the browser. With only `FILE_SCOPE` Google lists only what was added
/// through Kero.
#[tauri::command]
pub async fn drive_list(state: State<'_, AppState>, account: String, folder_id: String) -> CmdResult<Vec<DriveFile>> {
    async {
        check_id(&folder_id)?;
        let q = format!("'{folder_id}' in parents and trashed = false");
        let fields = format!("nextPageToken,files({FILE_FIELDS})");
        let mut out = Vec::new();
        let mut page: Option<String> = None;
        // At most 1000 entries: plenty for a project, and a huge folder can't stall the tab.
        for _ in 0..5 {
            let v = {
                let mut query = vec![
                    ("q", q.as_str()),
                    ("fields", fields.as_str()),
                    ("orderBy", "folder,modifiedTime desc"),
                    ("pageSize", "200"),
                    ("includeItemsFromAllDrives", "true"),
                ];
                if let Some(p) = &page {
                    query.push(("pageToken", p.as_str()));
                }
                call(&state, &account, Method::GET, &format!("{API}/files"), &query, None).await?
            };
            if let Some(items) = v.get("files").and_then(|x| x.as_array()) {
                out.extend(items.iter().filter_map(parse_file));
            }
            page = v.get("nextPageToken").and_then(|x| x.as_str()).map(|x| x.to_string());
            if page.is_none() {
                break;
            }
        }
        Ok(out)
    }
    .await
    .map_err(to_err)
}

/// A new Google Doc, Sheet, Slides file or subfolder in a folder.
#[tauri::command]
pub async fn drive_create(state: State<'_, AppState>, account: String, folder_id: String, kind: String, name: String) -> CmdResult<DriveFile> {
    async {
        let mime = match kind.as_str() {
            "doc" => "application/vnd.google-apps.document",
            "sheet" => "application/vnd.google-apps.spreadsheet",
            "slides" => "application/vnd.google-apps.presentation",
            "folder" => FOLDER_MIME,
            _ => return Err(coded("other", &format!("unknown kind {kind}"))),
        };
        create(&state, &account, Some(&folder_id), mime, &name).await
    }
    .await
    .map_err(to_err)
}

#[tauri::command]
pub async fn drive_rename(state: State<'_, AppState>, account: String, file_id: String, name: String) -> CmdResult<DriveFile> {
    async {
        check_id(&file_id)?;
        let body = json!({ "name": clean_name(&name)? });
        let v = call(&state, &account, Method::PATCH, &format!("{API}/files/{file_id}"), &[("fields", FILE_FIELDS)], Some(body)).await?;
        file_of(&v)
    }
    .await
    .map_err(to_err)
}

/// Move a file or subfolder to Drive's trash (Google keeps it 30 days).
#[tauri::command]
pub async fn drive_trash(state: State<'_, AppState>, account: String, file_id: String) -> CmdResult<()> {
    async {
        check_id(&file_id)?;
        call(&state, &account, Method::PATCH, &format!("{API}/files/{file_id}"), &[("fields", "id")], Some(json!({ "trashed": true }))).await?;
        Ok(())
    }
    .await
    .map_err(to_err)
}

// ---------------------------------------------------------------- upload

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
        "txt" | "md" | "log" => "text/plain",
        "csv" => "text/csv",
        "json" => "application/json",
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

/// `len` bytes of a file from `start`, read off the async threads.
async fn read_part(path: PathBuf, start: u64, len: u64) -> Result<Vec<u8>> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<u8>> {
        use std::io::{Read, Seek, SeekFrom};
        let mut f = std::fs::File::open(&path)?;
        f.seek(SeekFrom::Start(start))?;
        let mut buf = Vec::with_capacity(len as usize);
        f.take(len).read_to_end(&mut buf)?;
        // Shorter than expected: the file changed while it was going up.
        if buf.len() as u64 != len {
            return Err(anyhow!("file changed"));
        }
        Ok(buf)
    })
    .await
    .map_err(|e| anyhow!("{e}"))?
}

/// Upload a file from this computer into a folder: one request for small files, in pieces
/// for bigger ones (a slow connection then never hits the request timeout).
#[tauri::command]
pub async fn drive_upload(state: State<'_, AppState>, account: String, folder_id: String, path: String) -> CmdResult<DriveFile> {
    upload(&state, &account, &folder_id, &path).await.map_err(to_err)
}

async fn upload(state: &AppState, account: &str, folder_id: &str, path: &str) -> Result<DriveFile> {
    check_id(folder_id)?;
    let src = PathBuf::from(path);
    // "drive:file" + its name: the file is gone, is a folder, or cannot be read.
    let name = src.file_name().map(|n| n.to_string_lossy().to_string()).ok_or_else(|| coded("file", path))?;
    let meta = std::fs::metadata(&src).map_err(|_| coded("file", &name))?;
    if !meta.is_file() {
        return Err(coded("file", &name));
    }
    let size = meta.len();
    let mime = mime_for(&name);
    let info = json!({ "name": name.as_str(), "parents": [folder_id] });
    let bearer = token(state, account).await?;

    if size <= ONE_REQUEST_MAX {
        let bytes = read_part(src, 0, size).await.map_err(|_| coded("file", &name))?;
        let boundary = format!("kero-up-{:016x}", rand::random::<u64>());
        let mut body = Vec::with_capacity(bytes.len() + 512);
        body.extend_from_slice(format!("--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{info}\r\n--{boundary}\r\nContent-Type: {mime}\r\n\r\n").as_bytes());
        body.extend_from_slice(&bytes);
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
        let resp = state
            .http
            .post(UPLOAD)
            .bearer_auth(bearer)
            .query(&[("uploadType", "multipart"), ("supportsAllDrives", "true"), ("fields", FILE_FIELDS)])
            .header("Content-Type", format!("multipart/related; boundary={boundary}"))
            .timeout(UPLOAD_TIMEOUT)
            .body(body)
            .send()
            .await
            .map_err(|_| coded("network", ""))?;
        return file_of(&answer(resp).await?);
    }

    // Open an upload session; Google answers with the address the pieces go to.
    let start = state
        .http
        .post(UPLOAD)
        .bearer_auth(bearer)
        .query(&[("uploadType", "resumable"), ("supportsAllDrives", "true"), ("fields", FILE_FIELDS)])
        .header("X-Upload-Content-Type", mime)
        .header("X-Upload-Content-Length", size.to_string())
        .json(&info)
        .send()
        .await
        .map_err(|_| coded("network", ""))?;
    let session = start.headers().get(reqwest::header::LOCATION).and_then(|h| h.to_str().ok()).map(|s| s.to_string());
    answer(start).await?;
    let session = session.ok_or_else(|| coded("upload", ""))?;

    let mut sent: u64 = 0;
    let mut stalled = 0;
    loop {
        let len = PIECE.min(size - sent);
        let bytes = read_part(src.clone(), sent, len).await.map_err(|_| coded("file", &name))?;
        let resp = state
            .http
            .put(&session)
            .header("Content-Range", format!("bytes {sent}-{}/{size}", sent + len - 1))
            .timeout(UPLOAD_TIMEOUT)
            .body(bytes)
            .send()
            .await
            .map_err(|_| coded("upload", ""))?;
        // 308: Google wants the rest, and says how far it has the file ("Range: bytes=0-N").
        if resp.status().as_u16() != 308 {
            return file_of(&answer(resp).await?);
        }
        let have = resp
            .headers()
            .get(reqwest::header::RANGE)
            .and_then(|h| h.to_str().ok())
            .and_then(|r| r.rsplit_once('-'))
            .and_then(|(_, end)| end.trim().parse::<u64>().ok())
            .map(|end| end + 1)
            .unwrap_or(0);
        if have <= sent {
            stalled += 1;
        }
        if have >= size || stalled > 3 {
            return Err(coded("upload", ""));
        }
        sent = have;
    }
}

// ---------------------------------------------------------------- people

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DrivePerson {
    /// The permission's id (what changing the role and removing take).
    pub id: String,
    pub email: String,
    pub display_name: String,
    /// "owner" | "organizer" | "fileOrganizer" | "writer" | "commenter" | "reader"
    pub role: String,
    /// "user" | "group" | "domain" | "anyone"
    #[serde(rename = "type")]
    pub kind: String,
    pub photo: String,
}

fn parse_person(v: &Value) -> Option<DrivePerson> {
    let s = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let id = s("id");
    if id.is_empty() || v.get("deleted").and_then(|d| d.as_bool()).unwrap_or(false) {
        return None;
    }
    let kind = s("type");
    let name = s("displayName");
    Some(DrivePerson {
        email: s("emailAddress"),
        // A whole organisation has no name of its own, only its domain.
        display_name: if name.is_empty() && kind == "domain" { s("domain") } else { name },
        role: s("role"),
        photo: s("photoLink"),
        kind,
        id,
    })
}

fn person_of(v: &Value) -> Result<DrivePerson> {
    parse_person(v).ok_or_else(|| coded("other", "no person in Google's answer"))
}

fn check_role(role: &str) -> Result<()> {
    if !matches!(role, "writer" | "commenter" | "reader") {
        return Err(coded("other", &format!("unknown role {role}")));
    }
    Ok(())
}

/// Owners first, then who can edit, comment, view.
fn role_rank(role: &str) -> u8 {
    match role {
        "owner" | "organizer" => 0,
        "fileOrganizer" | "writer" => 1,
        "commenter" => 2,
        _ => 3,
    }
}

/// Everyone who has access to a file or folder.
#[tauri::command]
pub async fn drive_permissions(state: State<'_, AppState>, account: String, file_id: String) -> CmdResult<Vec<DrivePerson>> {
    async {
        check_id(&file_id)?;
        let fields = format!("nextPageToken,permissions({PERSON_FIELDS})");
        let url = format!("{API}/files/{file_id}/permissions");
        let mut out: Vec<DrivePerson> = Vec::new();
        let mut page: Option<String> = None;
        for _ in 0..5 {
            let v = {
                let mut query = vec![("fields", fields.as_str()), ("pageSize", "100")];
                if let Some(p) = &page {
                    query.push(("pageToken", p.as_str()));
                }
                call(&state, &account, Method::GET, &url, &query, None).await?
            };
            if let Some(items) = v.get("permissions").and_then(|x| x.as_array()) {
                out.extend(items.iter().filter_map(parse_person));
            }
            page = v.get("nextPageToken").and_then(|x| x.as_str()).map(|x| x.to_string());
            if page.is_none() {
                break;
            }
        }
        out.sort_by(|a, b| role_rank(&a.role).cmp(&role_rank(&b.role)).then_with(|| a.display_name.to_lowercase().cmp(&b.display_name.to_lowercase())));
        Ok(out)
    }
    .await
    .map_err(to_err)
}

/// Invite a Google account; Google sends the invitation mail, with your message in it.
#[tauri::command]
pub async fn drive_invite(state: State<'_, AppState>, account: String, file_id: String, email: String, role: String, message: Option<String>) -> CmdResult<DrivePerson> {
    async {
        check_id(&file_id)?;
        check_role(&role)?;
        let email = email.trim();
        let ok = email.split_once('@').is_some_and(|(name, host)| !name.is_empty() && host.contains('.') && !host.starts_with('.') && !host.ends_with('.'));
        if !ok || email.contains(char::is_whitespace) {
            return Err(coded("bad_email", ""));
        }
        let mut query = vec![("fields", PERSON_FIELDS), ("sendNotificationEmail", "true")];
        if let Some(m) = message.as_deref().map(str::trim).filter(|m| !m.is_empty()) {
            query.push(("emailMessage", m));
        }
        let body = json!({ "type": "user", "role": role, "emailAddress": email });
        let v = call(&state, &account, Method::POST, &format!("{API}/files/{file_id}/permissions"), &query, Some(body)).await?;
        person_of(&v)
    }
    .await
    .map_err(to_err)
}

#[tauri::command]
pub async fn drive_set_role(state: State<'_, AppState>, account: String, file_id: String, permission_id: String, role: String) -> CmdResult<DrivePerson> {
    async {
        check_id(&file_id)?;
        check_id(&permission_id)?;
        check_role(&role)?;
        let url = format!("{API}/files/{file_id}/permissions/{permission_id}");
        let v = call(&state, &account, Method::PATCH, &url, &[("fields", PERSON_FIELDS)], Some(json!({ "role": role }))).await?;
        person_of(&v)
    }
    .await
    .map_err(to_err)
}

/// Take someone's access away.
#[tauri::command]
pub async fn drive_unshare(state: State<'_, AppState>, account: String, file_id: String, permission_id: String) -> CmdResult<()> {
    async {
        check_id(&file_id)?;
        check_id(&permission_id)?;
        call(&state, &account, Method::DELETE, &format!("{API}/files/{file_id}/permissions/{permission_id}"), &[], None).await?;
        Ok(())
    }
    .await
    .map_err(to_err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_never_carry_query_or_path_characters() {
        assert!(check_id("1AbC_d-EfG").is_ok());
        assert!(check_id("anyoneWithLink").is_ok());
        assert!(check_id("").is_err());
        assert!(check_id("abc' or name contains 'x").is_err());
        assert!(check_id("../permissions").is_err());
    }

    #[test]
    fn googles_errors_become_codes() {
        let code = |status: u16, body: Value| explain(status, &body).to_string();
        let disabled = json!({ "error": { "code": 403, "message": "Google Drive API has not been used in project 1 before or it is disabled.", "errors": [{ "reason": "accessNotConfigured" }] } });
        assert_eq!(code(403, disabled), "drive:not_enabled");
        let scope = json!({ "error": { "code": 403, "message": "Request had insufficient authentication scopes.", "errors": [{ "reason": "insufficientPermissions" }] } });
        assert_eq!(code(403, scope), "drive:not_granted");
        let gone = json!({ "error": { "code": 404, "message": "File not found: x.", "errors": [{ "reason": "notFound" }] } });
        assert_eq!(code(404, gone), "drive:not_found");
        let viewer = json!({ "error": { "code": 403, "message": "The user does not have sufficient permissions for this file.", "errors": [{ "reason": "insufficientFilePermissions" }] } });
        assert_eq!(code(403, viewer), "drive:forbidden");
        let policy = json!({ "error": { "code": 403, "message": "Sharing outside the organisation is off.", "errors": [{ "reason": "cannotShareOutsideDomain" }] } });
        assert_eq!(code(403, policy), "drive:forbidden\nSharing outside the organisation is off.");
        let invite = json!({ "error": { "code": 400, "message": "Bad Request. User message: \"No Google account.\"", "errors": [{ "reason": "invalidSharingRequest" }] } });
        assert!(code(400, invite).starts_with("drive:invite\nBad Request"));
        assert_eq!(code(500, Value::Null), "drive:other\n500 unknown error");
    }

    #[test]
    fn the_old_narrow_permission_counts_as_allowed_too() {
        assert!(is_drive(DRIVE_SCOPE) && is_drive(FILE_SCOPE));
        assert_ne!(DRIVE_SCOPE, FILE_SCOPE);
        assert!(!is_drive("https://www.googleapis.com/auth/calendar"));
    }

    #[test]
    fn reads_a_file_and_a_person() {
        let f = parse_file(&json!({
            "id": "f1", "name": "Plan", "mimeType": FOLDER_MIME, "modifiedTime": "2026-12-01T08:00:00Z",
            "lastModifyingUser": { "displayName": "Aki" }, "owners": [{ "displayName": "Mingshan", "emailAddress": "m@example.com" }],
            "capabilities": { "canEdit": true, "canShare": false }
        }))
        .unwrap();
        assert!(f.folder && f.can_edit && !f.can_share);
        assert_eq!(f.web_view_link, "https://drive.google.com/drive/folders/f1");
        assert_eq!(f.owners, vec!["Mingshan".to_string()]);
        assert_eq!(f.size, None);
        let sized = parse_file(&json!({ "id": "f2", "name": "a.pdf", "mimeType": "application/pdf", "size": "2048" })).unwrap();
        assert_eq!(sized.size, Some(2048));
        assert!(parse_person(&json!({ "id": "p1", "type": "user", "role": "writer", "deleted": true })).is_none());
        let org = parse_person(&json!({ "id": "p2", "type": "domain", "role": "reader", "domain": "lab.example.ac.jp" })).unwrap();
        assert_eq!(org.display_name, "lab.example.ac.jp");
    }
}
