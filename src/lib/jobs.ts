// Job postings (招聘): postdoc, PhD, RA … positions you're looking at, with where you are in
// applying. A test feature (Settings → Labs): no automatic feeds yet, a few sample postings to try
// it with. Stored in jobs/<id>.md like submissions.
import type { RecordFile } from "./types";

export type JobKind = "postdoc" | "phd" | "ra" | "other";
export type JobStatus = "new" | "interested" | "preparing" | "applied" | "interview" | "offer" | "rejected" | "dropped";

export const JOB_KINDS: JobKind[] = ["postdoc", "phd", "ra", "other"];
export const JOB_STATUSES: JobStatus[] = ["new", "interested", "preparing", "applied", "interview", "offer", "rejected", "dropped"];
export const JOBS_DIR = "jobs";

export interface JobEntry {
  id: string;
  date: string;
  status: JobStatus;
  note: string;
}

export interface Job {
  id: string;
  title: string;
  kind: JobKind;
  institution: string;
  /** Lab / group / PI. */
  group: string;
  city: string;
  country: string;
  /** Research areas. */
  fields: string[];
  deadline: string;
  start: string;
  duration: string;
  funding: string;
  requirements: string;
  url: string;
  source: string;
  foundAt: string;
  status: JobStatus;
  history: JobEntry[];
  /** A made-up posting for trying the feature. */
  sample: boolean;
  createdAt: string;
  updatedAt: string;
  /** Your notes (markdown). */
  body: string;
}

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const strArr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
export const newJobEntryId = () => `j${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function toJob(r: RecordFile): Job {
  const m = r.meta;
  const kind = JOB_KINDS.includes(m.kind as JobKind) ? (m.kind as JobKind) : "other";
  const status = JOB_STATUSES.includes(m.status as JobStatus) ? (m.status as JobStatus) : "new";
  const history = (Array.isArray(m.history) ? (m.history as Partial<JobEntry>[]) : [])
    .filter((h) => h && typeof h === "object")
    .map((h) => ({ id: str(h.id) || newJobEntryId(), date: str(h.date), status: JOB_STATUSES.includes(h.status as JobStatus) ? (h.status as JobStatus) : "new", note: str(h.note) }));
  return {
    id: r.id,
    title: str(m.title),
    kind,
    institution: str(m.institution),
    group: str(m.group),
    city: str(m.city),
    country: str(m.country),
    fields: strArr(m.fields),
    deadline: str(m.deadline),
    start: str(m.start),
    duration: str(m.duration),
    funding: str(m.funding),
    requirements: str(m.requirements),
    url: str(m.url),
    source: str(m.source),
    foundAt: str(m.foundAt),
    status,
    history,
    sample: m.sample === true,
    createdAt: str(m.createdAt),
    updatedAt: str(m.updatedAt),
    body: r.body,
  };
}

export function fromJob(j: Job): RecordFile {
  const { id, body, ...meta } = j;
  return { id, body, meta: { ...meta, updatedAt: new Date().toISOString() } };
}

const ymdIn = (days: number) => {
  const d = new Date(Date.now() + days * 86400e3);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Made-up postings for trying the feature (clearly marked as samples; the institutions don't exist). */
export function sampleJobs(lang: string): Omit<Job, "id" | "createdAt" | "updatedAt">[] {
  const L = (zh: string, en: string, ja: string, ko: string) => ({ zh, en, ja, ko })[lang as "zh"] ?? en;
  const base = { history: [], sample: true, body: "", source: L("示例", "Sample", "サンプル", "예시"), foundAt: ymdIn(0), status: "new" as JobStatus };
  return [
    {
      ...base,
      title: L("机器人抓取与触觉感知方向博士后", "Postdoc in robotic grasping and tactile sensing", "ロボット把持と触覚センシングのポスドク", "로봇 파지·촉각 센싱 박사후연구원"),
      kind: "postdoc",
      institution: L("示例理工大学（虚构）", "Example Institute of Technology (fictional)", "サンプル工科大学（架空）", "예시 공과대학 (가상)"),
      group: L("智能机器人实验室", "Intelligent Robotics Lab", "知能ロボット研究室", "지능로봇연구실"),
      city: "Tokyo",
      country: L("日本", "Japan", "日本", "일본"),
      fields: ["robotics", "tactile sensing", "grasping"],
      deadline: ymdIn(9),
      start: ymdIn(120),
      duration: L("2 年（可延长）", "2 years (renewable)", "2 年（延長可）", "2년 (연장 가능)"),
      funding: L("月薪约 45 万日元", "About ¥450,000 / month", "月給 約 45 万円", "월 약 45만 엔"),
      requirements: L("机器人学或相关方向博士学位；有真机实验经验；熟悉 ROS / PyTorch。", "PhD in robotics or a related field; hands-on robot experiments; ROS / PyTorch.", "ロボット工学等の博士号、実機実験の経験、ROS / PyTorch。", "로봇공학 등 박사 학위, 실기 실험 경험, ROS / PyTorch."),
      url: "",
    },
    {
      ...base,
      title: L("强化学习方向全奖博士", "Fully funded PhD in reinforcement learning", "強化学習の博士課程（全額支給）", "강화학습 박사과정 (전액 지원)"),
      kind: "phd",
      institution: L("北桥大学（虚构）", "Northbridge University (fictional)", "ノースブリッジ大学（架空）", "노스브리지 대학교 (가상)"),
      group: L("机器学习组", "Machine Learning Group", "機械学習グループ", "기계학습 그룹"),
      city: "Manchester",
      country: L("英国", "United Kingdom", "イギリス", "영국"),
      fields: ["reinforcement learning", "robot learning"],
      deadline: ymdIn(25),
      start: ymdIn(200),
      duration: L("3.5 年", "3.5 years", "3.5 年", "3.5년"),
      funding: L("学费全免 + 生活补助", "Tuition + stipend", "学費免除 + 生活費", "등록금 + 생활비"),
      requirements: L("硕士或优秀本科；数学和编程基础扎实。", "Master's or strong bachelor's; solid maths and programming.", "修士または優秀な学士、数学とプログラミングの基礎。", "석사 또는 우수한 학사, 수학·프로그래밍 기초."),
      url: "",
    },
    {
      ...base,
      title: L("科研助理（数据采集与实验平台）", "Research assistant (data collection and lab setup)", "研究補助員（データ収集と実験環境）", "연구보조원 (데이터 수집·실험 환경)"),
      kind: "ra",
      institution: L("示例大学 自动化系（虚构）", "Example University, Dept. of Automation (fictional)", "サンプル大学 自動化学科（架空）", "예시 대학교 자동화학과 (가상)"),
      group: "",
      city: "Shanghai",
      country: L("中国", "China", "中国", "중국"),
      fields: ["data collection", "robot platform"],
      deadline: ymdIn(4),
      start: ymdIn(30),
      duration: L("1 年", "1 year", "1 年", "1년"),
      funding: L("面议", "Negotiable", "応相談", "협의"),
      requirements: L("本科及以上；动手能力强。", "Bachelor's or above; good with hardware.", "学士以上、手を動かすのが得意。", "학사 이상, 하드웨어에 능숙."),
      url: "",
    },
    {
      ...base,
      title: L("触觉传感器方向博士后", "Postdoc in tactile sensors", "触覚センサのポスドク", "촉각 센서 박사후연구원"),
      kind: "postdoc",
      institution: L("阿尔彭霍夫工业大学（虚构）", "Alpenhof Technical University (fictional)", "アルペンホフ工科大学（架空）", "알펜호프 공과대학교 (가상)"),
      group: L("软体机器人实验室", "Soft Robotics Lab", "ソフトロボティクス研究室", "소프트로보틱스 연구실"),
      city: "Zürich",
      country: L("瑞士", "Switzerland", "スイス", "스위스"),
      fields: ["tactile sensing", "soft robotics"],
      deadline: ymdIn(40),
      start: ymdIn(150),
      duration: L("2 年", "2 years", "2 年", "2년"),
      funding: "",
      requirements: "",
      url: "",
    },
    {
      ...base,
      title: L("人机交互方向博士", "PhD in human–robot interaction", "人とロボットのインタラクションの博士課程", "인간-로봇 상호작용 박사과정"),
      kind: "phd",
      institution: L("湖畔大学（虚构）", "Lakeside University (fictional)", "レイクサイド大学（架空）", "레이크사이드 대학교 (가상)"),
      group: "",
      city: "Toronto",
      country: L("加拿大", "Canada", "カナダ", "캐나다"),
      fields: ["HRI"],
      deadline: ymdIn(-3),
      start: "",
      duration: "",
      funding: "",
      requirements: "",
      url: "",
      status: "applied",
    },
  ];
}
