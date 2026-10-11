import { useState } from "react";
import { FolderPlus } from "lucide-react";
import { api, errorText } from "../lib/api";
import type { AppInfo } from "../lib/types";

export function WelcomeView({ onDone }: { onDone: (i: AppInfo) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async () => {
    setError(null);
    const path = await api.pickFolder();
    if (!path) return;
    setBusy(true);
    try {
      onDone(await api.setDataDir(path));
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <div className="welcome" data-tauri-drag-region>
      <div className="welcome-card">
        <img src="/kero.png" width={72} height={72} alt="" />
        <h1>欢迎使用 Kero</h1>
        <p>先选择一个数据文件夹。你的日报、周报、文献笔记都会以普通文件保存在里面。</p>
        <ul>
          <li>
            想在 Mac 和 Windows 之间同步？把文件夹放在 <b>Dropbox</b>、<b>OneDrive</b> 或 <b>Google Drive</b> 中，两台电脑选同一个文件夹。
          </li>
          <li>如果选择的文件夹里已经有 Kero 数据（比如另一台电脑同步过来的），会直接载入。</li>
          <li>不推荐 iCloud Drive：Windows 端同步不稳定。</li>
        </ul>
        <button className="btn primary large" onClick={pick} disabled={busy}>
          <FolderPlus size={18} /> {busy ? "正在建立索引…" : "选择数据文件夹"}
        </button>
        {error && <div className="banner error">{error}</div>}
      </div>
    </div>
  );
}
