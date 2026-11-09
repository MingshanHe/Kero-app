// Design your own pet: describe it or give a picture, a model draws three pixel versions (with the
// avatar model from the AI settings), you pick one, ask for changes, and it becomes your pet's
// look (it keeps its level, items and memory). Designs can be exported and imported as .keropet.
import { useRef, useState } from "react";
import { Download, ImagePlus, Loader2, Sparkles, Upload, X } from "lucide-react";
import { api, errorText } from "../../lib/api";
import type { AppInfo, ChatImage } from "../../lib/types";
import { useI18n, type TKey } from "../../i18n";
import { runAi } from "../../lib/ai";
import { PetSprite } from "../../components/pet/PetSprite";
import { avatarFile, customAvatar, type UsePet } from "../../lib/pet/store";
import { customToText, drawPrompt, parseCustom, pixelSystem, toDraw, type CustomPet } from "../../lib/pet/custom";
import { drawSvg } from "../../lib/pet/pixel";

interface Candidate {
  busy: boolean;
  pet?: CustomPet;
  notes?: string[];
  error?: string;
}

/** A picture, made small enough to send (longest side 512 px). */
async function shrink(file: File): Promise<ChatImage> {
  const url = await new Promise<string>((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((ok, fail) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = fail;
    i.src = url;
  });
  const k = Math.min(1, 512 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.width * k));
  c.height = Math.max(1, Math.round(img.height * k));
  c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
  return { data: c.toDataURL("image/jpeg", 0.88), name: file.name };
}

export function CustomMaker({ info, pet }: { info: AppInfo; pet: UsePet }) {
  const { t } = useI18n();
  const ready = info.ai.hasKey && info.license.pro;
  const [desc, setDesc] = useState("");
  const [image, setImage] = useState<ChatImage | null>(null);
  const [cands, setCands] = useState<Candidate[]>([]);
  const [pick, setPick] = useState(0);
  const [edit, setEdit] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const pattern = pet.state?.pattern ?? "dots";
  const current = customAvatar(pet.profile?.avatar);

  const ask = async (messages: Parameters<typeof runAi>[0]["messages"]): Promise<Candidate> => {
    try {
      const text = await runAi({ messages, purpose: "avatar", system: pixelSystem() }).promise;
      const r = parseCustom(text);
      if (!r.pet) return { busy: false, error: t("pet.custom.failed") };
      return { busy: false, pet: r.pet, notes: r.notes };
    } catch (e) {
      return { busy: false, error: errorText(e) };
    }
  };

  const generate = async () => {
    setError(null);
    setPick(0);
    setCands([{ busy: true }, { busy: true }, { busy: true }]);
    const msg = { role: "user" as const, content: drawPrompt(desc, !!image), images: image ? [image] : undefined };
    await Promise.all(
      [0, 1, 2].map(async (i) => {
        const c = await ask([msg]);
        setCands((list) => list.map((x, j) => (j === i ? c : x)));
      }),
    );
  };

  const refine = async () => {
    const base = cands[pick]?.pet;
    if (!base || !edit.trim()) return;
    const msg = { role: "user" as const, content: drawPrompt(desc, !!image), images: image ? [image] : undefined };
    setCands((list) => list.map((x, j) => (j === pick ? { ...x, busy: true } : x)));
    const c = await ask([msg, { role: "assistant", content: customToText(base) }, { role: "user", content: `${edit.trim()}\n\nAnswer with the whole updated <pixelpet> block.` }]);
    setCands((list) => list.map((x, j) => (j === pick ? (c.pet ? c : { ...x, busy: false, error: c.error }) : x)));
    if (c.pet) setEdit("");
  };

  const use = async (p: CustomPet) => {
    setSaving(true);
    setError(null);
    try {
      const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      await api.dataWrite(avatarFile(id), customToText(p));
      await pet.updateProfile({ avatar: `custom:${id}` });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const exportIt = async (p: CustomPet) => {
    const path = await api.saveFileDialog(t("pet.custom.export"), `${(p.name || "pet").replace(/[\\/:*?"<>|]/g, "")}.keropet`);
    if (path) await api.saveTextFile(path, customToText(p)).catch((e) => setError(errorText(e)));
  };

  const importIt = async (file: File) => {
    const text = await file.text();
    const r = parseCustom(text);
    if (!r.pet) return setError(t("pet.custom.badFile"));
    setCands((list) => [{ busy: false, pet: r.pet!, notes: r.notes }, ...list].slice(0, 4));
    setPick(0);
  };

  const sel = cands[pick];
  return (
    <section className="card pet-custom">
      <div className="subsection-head">
        <h3>
          <Sparkles size={16} /> {t("pet.custom.title")}
        </h3>
        <div className="row-gap">
          <button className="btn small ghost" onClick={() => importRef.current?.click()}>
            <Upload size={13} /> {t("pet.custom.import")}
          </button>
          {current && (
            <button className="btn small ghost" onClick={() => void pet.updateProfile({ avatar: "pixel" })}>
              {t("pet.custom.revert")}
            </button>
          )}
        </div>
      </div>
      <p className="muted small">{t("pet.custom.hint", { model: info.ai.avatarModel || info.ai.model || "—" })}</p>
      <input ref={importRef} type="file" accept=".keropet,.txt" hidden onChange={(e) => e.target.files?.[0] && void importIt(e.target.files[0]).finally(() => (e.target.value = ""))} />
      {!ready ? (
        <p className="banner">{t("pet.custom.noAi")}</p>
      ) : (
        <div className="pet-custom-ask">
          <textarea rows={2} value={desc} placeholder={t("pet.custom.descPh")} onChange={(e) => setDesc(e.target.value)} />
          <div className="pet-custom-tools">
            {image ? (
              <span className="pet-custom-img">
                <img src={image.data} alt="" />
                <button className="icon-btn tiny" title={t("common.delete")} onClick={() => setImage(null)}>
                  <X size={12} />
                </button>
              </span>
            ) : (
              <button className="btn small ghost" onClick={() => fileRef.current?.click()}>
                <ImagePlus size={13} /> {t("pet.custom.image")}
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void shrink(f).then(setImage, (err) => setError(errorText(err)));
              }}
            />
            <span className="grow" />
            <button className="btn primary small" disabled={cands.some((c) => c.busy) || (!desc.trim() && !image)} onClick={() => void generate()}>
              {cands.some((c) => c.busy) ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />} {t("pet.custom.generate")}
            </button>
          </div>
        </div>
      )}
      {cands.length > 0 && (
        <div className="pet-custom-cands">
          {cands.map((c, i) => (
            <button key={i} className={`pet-custom-cand ${i === pick ? "on" : ""}`} onClick={() => setPick(i)} disabled={!c.pet && !c.busy}>
              {c.busy ? <Loader2 className="spin" /> : c.pet ? <PetSprite svg={drawSvg(toDraw(c.pet), "teen", pattern)} stage="teen" act={i === pick ? "happy" : "idle"} size={110} /> : <span className="small error-text">{c.error}</span>}
              {c.pet && <span className="small">{c.pet.name}</span>}
            </button>
          ))}
        </div>
      )}
      {sel?.pet && !sel.busy && (
        <div className="pet-custom-sel">
          <div className="pet-custom-stages">
            {(["baby", "teen", "adult"] as const).map((st) => (
              <figure key={st}>
                <PetSprite svg={drawSvg(toDraw(sel.pet!), st, pattern, pet.state?.outfit)} stage={st} size={76} />
                <figcaption className="muted small">{t(`pet.stage.${st}` as TKey)}</figcaption>
              </figure>
            ))}
          </div>
          {ready && (
            <div className="pet-custom-edit">
              <input value={edit} placeholder={t("pet.custom.editPh")} onChange={(e) => setEdit(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void refine()} />
              <button className="btn small" disabled={!edit.trim()} onClick={() => void refine()}>
                {t("pet.custom.editBtn")}
              </button>
            </div>
          )}
          <div className="row-gap">
            <button className="btn primary" disabled={saving} onClick={() => void use(sel.pet!)}>
              {saving ? <Loader2 size={14} className="spin" /> : null} {t("pet.custom.use")}
            </button>
            <button className="btn ghost" onClick={() => void exportIt(sel.pet!)}>
              <Download size={14} /> {t("pet.custom.export")}
            </button>
          </div>
          {sel.notes && sel.notes.length > 0 && <p className="muted small">{t("pet.custom.notes", { list: sel.notes.join(" · ") })}</p>}
        </div>
      )}
      {error && <div className="banner error pre">{error}</div>}
    </section>
  );
}
