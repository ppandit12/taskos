/**
 * The factory map (blueprint Figure 9): one hand-drawn lane per task state; each task is a
 * sticky note that glides right as it passes checks. Click a note to open the task.
 */
import { Link } from "react-router-dom";
import { LayoutGroup, motion, useReducedMotion } from "framer-motion";
import type { TaskSummary } from "../lib/types";
import { LANES, TASK_STATE, type Tone } from "../lib/plain";
import { InfoTip, Tip, ToneIcon } from "./ui";
import { RoughBox } from "./Sketch";

const NOTE_FILL: Record<Tone, string> = {
  waiting: "#F0EEE9", working: "#EEF0FB", fixing: "#FBF1DE", ready: "#E5F2EA", problem: "#FBE9E5",
};

function noteDetail(t: TaskSummary) {
  const g = t.gate || {};
  if (t.state === "REPAIRING") return `fixing · try ${Math.max(1, t.attempt)} of 3`;
  if ((t.state === "ACCEPTED" || t.state === "PACKAGED") && g.mutation_score != null)
    return `ready · ${Math.round(g.mutation_score * 100)}% caught`;
  return TASK_STATE[t.state].label.toLowerCase();
}

function Note({ task, runId, animate }: { task: TaskSummary; runId: string; animate: boolean }) {
  const s = TASK_STATE[task.state];
  const tilt = (((task.slot * 37) % 5) - 2) * 0.6;
  return (
    <motion.div layout={animate} layoutId={animate ? task.id : undefined} style={{ rotate: tilt }}
      transition={{ duration: 0.3, ease: "easeOut" }}>
      <Tip title={`Task ${task.slot}: ${task.title}`} text={`${s.explain} Click to open this task.`}>
        <Link to={`/runs/${runId}/tasks/${task.id}`} aria-label={`Task ${task.slot}, ${task.title}, ${s.label}`}
          className="block rounded transition-transform hover:-translate-y-0.5">
          <RoughBox fill={NOTE_FILL[s.tone]} seed={task.slot * 7 + 1} strokeWidth={1} roughness={1} className="px-2.5 py-2">
            <div className="line-clamp-3 font-hand text-[14px] leading-tight text-ink">#{task.slot} {task.title}</div>
            <div className="mt-1 flex items-center gap-1 text-[11px] font-medium text-ink-muted">
              <ToneIcon tone={s.tone} size={11} /> {noteDetail(task)}
            </div>
          </RoughBox>
        </Link>
      </Tip>
    </motion.div>
  );
}

export function FactoryMap({ tasks, runId, live }: { tasks: TaskSummary[]; runId: string; live?: boolean }) {
  const reduce = useReducedMotion();
  const lanes = LANES.filter((l) => l.id !== "rejected" || tasks.some((t) => l.states.includes(t.state)));
  return (
    <section className="dot-grid rounded-card border border-line p-4 shadow-card" aria-label="Factory map">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="font-hand text-xl text-ink">Factory map</h2>
        {live && <span className="flex items-center gap-1 text-xs text-ink-muted"><span className="h-2 w-2 rounded-full bg-ready" /> live</span>}
        <span className="ml-auto">
          <InfoTip title="Factory map" text="Each note is one task. Notes move right as they pass checks. Click a note to see that task." />
        </span>
      </div>
      <LayoutGroup>
        <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${lanes.length}, minmax(0, 1fr))` }}>
          {lanes.map((lane, i) => {
            const items = tasks.filter((t) => lane.states.includes(t.state)).sort((a, b) => a.slot - b.slot);
            return (
              <div key={lane.id} className="min-w-0">
                <div className="mb-1.5 flex items-baseline justify-between px-1">
                  <span className="font-hand text-[16px] text-ink">{lane.label}{lane.id === "ready" ? " ✓" : ""}</span>
                  <span className="text-xs tabular-nums text-ink-faint">{items.length}</span>
                </div>
                <RoughBox dashed stroke="#9C978D" strokeWidth={1.1} seed={i + 3} className="min-h-[200px] p-2">
                  <div className="space-y-2.5">
                    {items.map((t) => <Note key={t.id} task={t} runId={runId} animate={!reduce} />)}
                  </div>
                </RoughBox>
              </div>
            );
          })}
        </div>
      </LayoutGroup>
      <p className="mt-3 font-hand text-[15px] text-ink-muted">notes move right as they pass checks →</p>
    </section>
  );
}
