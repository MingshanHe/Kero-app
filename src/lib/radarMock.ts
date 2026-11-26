// The browser preview's paper radar: a made-up day of arXiv (robotics, vision, learning), a few
// journal papers, a journal RSS feed, Semantic Scholar recommendations, a Scholar alert e-mail and
// an AI that scores by shared words — so every part can be tried without the internet.
// All papers here are invented for the preview.
import type { Api } from "./api";

type Fx = [id: string, cats: string, title: string, authors: string, abstract: string, sum: string, tags: string];

const FX: Fx[] = [
  ["2611.20101", "cs.RO cs.LG", "Action Chunking Transformers Meet Language: A Compact Vision-Language-Action Policy for Bimanual Manipulation", "Lena Hart, Kenji Mori, Ana Ruiz", "We present a compact vision-language-action (VLA) policy that predicts chunks of actions from images and language instructions. Trained on 40 hours of bimanual teleoperation, it reaches 78% success on 12 real-robot tasks, 21 points above a diffusion policy baseline, while running at 30 Hz on a single GPU. Code and data are available at github.com/example/cvla.", "用语言条件的动作分块 Transformer 做双臂操作，真机 12 个任务成功率 78%，比扩散策略高 21 个百分点。", "code real"],
  ["2611.20102", "cs.RO cs.AI", "World Models as Simulators: Planning Contact-Rich Manipulation in a Learned Latent Space", "Priya Natarajan, Tom Becker", "We learn a latent world model from video and proprioception and use it as a differentiable simulator for model-predictive control of contact-rich manipulation. On peg insertion and cable routing the planner succeeds in 64% of real trials with only 2 hours of interaction data.", "从视频和本体感知学习隐空间世界模型，当作可微模拟器做接触丰富操作的 MPC，真机插孔和走线成功率 64%。", "real"],
  ["2611.20103", "cs.CV cs.RO", "Scaling Robot Pretraining with Internet Video: Latent Actions from Human Hands", "Mei Chen, Diego Alvarez, Sara Lind", "We extract latent actions from 10k hours of egocentric human video and pretrain a VLA model on them before fine-tuning on robot data. Pretraining improves success on unseen objects by 15% in simulation and 11% on a real arm.", "从 1 万小时第一人称人手视频中提取隐动作来预训练 VLA，未见物体上仿真提升 15%、真机提升 11%。", "real sim"],
  ["2611.20104", "cs.RO", "A Tendon-Driven Soft Gripper Inspired by the Octopus Sucker", "Hiro Tanaka, Julia Weber", "Inspired by the octopus sucker, we design a tendon-driven soft gripper with passive suction cups. The gripper lifts objects up to 2.1 kg, adapts to rough surfaces, and is fabricated by a single casting step.", "受章鱼吸盘启发的腱驱动软体夹爪，被动吸盘可抓 2.1 kg，并能贴合粗糙表面。", "real"],
  ["2611.20105", "cs.RO physics.app-ph", "Fish-Like Undulation with a Single Actuator: A Compliant Robotic Fish for Shallow Water Surveys", "Oskar Lund, Yuki Sato", "We present a robotic fish that produces travelling-wave undulation with one motor and a compliant spine. It swims at 0.9 body lengths per second and turns in place, and we deploy it for a week-long survey of a shallow lake.", "单电机加柔性脊柱实现行波摆动的仿生鱼，速度 0.9 体长/秒，在浅湖完成一周的巡测。", "real"],
  ["2611.20106", "cs.RO", "Insect-Scale Legged Robot with Electrostatic Adhesion for Wall Climbing", "Grace Kim, Leo Moreau", "We report a 2.4 g legged robot that climbs vertical walls using electrostatic adhesion pads on each foot. A gait controller coordinates adhesion and leg swing, reaching 3 cm/s on glass and painted walls.", "2.4 克的昆虫尺度腿式机器人，脚上用静电吸附爬墙，玻璃和墙面上 3 cm/s。", "real"],
  ["2611.20107", "cs.LG cs.CL", "Reasoning Tokens Are Not Free: Measuring the Cost of Chain-of-Thought in Small Language Models", "Rahul Mehta, Clara Duval", "We measure how chain-of-thought length affects accuracy and latency of small language models on math benchmarks and find diminishing returns beyond 300 tokens.", "测量小语言模型里思维链长度对准确率和延迟的影响，300 token 以后收益递减。", "benchmark"],
  ["2611.20108", "cs.CV", "Segment Anything in 3D Medical Scans with Sparse Prompts", "Ivan Petrov, Lucia Gomez", "We adapt promptable segmentation to 3D CT and MRI volumes with sparse point prompts, improving Dice by 4 points on five organ datasets.", "把可提示分割用到三维 CT / MRI，稀疏点提示下五个器官数据集 Dice 提升 4 分。", "dataset"],
  ["2611.20109", "cs.RO cs.LG", "Diffusion Policies with Tactile Feedback for In-Hand Reorientation", "Ana Ruiz, Mark Feld", "We add high-resolution tactile images to a diffusion policy for in-hand object reorientation with a four-fingered hand. Touch improves success from 41% to 73% on 20 unseen objects in real experiments.", "给扩散策略加入高分辨率触觉图像做手内重定向，真机 20 个未见物体成功率从 41% 提到 73%。", "real"],
  ["2611.20110", "cs.RO", "Learning Quadruped Locomotion from a Single Video of a Dog", "Sven Olsen, Hana Ito", "We retarget the motion of a dog from a single monocular video to a quadruped robot and refine it with reinforcement learning in simulation, transferring trotting and pacing gaits zero-shot to hardware.", "从一段狗的单目视频重定向到四足机器人，仿真里强化学习微调后零样本迁移到真机。", "real sim"],
  ["2611.20111", "cs.LG", "A Survey of World Models for Embodied Agents", "Nora Fischer, Jae Park", "We survey world models for embodied agents, covering video prediction, latent dynamics and 3D scene models, and discuss benchmarks and open problems for planning with learned models.", "具身智能体世界模型综述：视频预测、隐空间动力学、三维场景模型，以及用于规划的基准和开放问题。", "survey"],
  ["2611.20112", "cs.RO", "Magnetically Actuated Millirobots Navigating Blood Vessel Phantoms", "Amir Haddad, Eva Novak", "We steer millimetre-scale magnetic robots through vascular phantoms with a closed-loop electromagnetic system and ultrasound tracking.", "闭环电磁系统加超声跟踪，在血管模型里导航毫米级磁驱动机器人。", "real"],
  ["2611.20113", "cs.CV cs.LG", "Video Generation Models Are Zero-Shot Robot Planners", "Felix Wong, Ines Costa", "We prompt a pretrained video generation model with the current camera image and a goal description, then track the generated video with an inverse dynamics model. Without robot-specific training the method solves 9 of 15 tabletop tasks in simulation.", "用视频生成模型根据当前画面和目标生成视频，再用逆动力学模型跟随，仿真 15 个桌面任务完成 9 个。", "sim"],
  ["2611.20114", "cs.RO cond-mat.soft", "Hydrogel Muscles for Soft Robots that Heal Themselves", "Lin Zhou, Patrick Owens", "We fabricate self-healing hydrogel actuators that recover 92% of their force after being cut and demonstrate them in a crawling soft robot.", "能自愈的水凝胶人工肌肉，被切断后恢复 92% 的力，用在爬行软体机器人上。", "real"],
  ["2611.20115", "cs.CL", "Multilingual Retrieval-Augmented Generation for Low-Resource Languages", "Ama Mensah, Victor Hugo", "We build a retrieval-augmented generation pipeline for twelve low-resource languages and release a benchmark of 4k questions.", "面向 12 种低资源语言的检索增强生成，发布 4000 题基准。", "benchmark dataset"],
  ["2611.20116", "cs.RO cs.CV", "Open-Vocabulary Mobile Manipulation with a Vision-Language-Action Model and Semantic Maps", "Kenji Mori, Rosa Delgado", "We combine a VLA model with a semantic map for mobile manipulation in homes. The robot follows open-vocabulary instructions across rooms with 62% success in 30 real-home trials.", "VLA 模型加语义地图做家庭移动操作，按开放词汇指令跨房间完成任务，真实家庭 30 次试验成功率 62%。", "real"],
  ["2611.20117", "cs.RO", "Bio-Inspired Flapping-Wing Drone with Passive Wing Folding", "Mateo Silva, Anna Berg", "Inspired by beetle hindwings we add passively folding wings to a flapping-wing drone, which survives collisions and fits through gaps half its wingspan.", "受甲虫后翅启发，扑翼无人机的翅膀可以被动折叠，撞击后不坏，能穿过翼展一半宽的缝。", "real"],
  ["2611.20118", "cs.LG stat.ML", "On the Sample Complexity of Offline Reinforcement Learning with Function Approximation", "Daniel Roth, Mia Zhang", "We prove sample complexity bounds for offline reinforcement learning with linear function approximation under partial coverage.", "证明部分覆盖条件下线性函数逼近的离线强化学习样本复杂度界。", "theory"],
  ["2611.20119", "cs.RO cs.LG", "Token-Efficient Vision-Language-Action Models via Action Tokenization with Frequency Transforms", "Owen Price, Lena Hart", "We tokenize robot actions with a discrete cosine transform, cutting the number of action tokens by 5x and doubling inference speed of an autoregressive VLA without loss in success rate.", "用离散余弦变换给机器人动作做 token 化，动作 token 减少 5 倍，自回归 VLA 推理速度翻倍且成功率不降。", "sim real"],
  ["2611.20120", "cs.CV", "Fast Gaussian Splatting for Dynamic Scenes on Mobile Devices", "Yuna Choi, Max Keller", "We render dynamic Gaussian splatting scenes at 60 fps on phones by pruning and quantizing primitives.", "通过剪枝和量化，在手机上以 60 fps 渲染动态高斯泼溅场景。", ""],
  ["2611.20121", "eess.SY cs.RO", "Safe Control of Soft Continuum Arms with Learned Koopman Models", "Elif Demir, John Adams", "We learn Koopman models of a soft continuum arm and use them in a safety filter that keeps the arm inside workspace limits during teleoperation.", "学习软体连续臂的 Koopman 模型，用安全滤波器保证遥操作时不超出工作空间。", "real"],
  ["2611.20122", "cs.RO", "Gecko-Inspired Dry Adhesives for Aerial Perching", "Tara Singh, Ben Cole", "We integrate gecko-inspired dry adhesives into the landing gear of a quadrotor, allowing it to perch on smooth vertical surfaces and save energy during surveillance.", "四旋翼起落架加上壁虎仿生干黏附材料，能停在光滑竖直面上省电。", "real"],
  ["2611.20123", "cs.AI cs.LG", "Agents that Learn to Use Tools from Documentation", "Pablo Ortega, Sofia Rossi", "Language-model agents read API documentation to learn new tools at test time, improving task completion on a benchmark of 300 tools.", "语言模型智能体在测试时读 API 文档学会新工具，在 300 个工具的基准上完成率更高。", "benchmark"],
  ["2611.20124", "cs.RO cs.CV", "Cross-Embodiment World Model Pretraining for Generalist Robot Policies", "Priya Natarajan, Hugo Lambert, Mei Chen", "We pretrain a single world model on data from 22 robot embodiments and show that policies fine-tuned from it adapt to a new arm with 50 demonstrations instead of 400.", "在 22 种机器人数据上预训练一个世界模型，用它微调的策略换到新机械臂只需 50 条示教（原来要 400 条）。", "real"],
];

const JOURNAL: { doi: string; title: string; venue: string; authors: string; abstract: string; date: number }[] = [
  { doi: "10.1109/tro.2026.5550101", title: "Learning Whole-Body Manipulation with Humanoid Robots from Human Demonstrations", venue: "IEEE Transactions on Robotics", authors: "Kai Nakamura, Elena Popov", abstract: "", date: -2 },
  { doi: "10.1109/lra.2026.5550102", title: "A Bio-Inspired Pneumatic Snake Robot for Pipe Inspection", venue: "IEEE Robotics and Automation Letters", authors: "Marta Silva, Chen Wei", abstract: "", date: -1 },
  { doi: "10.1126/scirobotics.adx0103", title: "Electronic skin enables a soft gripper to feel slip and texture", venue: "Science Robotics", authors: "Ruth Okafor, Jin Han", abstract: "We present an electronic skin with distributed strain and vibration sensing for soft grippers. The skin detects incipient slip within 8 ms and classifies 24 textures with 94% accuracy, and a controller uses it to regrasp before objects fall.", date: -3 },
  { doi: "10.1089/soro.2026.0104", title: "Origami-Inspired Crawling Robots with Embedded Sensing", venue: "Soft Robotics", authors: "Noah Fischer, Aiko Mori", abstract: "We fold flat sheets into crawling robots with embedded resistive sensors that estimate body shape during locomotion, enabling closed-loop steering on uneven ground.", date: -4 },
];

const day = (k: number) => new Date(Date.now() + k * 86400e3);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function rss(cats: string[]): string {
  const items = FX.filter((f) => f[1].split(" ").some((c) => cats.includes(c))).map((f) => {
    const own = f[1].split(" ");
    const type = cats.includes(own[0]) ? "new" : "cross";
    return `<item><title>${esc(f[2])}</title><link>https://arxiv.org/abs/${f[0]}</link><description>arXiv:${f[0]}v1 Announce Type: ${type}
Abstract: ${esc(f[4])}</description><guid isPermaLink="false">oai:arXiv.org:${f[0]}v1</guid>${own.map((c) => `<category>${c}</category>`).join("")}<pubDate>${day(0).toUTCString()}</pubDate><arxiv:announce_type>${type}</arxiv:announce_type><dc:creator>${esc(f[3])}</dc:creator></item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?><rss xmlns:arxiv="http://arxiv.org/schemas/atom" xmlns:dc="http://purl.org/dc/elements/1.1/" version="2.0"><channel><title>${cats.join("+")} updates on arXiv.org</title>${items.join("")}</channel></rss>`;
}

const invert = (text: string) => {
  const ix: Record<string, number[]> = {};
  text.split(/\s+/).forEach((w, i) => (ix[w] ??= []).push(i));
  return ix;
};

function works(): string {
  return JSON.stringify({
    results: JOURNAL.map((j) => ({
      id: `https://openalex.org/W${j.doi.replace(/\D/g, "").slice(-9)}`,
      display_name: j.title,
      publication_year: day(j.date).getFullYear(),
      publication_date: day(j.date).toISOString().slice(0, 10),
      doi: `https://doi.org/${j.doi}`,
      abstract_inverted_index: j.abstract ? invert(j.abstract) : null,
      primary_location: { source: { display_name: j.venue, type: "journal" }, landing_page_url: `https://doi.org/${j.doi}` },
      locations: [],
      authorships: j.authors.split(", ").map((a) => ({ author: { display_name: a } })),
    })),
  });
}

const SOURCES = [
  { id: "https://openalex.org/S4210169774", display_name: "IEEE Transactions on Robotics", type: "journal", issn_l: "1552-3098", works_count: 4100 },
  { id: "https://openalex.org/S4210175434", display_name: "IEEE Robotics and Automation Letters", type: "journal", issn_l: "2377-3766", works_count: 9800 },
  { id: "https://openalex.org/S2764605766", display_name: "Science Robotics", type: "journal", issn_l: "2470-9476", works_count: 1100 },
  { id: "https://openalex.org/S4363607776", display_name: `${new Date().getFullYear()} IEEE International Conference on Robotics and Automation (ICRA)`, type: "conference", issn_l: null, works_count: 2900 },
  { id: "https://openalex.org/S4363607777", display_name: `${new Date().getFullYear() - 1} IEEE International Conference on Robotics and Automation (ICRA)`, type: "conference", issn_l: null, works_count: 2700 },
];

/** Answers for research URLs the radar asks in the preview, or null (not a radar URL). */
export function radarFetch(url: string): string | null {
  const rssM = /^https:\/\/rss\.arxiv\.org\/rss\/(.+)$/.exec(url);
  if (rssM) return rss(decodeURIComponent(rssM[1]).split("+"));
  if (url.startsWith("https://export.arxiv.org/api/query")) return `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"></feed>`;
  if (url.startsWith("https://api.openalex.org/works") && !url.includes("filter=cites:") && /primary_location\.source|from_publication_date/.test(decodeURIComponent(url))) return works();
  if (url.startsWith("https://api.openalex.org/sources?search=")) {
    const q = decodeURIComponent(/search=([^&]*)/.exec(url)?.[1] ?? "").toLowerCase();
    return JSON.stringify({ results: SOURCES.filter((s) => s.display_name.toLowerCase().includes(q) || q.split(/\s+/).every((w) => s.display_name.toLowerCase().includes(w))) });
  }
  return null;
}

const FEED = `<?xml version="1.0"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>IEEE Robotics and Automation Letters - new TOC</title>
<item><title>Event-Camera Visual Servoing for High-Speed Catching</title><link>https://ieeexplore.ieee.org/document/5550201</link><description>We use an event camera for visual servoing of a robot arm catching objects thrown at up to 8 m/s, with a latency of 2 ms from event to command and 87% catch rate in real experiments.</description><dc:creator>Paul Meyer; Saki Ono</dc:creator><pubDate>${day(-1).toUTCString()}</pubDate></item>
<item><title>Variable-Stiffness Fins for Bio-Inspired Underwater Robots</title><link>https://ieeexplore.ieee.org/document/5550202</link><description>IEEE Robotics and Automation Letters; ;PP;99;10.1109/LRA.2026.5550202</description><dc:creator>Iris Blom; Ken Abe</dc:creator><pubDate>${day(-1).toUTCString()}</pubDate></item>
</channel></rss>`;

const ALERT = `<div><h3 style="font-weight:normal"><a class="gse_alrt_title" href="https://scholar.google.com/scholar_url?url=https://arxiv.org/abs/2611.20199&amp;hl=en">Soft Robotic Hands with Learned Tactile World Models</a></h3>
<div style="color:#006621">A Ruiz, K Mori - arXiv preprint arXiv:2611.20199, 2026</div><div class="gse_alrt_sni">We learn a tactile world model for a soft robotic hand and use it to plan grasps of deformable objects…</div>
<h3><a class="gse_alrt_title" href="https://scholar.google.com/scholar_url?url=https://www.mdpi.com/2313-7673/11/2/88&amp;hl=en">A Review of Bio-Inspired Climbing Robots</a></h3>
<div style="color:#006621">J Lee, M Patel - Biomimetics, 2026</div><div class="gse_alrt_sni">This review covers adhesion mechanisms of climbing animals and their use in robots…</div></div>`;

export const scholarAlertThread = { id: "scholar-alert-1", html: ALERT };

const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9一-鿿]+/g, " ").split(" ").filter((w) => w.length > 3));

/** A pretend vector: hashed words. */
function vec(text: string): number[] {
  const v = new Array(64).fill(0);
  for (const w of words(text)) {
    let h = 7;
    for (const c of w) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    v[h % 64] += 1;
  }
  return v;
}

const sumOf = new Map(FX.map((f) => [f[2], { sum: f[5], tags: f[6].split(" ").filter(Boolean) }]));

export function makeRadarMock(): Pick<Api, "researchFeed" | "researchPost" | "radarKeys" | "radarKeySet" | "radarAi" | "radarEmbed" | "radarPrune"> {
  const keys = { openalex: false, s2: false };
  const wait = <T,>(v: T, ms = 300) => new Promise<T>((r) => setTimeout(() => r(v), ms));
  return {
    researchFeed: async (url) => {
      if (/^https:\/\/(127\.|localhost|\[)/.test(url)) throw "不支持的地址";
      return wait(FEED);
    },
    researchPost: async () =>
      wait(
        JSON.stringify({
          recommendedPapers: [
            { paperId: "s2a", title: "Generalist Manipulation Policies with Large Video Pretraining", authors: [{ name: "Ines Costa" }, { name: "Felix Wong" }], year: 2026, abstract: "We pretrain a manipulation policy on large-scale video and show improved generalization across objects and scenes on two real robots.", externalIds: { ArXiv: "2611.19001" }, venue: "arXiv", publicationDate: day(-2).toISOString().slice(0, 10) },
          ],
        }),
      ),
    radarKeys: async () => ({ ...keys }),
    radarKeySet: async (name, key) => ((keys[name] = !!key.trim()), { ...keys }),
    radarEmbed: async (texts) => wait(texts.map(vec), 200),
    radarPrune: async () => 0,
    radarAi: async (input) => {
      await wait(null, 500);
      const p = JSON.parse(input.prompt) as Record<string, unknown>;
      if (input.task === "plan") {
        const text = JSON.stringify({
          directions: [
            { name: "VLA / 世界模型", desc: "用视觉-语言-动作模型和世界模型让机器人学会操作：大规模预训练、动作表示、用学到的模型做规划。最关心有真机实验的工作；纯语言模型推理、纯图像生成不关心。", cats: ["cs.RO", "cs.CV", "cs.LG"], must: [], plus: ["vision-language-action", "VLA", "world model", "robot manipulation", "diffusion policy", "latent action", "pretraining"], exclude: ["medical"] },
            { name: "仿生机器人", desc: "从动物身上找灵感的机器人：软体执行器、仿生抓取、仿生运动（鱼、昆虫、壁虎、章鱼）。关心新的结构和材料以及真机验证；医疗微型机器人不太关心。", cats: ["cs.RO", "cond-mat.soft", "physics.app-ph"], must: [], plus: ["bio-inspired", "soft robot", "gripper", "octopus", "fish", "insect", "gecko", "adhesion", "hydrogel"], exclude: [] },
          ],
        });
        return { text, model: "preview", input: 900, output: 400, cut: false };
      }
      if (input.task === "report") {
        const ps = (p.papers as { n: string; title: string; summary: string; score: number }[]) ?? [];
        const dir = (p.direction as { name: string }).name;
        const must = ps.filter((x) => x.score >= 7).slice(0, 4);
        const more = ps.filter((x) => !must.includes(x)).slice(0, 5);
        const md = [
          `### ${dir}：今天 ${ps.length} 篇相关，${must.length} 篇值得细读`,
          "#### 今日要点",
          `今天和「${dir}」相关的论文主要集中在${must.length ? `「${must[0].title.split(":")[0]}」这一类工作` : "少数几篇"}。大部分有真机实验，${ps.length > 4 ? "但没有大规模开源数据集。" : "数量不多。"}（预览里的日报是按模板拼的。）`,
          "#### 主题",
          `- **核心方法**：${must.map((x) => `[${x.n}]`).join(" ") || "—"}`,
          `- **其他相关**：${more.map((x) => `[${x.n}]`).join(" ") || "—"}`,
          "#### 必读",
          ...must.map((x) => `- [${x.n}] ${x.summary || x.title}`),
          "#### 值得一看",
          ...more.map((x) => `- [${x.n}] ${x.title.slice(0, 60)}`),
        ].join("\n");
        return { text: md, model: "preview", input: 3000, output: 600, cut: false };
      }
      if (input.task === "summary") {
        const papers = (p.papers as { id: string; title: string; why?: string }[]) ?? [];
        const en = input.system.includes("in English");
        const out = papers.map((x) => ({ id: x.id, sum: sumOf.get(x.title)?.sum ?? (en ? `(preview) ${x.title.slice(0, 60)}` : `（预览总结）${x.title.slice(0, 40)}`), ...(x.why ? { why: x.why } : {}) }));
        return { text: JSON.stringify({ papers: out }), model: "preview-mini", input: 1200, output: 400, cut: false };
      }
      // score
      const dirs = (p.directions as { id: string; name: string; about: string; keywords?: string[] }[]) ?? [];
      const papers = (p.papers as { id: string; title: string; abstract: string }[]) ?? [];
      const out = papers.map((x) => {
        const pw = words(`${x.title} ${x.abstract}`);
        const rel: Record<string, number> = {};
        for (const d of dirs) {
          const dw = words(`${d.name} ${d.about} ${(d.keywords ?? []).join(" ")}`);
          let hit = 0;
          for (const w of dw) if (pw.has(w)) hit++;
          rel[d.id] = Math.min(10, Math.round(hit * 1.6));
        }
        const fx = sumOf.get(x.title);
        const bestDir = dirs.slice().sort((a, b) => rel[b.id] - rel[a.id])[0];
        return { id: x.id, rel, sum: fx?.sum ?? `（预览）${x.title.slice(0, 40)}`, why: bestDir && rel[bestDir.id] >= 5 ? `和「${bestDir.name}」的关键词很接近` : "", tags: fx?.tags ?? [] };
      });
      return { text: JSON.stringify({ papers: out }), model: "preview-mini", input: 2500, output: 900, cut: false };
    },
  };
}
