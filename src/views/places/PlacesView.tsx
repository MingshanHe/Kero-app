import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Copy, ExternalLink, Link2, Loader2, MapPin as MapPinIcon, MapPinned, Navigation, Plus, Search, Star, Trash2, X } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { newId, today } from "../../lib/records";
import { dataPath } from "../../lib/attachments";
import { fromYmd } from "../../lib/dates";
import { openKeroHref } from "../../lib/notebook";
import {
  DEFAULT_TAGS,
  directionsUrl,
  fromPlace,
  googleMapsUrl,
  osmUrl,
  parseMapLink,
  PLACE_ASSETS,
  placeEmoji,
  placeLink,
  PLACES_DIR,
  tagColor,
  tagEmoji,
  toPlace,
  type Place,
} from "../../lib/places";
import type { AppInfo, GeoHit, JumpTarget } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { SlippyMap, type MapView, type SlippyMapHandle } from "../../components/SlippyMap";
import { MarkdownEditor } from "../../components/MarkdownEditor";
import { TagInput } from "../../components/TagInput";
import { PaneResizer } from "../../components/PaneResizer";

const VIEW_KEY = "kero.places.view";
const PRICES = ["", "¥", "¥¥", "¥¥¥", "¥¥¥¥"];

function loadView(): MapView {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) || "null") as MapView | null;
    if (v && isFinite(v.lat) && isFinite(v.lng) && isFinite(v.zoom)) return v;
  } catch {
    /* ignore */
  }
  return { lat: 35.68, lng: 139.76, zoom: 11 };
}

export function PlacesView({ info, jump }: { info: AppInfo; jump: JumpTarget | null }) {
  const { t, lang } = useI18n();
  const [places, setPlaces] = useState<Place[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [view, setViewState] = useState<MapView>(loadView);
  const [selected, setSelected] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"" | "want" | "been">("");
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const map = useRef<SlippyMapHandle>(null);
  const saveTimers = useRef(new Map<string, number>());
  const fitted = useRef(false);

  const setView = useCallback((v: MapView) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify(v));
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    api
      .recordsList(PLACES_DIR)
      .then((r) => setPlaces(r.map(toPlace)))
      .catch((e) => setError(errorText(e)))
      .finally(() => setLoaded(true));
  }, []);

  // First open: show every place (unless a view was remembered).
  useEffect(() => {
    if (!loaded || fitted.current) return;
    fitted.current = true;
    if (!localStorage.getItem(VIEW_KEY) && places.length) window.setTimeout(() => map.current?.fit(), 50);
  }, [loaded, places.length]);

  useEffect(() => {
    if (jump?.kind !== "place" || !loaded) return;
    const p = places.find((x) => x.id === jump.key);
    if (p) {
      setSelected(p.id);
      map.current?.flyTo(p.lat, p.lng);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump, loaded]);

  const save = (p: Place, debounce = false) => {
    setPlaces((l) => (l.some((x) => x.id === p.id) ? l.map((x) => (x.id === p.id ? p : x)) : [...l, p]));
    const write = () => api.recordSave(PLACES_DIR, fromPlace(p)).catch((e) => setError(errorText(e)));
    window.clearTimeout(saveTimers.current.get(p.id));
    if (debounce) saveTimers.current.set(p.id, window.setTimeout(() => void write(), 600));
    else void write();
  };

  const create = (h: { name: string; address: string; lat: number; lng: number }) => {
    const now = new Date().toISOString();
    const p: Place = { id: newId("pl"), name: h.name, address: h.address, lat: h.lat, lng: h.lng, tags: [], status: "want", rating: 0, price: "", visits: [], url: "", createdAt: now, updatedAt: now, body: "" };
    save(p);
    setAdding(false);
    setSelected(p.id);
    map.current?.flyTo(p.lat, p.lng);
  };

  const remove = async (p: Place) => {
    if (!(await api.confirm(t("place.deleteConfirm", { name: p.name || t("place.untitled") })))) return;
    setPlaces((l) => l.filter((x) => x.id !== p.id));
    setSelected(null);
    await api.recordDelete(PLACES_DIR, p.id).catch((e) => setError(errorText(e)));
  };

  const allTags = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of places) for (const tag of p.tags) m.set(tag, (m.get(tag) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [places]);

  const s = q.trim().toLowerCase();
  const shown = places
    .filter((p) => !status || p.status === status)
    .filter((p) => !tagFilter.length || tagFilter.every((tg) => p.tags.includes(tg)))
    .filter((p) => !s || `${p.name} ${p.address} ${p.tags.join(" ")} ${p.body}`.toLowerCase().includes(s))
    .sort((a, b) => (b.visits[b.visits.length - 1] || b.createdAt).localeCompare(a.visits[a.visits.length - 1] || a.createdAt));
  const shownIds = new Set(shown.map((p) => p.id));
  const place = places.find((p) => p.id === selected) ?? null;

  const [draft, setDraft] = useState<GeoHit | null>(null);
  const [picking, setPicking] = useState(false);

  const pins = places.map((p) => ({
    id: p.id,
    lat: p.lat,
    lng: p.lng,
    emoji: placeEmoji(p),
    color: p.tags[0] ? tagColor(p.tags[0]) : p.status === "been" ? "#22a06b" : "#e5484d",
    label: p.name,
    dim: !shownIds.has(p.id),
  }));

  return (
    <div className="places">
      <aside className="places-side">
        <div className="side-top" data-tauri-drag-region />
        <div className="courses-side-head">
          <h3>
            <MapPinned size={16} /> {t("nav.places")}
          </h3>
          <span className="spacer" />
          <button className={`icon-btn ${adding ? "on" : ""}`} title={t("place.add")} onClick={() => (setAdding((a) => !a), setSelected(null))}>
            <Plus size={16} />
          </button>
        </div>
        <div className="kg-search places-search">
          <Search size={14} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("place.filterPh")} />
        </div>
        <div className="segmented small-seg">
          {(["", "want", "been"] as const).map((st) => (
            <button key={st} className={status === st ? "on" : ""} onClick={() => setStatus(st)}>
              {st ? t(`place.status.${st}` as TKey) : t("place.all")} <em>{st ? places.filter((p) => p.status === st).length : places.length}</em>
            </button>
          ))}
        </div>
        {allTags.length > 0 && (
          <div className="places-tags">
            {allTags.map(([tag, n]) => (
              <button key={tag} className={`chip ${tagFilter.includes(tag) ? "on" : ""}`} onClick={() => setTagFilter((f) => (f.includes(tag) ? f.filter((x) => x !== tag) : [...f, tag]))}>
                {tag} <em>{n}</em>
              </button>
            ))}
          </div>
        )}
        <div className="places-list">
          {shown.map((p) => (
            <button
              key={p.id}
              className={`place-row ${p.id === selected ? "on" : ""}`}
              onClick={() => {
                setSelected(p.id);
                setAdding(false);
                map.current?.flyTo(p.lat, p.lng);
              }}
            >
              <span className="place-emoji">{placeEmoji(p) || "📍"}</span>
              <span className="grow">
                <span className="place-name">{p.name || t("place.untitled")}</span>
                <em>{[p.status === "been" ? t("place.status.been") : t("place.status.want"), p.rating ? "★".repeat(p.rating) : "", p.price].filter(Boolean).join(" · ")}</em>
              </span>
            </button>
          ))}
          {loaded && places.length === 0 && (
            <div className="places-empty">
              <p className="muted small">{t("place.empty")}</p>
              <button className="btn small primary" onClick={() => setAdding(true)}>
                <Plus size={13} /> {t("place.add")}
              </button>
            </div>
          )}
        </div>
      </aside>
      <PaneResizer id="places-side" />
      <section className="places-main">
        {error && (
          <div className="banner error board-banner">
            <span className="grow">{error}</span>
            <button className="icon-btn" onClick={() => setError(null)}>
              <X size={14} />
            </button>
          </div>
        )}
        <div className="places-map">
          <SlippyMap
            ref={map}
            view={view}
            onView={setView}
            pins={pins}
            selected={selected}
            draft={draft}
            crosshair={picking}
            onPin={(id) => {
              setSelected(id);
              setAdding(false);
            }}
            onMapClick={(lat, lng) => {
              if (!picking) return;
              setPicking(false);
              setDraft({ name: "", address: "", lat, lng, kind: "" });
              api
                .geoReverse(lat, lng, lang)
                .then((h) => setDraft(h ?? { name: "", address: "", lat, lng, kind: "" }))
                .catch(() => {});
            }}
            attribution="© OpenStreetMap"
          />
          {adding && (
            <AddPanel
              lang={lang}
              view={view}
              draft={draft}
              picking={picking}
              onDraft={(h) => {
                setDraft(h);
                if (h) map.current?.flyTo(h.lat, h.lng, 16);
              }}
              onPick={() => setPicking((p) => !p)}
              onCreate={(h) => {
                create(h);
                setDraft(null);
              }}
              onClose={() => (setAdding(false), setDraft(null), setPicking(false))}
            />
          )}
          {place && !adding && (
            <PlaceCard
              key={place.id}
              place={place}
              allTags={allTags.map(([tg]) => tg)}
              dataDir={info.dataDir ?? ""}
              onChange={(p, debounce) => save(p, debounce)}
              onDelete={() => void remove(place)}
              onClose={() => setSelected(null)}
              onMoveHere={() => save({ ...place, lat: view.lat, lng: view.lng })}
            />
          )}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- add

function AddPanel({
  lang,
  view,
  draft,
  picking,
  onDraft,
  onPick,
  onCreate,
  onClose,
}: {
  lang: string;
  view: MapView;
  draft: GeoHit | null;
  picking: boolean;
  onDraft: (h: GeoHit | null) => void;
  onPick: () => void;
  onCreate: (h: { name: string; address: string; lat: number; lng: number }) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<GeoHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");

  useEffect(() => setName(draft?.name ?? ""), [draft]);

  const search = async () => {
    const text = q.trim();
    if (!text) return;
    setError(null);
    setBusy(true);
    try {
      // A map link: read the coordinates from it.
      if (/^https?:\/\//i.test(text)) {
        let url = text;
        if (/goo\.gl|g\.co/.test(url)) url = await api.resolveMapLink(url);
        const p = parseMapLink(url);
        if (!p) throw new Error(t("place.badLink"));
        const rev = await api.geoReverse(p.lat, p.lng, lang).catch(() => null);
        onDraft({ name: p.name || rev?.name || "", address: rev?.address ?? "", lat: p.lat, lng: p.lng, kind: "" });
        setHits(null);
      } else {
        setHits(await api.geoSearch(text, lang, [view.lat, view.lng]));
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="place-panel add">
      <div className="place-panel-head">
        <h3>{t("place.add")}</h3>
        <span className="spacer" />
        <button className="icon-btn" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <div className="kg-search">
        <Search size={14} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void search()} placeholder={t("place.searchPh")} />
        {busy && <Loader2 size={13} className="spin" />}
      </div>
      <p className="muted small">{t("place.addHint")}</p>
      <button className={`btn small ${picking ? "primary" : ""}`} onClick={onPick}>
        <MapPinIcon size={13} /> {picking ? t("place.pickingNow") : t("place.pickOnMap")}
      </button>
      {error && <div className="banner error">{error}</div>}
      {hits && (
        <div className="place-hits">
          {hits.length === 0 && <p className="muted small">{t("place.noHits")}</p>}
          {hits.map((h, i) => (
            <button key={`${h.lat},${h.lng},${i}`} className={`place-hit ${draft && draft.lat === h.lat && draft.lng === h.lng ? "on" : ""}`} onClick={() => onDraft(h)}>
              <b>{h.name}</b>
              <span className="muted small">{h.address}</span>
            </button>
          ))}
        </div>
      )}
      {draft && (
        <div className="place-draft">
          <label className="field">
            <span>{t("place.name")}</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("place.namePh")} />
          </label>
          <p className="muted small">{draft.address || `${draft.lat.toFixed(5)}, ${draft.lng.toFixed(5)}`}</p>
          <button className="btn primary" onClick={() => onCreate({ name: name.trim() || draft.address.split(",")[0] || t("place.untitled"), address: draft.address, lat: draft.lat, lng: draft.lng })}>
            <Plus size={14} /> {t("place.addThis")}
          </button>
        </div>
      )}
      <p className="muted tiny-note">{t("place.osmNote")}</p>
    </div>
  );
}

// ---------------------------------------------------------------- details

function PlaceCard({
  place,
  allTags,
  dataDir,
  onChange,
  onDelete,
  onClose,
  onMoveHere,
}: {
  place: Place;
  allTags: string[];
  dataDir: string;
  onChange: (p: Place, debounce?: boolean) => void;
  onDelete: () => void;
  onClose: () => void;
  onMoveHere: () => void;
}) {
  const { t, fmt, lang } = useI18n();
  const [p, setP] = useState(place);
  const [copied, setCopied] = useState(false);
  const [visitDate, setVisitDate] = useState(today());
  useEffect(() => setP((cur) => ({ ...cur, lat: place.lat, lng: place.lng })), [place.lat, place.lng]);
  const set = (patch: Partial<Place>, debounce = false) => {
    const next = { ...p, ...patch };
    setP(next);
    onChange(next, debounce);
  };
  const suggestions = [...new Set([...allTags, ...(DEFAULT_TAGS[lang] ?? DEFAULT_TAGS.en)])].filter((tg) => !p.tags.includes(tg)).slice(0, 14);
  const addVisit = (d: string) => d && set({ visits: [...new Set([...p.visits, d])].sort(), status: "been" });

  return (
    <div className="place-panel">
      <div className="place-panel-head">
        <span className="place-emoji big">{placeEmoji(p) || "📍"}</span>
        <input className="place-title" value={p.name} placeholder={t("place.namePh")} onChange={(e) => set({ name: e.target.value }, true)} />
        <button className="icon-btn" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <input className="place-address" value={p.address} placeholder={t("place.address")} onChange={(e) => set({ address: e.target.value }, true)} />
      <div className="place-row-tools">
        <div className="segmented small-seg">
          {(["want", "been"] as const).map((st) => (
            <button key={st} className={p.status === st ? "on" : ""} onClick={() => set({ status: st })}>
              {t(`place.status.${st}` as TKey)}
            </button>
          ))}
        </div>
        <div className="place-stars" title={t("place.rating")}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} className={n <= p.rating ? "on" : ""} onClick={() => set({ rating: p.rating === n ? 0 : n })}>
              <Star size={15} />
            </button>
          ))}
        </div>
        <select className="place-price" value={p.price} onChange={(e) => set({ price: e.target.value })} title={t("place.price")}>
          {PRICES.map((x) => (
            <option key={x} value={x}>
              {x || t("place.price")}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <span>{t("place.tags")}</span>
        <TagInput values={p.tags} onChange={(tags) => set({ tags })} placeholder={t("place.tagsPh")} />
        <div className="place-suggest">
          {suggestions.map((tg) => (
            <button key={tg} className="chip tiny" onClick={() => set({ tags: [...p.tags, tg] })} style={tagEmoji(tg) ? undefined : { borderColor: tagColor(tg) }}>
              {tg}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span>{t("place.visits")}</span>
        <div className="place-visits">
          {p.visits.map((d) => (
            <span key={d} className="chip">
              <button className="lb-tab" onClick={() => openKeroHref(`kero://journal/${d}`)} title={t("place.openJournal")}>
                {fmt.monthDay(fromYmd(d))}
              </button>
              <button className="lb-x" onClick={() => set({ visits: p.visits.filter((x) => x !== d) })}>
                <X size={11} />
              </button>
            </span>
          ))}
          <input type="date" value={visitDate} onChange={(e) => setVisitDate(e.target.value)} />
          <button className="btn tiny" onClick={() => addVisit(visitDate)}>
            <Plus size={12} /> {visitDate === today() ? t("place.beenToday") : t("place.addVisit")}
          </button>
        </div>
      </div>
      <label className="field">
        <span>{t("place.url")}</span>
        <input value={p.url} placeholder="https://" onChange={(e) => set({ url: e.target.value }, true)} />
      </label>
      <div className="field">
        <span>{t("place.notes")}</span>
        <div className="place-notes">
          <MarkdownEditor
            docKey={p.id}
            value={p.body}
            onChange={(md) => set({ body: md }, true)}
            placeholder={t("place.notesPh")}
            className="compact"
            assetBase={dataDir ? dataPath(dataDir, "places") : undefined}
            attachDir={PLACE_ASSETS}
            mediaButtons="attach"
            onLink={openKeroHref}
          />
        </div>
      </div>
      <div className="place-actions">
        <button className="btn small" onClick={() => void api.openUrl(googleMapsUrl(p))}>
          <ExternalLink size={13} /> Google Maps
        </button>
        <button className="btn small" onClick={() => void api.openUrl(directionsUrl(p))}>
          <Navigation size={13} /> {t("place.directions")}
        </button>
        <button className="btn small ghost" onClick={() => void api.openUrl(osmUrl(p))}>
          OSM
        </button>
        {/^https?:\/\//.test(p.url) && (
          <button className="btn small ghost" onClick={() => void api.openUrl(p.url)}>
            <Link2 size={13} />
          </button>
        )}
        <button
          className="btn small ghost"
          onClick={() => {
            void navigator.clipboard?.writeText(`[${p.name}](${placeLink(p.id)})`);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          }}
          title={t("place.copyLinkHint")}
        >
          <Copy size={13} /> {copied ? t("book.copied") : t("place.copyLink")}
        </button>
        <span className="spacer" />
        <button className="btn small ghost" onClick={onMoveHere} title={t("place.moveHereHint")}>
          <MapPinIcon size={13} />
        </button>
        <button className="icon-btn danger" title={t("common.delete")} onClick={onDelete}>
          <Trash2 size={14} />
        </button>
      </div>
      <p className="muted tiny-note">
        {p.lat.toFixed(5)}, {p.lng.toFixed(5)}
      </p>
    </div>
  );
}
