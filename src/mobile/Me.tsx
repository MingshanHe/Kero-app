// "Me": the journal, ideas and submissions to read, plus settings.
import { BadgeCheck, Bell, BookText, Cloud, FileText, FlaskConical, Globe, Info, KeyRound, Lightbulb, Palette, CalendarDays } from "lucide-react";
import { LANGS, useI18n, type TKey } from "../i18n";
import { useM, type MeScreenId } from "./context";
import { LargeTitle, Row, Section, Toggle } from "./ui";
import { IdeasScreen, JournalScreen, SubmissionsScreen } from "./Reader";
import { AboutScreen, AppearanceScreen, GoogleScreen, LanguageScreen, LicenseScreen, RemindersScreen, SyncScreen } from "./Settings";
import { shownIn, useStoredLayout } from "../lib/modules";

const icon = (Icon: typeof Bell, bg: string) => (
  <span className="m-sq" style={{ background: bg }}>
    <Icon size={17} color="#fff" strokeWidth={2.2} />
  </span>
);

export function MeScreen() {
  const { t } = useI18n();
  const m = useM();
  const go = (s: MeScreenId) => m.setMeScreen(s);
  const back = () => m.setMeScreen(null);
  // Modules hidden or turned off in the desktop sidebar are left out here too.
  const layout = useStoredLayout();

  switch (m.meScreen) {
    case "journal":
      return <JournalScreen onBack={back} />;
    case "ideas":
      return <IdeasScreen onBack={back} />;
    case "submissions":
      return <SubmissionsScreen onBack={back} />;
    case "reminders":
      return <RemindersScreen onBack={back} />;
    case "appearance":
      return <AppearanceScreen onBack={back} />;
    case "language":
      return <LanguageScreen onBack={back} />;
    case "google":
      return <GoogleScreen onBack={back} />;
    case "sync":
      return <SyncScreen onBack={back} />;
    case "license":
      return <LicenseScreen onBack={back} />;
    case "about":
      return <AboutScreen onBack={back} />;
  }

  const lic = m.info.license;
  const gh = m.info.github;
  const cloud = m.info.cloud;
  const syncLabel = gh.connected && gh.repo ? `GitHub · ${gh.repo}` : cloud.connected ? `${cloud.accountProvider === "dropbox" ? "Dropbox" : "OneDrive"}` : t("m.sync.off");
  const activeSubs = m.data.submissions.filter((s) => !["accepted", "rejected", "withdrawn"].includes(s.status)).length;

  return (
    <div className="m-screen">
      <LargeTitle title={t("m.tab.me")} />
      {(shownIn(layout, "journal") || shownIn(layout, "ideas") || shownIn(layout, "submissions")) && (
        <Section>
          {shownIn(layout, "journal") && <Row icon={icon(BookText, "#ff9500")} title={t("m.me.journal")} chevron onClick={() => go("journal")} />}
          {shownIn(layout, "ideas") && <Row icon={icon(Lightbulb, "#ffcc00")} title={t("m.me.ideas")} value={m.data.ideas.length || undefined} chevron onClick={() => go("ideas")} />}
          {shownIn(layout, "submissions") && <Row icon={icon(FileText, "#ff3b30")} title={t("m.me.submissions")} value={activeSubs || undefined} chevron onClick={() => go("submissions")} />}
        </Section>
      )}
      <Section>
        <Row icon={icon(Bell, "#ff3b30")} title={t("m.me.reminders")} value={m.permission === "granted" ? t("m.rem.count", { n: m.scheduled }) : t("m.rem.offShort")} chevron onClick={() => go("reminders")} />
        <Row icon={icon(CalendarDays, "#007aff")} title={t("m.me.google")} value={m.info.accounts.length ? String(m.info.accounts.length) : t("m.notConnected")} chevron onClick={() => go("google")} />
        <Row icon={icon(Cloud, "#5ac8fa")} title={t("m.me.sync")} value={syncLabel} chevron onClick={() => go("sync")} />
      </Section>
      <Section>
        <Row icon={icon(Palette, "#af52de")} title={t("m.me.appearance")} value={t(`m.theme.${m.prefs.theme}` as TKey)} chevron onClick={() => go("appearance")} />
        <Row icon={icon(Globe, "#34c759")} title={t("m.me.language")} value={LANGS.find((l) => l.id === m.prefs.lang)?.label} chevron onClick={() => go("language")} />
        <Row icon={icon(lic.pro ? BadgeCheck : KeyRound, "#5856d6")} title={t("m.me.license")} value={licenseLabel(lic, t)} chevron onClick={() => go("license")} />
      </Section>
      <Section footer={t("m.sample.hint")}>
        <Row icon={icon(FlaskConical, "#8e8e93")} title={t("m.me.sample")} right={<Toggle checked={m.sample} onChange={m.setSample} label={t("m.me.sample")} />} />
        <Row icon={icon(Info, "#8e8e93")} title={t("m.me.about")} chevron onClick={() => go("about")} />
      </Section>
    </div>
  );
}

export function licenseLabel(lic: { state: string; pro: boolean; trialDaysLeft: number; beta: boolean }, t: (k: TKey, v?: Record<string, string | number>) => string): string {
  if (lic.state === "unchecked") return t("m.lic.free");
  if (lic.state === "trial") return t("m.lic.trial", { n: lic.trialDaysLeft });
  if (lic.pro || lic.state === "active" || lic.state === "beta") return t("m.lic.active");
  return t("m.lic.inactive");
}
