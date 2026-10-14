// Field rankings shown inside Kero (RoboAtlas by default), plus any other ranking sites the user adds.
import { useEffect, useRef, useState } from "react";
import { ExternalLink, Loader2, Plus, RefreshCw, Trophy, WifiOff, X } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { useI18n } from "../../i18n";

export interface Board {
  id: string;
  name: string;
  url: string;
}

const FILE = "submissions/leaderboards.json";
const LAST = "kero.leaderboard.last";
export const BUILTIN: Board[] = [{ id: "roboatlas", name: "RoboAtlas", url: "https://researchastro.github.io/roboatlas/" }];

async function loadBoards(): Promise<Board[]> {
  try {
    const text = await api.dataRead(FILE);
    const v = text.trim() ? (JSON.parse(text) as { boards?: unknown }) : {};
    const list = Array.isArray(v.boards) ? v.boards : [];
    return list
      .filter((b): b is Board => !!b && typeof b === "object" && typeof (b as Board).url === "string" && typeof (b as Board).id === "string")
      .map((b) => ({ id: b.id, name: String(b.name || b.url), url: b.url }));
  } catch {
    return [];
  }
}

const normUrl = (s: string) => {
  const v = s.trim();
  if (!v) return "";
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
};

export function Leaderboards() {
  const { t } = useI18n();
  const [custom, setCustom] = useState<Board[]>([]);
  const [current, setCurrent] = useState<string>(() => {
    try {
      return localStorage.getItem(LAST) || BUILTIN[0].id;
    } catch {
      return BUILTIN[0].id;
    }
  });
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [nonce, setNonce] = useState(0);
  const [loading, setLoading] = useState(true);
  const [slow, setSlow] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    void loadBoards().then(setCustom);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  const boards = [...BUILTIN, ...custom];
  const board = boards.find((b) => b.id === current) ?? boards[0];

  // A page that never finishes loading (blocked, offline) gets a hint after a while.
  useEffect(() => {
    setLoading(true);
    setSlow(false);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSlow(true), 15000);
    return () => window.clearTimeout(timer.current);
  }, [board.url, nonce]);

  const pick = (id: string) => {
    setCurrent(id);
    try {
      localStorage.setItem(LAST, id);
    } catch {
      /* storage unavailable */
    }
  };

  const persist = async (list: Board[]) => {
    setCustom(list);
    try {
      await api.dataWrite(FILE, JSON.stringify({ boards: list }, null, 2));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const add = async () => {
    const u = normUrl(url);
    if (!u) return;
    try {
      new URL(u);
    } catch {
      setError(t("lb.badUrl"));
      return;
    }
    const b: Board = { id: `b${Date.now().toString(36)}`, name: name.trim() || new URL(u).hostname, url: u };
    await persist([...custom, b]);
    pick(b.id);
    setAdding(false);
    setName("");
    setUrl("");
  };

  const remove = async (id: string) => {
    await persist(custom.filter((b) => b.id !== id));
    if (current === id) pick(BUILTIN[0].id);
  };

  return (
    <div className="lb">
      <div className="lb-bar">
        <Trophy size={15} className="accent" />
        <div className="lb-tabs">
          {boards.map((b) => (
            <span key={b.id} className={`chip ${b.id === board.id ? "on" : ""}`}>
              <button className="lb-tab" onClick={() => pick(b.id)}>
                {b.name}
              </button>
              {!BUILTIN.some((x) => x.id === b.id) && (
                <button className="lb-x" title={t("common.delete")} onClick={() => void remove(b.id)}>
                  <X size={11} />
                </button>
              )}
            </span>
          ))}
          <button className="chip ghost" onClick={() => setAdding((a) => !a)}>
            <Plus size={12} /> {t("lb.add")}
          </button>
        </div>
        <span className="spacer" />
        {board.id === "roboatlas" && <span className="muted small lb-desc">{t("lb.roboatlasDesc")}</span>}
        <button className="icon-btn" title={t("common.refresh")} onClick={() => setNonce((n) => n + 1)}>
          <RefreshCw size={15} />
        </button>
        <button className="btn small" onClick={() => void api.openUrl(board.url)}>
          <ExternalLink size={13} /> {t("lb.openBrowser")}
        </button>
      </div>
      {adding && (
        <div className="lb-add">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("lb.namePh")} />
          <input className="grow" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" onKeyDown={(e) => e.key === "Enter" && void add()} />
          <button className="btn small primary" disabled={!url.trim()} onClick={() => void add()}>
            {t("lb.addConfirm")}
          </button>
          <button className="btn small ghost" onClick={() => setAdding(false)}>
            {t("common.cancel")}
          </button>
          <span className="muted small">{t("lb.addHint")}</span>
        </div>
      )}
      {error && (
        <div className="banner error">
          <span className="grow">{error}</span>
          <button className="icon-btn tiny" onClick={() => setError(null)}>
            <X size={12} />
          </button>
        </div>
      )}
      <div className="lb-frame">
        {!online ? (
          <div className="empty-state">
            <div className="empty-icon">
              <WifiOff size={30} />
            </div>
            <h2>{t("lb.offline")}</h2>
            <p className="muted">{t("lb.offlineDesc")}</p>
          </div>
        ) : (
          <>
            <iframe
              key={`${board.url}#${nonce}`}
              src={board.url}
              title={board.name}
              referrerPolicy="no-referrer"
              sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
              onLoad={() => {
                setLoading(false);
                window.clearTimeout(timer.current);
              }}
            />
            {loading && (
              <div className="lb-loading">
                <Loader2 size={16} className="spin" /> {t("lb.loading")}
                {slow && (
                  <span className="lb-slow">
                    {t("lb.slow")}{" "}
                    <button className="link small" onClick={() => void api.openUrl(board.url)}>
                      {t("lb.openBrowser")}
                    </button>
                  </span>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
