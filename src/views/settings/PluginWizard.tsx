// "Make a plugin": a few questions → kero-plugin.json, a filled-in prompt for Claude Code / Codex,
// and (optionally) the whole template written into an empty folder.
import { useMemo, useState } from "react";
import { Check, ClipboardCopy, FolderPlus, Loader2, X } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { useI18n, type TKey } from "../../i18n";
import { PERMISSIONS, type Permission, type PluginKind } from "../../lib/plugins/manifest";
import { PERMISSION_LABEL } from "../../lib/plugins/host";
import releaseYml from "../../../org-repos/kero-plugin-template/.github/workflows/release.yml?raw";
import gitignore from "../../../org-repos/kero-plugin-template/.gitignore?raw";

// The template (org-repos/kero-plugin-template), built into the app so it works offline.
const TEMPLATE = import.meta.glob("../../../org-repos/kero-plugin-template/**/*", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const PREFIX = "../../../org-repos/kero-plugin-template/";
type Where = "command" | "view" | "card" | "setting";

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^[^a-z]+/, "")
    .slice(0, 40);

export function PluginWizard({ onClose, onLoaded }: { onClose: () => void; onLoaded: () => void }) {
  const { t } = useI18n();
  const [kind, setKind] = useState<PluginKind>("code");
  const [name, setName] = useState("");
  const [idText, setIdText] = useState("");
  const [what, setWhat] = useState("");
  const [where, setWhere] = useState<Set<Where>>(new Set(["command"]));
  const [perms, setPerms] = useState<Set<Permission>>(new Set());
  const [hosts, setHosts] = useState("");
  const [style, setStyle] = useState("");
  const [count, setCount] = useState(3);
  const [copied, setCopied] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const id = (idText.trim() || slug(name) || "my-plugin").replace(/[^a-z0-9-]/g, "");
  const hostList = hosts
    .split(/[\s,]+/)
    .map((h) => h.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""))
    .filter(Boolean);

  const manifest = useMemo(() => {
    const m: Record<string, unknown> = {
      id,
      name: { zh: name || id, en: name || id },
      version: "0.1.0",
      minKero: "1.1.0",
      kind,
      author: "your-github-name",
      description: { zh: what || "…", en: what || "…" },
      repo: `your-github-name/kero-${id}`,
    };
    if (kind === "code") {
      const contributes: Record<string, unknown> = {};
      if (where.has("command")) contributes.commands = [{ id: "run", title: { zh: name || id, en: name || id } }];
      if (where.has("view")) contributes.views = [{ id: "page", title: { zh: name || id, en: name || id }, entry: "views/page.js" }];
      if (where.has("card")) contributes.todayCards = [{ id: "card", title: { zh: name || id, en: name || id }, entry: "views/card.js", height: 90 }];
      if (where.has("setting")) contributes.settings = [{ key: "option", type: "string", label: { zh: "设置项", en: "Option" } }];
      m.main = "main.js";
      m.permissions = [...perms];
      m.network = perms.has("network") ? hostList : [];
      m.contributes = contributes;
    } else if (kind === "template") {
      m.contributes = { projectTemplates: [{ id: "project", name: { zh: name || id, en: name || id }, file: "project.json" }] };
    }
    return m;
  }, [id, name, what, kind, where, perms, hostList.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  const whereText = [...where].map((w) => t(`plg.wz.where.${w}` as TKey)).join(" / ");
  const dataText = [...perms].map((p) => t(PERMISSION_LABEL[p] as TKey) + (p === "network" && hostList.length ? `（${hostList.join(", ")}）` : "")).join("；") || t("plg.wz.noData");
  const prompt =
    kind === "code"
      ? t("plg.wz.promptA", { name: name || id, what: what || "…", where: whereText || "…", data: dataText })
      : kind === "theme"
        ? t("plg.wz.promptB", { name: name || id, style: style || what || "…" })
        : kind === "pet-pack"
          ? t("plg.wz.promptC", { theme: style || what || "…", n: count })
          : t("plg.wz.promptE", { name: name || id, what: what || "…" });

  const copy = (key: string, s: string) => {
    void navigator.clipboard?.writeText(s).then(() => {
      setCopied(key);
      window.setTimeout(() => setCopied(""), 1500);
    });
  };

  const files = () => {
    const out: Record<string, string> = {};
    for (const [path, content] of Object.entries(TEMPLATE)) {
      const rel = path.slice(PREFIX.length);
      if (!rel || rel.startsWith("node_modules/") || rel.startsWith("dist/")) continue;
      // Content packs don't need the sample scripts.
      if (kind !== "code" && rel.startsWith("src/")) continue;
      out[rel] = content;
    }
    out[".github/workflows/release.yml"] = releaseYml;
    out[".gitignore"] = gitignore;
    out["kero-plugin.json"] = `${JSON.stringify(manifest, null, 2)}\n`;
    out["package.json"] = out["package.json"].replace('"kero-my-plugin"', JSON.stringify(`kero-${id}`));
    out["README.md"] = `# ${name || id}\n\n${what}\n\n## Permissions · 权限\n\n${kind === "code" ? [...perms].map((p) => `- **${p}** — …`).join("\n") || "None." : "None — a content pack without code."}\n\n---\n\n${out["README.md"]}`;
    if (kind === "theme") out["static/theme.json"] = TEMPLATE[`${PREFIX}examples/theme/static/theme.json`] ?? "{}";
    if (kind === "pet-pack") out["static/pack.json"] = '{\n  "pets": []\n}\n';
    if (kind === "template") out["static/project.json"] = TEMPLATE[`${PREFIX}examples/template/static/experiment.json`] ?? "{}";
    if (kind === "code") {
      // Only the scripts the manifest names.
      if (!where.has("view")) delete out["src/views/page.ts"];
      if (!where.has("card")) delete out["src/views/card.ts"];
      out["src/main.ts"] = where.has("command")
        ? 'export {};\n\nkero.commands.register("run", async () => {\n  await kero.ui.toast("Hello from ' + id + '");\n});\n'
        : "export {};\n\n// Background script: listen to events here (kero.on).\n";
    }
    return out;
  };

  const scaffold = async () => {
    setError(null);
    const dir = await api.pickFolder(t("plg.wz.pickFolder"));
    if (!dir) return;
    setBusy(true);
    try {
      await api.pluginScaffold(dir, files());
      setDone(dir);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const load = async () => {
    if (!done) return;
    try {
      await api.pluginDevAdd(done);
      onLoaded();
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const toggle = <T,>(set: Set<T>, v: T) => {
    const n = new Set(set);
    if (n.has(v)) n.delete(v);
    else n.add(v);
    return n;
  };

  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal wide plg-wizard" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-title-row">
          <h3>{t("plg.wizard")}</h3>
          <button className="icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <p className="muted small">{t("plg.wz.hint")}</p>
        <div className="plg-wz-grid">
          <div className="plg-wz-form">
            <label className="field">
              <span>{t("plg.wz.kind")}</span>
              <select value={kind} onChange={(e) => setKind(e.target.value as PluginKind)}>
                {(["code", "theme", "pet-pack", "template"] as const).map((k) => (
                  <option key={k} value={k}>
                    {t(`plg.wz.kind.${k}` as TKey)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t("plg.wz.name")}</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("plg.wz.namePh")} />
            </label>
            <label className="field">
              <span>id</span>
              <input value={idText} onChange={(e) => setIdText(e.target.value)} placeholder={id} />
            </label>
            <label className="field">
              <span>{kind === "code" ? t("plg.wz.what") : kind === "pet-pack" ? t("plg.wz.petTheme") : kind === "theme" ? t("plg.wz.style") : t("plg.wz.projectKind")}</span>
              <textarea rows={2} value={kind === "code" || kind === "template" ? what : style} onChange={(e) => (kind === "code" || kind === "template" ? setWhat(e.target.value) : setStyle(e.target.value))} placeholder={t(`plg.wz.ph.${kind}` as TKey)} />
            </label>
            {kind === "pet-pack" && (
              <label className="field">
                <span>{t("plg.wz.count")}</span>
                <input type="number" min={1} max={12} value={count} onChange={(e) => setCount(Math.max(1, Math.min(12, Number(e.target.value) || 1)))} />
              </label>
            )}
            {kind === "code" && (
              <>
                <div className="field">
                  <span>{t("plg.wz.where")}</span>
                  <div className="plg-wz-checks">
                    {(["command", "view", "card", "setting"] as Where[]).map((w) => (
                      <label key={w} className="check">
                        <input type="checkbox" checked={where.has(w)} onChange={() => setWhere(toggle(where, w))} /> {t(`plg.wz.where.${w}` as TKey)}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <span>{t("plg.wz.data")}</span>
                  <div className="plg-wz-checks">
                    {PERMISSIONS.filter((p) => p !== "storage").map((p) => (
                      <label key={p} className="check">
                        <input type="checkbox" checked={perms.has(p)} onChange={() => setPerms(toggle(perms, p))} /> {t(PERMISSION_LABEL[p] as TKey)}
                      </label>
                    ))}
                  </div>
                </div>
                {perms.has("network") && (
                  <label className="field">
                    <span>{t("plg.wz.hosts")}</span>
                    <input value={hosts} onChange={(e) => setHosts(e.target.value)} placeholder="api.github.com" />
                  </label>
                )}
              </>
            )}
          </div>
          <div className="plg-wz-out">
            <div className="subsection-head">
              <span className="field-label">{t("plg.wz.prompt")}</span>
              <button className="btn small" onClick={() => copy("prompt", prompt)}>
                {copied === "prompt" ? <Check size={13} /> : <ClipboardCopy size={13} />} {t("common.copy")}
              </button>
            </div>
            <pre className="plg-wz-pre">{prompt}</pre>
            <div className="subsection-head">
              <span className="field-label">kero-plugin.json</span>
              <button className="btn small ghost" onClick={() => copy("manifest", JSON.stringify(manifest, null, 2))}>
                {copied === "manifest" ? <Check size={13} /> : <ClipboardCopy size={13} />} {t("common.copy")}
              </button>
            </div>
            <pre className="plg-wz-pre small">{JSON.stringify(manifest, null, 2)}</pre>
          </div>
        </div>
        <ol className="plg-wz-steps small">
          <li>{t("plg.wz.step1")}</li>
          <li>{t("plg.wz.step2")}</li>
          <li>{t("plg.wz.step3")}</li>
          <li>{t("plg.wz.step4")}</li>
        </ol>
        {error && <div className="banner error pre">{error}</div>}
        {done ? (
          <div className="banner ok">
            <div>{t("plg.wz.done", { dir: done })}</div>
            <code className="small">cd "{done}" && npm install && npm run dev</code>
            <div className="inline-row" style={{ marginTop: 8 }}>
              <button className="btn small primary" onClick={() => void load()}>
                {t("plg.wz.loadNow")}
              </button>
              <button className="btn small ghost" onClick={() => copy("prompt", prompt)}>
                <ClipboardCopy size={13} /> {t("plg.wz.copyPrompt")}
              </button>
            </div>
          </div>
        ) : (
          <div className="inline-row" style={{ justifyContent: "flex-end" }}>
            <button className="btn primary" disabled={busy} onClick={() => void scaffold()}>
              {busy ? <Loader2 size={14} className="spin" /> : <FolderPlus size={14} />} {t("plg.wz.scaffold")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
