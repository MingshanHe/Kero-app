// Kero Pro in App Store builds of the iPhone app (license.store): a monthly subscription in the app
// (StoreKit), Restore Purchases, Manage Subscription, or a license key bought earlier. No sign-in is
// needed for any of it, and nothing here links to buying anywhere else (App Review guideline
// 3.1.1). Next to the button: price per period, the free trial, how renewal and cancelling work,
// and links to the terms of use and the privacy policy (guideline 3.1.2).
import { useEffect, useState } from "react";
import { Cloud, Crown, KeyRound, RefreshCw, Sparkles, WandSparkles } from "lucide-react";
import { useI18n, type TFn } from "../i18n";
import { api, errorText, realApi, type StoreProduct } from "../lib/api";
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

const EULA = "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/";
const PRIVACY = "https://mingshanhe.github.io/Kero-app/privacy.html";

type Unit = "day" | "week" | "month" | "year";

/** "1 week", "7 days", "1 个月"… */
function span(t: TFn, n: number, unit: Unit): string {
  return n === 1 ? t(`k.pro.dur1.${unit}`) : t(`k.pro.dur.${unit}`, { n });
}

/** "US$3.99 a month", "每月 US$3.99"… */
function perPeriod(t: TFn, p: StoreProduct): string {
  if (p.periodValue === 1) return t(`k.pro.per.${p.periodUnit}`, { price: p.price });
  return t("k.pro.perN", { price: p.price, period: span(t, p.periodValue, p.periodUnit) });
}

export function ProBlock() {
  const { t, fmt } = useI18n();
  const m = useM();
  const lic = m.info.license;
  const [product, setProduct] = useState<StoreProduct | null>(null);
  const [busy, setBusy] = useState<"" | "buy" | "restore" | "manage" | "check">("");
  const [error, setError] = useState<string | null>(null);
  const [keyOpen, setKeyOpen] = useState(false);
  const hasKey = !!lic.keyHint;

  useEffect(() => {
    if (lic.pro) return;
    let alive = true;
    realApi
      .storeProduct()
      .then((p) => alive && setProduct(p))
      .catch(() => alive && setProduct({ available: false, price: "", name: "", periodValue: 1, periodUnit: "month", trialValue: 0, trialUnit: "" }));
    return () => {
      alive = false;
    };
  }, [lic.pro]);

  const run = async (what: "buy" | "restore" | "manage" | "check", job: () => Promise<void>) => {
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
  const manage = () => run("manage", async () => m.setInfo(await realApi.storeManage()));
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
            {lic.apple && lic.appleExpires && <Item title={t("k.pro.until")} value={fmt.date(new Date(lic.appleExpires))} />}
            {lic.apple && <Item tone="tint" title={t("k.pro.manage")} onClick={busy ? undefined : () => void manage()} />}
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
              {!product?.price
                ? t("k.pro.buy")
                : product.trialValue > 0 && product.trialUnit
                  ? t("k.pro.trialBuy", { trial: span(t, product.trialValue, product.trialUnit) })
                  : t("k.pro.buyPrice", { per: perPeriod(t, product) })}
            </Btn>
            {product && !product.available && <Note>{t("k.pro.unavailable")}</Note>}
            {product?.available && product.price && (
              <Note>
                {product.trialValue > 0 && product.trialUnit
                  ? t("k.pro.termsTrial", { trial: span(t, product.trialValue, product.trialUnit), per: perPeriod(t, product) })
                  : t("k.pro.terms", { per: perPeriod(t, product) })}
              </Note>
            )}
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
        <div style={{ marginTop: 10 }}>
          <List>
            <Item tone="tint" title={t("k.pro.eula")} onClick={() => void api.openUrl(EULA)} />
            <Item tone="tint" title={t("k.pro.privacy")} onClick={() => void api.openUrl(PRIVACY)} />
          </List>
        </div>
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
