import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Coffee, FolderOpen, Music, Pause, Play, SkipForward, Square, Timer, Volume2, X } from "lucide-react";
import { api } from "../lib/api";
import {
  getFocus,
  minutesByDay,
  mmss,
  onSession,
  pause,
  remainingMs,
  resume,
  sessionsBetween,
  setConfig,
  setMusicPaths,
  setTarget,
  skip,
  startBreak,
  startFocus,
  stop,
  useFocus,
} from "../lib/focus";
import { BUILTIN, CHIMES, chime, listMusic, nowPlaying, previewSound, skipTrack, SOUND_ICON, type BuiltinId, type ChimeId, type CustomSound } from "../lib/sounds";
import { addSoundFile, addSoundLink, customSounds, onCustomSounds, removeCustomSound } from "../lib/focusSounds";
import type { CalEvent, CalendarInfo, FocusSession, Project } from "../lib/types";
import { useI18n, type TKey } from "../i18n";
import { hm, parseEventTime } from "../lib/dates";
import { eventKey, monthOf, parseSettings, SETTINGS_REL, type TimeSettings } from "../lib/timeStats";
import { setFocusNames, updateMark, type FocusOutcome } from "../lib/focusCalendar";
import { CategorySelect, catInfo } from "./TimeStats";
import { showToast } from "./Toast";

const soundLabel = (id: BuiltinId) => `focus.sound.${id}` as TKey;
const PRESETS = [25, 50, 90];

function ymd(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Sidebar entry: shows the countdown while running and opens the focus panel. */
export function FocusTimer() {
  const { t } = useI18n();
  const s = useFocus();
  const [open, setOpen] = useState(false);
  const [recat, setRecat] = useState<{ key: string; month: string; cat: string } | null>(null);
  const [settings, setSettings] = useState<TimeSettings | null>(null);
  const running = s.phase !== "idle";

  useEffect(() => setFocusNames({ cal: t("focus.calName"), focus: t("focus.word") }), [t]);

  // A finished session went into the calendar: say where, with Undo and "change category".
  const loadSettings = useCallback(async () => {
    const raw = await api.dataRead(SETTINGS_REL).catch(() => "");
    const st = parseSettings(raw, t);
    setSettings(st);
    return st;
  }, [t]);
  useEffect(() => {
    const on = (e: Event) => {
      const o = (e as CustomEvent<FocusOutcome & { attachTitle: string }>).detail;
      if (!o) return;
      void loadSettings().then((st) => {
        const cat = o.category ? catInfo(st, o.category, t) : null;
        const when = `${hm(new Date(o.start))}–${hm(new Date(o.end))}`;
        const text =
          o.kind === "attach"
            ? t("focus.cal.attached", { title: o.attachTitle })
            : `${t(o.google ? "focus.cal.added" : "focus.cal.addedLocal")} ${o.title} ${when}${cat ? ` · ${cat.name}` : ""}`;
        showToast({
          text,
          actions: [
            { label: t("focus.cal.recat"), onClick: () => setRecat({ key: o.key, month: o.month, cat: o.category }) },
            { label: t("common.undo"), onClick: () => void o.undo() },
          ],
        });
      });
    };
    window.addEventListener("kero-focus-logged", on);
    return () => window.removeEventListener("kero-focus-logged", on);
  }, [loadSettings, t]);

  return (
    <>
      <button className={`nav-item focus-item ${running ? `on ${s.phase}` : ""} ${open ? "active" : ""}`} onClick={() => setOpen((o) => !o)}>
        {s.phase === "break" ? <Coffee size={17} /> : <Timer size={17} />}
        <span>{running ? `${s.phase === "focus" ? t("focus.focusing") : t("focus.onBreak")} ${mmss(remainingMs(s))}` : t("focus.title")}</span>
        {running && s.paused && <em className="badge">⏸</em>}
      </button>
      {open && <FocusPanel onClose={() => setOpen(false)} />}
      {recat && settings && (
        <div className="overlay" onMouseDown={() => setRecat(null)}>
          <div className="modal focus-recat" onMouseDown={(e) => e.stopPropagation()}>
            <h3>{t("focus.cal.recat")}</h3>
            <CategorySelect
              value={recat.cat}
              settings={settings}
              onChange={(cat) => {
                void updateMark(recat.key, recat.month, { cat: cat || "-" });
                setRecat(null);
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}

export function FocusPanel({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const s = useFocus();
  const box = useRef<HTMLDivElement>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tracks, setTracks] = useState<{ name: string; path: string }[]>([]);
  const [week, setWeek] = useState<FocusSession[]>([]);
  const [custom, setCustom] = useState(String(s.config.focusMin));
  const [, force] = useState(0);
  const c = s.config;
  const running = s.phase !== "idle";

  useEffect(() => {
    api.projectsList().then(setProjects).catch(() => {});
  }, []);

  // Calendar side: categories, an event going on now (to count the session in), writable calendars.
  const [timeSettings, setTimeSettings] = useState<TimeSettings | null>(null);
  const [current, setCurrent] = useState<CalEvent | null>(null);
  const [writable, setWritable] = useState<CalendarInfo[]>([]);
  useEffect(() => {
    api
      .dataRead(SETTINGS_REL)
      .catch(() => "")
      .then((raw) => setTimeSettings(parseSettings(raw, t)));
    const now = Date.now();
    api
      .calendarEvents(new Date(now - 12 * 3600_000).toISOString(), new Date(now + 20 * 60_000).toISOString())
      .then((evs) => {
        const live = evs
          .filter((e) => !e.allDay && !e.title.startsWith("🍅"))
          .filter((e) => parseEventTime(e.start).getTime() <= now + 15 * 60_000 && parseEventTime(e.end).getTime() > now)
          .filter((e) => parseEventTime(e.end).getTime() - parseEventTime(e.start).getTime() < 12 * 3600_000)
          .sort((a, b) => parseEventTime(a.start).getTime() - parseEventTime(b.start).getTime());
        setCurrent(live[0] ?? null);
      })
      .catch(() => setCurrent(null));
    api
      .calendarList()
      .then((cs) => setWritable(cs.filter((x) => x.accessRole === "owner" || x.accessRole === "writer")))
      .catch(() => setWritable([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (box.current && !box.current.contains(el) && !el.closest(".focus-item")) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  // Local music folder.
  useEffect(() => {
    if (!c.musicDir) {
      setTracks([]);
      setMusicPaths([]);
      return;
    }
    listMusic(c.musicDir)
      .then((list) => {
        setTracks(list);
        setMusicPaths(list.map((x) => x.path));
      })
      .catch(() => setTracks([]));
  }, [c.musicDir]);

  // This week's minutes.
  const loadWeek = () => {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 6);
    void sessionsBetween(ymd(start), ymd(end)).then(setWeek);
  };
  useEffect(() => {
    loadWeek();
    return onSession(() => loadWeek());
  }, []);

  // Now-playing label refresh.
  useEffect(() => {
    if (c.sound !== "music") return;
    const id = window.setInterval(() => force((x) => x + 1), 3000);
    return () => window.clearInterval(id);
  }, [c.sound]);

  const days = useMemo(() => {
    const byDay = minutesByDay(week);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - 6 + i);
      const key = ymd(d);
      return { key, d, min: byDay.get(key) ?? 0 };
    });
  }, [week]);
  const todayMin = days[6]?.min ?? 0;
  const todayCount = week.filter((x) => ymd(new Date(x.start)) === ymd(new Date())).length;
  const maxMin = Math.max(60, ...days.map((d) => d.min));
  const pct = s.total ? 1 - remainingMs(s) / s.total : 0;

  const pickMusic = async () => {
    const dir = await api.pickFolder(t("focus.pickMusic"));
    if (dir) setConfig({ musicDir: dir, sound: "music" });
  };

  return (
    <div className="focus-panel" ref={box}>
      <div className="focus-head">
        <b>
          <Timer size={15} /> {t("focus.title")}
        </b>
        <span className="spacer" />
        <button className="icon-btn" onClick={onClose}>
          <X size={15} />
        </button>
      </div>

      <div className={`focus-clock ${s.phase}`}>
        <svg viewBox="0 0 100 100" className="focus-ring">
          <circle cx="50" cy="50" r="44" className="track" />
          <circle cx="50" cy="50" r="44" className="bar" strokeDasharray={`${2 * Math.PI * 44}`} strokeDashoffset={`${2 * Math.PI * 44 * (1 - pct)}`} />
        </svg>
        <div className="focus-time">
          <div className="big">{running ? mmss(remainingMs(s)) : `${c.focusMin}:00`}</div>
          <div className="muted small">{s.phase === "focus" ? t("focus.focusing") : s.phase === "break" ? t("focus.onBreak") : t("focus.ready")}</div>
        </div>
      </div>

      <div className="focus-controls">
        {!running && (
          <>
            <button className="btn primary" onClick={() => startFocus()}>
              <Play size={14} /> {t("focus.start")}
            </button>
            <button className="btn ghost" onClick={() => startBreak(false)}>
              <Coffee size={14} /> {t("focus.break")}
            </button>
          </>
        )}
        {running && (
          <>
            {s.paused ? (
              <button className="btn primary" onClick={resume}>
                <Play size={14} /> {t("focus.resume")}
              </button>
            ) : (
              <button className="btn" onClick={pause}>
                <Pause size={14} /> {t("focus.pause")}
              </button>
            )}
            <button className="btn ghost" onClick={() => void skip()} title={t("focus.skipHint")}>
              <SkipForward size={14} />
            </button>
            <button className="btn ghost" onClick={() => void stop()} title={t("focus.stopHint")}>
              <Square size={14} />
            </button>
          </>
        )}
      </div>

      {!running && (
        <div className="focus-presets">
          {PRESETS.map((m) => (
            <button key={m} className={`chip ${c.focusMin === m ? "on" : ""}`} onClick={() => { setConfig({ focusMin: m }); setCustom(String(m)); }}>
              {m} min
            </button>
          ))}
          <input
            className="focus-custom"
            type="number"
            min={1}
            max={240}
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            onBlur={() => {
              const n = Math.max(1, Math.min(240, Number(custom) || 25));
              setCustom(String(n));
              setConfig({ focusMin: n });
            }}
          />
          <span className="muted small">min</span>
        </div>
      )}

      <label className="focus-field">
        <span>{t("focus.target")}</span>
        <input value={s.target.label} onChange={(e) => setTarget({ label: e.target.value })} placeholder={t("focus.targetPh")} />
      </label>
      <label className="focus-field">
        <span>{t("focus.project")}</span>
        <select
          value={s.target.projectId}
          onChange={(e) => {
            const p = projects.find((x) => x.id === e.target.value);
            // The category last used with this project, else 研究 when nothing is picked yet.
            const remembered = p ? c.projectCats[p.id] : undefined;
            const fallback = !getFocus().target.category && timeSettings?.categories.some((x) => x.id === "research") ? "research" : getFocus().target.category;
            setTarget({ projectId: e.target.value, kind: p ? "project" : "", ref: p?.id ?? "", label: getFocus().target.label || p?.name || "", category: remembered ?? (p ? fallback : getFocus().target.category) });
          }}
        >
          <option value="">—</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>

      {c.toCalendar && timeSettings && (
        <label className="focus-field">
          <span>{t("focus.category")}</span>
          <CategorySelect
            value={s.target.category ?? ""}
            settings={timeSettings}
            onChange={(id) => {
              setTarget({ category: id });
              if (s.target.projectId) setConfig({ projectCats: { ...c.projectCats, [s.target.projectId]: id } });
            }}
          />
        </label>
      )}
      {c.toCalendar && current && (
        <label className="focus-attach check small">
          <input
            type="checkbox"
            checked={s.target.attach?.key === eventKey(current)}
            onChange={(e) =>
              setTarget({ attach: e.target.checked ? { key: eventKey(current), month: monthOf(current), title: current.title, end: parseEventTime(current.end).toISOString() } : null })
            }
          />
          <span>
            {t("focus.attach", { title: current.title, time: `${hm(parseEventTime(current.start))}–${hm(parseEventTime(current.end))}` })}
          </span>
        </label>
      )}

      <FocusSounds running={running} tracks={tracks.length} onPickMusic={() => void pickMusic()} />

      <details className="focus-more">
        <summary className="small">{t("focus.settings")}</summary>
        <div className="focus-grid small">
          <label>
            {t("focus.breakMin")}
            <input type="number" min={1} max={60} value={c.breakMin} onChange={(e) => setConfig({ breakMin: Math.max(1, Number(e.target.value) || 5) })} />
          </label>
          <label>
            {t("focus.longBreakMin")}
            <input type="number" min={1} max={90} value={c.longBreakMin} onChange={(e) => setConfig({ longBreakMin: Math.max(1, Number(e.target.value) || 15) })} />
          </label>
          <label>
            {t("focus.longEvery")}
            <input type="number" min={2} max={10} value={c.longEvery} onChange={(e) => setConfig({ longEvery: Math.max(2, Number(e.target.value) || 4) })} />
          </label>
        </div>
        <label className="check small">
          <input type="checkbox" checked={c.autoBreak} onChange={(e) => setConfig({ autoBreak: e.target.checked })} /> {t("focus.autoBreak")}
        </label>
        <label className="check small">
          <input type="checkbox" checked={c.logJournal} onChange={(e) => setConfig({ logJournal: e.target.checked })} /> {t("focus.logJournal")}
        </label>
        <label className="check small">
          <input type="checkbox" checked={c.toCalendar} onChange={(e) => setConfig({ toCalendar: e.target.checked })} /> {t("focus.toCalendar")}
        </label>
        {c.toCalendar && (
          <>
            <label className="focus-field small focus-cal-target">
              <span>{t("focus.calTarget")}</span>
              <select value={c.calTarget} onChange={(e) => setConfig({ calTarget: e.target.value })}>
                <option value="kero">{t("focus.cal.kero")}</option>
                {writable
                  .filter((x) => !x.summary.startsWith("Kero "))
                  .map((x) => (
                    <option key={`${x.account}|${x.id}`} value={`${x.account}|${x.id}`}>
                      {x.summary} — {x.account}
                    </option>
                  ))}
                <option value="local">{t("focus.cal.local")}</option>
              </select>
            </label>
            <label className="check small">
              <input type="checkbox" checked={c.merge} onChange={(e) => setConfig({ merge: e.target.checked })} /> {t("focus.merge")}
            </label>
          </>
        )}
      </details>

      <div className="focus-stats">
        <div className="focus-sub">
          {t("focus.today", { min: todayMin, n: todayCount })}
        </div>
        <div className="week-bars">
          {days.map((d) => (
            <div key={d.key} className="wb" title={`${d.key} · ${d.min} min`}>
              <div className="wb-bar" style={{ height: `${Math.round((d.min / maxMin) * 100)}%` }} />
              <span>{d.d.getDate()}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The sound part of the focus panel: built-in sounds and your own as tiles that can play together
 *  (each with its level), the music folder, links, the volume and the end chime. */
function FocusSounds({ running, tracks, onPickMusic }: { running: boolean; tracks: number; onPickMusic: () => void }) {
  const { t } = useI18n();
  const s = useFocus();
  const c = s.config;
  const [custom, setCustom] = useState<CustomSound[]>(customSounds());
  const [adding, setAdding] = useState<"" | "link">("");
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => onCustomSounds(setCustom), []);
  const mixOn = c.sound === "mix";
  const level = (key: string) => (mixOn ? c.mix[key] ?? 0 : 0);
  const toggle = (key: string) => {
    const on = level(key) > 0;
    const mix = { ...(mixOn ? c.mix : {}) };
    if (on) delete mix[key];
    else mix[key] = 0.7;
    const any = Object.values(mix).some((v) => v > 0);
    setConfig({ mix, sound: any ? "mix" : "" });
    if (!on && !running) previewSound(key, 0.7, custom);
  };
  const setLevel = (key: string, v: number) => setConfig({ mix: { ...c.mix, [key]: v }, sound: "mix" });
  const active = mixOn ? Object.entries(c.mix).filter(([, v]) => v > 0) : [];
  const nameOf = (key: string) => (key.startsWith("c:") ? custom.find((x) => `c:${x.id}` === key)?.name ?? key : t(soundLabel(key as BuiltinId)));
  const addFile = async () => {
    setErr(null);
    try {
      const paths = await api.pickFiles(t("focus.addSoundPick"));
      for (const p of paths) {
        const snd = await addSoundFile(p);
        setConfig({ mix: { ...(mixOn ? c.mix : {}), [`c:${snd.id}`]: 0.7 }, sound: "mix" });
      }
    } catch (e) {
      setErr(String(e));
    }
  };
  const addLink = async () => {
    if (!/^https?:\/\//i.test(url.trim())) return setErr(t("focus.linkInvalid"));
    const snd = await addSoundLink(url.trim(), name);
    setAdding("");
    setUrl("");
    setName("");
    if (snd.kind === "url") setConfig({ mix: { ...(mixOn ? c.mix : {}), [`c:${snd.id}`]: 0.7 }, sound: "mix" });
  };
  return (
    <div className="focus-sounds">
      <div className="focus-sub">
        <Volume2 size={13} /> {t("focus.sounds")}
        <span className="spacer" />
        {(mixOn || c.sound === "music") && (
          <button className="link small" onClick={() => setConfig({ sound: "" })}>
            🔇 {t("focus.sound.none")}
          </button>
        )}
      </div>
      <div className="sound-grid">
        {BUILTIN.map((id) => (
          <button key={id} className={`sound ${level(id) > 0 ? "on" : ""}`} onClick={() => toggle(id)}>
            <span>{SOUND_ICON[id]}</span>
            {t(soundLabel(id))}
          </button>
        ))}
        {custom.map((snd) =>
          snd.kind === "playlist" ? (
            <span key={snd.id} className="sound custom playlist" title={snd.src}>
              <button className="sound-main" onClick={() => void api.openUrl(snd.src)}>
                <span>🎧</span>
                {snd.name}
              </button>
              <button className="sound-x" title={t("common.delete")} onClick={() => void removeCustomSound(snd.id)}>
                <X size={10} />
              </button>
            </span>
          ) : (
            <span key={snd.id} className={`sound custom ${level(`c:${snd.id}`) > 0 ? "on" : ""}`} title={snd.kind === "url" ? snd.src : snd.name}>
              <button className="sound-main" onClick={() => toggle(`c:${snd.id}`)}>
                <span>{snd.kind === "url" ? "📻" : "🎵"}</span>
                {snd.name}
              </button>
              <button className="sound-x" title={t("common.delete")} onClick={() => void removeCustomSound(snd.id)}>
                <X size={10} />
              </button>
            </span>
          ),
        )}
        <button className={`sound ${c.sound === "music" ? "on" : ""}`} onClick={() => (c.musicDir ? setConfig({ sound: "music" }) : onPickMusic())}>
          <span>📁</span>
          {t("focus.sound.music")}
        </button>
        <button className="sound add" onClick={() => void addFile()} title={t("focus.addSoundHint")}>
          <span>＋</span>
          {t("focus.addSound")}
        </button>
        <button className="sound add" onClick={() => setAdding(adding ? "" : "link")} title={t("focus.addLinkHint")}>
          <span>🔗</span>
          {t("focus.addLink")}
        </button>
      </div>
      <p className="muted small sound-dl-hint">{t("focus.downloadHint")}</p>
      {adding === "link" && (
        <div className="sound-link-form">
          <input value={url} placeholder={t("focus.linkPh")} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void addLink()} />
          <input value={name} placeholder={t("focus.linkNamePh")} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void addLink()} />
          <button className="btn tiny primary" onClick={() => void addLink()}>
            {t("common.add")}
          </button>
          <p className="muted small">{t("focus.linkHint")}</p>
        </div>
      )}
      {err && <div className="banner error small">{err}</div>}
      {active.length > 0 && (
        <div className="sound-levels">
          {active.map(([key, v]) => (
            <label key={key} className="sound-level small">
              <span className="ellipsis">{nameOf(key)}</span>
              <input type="range" min={0.05} max={1} step={0.01} value={v} onChange={(e) => setLevel(key, Number(e.target.value))} />
            </label>
          ))}
        </div>
      )}
      {c.sound === "music" && (
        <div className="music-row small">
          <Music size={13} />
          <span className="grow ellipsis" title={c.musicDir}>
            {tracks ? nowPlaying() || t("focus.tracks", { n: tracks }) : t("focus.noTracks")}
          </span>
          {tracks > 1 && (
            <button className="icon-btn" onClick={skipTrack} title={t("focus.nextTrack")}>
              <SkipForward size={13} />
            </button>
          )}
          <button className="icon-btn" onClick={onPickMusic} title={t("focus.pickMusic")}>
            <FolderOpen size={13} />
          </button>
        </div>
      )}
      <label className="sound-level small master">
        <span>{t("focus.volume")}</span>
        <input type="range" min={0} max={1} step={0.01} value={c.volume} onChange={(e) => setConfig({ volume: Number(e.target.value) })} className="volume" />
      </label>
      {!running && c.sound && <p className="muted small">{t("focus.soundHint")}</p>}
      <label className="check small">
        <input type="checkbox" checked={c.soundInBreak} onChange={(e) => setConfig({ soundInBreak: e.target.checked })} /> {t("focus.soundInBreak")}
      </label>
      <label className="sound-level small">
        <span>{t("focus.chime")}</span>
        <select
          value={c.chime}
          onChange={(e) => {
            const v = e.target.value as ChimeId;
            setConfig({ chime: v });
            chime(v);
          }}
        >
          {CHIMES.map((k) => (
            <option key={k} value={k}>
              {t(`focus.chime.${k}` as TKey)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
