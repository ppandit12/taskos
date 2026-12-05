/**
 * Stage timeline (blueprint Figure 9): eight dots, a check for each finished step, a ring for the
 * current one, short labels underneath and the full plain explanation on hover or focus.
 */
import { Check } from "lucide-react";
import { STAGES, type Tone } from "../../lib/plain";
import { Tip, cn } from "../../components/ui";

const RING: Record<Tone, string> = {
  working: "border-accent", fixing: "border-fixing", problem: "border-problem", ready: "border-ready", waiting: "border-line-strong",
};
const LABEL: Record<Tone, string> = {
  working: "text-accent", fixing: "text-fixing", problem: "text-problem", ready: "text-ready", waiting: "text-ink-muted",
};

export function StageTimeline({ done, current, currentTone = "working" }: { done: string[]; current: string | null; currentTone?: Tone }) {
  const doneCount = STAGES.filter((s) => done.includes(s.id)).length;
  const lastDone = STAGES.reduce((acc, s, i) => (done.includes(s.id) ? i : acc), -1);
  const curIdx = current ? STAGES.findIndex((s) => s.id === current && !done.includes(s.id)) : -1;
  const reach = Math.max(lastDone, curIdx);
  const span = 100 - 100 / STAGES.length; // distance between the first and last dot centre, in %

  return (
    <div className="relative mb-6">
      <div aria-hidden className="absolute top-[11px] h-0.5 bg-line" style={{ left: `${50 / STAGES.length}%`, width: `${span}%` }} />
      <div aria-hidden className="absolute top-[11px] h-0.5 bg-ready transition-[width] duration-500"
        style={{ left: `${50 / STAGES.length}%`, width: `${(Math.max(0, reach) / (STAGES.length - 1)) * span}%` }} />
      <ol className="relative grid" style={{ gridTemplateColumns: `repeat(${STAGES.length}, minmax(0, 1fr))` }}
        aria-label={`Progress: ${doneCount} of ${STAGES.length} steps done`}>
        {STAGES.map((s, i) => {
          const isDone = done.includes(s.id);
          const isCur = i === curIdx;
          const state = isDone ? "done" : isCur ? (currentTone === "working" ? "in progress" : "stopped here") : "not started";
          return (
            <li key={s.id} className="relative flex min-w-0 flex-col items-center gap-1.5 px-0.5 text-center">
              <Tip title={`Step ${i + 1} of ${STAGES.length}: ${s.label}`} text={<>{s.explain}<span className="mt-1 block text-[#C9C4BA]">Status: {state}.</span></>}>
                <span tabIndex={0} role="img" aria-label={`Step ${i + 1}: ${s.label}, ${state}`}
                  className={cn("grid place-items-center rounded-full",
                    isDone ? "h-6 w-6 bg-ready text-white"
                      : isCur ? cn("h-6 w-6 border-[3px] bg-card", RING[currentTone])
                      : "h-6 w-6 border border-line-strong bg-card")}>
                  {isDone && <Check size={13} strokeWidth={3} aria-hidden />}
                  {isCur && currentTone === "working" && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" aria-hidden />}
                </span>
              </Tip>
              <span className={cn("text-[12px] leading-tight", isCur ? cn("font-semibold", LABEL[currentTone]) : isDone ? "text-ink" : "text-ink-faint")}>
                {s.short}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
