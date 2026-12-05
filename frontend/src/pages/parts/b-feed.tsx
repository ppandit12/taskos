/**
 * "What's happening now": run events turned into short plain sentences (blueprint Figure 9),
 * with the raw technical log one click away.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { fmtTime, fmtUsd } from "../../lib/data";
import { STAGES, TASK_STATE, type Tone } from "../../lib/plain";
import type { RunEvent, TaskState, TaskSummary } from "../../lib/types";
import { CopyButton, StatusDot, Tip, cn } from "../../components/ui";
import { MAX_TRIES, capitalize, hhmm, pct, plainProblem } from "./b-shared";

export interface FeedLine { id: number; tone: Tone; text: string; write?: boolean; time: string }

const num = (s: string, re: RegExp) => { const m = s.match(re); return m ? Number(m[1]) : null; };

function rewardsOf(v: unknown): number[] | null {
  return Array.isArray(v) && v.length ? v.map((x) => Number(x)) : null;
}

/** Plain sentence for one event, or null when it isn't worth a line in the feed. */
export function describeEvent(e: RunEvent, tasks: TaskSummary[]): Omit<FeedLine, "id" | "time"> | null {
  const p = (e.payload ?? {}) as Record<string, unknown>;
  const msg = e.message ?? "";
  const task = e.task_id ? tasks.find((t) => t.id === e.task_id) : undefined;
  const who = task ? `Task ${task.slot}` : "A task";
  const warn: Tone = e.level === "error" ? "problem" : "fixing";

  switch (e.type) {
    case "run.created": return { tone: "working", text: "The run was created." };
    case "run.stage": {
      const i = typeof p.index === "number" ? p.index : STAGES.findIndex((s) => s.id === (p.stage ?? e.stage));
      const s = STAGES[i];
      return { tone: "working", text: s ? `Started step ${i + 1}: ${s.label}.` : msg };
    }
    case "run.completed": {
      const m = msg.match(/(\d+)\s*\/\s*(\d+)/);
      return { tone: "ready", text: m ? `Run finished: ${m[1]} of ${m[2]} tasks are ready and packed.` : "The run finished." };
    }
    case "run.failed":
      return e.level === "error"
        ? { tone: "problem", text: `The run stopped with a problem: ${msg.replace(/^Unexpected error:\s*/, "")}` }
        : { tone: "fixing", text: `The run paused: ${msg.replace(/^Run paused:\s*/, "")}` };
    case "run.cancelled": return { tone: "fixing", text: "The run was stopped. Resume continues from the last finished step." };
    case "run.resumed": return { tone: "working", text: "The run was resumed from where it stopped." };
    case "candidate.ideated": {
      const n = num(msg, /(\d+)/);
      return { tone: "ready", text: n != null ? `${n} feature ideas invented.` : msg };
    }
    case "candidate.filtered": {
      const promoted = msg.match(/Promoted reserve '(.+)' into slot (\d+)/);
      if (promoted) return { tone: "fixing", text: `A reserve idea, “${promoted[1]}”, takes the place of task ${promoted[2]}.` };
      const sel = num(msg, /(\d+) selected/) ?? num(msg, /Selected (\d+)/);
      const res = num(msg, /(\d+) reserves?/), rej = num(msg, /(\d+) rejected/);
      if (sel != null) {
        const extra = [res != null ? `${res} kept in reserve` : "", rej != null ? `${rej} dropped` : ""].filter(Boolean).join(", ");
        return { tone: "ready", text: `Picked ${sel} different ideas${extra ? `; ${extra}` : ""}.` };
      }
      return { tone: "working", text: msg };
    }
    case "task.state": {
      const to = p.to as TaskState | undefined;
      const attempt = Number(p.attempt ?? task?.attempt ?? 0);
      switch (to) {
        case "QUEUED": return { tone: "waiting", text: `${who} is waiting for its turn.` };
        case "GENERATING": return { tone: "working", write: true, text: attempt > 0 ? `${who} is being rewritten (try ${Math.min(attempt, MAX_TRIES)} of ${MAX_TRIES}).` : `${who} is being written.` };
        case "VALIDATING": return { tone: "working", text: `${who} is now being checked.` };
        case "REPAIRING": return { tone: "fixing", text: `${who} needs a fix (try ${Math.min(Math.max(1, attempt), MAX_TRIES)} of ${MAX_TRIES}).` };
        case "ACCEPTED": {
          const g = task?.gate ?? {};
          const all7 = g.mutation_score != null && g.second_solver_review === "acceptable";
          return { tone: "ready", text: `${who} is ready: passed ${all7 ? "all 7" : "all its"} checks.` };
        }
        case "PACKAGED": return { tone: "ready", text: `${who} is packed for hand-in.` };
        case "REJECTED": {
          const why = msg && msg !== TASK_STATE.REJECTED.label ? ` ${capitalize(plainProblem(msg.replace(/^Not repairable:\s*/, "")).problem)}.` : "";
          return { tone: "problem", text: `${who} did not pass.${why} A reserve idea takes its place.` };
        }
        default: return { tone: "waiting", text: `${who}: ${msg}` };
      }
    }
    case "task.log": {
      if (/specification|instruction/i.test(msg)) return { tone: "working", write: true, text: `${who}: writing the instructions.` };
      if (/hidden feature tests|tests/i.test(msg)) return { tone: "working", write: true, text: `${who}: writing the hidden tests.` };
      if (/reference solution|solution/i.test(msg)) return { tone: "working", write: true, text: `${who}: writing the answer key.` };
      return { tone: e.level === "info" ? "working" : warn, text: `${who}: ${msg}` };
    }
    case "task.validation": {
      // A full gate summary (recorded runs) …
      const oracle = rewardsOf(p.oracle_rewards);
      if (oracle) {
        const k = oracle.filter((r) => r === 1).length;
        const ms = typeof p.mutation_score === "number" ? ` Tests caught ${pct(p.mutation_score)} of broken answers.` : "";
        return k === oracle.length
          ? { tone: "ready", text: `${who}: the answer key works (${k} of ${oracle.length} tries).${ms}` }
          : { tone: "fixing", text: `${who}: the answer key passed only ${k} of ${oracle.length} tries.` };
      }
      // … or one step of a live check.
      let m: RegExpMatchArray | null;
      if (/^Quick check in Docker/i.test(msg)) return { tone: "working", text: `${who}: quick check started in a sealed box.` };
      if ((m = msg.match(/^Quick check passed: (\d+)/i))) return { tone: "ready", text: `${who}: quick check passed (${m[1]} new tests, nothing else broke).` };
      if ((m = msg.match(/^Harbor (NOP|ORACLE) run x(\d+)/i)))
        return { tone: "working", text: m[1].toUpperCase() === "NOP"
          ? `${who}: checking the tests fail on the untouched project (${m[2]} runs).`
          : `${who}: checking the answer key passes every test (${m[2]} runs).` };
      if ((m = msg.match(/^Harbor (NOP|ORACLE) rewards \[([^\]]*)\]/i))) {
        const rs = m[2].split(",").map((x) => Number(x.trim())).filter((x) => !Number.isNaN(x));
        const want = m[1].toUpperCase() === "NOP" ? 0 : 1;
        const k = rs.filter((r) => r === want).length;
        const ok = k === rs.length;
        return want === 0
          ? { tone: ok ? "ready" : "fixing", text: ok ? `${who}: not already solved (${k} of ${rs.length} tries).` : `${who}: some tests passed on the untouched project.` }
          : { tone: ok ? "ready" : "fixing", text: ok ? `${who}: the answer key works (${k} of ${rs.length} tries).` : `${who}: the answer key passed only ${k} of ${rs.length} tries.` };
      }
      if ((m = msg.match(/^Mutation score (\d+)%/i))) {
        const ok = Number(m[1]) >= 80;
        return { tone: ok ? "ready" : "fixing", text: `${who}: tests caught ${m[1]}% of deliberately broken answers.` };
      }
      if (/Independent solver/i.test(msg)) return { tone: "working", text: `${who}: a second AI is trying to build it from the instructions alone.` };
      if (/Manual re-validation started/i.test(msg)) return { tone: "working", text: `${who}: checking again with Harbor.` };
      if (/Manual re-validation:/i.test(msg)) return { tone: "ready", text: `${who}: the fresh check finished (${msg.replace(/^Manual re-validation:\s*/i, "")}).` };
      return { tone: e.level === "info" ? "working" : warn, text: `${who}: ${msg}` };
    }
    case "task.repair": {
      const { problem, fix } = plainProblem(msg);
      const cannot = /cannot repair/i.test(msg);
      return { tone: cannot ? "problem" : "fixing", text: `${who}: ${problem} — ${cannot ? "it cannot be fixed" : fix}.` };
    }
    case "budget.update": return null;
    case "log": {
      let m: RegExpMatchArray | null;
      if ((m = msg.match(/^Pinned (\S+) -> ([0-9a-f]{7,40})/))) return { tone: "ready", text: `Locked Click ${m[1]} to one exact saved version (${m[2].slice(0, 8)}).` };
      if (/^Cloning/i.test(msg)) return { tone: "working", text: "Downloading Click." };
      if ((m = msg.match(/^Baseline green: .*'passed': (\d+)/))) return { tone: "ready", text: `Click's own tests are healthy: ${Number(m[1]).toLocaleString()} passed.` };
      if (/^Running the original test suite/i.test(msg)) return { tone: "working", text: "Running Click's own tests (usually 2–3 minutes)." };
      if (/^Building task environment image/i.test(msg)) return { tone: "working", text: "Building the sealed box the tests run in." };
      if ((m = msg.match(/^Analyzed (\d+) modules/))) return { tone: "ready", text: `Read Click's code: ${m[1]} modules.` };
      if ((m = msg.match(/^Exported (\d+) Harbor task folders/))) return { tone: "ready", text: `Packed ${m[1]} task folders for hand-in.` };
      if (/^Export archive/i.test(msg)) return { tone: "ready", text: "Made the zip file for hand-in." };
      if (/^Cancellation requested/i.test(msg)) return { tone: "fixing", text: "Stop requested: the run pauses after the current step." };
      if (typeof p.spent_usd === "number") return { tone: "waiting", text: `${fmtUsd(p.spent_usd)} spent so far.` };
      return { tone: e.level === "info" ? "waiting" : warn, text: msg };
    }
    default:
      return { tone: e.level === "info" ? "waiting" : warn, text: msg };
  }
}

function FeedIcon({ line }: { line: FeedLine }) {
  if (line.write) {
    return <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent-soft text-accent"><Pencil size={11} strokeWidth={2.5} aria-hidden /></span>;
  }
  return <StatusDot tone={line.tone} />;
}

/** The newest plain-language lines, newest first. */
export function ActivityFeed({ events, tasks, limit = 8 }: { events: RunEvent[]; tasks: TaskSummary[]; limit?: number }) {
  const lines = useMemo(() => {
    const out: FeedLine[] = [];
    for (let i = events.length - 1; i >= 0 && out.length < limit; i--) {
      const e = events[i];
      const d = describeEvent(e, tasks);
      if (d) out.push({ ...d, id: e.id, time: e.created_at });
    }
    return out;
  }, [events, tasks, limit]);

  if (!lines.length) {
    return (
      <div className="rounded-card border border-dashed border-line-strong bg-card/60 px-4 py-5 text-center text-[13.5px] text-ink-muted">
        Nothing has happened yet. The first steps appear here within a few seconds.
      </div>
    );
  }
  return (
    <ul className="space-y-1.5" aria-live="polite" aria-label="Recent activity">
      {lines.map((l) => (
        <li key={l.id} className="flex items-center gap-3 rounded-lg border border-line bg-card px-3 py-2">
          <FeedIcon line={l} />
          <span className="min-w-0 flex-1 text-[13.5px] text-ink">{l.text}</span>
          <time className="shrink-0 text-xs tabular-nums text-ink-faint" dateTime={l.time}>{hhmm(l.time)}</time>
        </li>
      ))}
    </ul>
  );
}

/** Raw log for coders: time, stage or type, message. Filter and copy. */
export function TechnicalLog({ events }: { events: RunEvent[] }) {
  const [onlyIssues, setOnlyIssues] = useState(false);
  const shown = useMemo(() => (onlyIssues ? events.filter((e) => e.level !== "info") : events), [events, onlyIssues]);
  const text = useMemo(() => shown.map((e) => `${e.created_at}\t${e.level}\t${e.stage ?? e.type}\t${e.task_id ?? "-"}\t${e.message}`).join("\n"), [shown]);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [shown.length]);

  return (
    <div className="overflow-hidden rounded-card border border-line bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <div className="flex rounded-lg bg-paper p-0.5 text-[12.5px]" role="group" aria-label="Which lines to show">
          {[{ v: false, l: `All (${events.length})` }, { v: true, l: "Warnings and problems" }].map((o) => (
            <button key={String(o.v)} type="button" aria-pressed={onlyIssues === o.v} onClick={() => setOnlyIssues(o.v)}
              className={cn("rounded-md px-2.5 py-1", onlyIssues === o.v ? "bg-card font-semibold text-ink shadow-card" : "text-ink-muted hover:text-ink")}>
              {o.l}
            </button>
          ))}
        </div>
        <span className="ml-auto" />
        <Tip text="Copies every line shown below, for a bug report or a teammate.">
          <span className="inline-flex"><CopyButton text={text} label="Copy log" /></span>
        </Tip>
      </div>
      <div ref={box} className="max-h-80 overflow-auto bg-[#F3F1EC] px-3 py-2 font-mono text-[12px] leading-6" tabIndex={0} aria-label="Technical log">
        {shown.length === 0 && <div className="text-ink-muted">No lines to show.</div>}
        {shown.map((e) => (
          <div key={e.id} className="flex gap-3">
            <span className="shrink-0 tabular-nums text-ink-faint">{fmtTime(e.created_at)}</span>
            <span className="w-32 shrink-0 truncate text-ink-muted">{e.stage ?? e.type}</span>
            <span className={cn("min-w-0 break-words", e.level === "error" ? "text-problem" : e.level === "warning" ? "text-fixing" : "text-ink")}>{e.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
