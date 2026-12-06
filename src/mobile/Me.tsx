// "Me": who is signed in, then the few settings there are — reminders,
// accounts, look — and what the modules add (the assistant's key, the pet).
import { Bell, ChevronRight, Crown, FlaskConical, Info, LayoutGrid, Palette, UserRound } from "lucide-react";
import { LANGS, useI18n } from "../i18n";
import { useM } from "./context";
import { useModules } from "./layout";
import { useNav } from "./nav";
import { AboutPage, AccountsPage, LookPage, RemindersPage, licenseLabel } from "./Settings";
import { ProPage } from "./Pro";
import { SampleBanner } from "./Today";
import { Card, Item, List, Note, Page, Sec, Toggle } from "./ui";
import { WidgetsPage } from "./widgets";

export function MeScreen() {
  const { t } = useI18n();
  const m = useM();
  const nav = useNav();
  const mods = useModules(true).filter((x) => x.settings);

  const acct = m.info.accounts[0];
  const gh = m.info.github;
  const cloud = m.info.cloud;
  const name = acct?.name || acct?.email || m.info.license.name || t("k.me.signedOut");
  const syncOn = (gh.connected && !!gh.repo) || cloud.connected;
  const sub = [licenseLabel(m.info.license, t), syncOn ? t("k.me.syncOn") : t("k.me.syncOff")].join(" · ");

  return (
    <Page title={t("k.tab.me")}>
      {m.sample && <SampleBanner />}
      <Card onClick={() => nav.push(() => <AccountsPage />)}>
        <div className="k-acct">
          <span className="k-avatar">{acct ? (acct.name || acct.email).trim().charAt(0).toUpperCase() : <UserRound size={22} />}</span>
          <span className="k-grow" style={{ textAlign: "left" }}>
            <div className="k-acct-name">{name}</div>
            {acct?.name && <div className="k-acct-sub">{acct.email}</div>}
            <div className="k-acct-sub">{sub}</div>
          </span>
          <ChevronRight size={18} className="k-item-chev" />
        </div>
      </Card>

      {m.info.license.store && (
        <Sec>
          <List>
            <Item lead={<Crown size={19} />} title={t("k.pro.title")} value={m.info.license.pro ? t("k.pro.on") : t("k.pro.off")} chevron onClick={() => nav.push(() => <ProPage />)} />
          </List>
        </Sec>
      )}

      <Sec title={t("k.me.settings")}>
        <List>
          <Item
            lead={<Bell size={19} />}
            title={t("m.me.reminders")}
            value={m.permission === "granted" ? t("m.rem.count", { n: m.scheduled }) : t("m.rem.offShort")}
            chevron
            onClick={() => nav.push(() => <RemindersPage />)}
          />
          <Item
            lead={<Palette size={19} />}
            title={t("k.me.look")}
            value={LANGS.find((l) => l.id === m.prefs.lang)?.label}
            chevron
            onClick={() => nav.push(() => <LookPage />)}
          />
          <Item lead={<LayoutGrid size={19} />} title={t("k.wg.title")} chevron onClick={() => nav.push(() => <WidgetsPage />)} />
          {mods.map((x) => {
            const s = x.settings!;
            const Icon = x.icon;
            const Value = s.Value;
            return <Item key={x.id} lead={<Icon size={19} />} title={t(s.title)} value={Value ? <Value /> : undefined} chevron onClick={() => s.open(nav)} />;
          })}
        </List>
      </Sec>

      <Sec>
        <List>
          <Item lead={<FlaskConical size={19} />} title={t("m.me.sample")} trail={<Toggle checked={m.sample} onChange={m.setSample} label={t("m.me.sample")} />} />
          <Item lead={<Info size={19} />} title={t("m.me.about")} value={m.info.version} chevron onClick={() => nav.push(() => <AboutPage />)} />
        </List>
        <Note>{t("m.sample.hint")}</Note>
      </Sec>
    </Page>
  );
}
