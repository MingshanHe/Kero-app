use crate::config::Config;
use crate::index::Index;
use crate::watcher::VaultWatcher;
use anyhow::{anyhow, Result};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

pub struct AppState {
    pub config_path: PathBuf,
    pub index_path: PathBuf,
    pub config: Mutex<Config>,
    pub index: Mutex<Option<Index>>,
    pub watcher: Mutex<Option<VaultWatcher>>,
    /// Serialises vault (re)activation.
    pub activation: Mutex<()>,
    /// Cached Google access tokens: email -> (token, expiry).
    pub tokens: Mutex<HashMap<String, (String, Instant)>>,
    pub http: reqwest::Client,
    /// AI requests the UI asked to stop.
    pub ai_cancelled: Mutex<std::collections::HashSet<String>>,
}

impl AppState {
    pub fn init(app: &AppHandle) -> Result<Self> {
        let config_dir = app.path().app_config_dir()?;
        let local_dir = app.path().app_local_data_dir()?;
        std::fs::create_dir_all(&config_dir)?;
        std::fs::create_dir_all(&local_dir)?;
        let config_path = config_dir.join("config.json");
        let config = Config::load(&config_path);
        let http = reqwest::Client::builder()
            .user_agent(concat!("Kero/", env!("CARGO_PKG_VERSION")))
            .timeout(Duration::from_secs(30))
            .build()?;
        Ok(Self {
            config_path,
            index_path: local_dir.join("index.db"),
            config: Mutex::new(config),
            index: Mutex::new(None),
            watcher: Mutex::new(None),
            activation: Mutex::new(()),
            tokens: Mutex::new(HashMap::new()),
            http,
            ai_cancelled: Mutex::new(Default::default()),
        })
    }

    pub fn config_snapshot(&self) -> Config {
        self.config.lock().unwrap().clone()
    }

    pub fn update_config<F: FnOnce(&mut Config)>(&self, f: F) -> Result<Config> {
        let snapshot = {
            let mut cfg = self.config.lock().unwrap();
            f(&mut cfg);
            cfg.clone()
        };
        snapshot.save(&self.config_path)?;
        Ok(snapshot)
    }

    pub fn data_dir(&self) -> Option<PathBuf> {
        self.config.lock().unwrap().data_dir.clone().map(PathBuf::from)
    }

    pub fn require_root(&self) -> Result<PathBuf> {
        self.data_dir().ok_or_else(|| anyhow!("尚未选择数据文件夹"))
    }
}
