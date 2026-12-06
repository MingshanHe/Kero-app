// The small things the Plan tab draws itself: the flag of a milestone and a
// milestone's row (in a day of the agenda, in the overview, on the week page).
import type { ReactNode } from "react";
import { CircleCheckBig } from "lucide-react";
import { Item } from "../ui";
import type { Milestone } from "./data";

/** A flag in the current text colour (the icon set has none). */
export function Flag({ size = 18, filled }: { size?: number; filled?: boolean }) {
  return (
    <svg className="k-plan-flag" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 21V4" />
      <path d="M5 4h13l-3 4.5 3 4.5H5" fill={filled ? "currentColor" : "none"} />
    </svg>
  );
}

/** A milestone: the flag in the accent colour (red when its day has passed, a check once reached). */
export function MilestoneRow({ ms, sub, late, trail, onOpen }: { ms: Milestone; sub: string; late: boolean; trail?: ReactNode; onOpen: () => void }) {
  return (
    <Item
      lead={<span className={`k-plan-ms-lead${late ? " late" : ""}`}>{ms.done ? <CircleCheckBig size={19} /> : <Flag size={19} filled />}</span>}
      title={<span className="k-plan-ms-title">{ms.title}</span>}
      sub={sub}
      trail={trail ? <span className={`k-item-value${late ? " late" : ""}`}>{trail}</span> : undefined}
      chevron
      onClick={onOpen}
    />
  );
}
