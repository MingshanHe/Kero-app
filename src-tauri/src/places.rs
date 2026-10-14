//! Places: OpenStreetMap tiles through a local `kerotile` protocol (cached on disk, sent with
//! Kero's User-Agent as the OSM tile policy asks), place search / reverse lookup through
//! Nominatim (at most one request per second), and Google Maps share links resolved to their
//! full URL so the coordinates can be read.

use crate::commands::{to_err, CmdResult};
use crate::state::AppState;
use anyhow::{bail, Context, Result};
use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};
use tauri::{AppHandle, Manager, Runtime};

const TILE_TTL: Duration = Duration::from_secs(30 * 86400);

fn user_agent(app: &AppHandle<impl Runtime>) -> String {
    format!("Kero/{} (+https://mingshanhe.github.io/Kero-app/)", app.package_info().version)
}

fn http(app: &AppHandle<impl Runtime>) -> reqwest::Client {
    app.state::<AppState>().http.clone()
}

/// "z/x/y" (possibly percent-encoded, with an optional ".png") → numbers, checked.
fn parse_tile(path: &str) -> Result<(u32, u32, u32)> {
    let decoded = urlencoding::decode(path.trim_start_matches('/')).context("bad tile path")?;
    let parts: Vec<&str> = decoded.trim_end_matches(".png").split('/').collect();
    let [z, x, y] = parts.as_slice() else { bail!("bad tile path") };
    let (z, x, y): (u32, u32, u32) = (z.parse()?, x.parse()?, y.parse()?);
    if z > 19 || x >= (1 << z) || y >= (1 << z) {
        bail!("tile out of range");
    }
    Ok((z, x, y))
}

async fn tile(app: &AppHandle<impl Runtime>, path: &str) -> Result<Vec<u8>> {
    let (z, x, y) = parse_tile(path)?;
    let file: PathBuf = app.path().app_cache_dir()?.join("tiles").join(z.to_string()).join(x.to_string()).join(format!("{y}.png"));
    let fresh = std::fs::metadata(&file)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| SystemTime::now().duration_since(t).ok())
        .is_some_and(|age| age < TILE_TTL);
    if fresh {
        if let Ok(b) = std::fs::read(&file) {
            return Ok(b);
        }
    }
    let url = format!("https://tile.openstreetmap.org/{z}/{x}/{y}.png");
    let resp = http(app).get(&url).header("User-Agent", user_agent(app)).timeout(Duration::from_secs(20)).send().await;
    match resp {
        Ok(r) if r.status().is_success() => {
            let bytes = r.bytes().await?.to_vec();
            if let Some(dir) = file.parent() {
                let _ = std::fs::create_dir_all(dir);
            }
            let _ = std::fs::write(&file, &bytes);
            Ok(bytes)
        }
        // Offline or refused: an old copy is better than nothing.
        other => match std::fs::read(&file) {
            Ok(b) => Ok(b),
            Err(_) => match other {
                Ok(r) => bail!("tile server: {}", r.status()),
                Err(e) => Err(e.into()),
            },
        },
    }
}

/// Handler for the `kerotile` URI scheme: `kerotile://localhost/<z>/<x>/<y>`.
pub fn tile_protocol<R: Runtime>(ctx: tauri::UriSchemeContext<'_, R>, request: tauri::http::Request<Vec<u8>>, responder: tauri::UriSchemeResponder) {
    let app = ctx.app_handle().clone();
    let path = request.uri().path().to_string();
    tauri::async_runtime::spawn(async move {
        let resp = match tile(&app, &path).await {
            Ok(bytes) => tauri::http::Response::builder()
                .header("Content-Type", "image/png")
                .header("Cache-Control", "max-age=604800")
                .header("Access-Control-Allow-Origin", "*")
                .body(bytes),
            Err(e) => tauri::http::Response::builder().status(404).header("Access-Control-Allow-Origin", "*").body(e.to_string().into_bytes()),
        };
        if let Ok(r) = resp {
            responder.respond(r);
        }
    });
}

// ---------------------------------------------------------------- Nominatim

static LAST_GEO: Mutex<Option<Instant>> = Mutex::new(None);

/// Nominatim allows one request per second.
async fn geo_wait() {
    let wait = {
        let mut last = LAST_GEO.lock().unwrap();
        let now = Instant::now();
        let next = last.map(|t| t + Duration::from_millis(1100)).filter(|t| *t > now);
        *last = Some(next.unwrap_or(now));
        next.map(|t| t - now)
    };
    if let Some(w) = wait {
        tokio_sleep(w).await;
    }
}

async fn tokio_sleep(d: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await;
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GeoHit {
    pub name: String,
    pub address: String,
    pub lat: f64,
    pub lng: f64,
    pub kind: String,
}

fn hit(v: &Value) -> Option<GeoHit> {
    let lat: f64 = v["lat"].as_str()?.parse().ok()?;
    let lng: f64 = v["lon"].as_str()?.parse().ok()?;
    let address = v["display_name"].as_str().unwrap_or("").to_string();
    let name = v["name"].as_str().filter(|s| !s.is_empty()).map(|s| s.to_string()).unwrap_or_else(|| address.split(',').next().unwrap_or("").trim().to_string());
    let kind = [v["category"].as_str().or(v["class"].as_str()).unwrap_or(""), v["type"].as_str().unwrap_or("")].join("/");
    Some(GeoHit { name, address, lat, lng, kind })
}

async fn nominatim(app: &AppHandle, path: &str, params: &[(&str, String)]) -> Result<Value> {
    geo_wait().await;
    let resp = http(app)
        .get(format!("https://nominatim.openstreetmap.org/{path}"))
        .header("User-Agent", user_agent(app))
        .query(params)
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .context("无法连接 OpenStreetMap 地名搜索")?;
    if !resp.status().is_success() {
        bail!("地名搜索失败：{}", resp.status());
    }
    Ok(resp.json().await?)
}

/// Search places by name or address (optionally near a point).
#[tauri::command]
pub async fn geo_search(app: AppHandle, query: String, lang: String, near: Option<(f64, f64)>) -> CmdResult<Vec<GeoHit>> {
    async {
        let q = query.trim();
        if q.is_empty() {
            return Ok(vec![]);
        }
        let mut params = vec![("format", "jsonv2".to_string()), ("q", q.to_string()), ("limit", "10".to_string()), ("accept-language", lang)];
        if let Some((lat, lng)) = near {
            // Prefer results around the visible map (not a hard limit).
            params.push(("viewbox", format!("{},{},{},{}", lng - 0.5, lat + 0.5, lng + 0.5, lat - 0.5)));
        }
        let v = nominatim(&app, "search", &params).await?;
        Ok(v.as_array().map(|a| a.iter().filter_map(hit).collect()).unwrap_or_default())
    }
    .await
    .map_err(to_err)
}

/// The address at a point (clicking on the map).
#[tauri::command]
pub async fn geo_reverse(app: AppHandle, lat: f64, lng: f64, lang: String) -> CmdResult<Option<GeoHit>> {
    async {
        let v = nominatim(&app, "reverse", &[("format", "jsonv2".into()), ("lat", lat.to_string()), ("lon", lng.to_string()), ("accept-language", lang), ("zoom", "18".into())]).await?;
        if v.get("error").is_some() {
            return Ok(None);
        }
        Ok(hit(&v).map(|mut h| {
            h.lat = lat;
            h.lng = lng;
            h
        }))
    }
    .await
    .map_err(to_err)
}

/// Follow a Google Maps share link (maps.app.goo.gl/…) to the full URL with the coordinates.
#[tauri::command]
pub async fn resolve_map_link(app: AppHandle, url: String) -> CmdResult<String> {
    async {
        let u = reqwest::Url::parse(url.trim()).context("不是有效的链接")?;
        let host = u.host_str().unwrap_or("");
        if !["maps.app.goo.gl", "goo.gl", "g.co"].contains(&host) {
            bail!("只能解析 Google Maps 分享链接");
        }
        let resp = http(&app).get(u).header("User-Agent", "Mozilla/5.0").timeout(Duration::from_secs(15)).send().await?;
        Ok(resp.url().to_string())
    }
    .await
    .map_err(to_err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tile_paths() {
        assert_eq!(parse_tile("/3/4/5").unwrap(), (3, 4, 5));
        assert_eq!(parse_tile("3%2F4%2F5").unwrap(), (3, 4, 5));
        assert_eq!(parse_tile("/3/4/5.png").unwrap(), (3, 4, 5));
        assert!(parse_tile("/3/8/1").is_err());
        assert!(parse_tile("/20/0/0").is_err());
        assert!(parse_tile("/../etc").is_err());
    }
}
