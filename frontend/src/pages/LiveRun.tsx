/**
 * Live run (blueprint Section 12, screen 4): stage timeline, factory map and a plain-language
 * activity feed. The map answers "how far along is each task?", the feed "what just happened?",
 * and the raw log stays one click away for coders.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Pause, Play, RotateCcw, SkipForward, Square, WifiOff } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { fmtDuration, fmtUsd, isDemo, useEventHistory, useRun } from "../lib/data";
import { STAGES, runStatus, runTitle, type Tone } from "../lib/plain";
import { useUi } from "../lib/store";
import { useRunEvents } from "../lib/useRunEvents";
import type { RunEvent, TaskState, TaskSummary } from "../lib/types";
import { FactoryMap } from "../components/FactoryMap";
import { Button, EmptyState, ErrorBox, Loading, Notice, PageHeader, StatusChip } from "../components/ui";
import { ActivityFeed, TechnicalLog } from "./parts/b-feed";
import { StageTimeline } from "./parts/b-timeline";
import { ConfirmDialog, TipWrap, buttonClass, isReadyState, parseTime, useNow } from "./parts/b-shared";

/** Demo replay: steps through the recorded events and derives the map, timeline and feed from them. */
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
  useEffect(() => { if (!enabled) { setCursor(null); setPlaying(false); } }, [enabled]);
  return {
    cursor, playing,
    start: () => { setCursor(0); setPlaying(true); },
    toggle: () => setPlaying((p) => !p),
    stop: () => { setPlaying(false); setCursor(null); },
  };
}

const RESUMABLE = ["paused", "failed", "cancelled", "interrupted"];

export default function LiveRun() {
  const { runId } = useParams();
  const demo = isDemo(runId);
  const setLastRun = useUi((s) => s.setLastRun);
  const showTechnical = useUi((s) => s.showTechnical);
  const toggleTechnical = useUi((s) => s.toggleTechnical);
  useEffect(() => { if (runId) setLastRun(runId); }, [runId, setLastRun]);

  const run = useRun(runId);
  const history = useEventHistory(runId);
  const live = useRunEvents(demo ? undefined : runId);
  const qc = useQueryClient();
  const replay = useReplay(history.data, demo);
  const replaying = replay.cursor != null;
  const r = run.data;
  const now = useNow(1000, !!r?.active || replaying);

  const [confirmStop, setConfirmStop] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["run", runId] });
  const cancel = useMutation({ mutationFn: () => api.cancel(runId!), onSuccess: () => { setConfirmStop(false); refresh(); } });
  const resume = useMutation({ mutationFn: () => api.resume(runId!), onSuccess: refresh });

  // Connection state: only warn after we were connected once, or after a short grace period.
  const [everConnected, setEverConnected] = useState(false);
  const [graceOver, setGraceOver] = useState(false);
  useEffect(() => { if (live.connected) setEverConnected(true); }, [live.connected]);
  useEffect(() => { setGraceOver(false); const t = setTimeout(() => setGraceOver(true), 6000); return () => clearTimeout(t); }, [runId]);

  // Saved history + live SSE events, de-duplicated by id; in replay only the events seen so far.
  const allEvents = useMemo(() => {
    const map = new Map<number, RunEvent>();
    (history.data ?? []).forEach((e) => map.set(e.id, e));
    live.events.forEach((e) => map.set(e.id, e));
    const list = [...map.values()].sort((a, b) => a.id - b.id);
    return replay.cursor != null ? list.slice(0, replay.cursor + 1) : list;
  }, [history.data, live.events, replay.cursor]);

  // In replay, task states come from the events seen so far.
  const tasks: TaskSummary[] = useMemo(() => {
    if (!r) return [];
    if (!replaying) return r.tasks ?? [];
    const seen = new Map<string, { state: TaskState; attempt: number }>();
    allEvents.forEach((e) => {
      if (e.type === "task.state" && e.task_id) {
        const p = e.payload as { to?: TaskState; attempt?: number };
        if (p.to) seen.set(e.task_id, { state: p.to, attempt: Number(p.attempt ?? 0) });
      }
    });
    return (r.tasks ?? []).filter((t) => seen.has(t.id)).map((t) => {
      const s = seen.get(t.id)!;
      const final = s.state === "ACCEPTED" || s.state === "PACKAGED" || s.state === "REJECTED";
      return { ...t, state: s.state, attempt: s.attempt, gate: final ? t.gate : {}, status_note: "" };
    });
  }, [r, replaying, allEvents]);

  if (run.error) {
    if (run.error instanceof ApiError && run.error.status === 404) {
      return (
        <EmptyState title="We couldn't find this run." action={<Link to="/" className={buttonClass("primary")}>Go to Home</Link>}>
          It may have been deleted, or the link is old. Home lists every run you can open.
        </EmptyState>
      );
    }
    return <div className="space-y-4"><PageHeader title="Live run" /><ErrorBox error={run.error} /></div>;
  }
  if (!r) return <Loading>Loading the run…</Loading>;

  // ----- stage and progress
  const lastStageEvent = [...allEvents].reverse().find((e) => e.type === "run.stage");
  const finishedInReplay = replaying && allEvents.some((e) => e.type === "run.completed");
  const stage = replaying ? (lastStageEvent?.stage ?? "prepare") : r.stage;
  const stageIdx = Math.max(0, STAGES.findIndex((s) => s.id === stage));
  const done = replaying
    ? (finishedInReplay ? STAGES.map((s) => s.id) : STAGES.slice(0, stageIdx).map((s) => s.id))
    : r.status === "completed" ? STAGES.map((s) => s.id) : r.completed_stages ?? [];
  const finished = replaying ? finishedInReplay : r.status === "completed";
  const status = runStatus(r.status);
  const timelineTone: Tone = replaying || r.active ? "working" : status.tone === "ready" ? "working" : status.tone;
  const currentStage = finished ? null : STAGES[stageIdx];
  const step = `step ${stageIdx + 1} of ${STAGES.length}`;

  let chipTone: Tone, chipText: string;
  if (replaying) { chipTone = finished ? "ready" : "working"; chipText = finished ? "Finished · replay" : `${currentStage?.label} · ${step}`; }
  else if (finished) { chipTone = "ready"; chipText = `Finished · all ${STAGES.length} steps done`; }
  else if (r.active) { chipTone = "working"; chipText = `${currentStage?.label} · ${step}`; }
  else { chipTone = status.tone; chipText = `${status.label} · ${step}`; }

  const cursorEvent = replaying ? allEvents[allEvents.length - 1] : undefined;
  const spent = `${fmtUsd(r.spent_usd)} of ${fmtUsd(r.budget_usd)} spent`;
  const elapsed = replaying
    ? `replaying · ${fmtDuration(r.started_at, cursorEvent?.created_at)} into the recorded run`
    : r.active
      ? `about ${fmtDuration(r.started_at)} elapsed · ${done.length} of ${STAGES.length} steps done · ${spent}`
      : finished
        ? `took about ${fmtDuration(r.started_at, r.completed_at ?? allEvents[allEvents.length - 1]?.created_at)} · ${spent}`
        : `ran for about ${fmtDuration(r.started_at, r.completed_at ?? allEvents[allEvents.length - 1]?.created_at)} · ${done.length} of ${STAGES.length} steps done · ${spent}`;

  const canResume = !demo && !r.active && RESUMABLE.includes(r.status);
  const showError = !!r.error && !replaying;
  const readyCount = tasks.filter((t) => isReadyState(t.state)).length;
  const showReconnect = !demo && r.active && !live.connected && (everConnected || graceOver);

  // "Waiting on a slow step": nothing new for a while → say what the step does and how long it has run.
  const lastEventAt = parseTime(allEvents[allEvents.length - 1]?.created_at);
  const stageStartAt = parseTime(lastStageEvent?.created_at);
  const quiet = !replaying && r.active && currentStage && (Number.isNaN(lastEventAt) || now - lastEventAt > 20_000);

  // What TaskOS already tried, for the failure card.
  const repairs = allEvents.filter((e) => e.type === "task.repair").length;
  const tried = `TaskOS saved every finished step (${done.length} of ${STAGES.length} done)` +
    (repairs ? ` and made ${repairs} automatic fix${repairs === 1 ? "" : "es"} to tasks along the way.` : ".");

  const actions = (
    <>
      {demo && !replaying && (
        <TipWrap text="Watch the recorded run again from the start: the steps, the map and the feed move as they did. Nothing real runs.">
          <Button onClick={replay.start} disabled={!history.data?.length}><Play size={15} aria-hidden /> Replay run</Button>
        </TipWrap>
      )}
      {demo && replaying && (
        <>
          <TipWrap text={replay.playing ? "Freeze the replay where it is." : "Carry on playing the replay."}>
            <Button variant="secondary" onClick={replay.toggle}>
              {replay.playing ? <Pause size={15} aria-hidden /> : <Play size={15} aria-hidden />} {replay.playing ? "Pause" : "Continue"}
            </Button>
          </TipWrap>
          <TipWrap text="Skip to the end of the recorded run.">
            <Button variant="quiet" onClick={replay.stop}><SkipForward size={15} aria-hidden /> Show final</Button>
          </TipWrap>
        </>
      )}
      {!demo && r.active && (
        <TipWrap text="Saves progress so nothing is lost. Use Resume to continue.">
          <Button variant="danger" onClick={() => setConfirmStop(true)} disabled={cancel.isPending}><Square size={14} aria-hidden /> Stop</Button>
        </TipWrap>
      )}
      {canResume && !showError && (
        <TipWrap text="Pick up where you or a teammate left off. Progress was saved.">
          <Button onClick={() => resume.mutate()} disabled={resume.isPending}><RotateCcw size={15} aria-hidden /> {resume.isPending ? "Resuming…" : "Resume"}</Button>
        </TipWrap>
      )}
    </>
  );

  return (
    <div>
      <PageHeader
        title={demo ? "Demo run" : runTitle(r.started_at)}
        actions={actions}
      >
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <StatusChip tone={chipTone}>{chipText}</StatusChip>
          <span className="text-[13px] text-ink-muted">{elapsed}</span>
        </div>
      </PageHeader>

      <div className="space-y-3">
        {showReconnect && (
          <div role="status" className="flex items-center gap-2.5 rounded-lg border border-fixing/40 bg-fixing-soft px-3.5 py-2 text-[13px] text-ink">
            <WifiOff size={15} className="shrink-0 text-fixing" aria-hidden />
            Reconnecting… nothing is lost, the run continues in the background.
          </div>
        )}
        {showError && (
          <Notice tone={status.tone === "fixing" ? "fixing" : "problem"}
            title={`${status.tone === "fixing" ? "The run paused" : "The run stopped"}: ${r.error!.replace(/^(run paused|unexpected error):\s*/i, "").split(/(?<=\.)\s/)[0]}`}
            action={canResume ? (
              <TipWrap text="Pick up where you or a teammate left off. Progress was saved.">
                <Button onClick={() => resume.mutate()} disabled={resume.isPending}><RotateCcw size={15} aria-hidden /> {resume.isPending ? "Resuming…" : "Resume"}</Button>
              </TipWrap>
            ) : undefined}>
            <span className="block">What TaskOS already tried: {tried}</span>
            <span className="mt-1 block">
              Next step: fix the cause if you can, then press Resume to continue from step {stageIdx + 1}.{" "}
              {!showTechnical && <button type="button" className="font-medium text-accent hover:underline" onClick={toggleTechnical}>Show technical log</button>}
            </span>
          </Notice>
        )}
        <ErrorBox error={cancel.error || resume.error} />
        {resume.isSuccess && !r.active && <Notice tone="working" title="Resuming the run…">It continues from the last finished step.</Notice>}
        {finished && !showError && (
          <Notice tone="ready" title={`All done: ${readyCount} of ${r.n_tasks} tasks are ready.`}
            action={<Link to={`/runs/${runId}/submit`} className={buttonClass(demo ? "secondary" : "primary", "sm")}>Go to Submit <ChevronRight size={14} aria-hidden /></Link>}>
            {replaying ? "That was the whole recorded run." : <>Each task's page shows its seven checks. <Link to={`/runs/${runId}/tasks`} className="font-medium text-accent hover:underline">See all tasks</Link></>}
          </Notice>
        )}
        {quiet && currentStage && (
          <Notice tone="working" title={`Waiting on a slow step: ${currentStage.label}`}>
            {currentStage.explain}
            {!Number.isNaN(stageStartAt) && <> · this step has been running for {fmtDuration(new Date(stageStartAt).toISOString())}</>}
          </Notice>
        )}
      </div>

      <div className="mt-5">
        <StageTimeline done={done} current={currentStage?.id ?? null} currentTone={timelineTone} />
      </div>

      {tasks.length === 0 ? (
        <section className="dot-grid rounded-card border border-line p-6 shadow-card" aria-label="Factory map">
          <h2 className="font-hand text-xl text-ink">Factory map</h2>
          <p className="mt-2 max-w-xl text-[14px] text-ink-muted">
            {r.active || replaying
              ? `No tasks yet. They appear here at step 6, once five different ideas have been picked. Right now: ${currentStage?.explain ?? "starting up."}`
              : "This run has no tasks."}
          </p>
        </section>
      ) : (
        <FactoryMap tasks={tasks} runId={runId!} live={!demo && live.connected && r.active} />
      )}

      <section className="mt-7" aria-labelledby="feed-title">
        <div className="mb-2.5 flex items-center justify-between gap-3">
          <h2 id="feed-title" className="text-[15px] font-semibold text-ink">What's happening now</h2>
          <TipWrap text="The exact output, for coders and for debugging.">
            <Button variant="quiet" size="sm" onClick={toggleTechnical} aria-expanded={showTechnical}>
              {showTechnical ? "Hide technical log ‹" : "Show technical log ›"}
            </Button>
          </TipWrap>
        </div>
        {history.isLoading && !replaying ? <Loading>Loading what happened so far…</Loading> : <ActivityFeed events={allEvents} tasks={r.tasks ?? []} />}
        {showTechnical && <div className="mt-3"><TechnicalLog events={allEvents} /></div>}
      </section>

      <ConfirmDialog open={confirmStop} onOpenChange={setConfirmStop}
        title="Stop this run?" description="Progress is saved; you can resume later."
        cancelLabel="Keep running" confirmLabel={cancel.isPending ? "Stopping…" : "Stop run"}
        onConfirm={() => cancel.mutate()} busy={cancel.isPending} />
    </div>
  );
}
