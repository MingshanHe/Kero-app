// Pets from pet-pack plugins: original pixel creatures other people drew (.keropet files listed in
// the pack's pack.json). Any of them can become your pet's look; level, items and memory stay.
import { useEffect, useState } from "react";
import { Loader2, Package } from "lucide-react";
import { api, errorText } from "../../lib/api";
import { useI18n } from "../../i18n";
import { PetSprite } from "../../components/pet/PetSprite";
import { avatarFile, type UsePet } from "../../lib/pet/store";
import { customToText, parseCustom, toDraw, type CustomPet } from "../../lib/pet/custom";
import { drawSvg } from "../../lib/pet/pixel";
import { usePlugins } from "../../lib/plugins/host";
import { text, type Text } from "../../lib/plugins/manifest";

interface PackPet {
  key: string;
  pack: string;
  name: Text;
  intro: Text;
  tags: string[];
  pet: CustomPet;
}

export function PackPets({ pet }: { pet: UsePet }) {
  const { t, lang } = useI18n();
  const host = usePlugins();
  const [pets, setPets] = useState<PackPet[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const packs = (host?.entries ?? []).filter((e) => e.manifest?.kind === "pet-pack" && !e.blocked);
  const key = packs.map((e) => `${e.info.id}@${e.manifest!.version}`).join(",");

  useEffect(() => {
    if (!packs.length) return;
    let alive = true;
    void (async () => {
      const out: PackPet[] = [];
      for (const e of packs) {
        try {
          const pack = JSON.parse(await api.pluginFile(e.info.id, e.manifest!.pack ?? "pack.json")) as { pets?: { file: string; name?: Text; intro?: Text; tags?: string[] }[] };
          for (const p of (pack.pets ?? []).slice(0, 40)) {
            const parsed = parseCustom(await api.pluginFile(e.info.id, p.file).catch(() => ""));
            if (parsed.pet) out.push({ key: `${e.info.id}/${p.file}`, pack: text(e.manifest!.name, lang), name: p.name ?? parsed.pet.name, intro: p.intro ?? "", tags: (p.tags ?? []).slice(0, 3), pet: parsed.pet });
          }
        } catch (err) {
          setError(`${e.info.id}: ${errorText(err)}`);
        }
      }
      if (alive) setPets(out);
    })();
    return () => {
      alive = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!packs.length) return null;
  const pattern = pet.state?.pattern ?? "dots";

  const use = async (p: PackPet) => {
    setBusy(p.key);
    setError(null);
    try {
      const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      await api.dataWrite(avatarFile(id), customToText({ ...p.pet, name: text(p.name, lang) || p.pet.name }));
      await pet.updateProfile({ avatar: `custom:${id}` });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="card">
      <h3>
        <Package size={16} /> {t("pet.packs.title")}
      </h3>
      <p className="muted small">{t("pet.packs.hint")}</p>
      {!pets ? (
        <Loader2 size={16} className="spin" />
      ) : (
        <div className="pet-pack-grid">
          {pets.map((p) => (
            <figure key={p.key} className="pet-pack-item">
              <PetSprite svg={drawSvg(toDraw(p.pet), "teen", pattern)} stage="teen" size={84} />
              <figcaption>
                <b>{text(p.name, lang)}</b>
                {text(p.intro, lang) && <span className="muted small">{text(p.intro, lang)}</span>}
                <span className="muted small">{[p.pack, ...p.tags].join(" · ")}</span>
              </figcaption>
              <button className="btn small" disabled={!!busy} onClick={() => void use(p)}>
                {busy === p.key ? <Loader2 size={13} className="spin" /> : null} {t("pet.custom.use")}
              </button>
            </figure>
          ))}
        </div>
      )}
      {error && <div className="banner error pre">{error}</div>}
    </section>
  );
}
