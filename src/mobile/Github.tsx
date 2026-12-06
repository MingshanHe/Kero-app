// Connecting GitHub on the phone: sign in (one tap with the client built into
// Kero, else a code or a token), then find the repository the computer syncs
// with — or pick one, or create one. Used by the first-run steps and by
// Me → Sync.
import { useEffect, useRef, useState } from "react";
import { Copy, KeyRound, Loader2, Lock, Plus } from "lucide-react";
import { useI18n } from "../i18n";
import { api, errorText } from "../lib/api";
import type { AppInfo, DeviceCode, RepoInfo } from "../lib/types";
import { useM } from "./context";
import { Row, Section, toast } from "./ui";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const GithubMark = ({ size = 20 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
    <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2.1c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.47.11-3.06 0 0 .97-.31 3.18 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.24 2.77.12 3.06.74.8 1.19 1.83 1.19 3.09 0 4.42-2.7 5.4-5.27 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
  </svg>
);

type Stage = "idle" | "signing" | "code" | "finding" | "pick" | "saving";

/** The repositories a data folder may live in: private ones you can write to. */
const usable = (repos: RepoInfo[]) => repos.filter((r) => r.private && r.canPush);

export function GithubConnect({ onDone }: { onDone?: () => void }) {
  const { t } = useI18n();
  const m = useM();
  const gh = m.info.github;
  const builtin = m.info.githubBuiltin;
  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState<string | null>(null);
  const [device, setDevice] = useState<DeviceCode | null>(null);
  const [repos, setRepos] = useState<RepoInfo[]>([]);
  const [other, setOther] = useState(builtin === "");
  const [clientId, setClientId] = useState(gh.clientId);
  const [token, setToken] = useState("");
  const pollGen = useRef(0);
  const alive = useRef(true);
  /** The search for the repository was started (by a sign-in here, or on opening this signed in). */
  const resumed = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      pollGen.current++;
    };
  }, []);

  const fail = (e: unknown, back: Stage) => {
    if (!alive.current) return;
    setError(errorText(e));
    setStage(back);
  };

  const connectRepo = async (repo: string) => {
    setError(null);
    setStage("saving");
    try {
      let next = await api.githubConfigure({ repo, autoSync: true, intervalMin: 10, syncPdfs: false, deviceName: m.info.github.deviceName || "iPhone" });
      // A phone that synced through OneDrive / Dropbox syncs through GitHub from now on.
      if (next.cloud.provider === "onedrive" || next.cloud.provider === "dropbox") {
        next = await api.syncSettings({ provider: "github", folder: next.cloud.folder, autoSync: true, intervalMin: 10, syncPdfs: false, deviceName: next.github.deviceName || "iPhone" });
      }
      m.setInfo(next);
      await m.runSync();
      if (!alive.current) return;
      setStage("idle");
      onDone?.();
    } catch (e) {
      fail(e, "pick");
    }
  };

  /** Signed in: the computer's repository when it can be told, else a choice. */
  const findRepo = async () => {
    setError(null);
    setStage("finding");
    try {
      const found = await api.githubFindDataRepo().catch(() => null);
      if (!alive.current) return;
      if (found) return await connectRepo(found.fullName);
      setRepos(usable(await api.githubRepos()));
      setStage("pick");
    } catch (e) {
      fail(e, "pick");
    }
  };

  const signedIn = async (next: AppInfo) => {
    resumed.current = true;
    m.setInfo(next);
    await findRepo();
  };

  // Signed in earlier, but no repository chosen yet.
  useEffect(() => {
    if (resumed.current || !gh.connected || gh.repo) return;
    resumed.current = true;
    void findRepo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gh.connected, gh.repo]);

  const webLogin = async () => {
    setError(null);
    setStage("signing");
    try {
      await signedIn(await api.githubLogin());
    } catch (e) {
      fail(e, "idle");
    }
  };

  const deviceLogin = async (id: string) => {
    setError(null);
    setStage("signing");
    try {
      const code = await api.githubDeviceStart(id);
      if (!alive.current) return;
      setDevice(code);
      setStage("code");
      const gen = ++pollGen.current;
      let interval = Math.max(1, code.interval);
      const deadline = Date.now() + code.expiresIn * 1000;
      while (gen === pollGen.current && Date.now() < deadline) {
        await sleep(interval * 1000);
        if (gen !== pollGen.current) return;
        const r = await api.githubDevicePoll(code.deviceCode);
        if (r.status === "ok" && r.info) {
          setDevice(null);
          return await signedIn(r.info);
        }
        if (r.status === "slow_down") interval += 5;
      }
      if (gen === pollGen.current && alive.current) {
        setDevice(null);
        setStage("idle");
      }
    } catch (e) {
      setDevice(null);
      fail(e, "idle");
    }
  };

  const openCodePage = async () => {
    if (!device) return;
    try {
      await navigator.clipboard?.writeText(device.userCode);
      toast(t("m.copied"));
    } catch {
      /* the code stays on screen */
    }
    void api.githubDeviceOpen().catch((e) => setError(errorText(e)));
  };

  const tokenLogin = async () => {
    setError(null);
    setStage("signing");
    try {
      const next = await api.githubSetToken(token.trim());
      setToken("");
      await signedIn(next);
    } catch (e) {
      fail(e, "idle");
    }
  };

  const createRepo = async () => {
    setError(null);
    setStage("saving");
    try {
      const r = await api.githubCreateRepo("kero-data");
      await connectRepo(r.fullName);
    } catch (e) {
      fail(e, "pick");
    }
  };

  const busy = stage === "signing" || stage === "finding" || stage === "saving";

  return (
    <div className="ob-gh">
      {stage === "code" && device ? (
        <div className="ob-code">
          <div className="ob-code-label">{t("ob.gh.code")}</div>
          <div className="ob-code-value">{device.userCode}</div>
          <button className="ob-btn dark" onClick={() => void openCodePage()}>
            <Copy size={18} />
            <span>{t("ob.gh.codeOpen")}</span>
          </button>
          <div className="ob-wait">
            <Loader2 size={15} className="m-spin" />
            <span>{t("ob.gh.codeWait")}</span>
          </div>
        </div>
      ) : stage === "pick" ? (
        <>
          <p className="ob-note">{t("ob.gh.pick")}</p>
          <Section>
            {repos.map((r) => (
              <Row key={r.fullName} icon={<Lock size={16} />} title={r.fullName} chevron onClick={() => void connectRepo(r.fullName)} />
            ))}
            <Row tint icon={<Plus size={18} />} title={t("ob.gh.create")} onClick={() => void createRepo()} />
          </Section>
        </>
      ) : busy ? (
        <div className="ob-wait big">
          <Loader2 size={22} className="m-spin" />
          <span>{stage === "finding" ? t("ob.gh.finding") : stage === "saving" ? t("ob.gh.saving") : t("ob.gh.signing")}</span>
        </div>
      ) : (
        <>
          {builtin !== "" && (
            <button className="ob-btn dark" onClick={() => void (builtin === "web" ? webLogin() : deviceLogin(""))}>
              <GithubMark />
              <span>{t("ob.gh.btn")}</span>
            </button>
          )}
          {builtin === "" && <p className="ob-note">{t("ob.gh.noBuiltin")}</p>}
          {builtin !== "" && !other && (
            <button className="ob-link" onClick={() => setOther(true)}>
              {t("ob.gh.other")}
            </button>
          )}
          {other && (
            <div className="ob-other">
              <Section title={t("m.sync.orToken")} footer={t("ob.gh.tokenHint")}>
                <label className="m-field">
                  <KeyRound size={16} />
                  <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" autoCapitalize="off" autoCorrect="off" />
                </label>
                <Row tint title={t("m.sync.useToken")} onClick={token.trim() ? () => void tokenLogin() : undefined} />
              </Section>
              <Section title={t("ob.gh.ownApp")} footer={t("m.sync.ghClientHint")}>
                <label className="m-field">
                  <span>Client ID</span>
                  <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="Ov23li…" autoCapitalize="off" autoCorrect="off" />
                </label>
                <Row tint title={t("m.sync.ghSignIn")} onClick={clientId.trim() ? () => void deviceLogin(clientId.trim()) : undefined} />
              </Section>
            </div>
          )}
        </>
      )}
      {error && <div className="m-banner warn small pre">{error}</div>}
    </div>
  );
}
