//! New-mail check in the background: desktop notifications and a `mail-new`
//! event so the mail view refreshes and the sidebar shows a badge.
//!
//! Which mail deserves a notification follows the groups in the data folder
//! (mail/groups.json, edited in the mail view): a message is matched against
//! the same rules the mail view uses (src/lib/mailGroups.ts) and only groups
//! with notifications on are announced.

use super::gmail::{gmail_accounts, header, html_unescape, internal_date, labels_of, split_address, GMAIL, META_HEADERS};
use super::get_json;
use crate::commands::{to_err, AppInfo, CmdResult};
use crate::config::MailConfig;
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

/// The default groups, shared with the frontend.
const DEFAULT_GROUPS: &str = include_str!("../../../src/lib/mail-groups.default.json");
/// Message ids remembered per account (so nothing is announced twice).
const SEEN_MAX: usize = 600;
/// At most this many new messages are looked at per account and check.
const NEW_MAX: usize = 12;

static VIEW_ACTIVE: AtomicBool = AtomicBool::new(false);
static WAKE: AtomicBool = AtomicBool::new(false);
static SEEN: Mutex<Option<HashMap<String, Vec<String>>>> = Mutex::new(None);

// ---------------------------------------------------------------- groups

fn yes() -> bool {
    true
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Rule {
    pub field: String,
    pub value: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct Group {
    pub id: String,
    #[serde(default = "yes")]
    pub notify: bool,
    pub rules: Vec<Rule>,
}

impl Default for Group {
    fn default() -> Self {
        Self { id: String::new(), notify: true, rules: vec![] }
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Groups {
    pub groups: Vec<Group>,
    /// "a@b.com" or "@b.com" → group id.
    pub senders: HashMap<String, String>,
}

/// What the rules look at.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Facts {
    pub from: String,
    pub from_email: String,
    pub subject: String,
    pub to: String,
    pub list: String,
    pub bulk: bool,
    pub labels: Vec<String>,
}

fn domain_of(email: &str) -> String {
    email.trim().to_lowercase().split_once('@').map(|(_, d)| d.to_string()).unwrap_or_default()
}

fn rule_matches(r: &Rule, m: &Facts, domain: &str) -> bool {
    if r.field == "bulk" {
        return m.bulk;
    }
    let v = r.value.trim().to_lowercase();
    if v.is_empty() {
        return false;
    }
    match r.field.as_str() {
        "from" => format!("{} <{}>", m.from, m.from_email).to_lowercase().contains(&v),
        "domain" => {
            let d = v.trim_start_matches(['@', '.']);
            !d.is_empty() && (domain == d || domain.ends_with(&format!(".{d}")))
        }
        "subject" => m.subject.to_lowercase().contains(&v),
        "to" => m.to.to_lowercase().contains(&v),
        "list" => m.list.to_lowercase().contains(&v),
        "category" => m.labels.iter().any(|l| l.to_lowercase() == format!("category_{v}")),
        _ => false,
    }
}

impl Groups {
    fn has(&self, id: &str) -> bool {
        self.groups.iter().any(|g| g.id == id)
    }

    /// Exact address first, then the domain and its parents.
    fn sender_group(&self, email: &str) -> Option<&str> {
        let e = email.trim().to_lowercase();
        if let Some(id) = self.senders.get(&e).filter(|id| self.has(id)) {
            return Some(id);
        }
        let domain = domain_of(&e);
        let parts: Vec<&str> = domain.split('.').filter(|p| !p.is_empty()).collect();
        for i in 0..parts.len().saturating_sub(1) {
            let key = format!("@{}", parts[i..].join("."));
            if let Some(id) = self.senders.get(&key).filter(|id| self.has(id)) {
                return Some(id);
            }
        }
        None
    }

    /// The group a message belongs to (same rules as the mail view).
    pub fn classify(&self, m: &Facts) -> Option<&Group> {
        if let Some(id) = self.sender_group(&m.from_email) {
            return self.groups.iter().find(|g| g.id == id);
        }
        let domain = domain_of(&m.from_email);
        self.groups
            .iter()
            .find(|g| g.rules.iter().any(|r| rule_matches(r, m, &domain)))
            .or_else(|| self.groups.iter().find(|g| g.id == "primary"))
            .or_else(|| self.groups.first())
    }

    pub fn wants_notification(&self, m: &Facts) -> bool {
        self.classify(m).map(|g| g.notify).unwrap_or(true)
    }
}

fn load_groups(state: &AppState) -> Groups {
    let from_file = state
        .data_dir()
        .and_then(|d| std::fs::read_to_string(d.join("mail").join("groups.json")).ok())
        .and_then(|s| serde_json::from_str::<Groups>(&s).ok());
    let mut g = from_file.unwrap_or_else(|| serde_json::from_str(DEFAULT_GROUPS).unwrap_or_default());
    g.senders = g.senders.into_iter().map(|(k, v)| (k.trim().to_lowercase(), v)).collect();
    g
}

// ---------------------------------------------------------------- seen ids

fn seen_path(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_local_data_dir().ok()?.join("cache");
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join("mail-seen.json"))
}

fn with_seen<T>(app: &AppHandle, f: impl FnOnce(&mut HashMap<String, Vec<String>>) -> T) -> T {
    let mut g = SEEN.lock().unwrap_or_else(|e| e.into_inner());
    let map = g.get_or_insert_with(|| {
        seen_path(app)
            .and_then(|p| std::fs::read_to_string(p).ok())
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    });
    f(map)
}

fn save_seen(app: &AppHandle) {
    let json = with_seen(app, |m| serde_json::to_string(m).unwrap_or_default());
    if let Some(p) = seen_path(app) {
        let _ = crate::fsutil::write_atomic(&p, json.as_bytes());
    }
}

// ---------------------------------------------------------------- check

#[derive(Debug, Clone)]
struct NewMail {
    account: String,
    facts: Facts,
    snippet: String,
    date: i64,
}

async fn message_facts(state: &AppState, account: &str, id: &str) -> Option<NewMail> {
    let mut q: Vec<(&str, String)> = META_HEADERS.iter().map(|h| ("metadataHeaders", h.to_string())).collect();
    q.push(("format", "metadata".into()));
    let m = get_json(state, account, &format!("{GMAIL}/messages/{id}"), &q).await.ok()?;
    let headers = &m["payload"]["headers"];
    let (from, from_email) = split_address(&header(headers, "From"));
    Some(NewMail {
        account: account.to_string(),
        facts: Facts {
            from,
            from_email,
            subject: header(headers, "Subject"),
            to: header(headers, "To"),
            list: header(headers, "List-Id"),
            bulk: !header(headers, "List-Unsubscribe").is_empty(),
            labels: labels_of(&m),
        },
        snippet: html_unescape(m.get("snippet").and_then(|s| s.as_str()).unwrap_or("")),
        date: internal_date(&m),
    })
}

/// New unread inbox messages since the last check (the first check of an
/// account only remembers what is there).
async fn new_mail(app: &AppHandle) -> Vec<NewMail> {
    let state = app.state::<AppState>();
    let mut out = vec![];
    for account in gmail_accounts(&state, &[]) {
        let q: Vec<(&str, String)> = vec![
            ("labelIds", "INBOX".into()),
            ("labelIds", "UNREAD".into()),
            ("maxResults", "30".into()),
            ("q", "newer_than:3d".into()),
        ];
        let Ok(list) = get_json(&state, &account, &format!("{GMAIL}/messages"), &q).await else {
            continue; // offline or signed out: try again next time
        };
        let ids: Vec<String> = list
            .get("messages")
            .and_then(|m| m.as_array())
            .map(|a| a.iter().filter_map(|m| m.get("id")?.as_str().map(|s| s.to_string())).collect())
            .unwrap_or_default();
        let (first_time, fresh) = with_seen(app, |seen| {
            let known = seen.get(&account);
            let fresh: Vec<String> = ids
                .iter()
                .filter(|id| known.map(|k| !k.contains(id)).unwrap_or(true))
                .cloned()
                .collect();
            (known.is_none(), fresh)
        });
        if !first_time {
            for id in fresh.iter().take(NEW_MAX) {
                if let Some(m) = message_facts(&state, &account, id).await {
                    // Mail you sent to yourself isn't news.
                    if !m.facts.from_email.eq_ignore_ascii_case(&account) {
                        out.push(m);
                    }
                }
            }
        }
        with_seen(app, |seen| {
            let known = seen.entry(account.clone()).or_default();
            for id in ids {
                if !known.contains(&id) {
                    known.push(id);
                }
            }
            let extra = known.len().saturating_sub(SEEN_MAX);
            if extra > 0 {
                known.drain(..extra).for_each(drop);
            }
        });
    }
    save_seen(app);
    out.sort_by(|a, b| b.date.cmp(&a.date));
    out
}

/// The user is looking at the mail view right now.
fn reading_mail(app: &AppHandle) -> bool {
    VIEW_ACTIVE.load(Ordering::SeqCst)
        && app
            .get_webview_window("main")
            .map(|w| w.is_focused().unwrap_or(false) && w.is_visible().unwrap_or(false))
            .unwrap_or(false)
}

fn clip(s: &str, n: usize) -> String {
    let s = s.trim();
    if s.chars().count() <= n {
        s.to_string()
    } else {
        format!("{}…", s.chars().take(n).collect::<String>())
    }
}

/// (title, body) of the notifications to show.
fn notification_texts(mails: &[&NewMail], lang: &str, several_accounts: bool) -> Vec<(String, String)> {
    let no_subject = match lang {
        "en" => "(no subject)",
        "ja" => "（件名なし）",
        "ko" => "(제목 없음)",
        _ => "（无主题）",
    };
    let subject = |m: &NewMail| if m.facts.subject.trim().is_empty() { no_subject.to_string() } else { clip(&m.facts.subject, 80) };
    let sender = |m: &NewMail| if m.facts.from.trim().is_empty() { m.facts.from_email.clone() } else { m.facts.from.clone() };
    if mails.len() <= 3 {
        return mails
            .iter()
            .map(|&m| {
                let mut body = subject(m);
                let snip = clip(&m.snippet, 90);
                if !snip.is_empty() {
                    body.push('\n');
                    body.push_str(&snip);
                }
                if several_accounts {
                    body.push_str(&format!("\n→ {}", m.account));
                }
                (format!("✉️ {}", sender(m)), body)
            })
            .collect();
    }
    let title = match lang {
        "en" => format!("✉️ {} new emails", mails.len()),
        "ja" => format!("✉️ 新着メール {} 件", mails.len()),
        "ko" => format!("✉️ 새 메일 {}통", mails.len()),
        _ => format!("✉️ {} 封新邮件", mails.len()),
    };
    let mut lines: Vec<String> = mails.iter().take(3).map(|&m| format!("{}: {}", sender(m), subject(m))).collect();
    if mails.len() > 3 {
        lines.push("…".into());
    }
    vec![(title, lines.join("\n"))]
}

async fn check(app: &AppHandle) {
    let fresh = new_mail(app).await;
    if fresh.is_empty() {
        return;
    }
    let state = app.state::<AppState>();
    let cfg = state.config_snapshot();
    let groups = load_groups(&state);
    let worth: Vec<&NewMail> = fresh.iter().filter(|m| groups.wants_notification(&m.facts)).collect();
    let mut accounts: Vec<String> = fresh.iter().map(|m| m.account.clone()).collect();
    accounts.sort();
    accounts.dedup();
    let _ = app.emit("mail-new", json!({ "count": fresh.len(), "notify": worth.len(), "accounts": accounts }));
    if cfg.mail.notify && !worth.is_empty() && !reading_mail(app) {
        use tauri_plugin_notification::NotificationExt;
        let several = gmail_accounts(&state, &[]).len() > 1;
        for (title, body) in notification_texts(&worth, &cfg.lang(), several) {
            let _ = app.notification().builder().title(title).body(body).show();
        }
    }
}

/// Check for new mail every few minutes while Kero runs (also in the background).
pub fn start(app: AppHandle) {
    std::thread::spawn(move || {
        // Let startup (data folder, license) settle first.
        std::thread::sleep(Duration::from_secs(25));
        let mut last: Option<Instant> = None;
        loop {
            let cfg = app.state::<AppState>().config_snapshot();
            let every = Duration::from_secs(60 * u64::from(cfg.mail.interval_min.clamp(1, 60)));
            let woken = WAKE.swap(false, Ordering::SeqCst);
            let due = woken || last.map(|t| t.elapsed() >= every).unwrap_or(true);
            let locked = crate::license::status_of(&cfg).locked;
            let has_gmail = !gmail_accounts(&app.state::<AppState>(), &[]).is_empty();
            // Mail turned off in the sidebar settings: no checks until it's back on.
            let off = crate::modules::is_off(&cfg, "mail");
            if due && has_gmail && !locked && !off {
                last = Some(Instant::now());
                tauri::async_runtime::block_on(check(&app));
            }
            std::thread::sleep(Duration::from_secs(5));
        }
    });
}

// ---------------------------------------------------------------- commands

#[tauri::command(async)]
pub fn mail_set_prefs(state: State<'_, AppState>, prefs: MailConfig) -> CmdResult<AppInfo> {
    let prefs = MailConfig { notify: prefs.notify, interval_min: prefs.interval_min.clamp(1, 60) };
    let cfg = state.update_config(|c| c.mail = prefs.clone()).map_err(to_err)?;
    WAKE.store(true, Ordering::SeqCst);
    Ok(AppInfo::from_config(&cfg))
}

/// The mail view is open: no desktop notifications while you read mail.
#[tauri::command]
pub fn mail_view_active(active: bool) {
    VIEW_ACTIVE.store(active, Ordering::SeqCst);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn facts(from: &str, email: &str, subject: &str, labels: &[&str]) -> Facts {
        Facts {
            from: from.into(),
            from_email: email.into(),
            subject: subject.into(),
            labels: labels.iter().map(|s| s.to_string()).collect(),
            ..Default::default()
        }
    }

    fn group_of(g: &Groups, m: &Facts) -> String {
        g.classify(m).map(|g| g.id.clone()).unwrap_or_default()
    }

    #[test]
    fn default_groups_parse_and_classify() {
        let g: Groups = serde_json::from_str(DEFAULT_GROUPS).unwrap();
        assert!(g.groups.len() >= 6);
        // University domains and publishers are academic, even with a Gmail category.
        assert_eq!(group_of(&g, &facts("田中 先生", "tanaka@lab.u-tokyo.ac.jp", "ゼミ", &["INBOX"])), "academic");
        assert_eq!(group_of(&g, &facts("IEEE", "noreply@ieee.org", "Your paper", &["CATEGORY_UPDATES"])), "academic");
        assert_eq!(group_of(&g, &facts("Scholar", "scholaralerts-noreply@google.com", "New citations", &["CATEGORY_UPDATES"])), "academic");
        assert_eq!(group_of(&g, &facts("Someone", "a@gmail.com", "Call for Papers: ICRA", &[])), "academic");
        // "edu" must be the domain, not part of a name.
        assert_eq!(group_of(&g, &facts("Eduardo", "mr.eduardo@gmail.com", "hi", &[])), "primary");
        // Gmail categories.
        assert_eq!(group_of(&g, &facts("Shop", "deals@shop.com", "Sale", &["CATEGORY_PROMOTIONS"])), "promotions");
        assert_eq!(group_of(&g, &facts("LinkedIn", "n@linkedin.com", "x", &["CATEGORY_SOCIAL"])), "social");
        assert_eq!(group_of(&g, &facts("GitHub", "notifications@github.com", "Run failed", &["CATEGORY_UPDATES"])), "updates");
        // Notifications: primary and academic by default.
        assert!(g.wants_notification(&facts("Friend", "f@gmail.com", "hi", &["CATEGORY_PERSONAL"])));
        assert!(!g.wants_notification(&facts("Shop", "deals@shop.com", "Sale", &["CATEGORY_PROMOTIONS"])));
    }

    #[test]
    fn senders_win_over_rules() {
        let mut g: Groups = serde_json::from_str(DEFAULT_GROUPS).unwrap();
        g.senders.insert("@shop.com".into(), "primary".into());
        g.senders.insert("boss@x.org".into(), "academic".into());
        g.senders.insert("ghost@x.org".into(), "deleted-group".into());
        assert_eq!(group_of(&g, &facts("Shop", "deals@mail.shop.com", "Sale", &["CATEGORY_PROMOTIONS"])), "primary");
        assert_eq!(group_of(&g, &facts("Boss", "Boss@X.org", "hi", &[])), "academic");
        // An assignment to a group that no longer exists falls back to the rules.
        assert_eq!(group_of(&g, &facts("Ghost", "ghost@x.org", "hi", &["CATEGORY_SOCIAL"])), "social");
    }

    #[test]
    fn custom_rules_and_missing_fields() {
        let g: Groups = serde_json::from_str(
            r#"{"groups":[{"id":"lab","rules":[{"field":"to","value":"lab-ml@"},{"field":"bulk"}]},{"id":"primary","notify":false}],"senders":{}}"#,
        )
        .unwrap();
        let mut m = facts("A", "a@b.com", "x", &[]);
        m.to = "lab-ml@googlegroups.com".into();
        assert_eq!(group_of(&g, &m), "lab");
        // Groups without "notify" default to notifying.
        assert!(g.wants_notification(&m));
        let mut n = facts("News", "n@news.com", "x", &[]);
        n.bulk = true;
        assert_eq!(group_of(&g, &n), "lab");
        assert!(!g.wants_notification(&facts("C", "c@d.com", "x", &[])));
    }

    #[test]
    fn notification_texts_summarize() {
        let m = |i: usize| NewMail {
            account: "me@x.org".into(),
            facts: facts(&format!("P{i}"), "p@x.org", &format!("S{i}"), &[]),
            snippet: "hello".into(),
            date: i as i64,
        };
        let ms: Vec<NewMail> = (0..5).map(m).collect();
        let refs: Vec<&NewMail> = ms.iter().collect();
        let one = notification_texts(&refs[..1], "zh", false);
        assert_eq!(one[0].0, "✉️ P0");
        assert!(one[0].1.starts_with("S0\nhello"));
        let many = notification_texts(&refs, "en", true);
        assert_eq!(many.len(), 1);
        assert_eq!(many[0].0, "✉️ 5 new emails");
        assert!(many[0].1.ends_with('…'));
    }
}
