// Kero Pro in App Store builds of the iPhone app (license.store): buy it in the app (StoreKit),
// Restore Purchases, or enter a license key bought earlier. No sign-in is needed for any of it,
// and nothing here links to buying anywhere else (App Review guideline 3.1.1).
import { useEffect, useState } from "react";
import { Cloud, Crown, KeyRound, RefreshCw, Sparkles, WandSparkles } from "lucide-react";
import { useI18n } from "../i18n";
import { errorText, realApi } from "../lib/api";
import { useM } from "./context";
import { LicenseForm } from "./Settings";
import { Btn, Card, Item, List, Note, Page, Sec, toast } from "./ui";

export function ProPage() {
  const { t } = useI18n();
  return (
    <Page title={t("k.pro.title")}>
      <ProBlock />
    </Page>
  );
}

export function ProBlock() {
  const { t } = useI18n();
  const m = useM();
  const lic = m.info.license;
  const [product, setProduct] = useState<{ available: boolean; price: string } | null>(null);
  const [busy, setBusy] = useState<"" | "buy" | "restore" | "check">("");
  const [error, setError] = useState<string | null>(null);
  const [keyOpen, setKeyOpen] = useState(false);
  const hasKey = !!lic.keyHint;

  useEffect(() => {
    if (lic.pro) return;
    let alive = true;
    realApi
      .storeProduct()
      .then((p) => alive && setProduct(p))
      .catch(() => alive && setProduct({ available: false, price: "" }));
    return () => {
      alive = false;
    };
  }, [lic.pro]);

  const run = async (what: "buy" | "restore" | "check", job: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  };
  const buy = () =>
    run("buy", async () => {
      const r = await realApi.storePurchase();
      m.setInfo(r.info);
      if (r.status === "ok") toast(t("k.pro.unlocked"));
      else if (r.status === "pending") toast(t("k.pro.pending"));
      else if (r.status === "failed") setError(r.error || t("k.pro.failed"));
    });
  const restore = () =>
    run("restore", async () => {
      const info = await realApi.storeRestore();
      m.setInfo(info);
      toast(info.license.apple ? t("k.pro.restored") : t("k.pro.nothing"));
    });
  const checkKey = () => run("check", async () => m.setInfo(await realApi.licenseRefresh()));
  const deactivateKey = async () => {
    if (!(await realApi.confirm(t("m.lic.deactivateConfirm")))) return;
    await run("check", async () => m.setInfo(await realApi.licenseDeactivate()));
  };

  return (
    <>
      <Sec title={t("k.pro.title")}>
        {lic.pro ? (
          <List>
            <Item lead={<Crown size={19} />} title={t("k.pro.status")} value={t("k.pro.on")} />
            <Item title={t("k.pro.source")} value={lic.apple ? t("k.pro.fromApple") : `${t("k.pro.fromKey")} ${lic.keyHint}`} />
          </List>
        ) : (
          <Card>
            <div className="k-acct-name" style={{ marginBottom: 4 }}>
              {t("k.pro.title")}
            </div>
            <div className="k-mute" style={{ marginBottom: 10 }}>
              {t("k.pro.lede")}
            </div>
            <List>
              <Item lead={<Sparkles size={18} />} title={t("k.pro.f.assistant")} />
              <Item lead={<Cloud size={18} />} title={t("k.pro.f.sync")} />
              <Item lead={<WandSparkles size={18} />} title={t("k.pro.f.ai")} />
            </List>
            <Note>{t("k.pro.f.key")}</Note>
            <Btn kind="fill" wide busy={busy === "buy"} disabled={!!busy || !product?.available} onClick={() => void buy()}>
              {product?.price ? t("k.pro.buyPrice", { price: product.price }) : t("k.pro.buy")}
            </Btn>
            {product && !product.available && <Note>{t("k.pro.unavailable")}</Note>}
          </Card>
        )}
        <div style={{ marginTop: 10 }}>
          <List>
            <Item
              tone="tint"
              lead={<RefreshCw size={17} className={busy === "restore" ? "m-spin" : undefined} />}
              title={t("k.pro.restore")}
              onClick={busy ? undefined : () => void restore()}
            />
          </List>
        </div>
        <Note>{t("k.pro.restoreHint")}</Note>
        {error && <div className="k-banner warn pre">{error}</div>}
      </Sec>

      <Sec title={t("k.pro.keyTitle")}>
        {hasKey ? (
          <List>
            <Item title={t("m.lic.key")} value={lic.keyHint} />
            {lic.email && <Item title={t("m.lic.owner")} value={lic.name || lic.email} />}
            <Item
              tone="tint"
              lead={<RefreshCw size={17} className={busy === "check" ? "m-spin" : undefined} />}
              title={t("m.lic.refresh")}
              onClick={busy ? undefined : () => void checkKey()}
            />
            <Item tone="danger" title={t("m.lic.deactivate")} onClick={() => void deactivateKey()} />
          </List>
        ) : keyOpen ? (
          <LicenseForm />
        ) : (
          <List>
            <Item tone="tint" lead={<KeyRound size={17} />} title={t("k.pro.haveKey")} onClick={() => setKeyOpen(true)} />
          </List>
        )}
        {!hasKey && <Note>{t("k.pro.keyNote")}</Note>}
      </Sec>
    </>
  );
}
