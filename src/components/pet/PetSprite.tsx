// Draws a pet avatar (rig.ts format) and brings it to life: blinking, expressions, actions
// (walking, eating, bathing, sleeping…), props (a bowl, bubbles, a ball, a book…), outfits and the
// growth stages. Works for the built-in pixel pets (pixel.ts, data-pixel: moved in whole-pixel
// steps, outfits and props drawn in pixels too) and for avatars a model drew.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ensurePivots, parsePivot, prefixIds, type EyeState, type MouthState } from "../../lib/pet/rig";
import { itemById } from "../../lib/pet/catalog";
import { pixelProps } from "../../lib/pet/pixel";
import type { Stage } from "../../lib/pet/engine";
import "./pet.css";

export type Act =
  | "idle"
  | "walk"
  | "happy"
  | "wave"
  | "eat"
  | "bath"
  | "play"
  | "sleep"
  | "sick"
  | "sad"
  | "hungry"
  | "dirty"
  | "read"
  | "dragged"
  | "dead"
  | "medicine"
  | "talk";

const FACE: Record<Act, [EyeState, MouthState]> = {
  idle: ["open", "smile"],
  walk: ["open", "smile"],
  happy: ["happy", "open"],
  wave: ["happy", "smile"],
  eat: ["happy", "open"],
  bath: ["happy", "o"],
  play: ["happy", "open"],
  sleep: ["closed", "o"],
  sick: ["sad", "sad"],
  sad: ["sad", "sad"],
  hungry: ["sad", "o"],
  dirty: ["sad", "sad"],
  read: ["open", "smile"],
  dragged: ["open", "o"],
  dead: ["closed", "smile"],
  medicine: ["closed", "sad"],
  talk: ["open", "smile"],
};

export interface Outfit {
  hat?: string;
  face?: string;
  neck?: string;
}

interface Props {
  /** A cleaned avatar SVG. */
  svg: string;
  act?: Act;
  stage?: Stage;
  outfit?: Outfit;
  /** Width and height in px. */
  size?: number;
  /** White sticker border (stands out on any wallpaper). */
  sticker?: boolean;
  /** Face the other way (walking left). */
  flip?: boolean;
  className?: string;
  style?: CSSProperties;
}

interface Has {
  eyes: Set<string>;
  mouth: Set<string>;
  legs: boolean;
}

/** Wear outfits: hats on data-hat, glasses between the eyes, neck items under the head. */
function dress(root: SVGSVGElement, outfit: Outfit | undefined) {
  root.querySelectorAll("[data-outfit]").forEach((e) => e.remove());
  if (!outfit) return;
  const NS = "http://www.w3.org/2000/svg";
  const head = root.querySelector<SVGGElement>('[data-part="head"]');
  const add = (parent: Element | null, id: string | undefined, transform: string) => {
    const item = id ? itemById(id) : undefined;
    if (!parent || !item?.svg) return;
    const g = document.createElementNS(NS, "g");
    g.setAttribute("data-outfit", item.id);
    g.setAttribute("transform", transform);
    g.innerHTML = item.svg;
    parent.appendChild(g);
  };
  const hat = (head?.getAttribute("data-hat") ?? "").split(/\s+/).map(Number);
  if (head && hat.length >= 3 && hat.every(Number.isFinite)) add(head, outfit.hat, `translate(${hat[0]} ${hat[1] + 3}) scale(${(hat[2] / 40) * 0.82})`);
  if (head && outfit.face) {
    try {
      const l = root.querySelector<SVGGraphicsElement>('[data-part="eye-l"]')?.getBBox();
      const r = root.querySelector<SVGGraphicsElement>('[data-part="eye-r"]')?.getBBox();
      if (l && r && l.width && r.width) {
        const cx = (l.x + l.width / 2 + r.x + r.width / 2) / 2;
        const cy = (l.y + l.height / 2 + r.y + r.height / 2) / 2;
        const d = Math.abs(r.x + r.width / 2 - (l.x + l.width / 2));
        add(head, outfit.face, `translate(${cx} ${cy}) scale(${d / 36})`);
      }
    } catch {
      /* not laid out */
    }
  }
  const pv = parsePivot(head?.getAttribute("data-pivot"));
  if (pv) add(root.querySelector('[data-part="body"]'), outfit.neck, `translate(${pv[0]} ${pv[1] - 1}) scale(0.95)`);
}

export function PetSprite({ svg, act = "idle", stage = "adult", outfit, size = 160, sticker, flip, className, style }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const html = useMemo(() => prefixIds(svg, `p${uid}-`), [svg, uid]);
  // Pixel pets wear pixel outfits already drawn into their SVG.
  const pixel = svg.includes('data-pixel="1"');
  const [has, setHas] = useState<Has>({ eyes: new Set(["open", "closed"]), mouth: new Set(["smile", "open"]), legs: true });
  const [blink, setBlink] = useState(false);
  const [chew, setChew] = useState(false);
  const outfitKey = `${outfit?.hat ?? ""}|${outfit?.face ?? ""}|${outfit?.neck ?? ""}`;

  useLayoutEffect(() => {
    const root = host.current?.querySelector("svg");
    if (!root) return;
    ensurePivots(root);
    for (const el of Array.from(root.querySelectorAll<SVGElement>("[data-part]"))) {
      const pv = parsePivot(el.getAttribute("data-pivot"));
      if (!pv) continue;
      el.style.transformOrigin = `${pv[0]}px ${pv[1]}px`;
      el.style.transformBox = "view-box";
    }
    const states = (sel: string) => new Set(Array.from(root.querySelectorAll(`${sel} [data-state]`)).map((e) => e.getAttribute("data-state") ?? ""));
    setHas({ eyes: states('[data-part="eye-l"]'), mouth: states('[data-part="mouth"]'), legs: !!root.querySelector('[data-part="leg-l"]') });
  }, [html]);

  useLayoutEffect(() => {
    const root = host.current?.querySelector("svg");
    if (root && !pixel) dress(root, outfit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, outfitKey, stage, pixel]);

  // Blink every few seconds while the eyes are open.
  const [eyes0, mouth0] = FACE[act];
  useEffect(() => {
    if (eyes0 !== "open" || stage === "egg") return;
    let t = 0;
    const loop = () => {
      t = window.setTimeout(() => {
        setBlink(true);
        window.setTimeout(() => setBlink(false), 140);
        loop();
      }, 2600 + Math.random() * 3600);
    };
    loop();
    return () => window.clearTimeout(t);
  }, [eyes0, stage]);
  // Chewing / talking: the mouth opens and closes.
  useEffect(() => {
    if (act !== "eat" && act !== "talk") {
      setChew(false);
      return;
    }
    const id = window.setInterval(() => setChew((c) => !c), act === "talk" ? 180 : 260);
    return () => window.clearInterval(id);
  }, [act]);

  const pickEye = (e: EyeState): EyeState => (has.eyes.has(e) ? e : e === "happy" || e === "closed" ? (has.eyes.has("closed") ? "closed" : "open") : "open");
  const pickMouth = (m: MouthState): MouthState => (has.mouth.has(m) ? m : m === "o" ? "open" : "smile");
  const eyes = blink ? pickEye("closed") : pickEye(eyes0);
  const mouth = act === "eat" || act === "talk" ? (chew ? pickMouth("open") : pickMouth(act === "talk" ? "smile" : "o")) : pickMouth(mouth0);

  if (stage === "egg")
    return (
      <div className={`pet-sprite pet-egg ${pixel ? "pixel" : ""} ${sticker ? "sticker" : ""} ${className ?? ""}`} data-act="egg" style={{ width: size, height: size, ...style }}>
        <div className="pet-body" dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    );

  return (
    <div
      ref={host}
      className={`pet-sprite ${pixel ? "pixel" : ""} ${sticker ? "sticker" : ""} ${has.legs ? "" : "no-legs"} ${flip ? "flip" : ""} ${className ?? ""}`}
      data-act={act}
      data-stage={stage}
      data-eyes={eyes}
      data-mouth={mouth}
      style={{ width: size, height: size, ...style }}
    >
      <div className="pet-body" dangerouslySetInnerHTML={{ __html: html }} />
      {pixel ? <PixelProps act={act} /> : <PetProps act={act} />}
    </div>
  );
}

function PixelProps({ act }: { act: Act }) {
  const inner = useMemo(() => pixelProps(act), [act]);
  if (!inner) return null;
  return <svg className="pet-props" viewBox="0 0 200 200" shapeRendering="crispEdges" aria-hidden dangerouslySetInnerHTML={{ __html: inner }} />;
}

/** Things around the pet for an action. */
function PetProps({ act }: { act: Act }) {
  const OL = "#4A3B36";
  let content: React.ReactNode = null;
  switch (act) {
    case "eat":
      content = (
        <g className="pp-bowl">
          <ellipse cx="100" cy="181" rx="22" ry="5" fill="#F7E3A1" stroke={OL} strokeWidth="2" />
          <path d="M78 181 Q100 199 122 181 Z" fill="#8FB8E8" stroke={OL} strokeWidth="2.2" strokeLinejoin="round" />
          <circle cx="94" cy="178" r="3" fill="#F2B45C" />
          <circle cx="104" cy="177" r="3.4" fill="#F2B45C" />
        </g>
      );
      break;
    case "bath":
      content = (
        <g className="pp-bubbles">
          {[
            [56, 150, 7],
            [146, 140, 9],
            [70, 110, 6],
            [136, 98, 7],
            [100, 60, 5],
            [160, 170, 6],
          ].map(([x, y, r], i) => (
            <circle key={i} cx={x} cy={y} r={r} fill="#DDF1FF" fillOpacity="0.75" stroke="#8CC4EE" strokeWidth="1.6" style={{ animationDelay: `${i * 0.35}s` }} />
          ))}
        </g>
      );
      break;
    case "play":
      content = (
        <g className="pp-ball">
          <circle cx="160" cy="176" r="11" fill="#F76C6C" stroke={OL} strokeWidth="2.2" />
          <path d="M150 172 Q160 178 170 172" fill="none" stroke="#FFFFFF" strokeWidth="2.4" />
        </g>
      );
      break;
    case "sleep":
      content = (
        <g className="pp-z" fill="#7C8DB5" fontWeight="800" fontFamily="system-ui, sans-serif">
          <text x="140" y="56" fontSize="20">
            Z
          </text>
          <text x="156" y="38" fontSize="15">
            z
          </text>
          <text x="168" y="24" fontSize="11">
            z
          </text>
        </g>
      );
      break;
    case "sick":
      content = (
        <g className="pp-sick">
          <path d="M84 44 L84 54 M94 42 L94 54 M104 44 L104 54" stroke="#6F8FD8" strokeWidth="2.6" strokeLinecap="round" opacity="0.8" />
          <g transform="rotate(-30 132 122)">
            <rect x="124" y="118" width="26" height="7" rx="3.5" fill="#FFFFFF" stroke={OL} strokeWidth="1.8" />
            <circle cx="126" cy="121.5" r="4" fill="#E84A4A" stroke={OL} strokeWidth="1.6" />
          </g>
        </g>
      );
      break;
    case "read":
      content = (
        <g className="pp-book">
          <path d="M70 160 L100 166 L130 160 L130 186 L100 192 L70 186 Z" fill="#FFFFFF" stroke={OL} strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M100 166 L100 192" stroke={OL} strokeWidth="2" />
          <path d="M70 160 L70 186 L100 192 L100 166 Z" fill="#7CA7E8" fillOpacity="0.35" />
          <path d="M77 171 L93 174 M77 177 L93 180 M107 174 L123 171 M107 180 L123 177" stroke="#9AA3B5" strokeWidth="1.6" strokeLinecap="round" />
        </g>
      );
      break;
    case "happy":
    case "wave":
      content = (
        <g className="pp-hearts" fill="#FF6F91">
          {[
            [48, 70],
            [150, 56],
            [164, 92],
          ].map(([x, y], i) => (
            <path key={i} d={`M${x} ${y + 4} q-7 -7 -1 -11 q4 -2 6 3 q2 -5 6 -3 q6 4 -1 11 l-5 5 z`} style={{ animationDelay: `${i * 0.4}s` }} />
          ))}
        </g>
      );
      break;
    case "dirty":
      content = (
        <g className="pp-dirt">
          <ellipse cx="82" cy="160" rx="6" ry="4" fill="#8A6A4A" opacity="0.55" />
          <ellipse cx="120" cy="150" rx="4" ry="3" fill="#8A6A4A" opacity="0.5" />
          <ellipse cx="76" cy="88" rx="4" ry="3" fill="#8A6A4A" opacity="0.45" />
          <path d="M58 46 q4 -6 0 -12 q-4 -6 0 -12 M100 30 q4 -6 0 -12 q-4 -6 0 -12 M142 46 q4 -6 0 -12 q-4 -6 0 -12" fill="none" stroke="#9AA36A" strokeWidth="2.4" strokeLinecap="round" />
        </g>
      );
      break;
    case "dead":
      content = <ellipse className="pp-halo" cx="100" cy="30" rx="26" ry="7" fill="none" stroke="#F7D35C" strokeWidth="4" />;
      break;
    case "medicine":
      content = (
        <g className="pp-pill">
          <rect x="126" y="118" width="22" height="10" rx="5" fill="#F27C9A" stroke={OL} strokeWidth="1.8" transform="rotate(-25 137 123)" />
        </g>
      );
      break;
  }
  if (!content) return null;
  return (
    <svg className="pet-props" viewBox="0 0 200 200" aria-hidden>
      {content}
    </svg>
  );
}
