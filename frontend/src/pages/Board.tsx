import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CircleDot, Pause, Play, RotateCcw, Square, Wifi, WifiOff } from "lucide-react";
import { api } from "../lib/api";
import { fmtDuration, fmtTime, fmtUsd, isDemo, useEventHistory, useRun } from "../lib/data";
import { useRunEvents } from "../lib/useRunEvents";
import { useUi } from "../lib/store";
import type { RunEvent, TaskState, TaskSummary } from "../lib/types";
import { Badge, Button, Card, CardHeader, ErrorBox, Spinner, Stat, cn } from "../components/ui";
import { statusTone } from "./Welcome";

const STAGES = ["prepare", "analyze", "baseline", "ideate", "filter", "build", "package", "report"];
const STAGE_SHORT: Record<string, string> = {
  prepare: "Pin commit", analyze: "Study code", baseline: "Baseline tests", ideate: "Ideas", filter: "Select 5",
  build: "Build & check", package: "Package", report: "Report",
};

const COLUMNS: { title: string; states: TaskState[]; accent: string }[] = [
  { title: "Waiting", states: ["QUEUED"], accent: "bg-slate-500" },
  { title: "Creating", states: ["GENERATING"], accent: "bg-sky-400" },
  { title: "Checking", states: ["VALIDATING"], accent: "bg-violet-400" },
  { title: "Needs repair", states: ["REPAIRING"], accent: "bg-amber-400" },
  { title: "Passed", states: ["ACCEPTED", "PACKAGED"], accent: "bg-emerald-400" },
  { title: "Not passed", states: ["REJECTED"], accent: "bg-rose-400" },
];

function rewards(r?: (number | null)[]) {
  return r && r.length ? r.map((x) => (x == null ? "–" : x.toFixed(1))).join(" · ") : null;
}

function TaskCard({ task, runId }: { task: TaskSummary; runId: string }) {
  const g = task.gate || {};
  const busy = task.state === "GENERATING" || task.state === "VALIDATING" || task.state === "REPAIRING";
  return (
    <Link to={`/runs/${runId}/tasks/${task.id}`}
      className="block rounded-md border border-slate-800 bg-slate-900 p-3 transition-colors hover:border-slate-600">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] tabular-nums text-slate-500">Task {task.slot}</span>
        {busy && <Spinner className="h-3 w-3" />}
      </div>
      <div className="mt-1 line-clamp-3 text-sm font-medium leading-snug text-slate-100">{task.title}</div>
      <div className="mt-2 flex flex-wrap gap-1">
        {task.category && <Badge>{task.category.replace(/_/g, " ")}</Badge>}
        {task.attempt > 0 && <Badge tone="warn">repair {task.attempt}</Badge>}
      </div>
      {(g.nop_rewards || g.oracle_rewards || g.mutation_score != null) && (
        <dl className="mt-2.5 space-y-0.5 border-t border-slate-800 pt-2 text-[11px] text-slate-400">
          {rewards(g.nop_rewards) && <div className="flex justify-between"><dt>NOP</dt><dd className="tabular-nums">{rewards(g.nop_rewards)}</dd></div>}
          {rewards(g.oracle_rewards) && <div className="flex justify-between"><dt>Oracle</dt><dd className="tabular-nums">{rewards(g.oracle_rewards)}</dd></div>}
          {g.mutation_score != null && <div className="flex justify-between"><dt>Mutation</dt><dd className="tabular-nums">{Math.round(g.mutation_score * 100)}%</dd></div>}
        </dl>
      )}
      {task.status_note && <p className="mt-2 line-clamp-2 text-[11px] text-slate-500">{task.status_note}</p>}
    </Link>
  );
}

function levelColor(e: RunEvent) {
  return e.level === "error" ? "text-rose-300" : e.level === "warning" ? "text-amber-300"
    : e.type === "task.state" && (e.payload as any)?.to === "ACCEPTED" ? "text-emerald-300" : "text-slate-300";
}

/** Demo replay: steps through the recorded events and derives the board from them. */
function useReplay(events: RunEvent[] | undefined, enabled: boolean) {
  const [cursor, setCursor] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!enabled || !playing || !events) return;
    const t = setInterval(() => setCursor((c) => {
      const next = (c ?? 0) + 1;
      if (next >= events.length) { setPlaying(false); return null; }
      return next;
    }), 450);
    return () => clearInterval(t);
  }, [enabled, playing, events]);
  return {
    cursor, playing,
    start: () => { setCursor(0); setPlaying(true); },
    toggle: () => setPlaying((p) => !p),
    stop: () => { setPlaying(false); setCursor(null); },
  };
}

export default function Board() {
  const { runId } = useParams();
  const demo = isDemo(runId);
  const setLastRun = useUi((s) => s.setLastRun);
  useEffect(() => { if (runId) setLastRun(runId); }, [runId, setLastRun]);

  const run = useRun(runId);
  const history = useEventHistory(runId);
  const live = useRunEvents(demo ? undefined : runId);
  const qc = useQueryClient();
  const replay = useReplay(history.data, demo);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);

  const cancel = useMutation({ mutationFn: () => api.cancel(runId!), onSuccess: () => qc.invalidateQueries({ queryKey: ["run", runId] }) });
  const resume = useMutation({ mutationFn: () => api.resume(runId!), onSuccess: () => qc.invalidateQueries({ queryKey: ["run", runId] }) });

  // Merge persisted history with live SSE events (dedup by id).
  const allEvents = useMemo(() => {
    const map = new Map<number, RunEvent>();
    (history.data ?? []).forEach((e) => map.set(e.id, e));
    live.events.forEach((e) => map.set(e.id, e));
    const list = [...map.values()].sort((a, b) => a.id - b.id);
    return replay.cursor != null ? list.slice(0, replay.cursor + 1) : list;
  }, [history.data, live.events, replay.cursor]);

  const r = run.data;
  // In replay, task states and the current stage come from the events seen so far.
  const tasks = useMemo(() => {
    if (!r) return [];
    if (replay.cursor == null) return r.tasks;
    const states = new Map<string, TaskState>();
    allEvents.forEach((e) => { if (e.type === "task.state" && e.task_id) states.set(e.task_id, (e.payload as any).to); });
    return r.tasks.filter((t) => states.has(t.id)).map((t) => {
      const st = states.get(t.id)!;
      const final = st === "ACCEPTED" || st === "PACKAGED" || st === "REJECTED";
      return { ...t, state: st, gate: final ? t.gate : {}, status_note: "" };
    });
  }, [r, replay.cursor, allEvents]);
  const stage = replay.cursor != null
    ? [...allEvents].reverse().find((e) => e.type === "run.stage")?.stage ?? "prepare"
    : r?.stage;
  const done = replay.cursor != null ? STAGES.slice(0, Math.max(0, STAGES.indexOf(stage ?? ""))) : r?.completed_stages ?? [];

  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [allEvents.length]);

  if (run.error) return <ErrorBox error={run.error} />;
  if (!r) return <div className="flex items-center gap-2 text-slate-400"><Spinner /> Loading run…</div>;
  const accepted = tasks.filter((t) => t.state === "ACCEPTED" || t.state === "PACKAGED").length;
  const canResume = !demo && !r.active && ["paused", "failed", "cancelled", "interrupted"].includes(r.status);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-white">Mission control</h1>
            <Badge tone={statusTone(replay.cursor != null ? "running" : r.status)}>{replay.cursor != null ? "replaying" : r.status}</Badge>
            {!demo && (live.connected
              ? <Badge tone="good"><Wifi size={11} /> live</Badge>
              : <Badge><WifiOff size={11} /> reconnecting</Badge>)}
          </div>
          <p className="mt-1 text-sm text-slate-400">
            {r.repository} @ {r.ref} · <code className="text-slate-300">{r.base_commit ?? "resolving…"}</code> · run <code>{r.id}</code>
          </p>
        </div>
        <div className="flex gap-2">
          {demo && (replay.cursor == null
            ? <Button variant="secondary" onClick={replay.start}><Play size={15} /> Replay run</Button>
            : <>
                <Button variant="secondary" onClick={replay.toggle}>{replay.playing ? <Pause size={15} /> : <Play size={15} />}{replay.playing ? "Pause" : "Continue"}</Button>
                <Button variant="ghost" onClick={replay.stop}><Square size={15} /> Show final</Button>
              </>)}
          {!demo && r.active && <Button variant="danger" onClick={() => cancel.mutate()} disabled={cancel.isPending}><Square size={15} /> Cancel</Button>}
          {canResume && <Button onClick={() => resume.mutate()} disabled={resume.isPending}><RotateCcw size={15} /> Resume</Button>}
        </div>
      </div>
      <ErrorBox error={cancel.error || resume.error} />
      {r.error && replay.cursor == null && (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">{r.error}</div>
      )}

      <Card className="p-4">
        <ol className="grid grid-cols-4 gap-2 lg:grid-cols-8">
          {STAGES.map((s, i) => {
            const isDone = done.includes(s);
            const isCur = s === stage && !isDone && (r.active || replay.cursor != null);
            return (
              <li key={s} className="flex flex-col gap-1.5">
                <div className={cn("h-1.5 rounded-full", isDone ? "bg-emerald-400" : isCur ? "animate-pulse bg-blue-400" : "bg-slate-800")} />
                <div className={cn("text-[11px]", isDone ? "text-slate-300" : isCur ? "text-blue-300" : "text-slate-600")}>{i + 1}. {STAGE_SHORT[s]}</div>
              </li>
            );
          })}
        </ol>
        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-800 pt-4 md:grid-cols-5">
          <Stat label="Accepted" value={`${accepted} / ${r.n_tasks}`} />
          <Stat label="Current step" value={<span className="text-base">{STAGE_SHORT[stage ?? ""] ?? stage}</span>} />
          <Stat label="Model spend" value={fmtUsd(r.spent_usd)} hint={`budget ${fmtUsd(r.budget_usd)}`} />
          <Stat label="Elapsed" value={fmtDuration(r.started_at, r.completed_at)} />
          <Stat label="Ideas" value={Object.values(r.candidate_counts ?? {}).reduce((a, b) => a + b, 0) || "—"}
            hint={r.candidate_counts?.selected ? `${r.candidate_counts.selected} selected` : undefined} />
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-800">
          <div className="h-full bg-blue-400 transition-all" style={{ width: `${Math.min(100, ((r.spent_usd || 0) / (r.budget_usd || 1)) * 100)}%` }} />
        </div>
      </Card>

      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
        {COLUMNS.map((col) => {
          const items = tasks.filter((t) => col.states.includes(t.state));
          return (
            <div key={col.title} className="flex min-h-[220px] flex-col rounded-lg border border-slate-800 bg-slate-950/60">
              <div className="flex items-center justify-between px-3 py-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-300">
                  <span className={cn("h-2 w-2 rounded-full", col.accent)} /> {col.title}
                </div>
                <span className="text-xs tabular-nums text-slate-500">{items.length}</span>
              </div>
              <div className="flex-1 space-y-2 px-2 pb-2">
                {items.map((t) => <TaskCard key={t.id} task={t} runId={runId!} />)}
              </div>
            </div>
          );
        })}
      </div>

      <Card>
        <CardHeader title="Live log" subtitle={demo ? "Recorded events from the demo bundle" : "Streamed over Server-Sent Events; replayed from SQLite after a reconnect"}
          right={<span className="flex items-center gap-1.5 text-xs text-slate-500"><CircleDot size={12} /> {allEvents.length} events</span>} />
        <div ref={logRef} className="max-h-80 overflow-auto px-5 py-3 font-mono text-xs leading-6">
          {allEvents.map((e) => (
            <div key={e.id} className="flex gap-3">
              <span className="shrink-0 tabular-nums text-slate-600">{fmtTime(e.created_at)}</span>
              <span className="w-28 shrink-0 truncate text-slate-500">{e.stage ?? e.type}</span>
              <span className={levelColor(e)}>{e.message}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
