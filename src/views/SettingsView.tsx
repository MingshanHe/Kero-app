import { useState } from "react";
import { FolderOpen, FolderSync, LogIn, Trash2 } from "lucide-react";
import { api, errorText, isMac } from "../lib/api";
import type { AppInfo } from "../lib/types";

interface Props {
  info: AppInfo;
  onInfo: (i: AppInfo) => void;
}

export function SettingsView({ info, onInfo }: Props) {
  return (
    <div className="settings">
      <header className="page-head" data-tauri-drag-region>
        <h1>设置</h1>
      </header>
      <div className="settings-body">
        <DataFolderSection info={info} onInfo={onInfo} />
        <GoogleSection info={info} onInfo={onInfo} />
        <section className="card">
          <h2>关于</h2>
          <p className="muted">Kero v{info.version} · 科研管理桌面应用</p>
        </section>
      </div>
    </div>
  );
}

function DataFolderSection({ info, onInfo }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = async () => {
    const path = await api.pickFolder();
    if (!path) return;
    setBusy(true);
    setError(null);
    try {
      onInfo(await api.setDataDir(path));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <h2>
        <FolderSync size={18} /> 数据文件夹
      </h2>
      <p className="muted">
        日报、周报、模板（以后还有文献和笔记）都以普通文件保存在这里。把它放在 Dropbox / OneDrive / Google Drive
        里，两台电脑选择同一个文件夹即可自动同步。本地索引数据库保存在每台电脑自己的应用目录中，不会放进网盘。
      </p>
      <div className="path-row">
        <code className="path">{info.dataDir ?? "未选择"}</code>
        <button className="btn" onClick={change} disabled={busy}>
          {busy ? "正在建立索引…" : "更改…"}
        </button>
        {info.dataDir && (
          <button className="btn ghost" onClick={() => api.revealInFolder(info.dataDir!)}>
            <FolderOpen size={15} /> {isMac ? "在访达中显示" : "在资源管理器中显示"}
          </button>
        )}
      </div>
      {error && <div className="banner error">{error}</div>}
    </section>
  );
}

function GoogleSection({ info, onInfo }: Props) {
  const [clientId, setClientId] = useState(info.googleClientId);
  const [secret, setSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(!info.hasGoogleClient);

  const saveClient = async () => {
    setSaving(true);
    setError(null);
    try {
      onInfo(await api.setGoogleClient(clientId, secret));
      setSecret("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const add = async () => {
    setAdding(true);
    setError(null);
    try {
      onInfo(await api.googleAddAccount());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setAdding(false);
    }
  };

  const remove = async (email: string) => {
    if (!(await api.confirm(`确定移除 ${email}？此电脑上保存的登录凭证会被删除。`))) return;
    try {
      onInfo(await api.googleRemoveAccount(email));
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <section className="card">
      <h2>
        <LogIn size={18} /> Google 账号
      </h2>
      <p className="muted">
        可以添加多个 Google 账号，日历会叠加显示（Gmail 将在 v0.3 加入）。登录凭证保存在系统钥匙串中，每台电脑需要各自登录一次。
      </p>

      <div className="accounts">
        {info.accounts.length === 0 && <div className="muted small">还没有添加账号</div>}
        {info.accounts.map((a) => (
          <div className="account-row" key={a.email}>
            <i style={{ background: a.color }} />
            <div className="account-main">
              <b>{a.name || a.email}</b>
              <span className="muted small">{a.email}</span>
            </div>
            <button className="icon-btn" title="移除" onClick={() => remove(a.email)}>
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        <button className="btn primary" onClick={add} disabled={!info.hasGoogleClient || adding}>
          {adding ? "请在浏览器中完成登录…" : "+ 添加 Google 账号"}
        </button>
        {!info.hasGoogleClient && <span className="muted small"> 先在下方填写 OAuth 客户端</span>}
      </div>

      <div className="subsection">
        <div className="subsection-head">
          <h3>OAuth 客户端</h3>
          <button className="link" onClick={() => setShowHelp((s) => !s)}>
            {showHelp ? "收起说明" : "如何获取？"}
          </button>
        </div>
        {showHelp && (
          <ol className="help">
            <li>
              打开 <a onClick={() => api.openUrl("https://console.cloud.google.com/")}>Google Cloud Console</a>，新建一个项目（例如 “Kero”）。
            </li>
            <li>在「API 和服务 → 库」中启用 <b>Google Calendar API</b>（之后接邮件时再启用 Gmail API）。</li>
            <li>
              在「Google Auth Platform / OAuth 同意屏幕」中选择用户类型 <b>外部</b>，填写应用名称和你的邮箱。
            </li>
            <li>
              在「目标对象 / Audience」中点击 <b>发布应用</b>，切换为「正式版 / In production」。
              <span className="muted">（若停留在“测试”状态，登录每 7 天就会失效。）</span>
            </li>
            <li>
              在「客户端 / 凭据」中创建 OAuth 客户端 ID，应用类型选 <b>桌面应用</b>，把客户端 ID 和密钥粘贴到下面。
            </li>
            <li>登录时会看到“Google 尚未验证此应用”，点「高级 → 继续」即可（这是你自己的应用）。</li>
          </ol>
        )}
        <div className="field-row">
          <label className="field grow">
            <span>客户端 ID</span>
            <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="xxxx.apps.googleusercontent.com" />
          </label>
          <label className="field grow">
            <span>客户端密钥</span>
            <input
              type="password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder={info.hasGoogleClient ? "已保存（重新输入可替换）" : "GOCSPX-…"}
            />
          </label>
        </div>
        <button className="btn" onClick={saveClient} disabled={saving || !clientId.trim() || !secret.trim()}>
          {saving ? "保存中…" : "保存客户端"}
        </button>
      </div>
      {error && <div className="banner error pre">{error}</div>}
    </section>
  );
}
