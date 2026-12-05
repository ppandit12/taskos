import { Fragment, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, Check, Play, Plus } from "lucide-react";
import { api } from "../lib/api";
import { DEMO_ID, fmtUsd } from "../lib/data";
import { STAGES, runStatus, runTitle } from "../lib/plain";
import { useUi } from "../lib/store";
import type { RunSummary, SystemCheck } from "../lib/types";
import { Card, EmptyState, Notice, PageHeader, Spinner, StatusChip, Tip, cn } from "../components/ui";
import { RoughBox, SketchArrow } from "../components/Sketch";
import { EngineNotice, buttonClass, errorText, isUnreachable, repoName } from "./parts/a-kit";
import { SHORT_NAME } from "./parts/a-checks";

const RESUMABLE = new Set(["paused", "interrupted", "failed", "cancelled"]);
const OPEN_TIP = "Pick up where you or a teammate left off. Progress was saved.";

const HOW_IT_WORKS: { lines: [string, string]; fill?: string }[] = [
  { lines: ["Read the", "real project"] },
  { lines: ["Invent new", "features"] },
  { lines: ["Write the", "exercise"] },
  { lines: ["Prove it's", "fair ✓"], fill: "#E5F2EA" },
  { lines: ["Pack it", "for judges"] },
];

function joinNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/* ---------------------------------------------------------------- choice cards */
function ChoiceCard({ icon, iconClass, title, highlight, children, action }: {
  icon: ReactNode; iconClass: string; title: string; highlight?: boolean; children: ReactNode; action: ReactNode;
}) {
  return (
    <Card className={cn("flex flex-col p-5", highlight && "border-[1.5px] border-accent")}>
      <div className="flex items-center gap-3">
        <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full", iconClass)} aria-hidden>{icon}</span>
        <h2 className="text-[16px] font-semibold text-ink">{title}</h2>
      </div>
      <div className="mt-3 flex-1 text-[13.5px] leading-relaxed text-ink-muted">{children}</div>
      <div className="mt-4">{action}</div>
    </Card>
  );
}

function SetupCard({ checks, loading, error }: { checks?: SystemCheck[]; loading: boolean; error: unknown }) {
  const total = checks?.length ?? 0;
  const ok = checks?.filter((c) => c.ok).length ?? 0;
  const blockers = checks?.filter((c) => !c.ok && c.required) ?? [];
  const optional = checks?.filter((c) => !c.ok && !c.required) ?? [];
  const ready = !!checks && blockers.length === 0;

  let summary: ReactNode;
  if (loading) summary = <span className="inline-flex items-center gap-2"><Spinner /> Checking your computer… this takes a few seconds.</span>;
  else if (error) summary = "We couldn't check right now. Open the setup page to try again.";
  else if (blockers.length) {
    const names = blockers.map((c) => SHORT_NAME[c.key] ?? c.label);
    summary = `${joinNames(names)} ${names.length === 1 ? "needs" : "need"} you.`;
  } else if (optional.length) summary = "Ready for a real run. One optional item is missing.";
  else summary = "Everything is ready for a real run.";

  return (
    <ChoiceCard title="Check my computer"
      icon={ready ? <Check size={17} strokeWidth={3} /> : <AlertTriangle size={16} strokeWidth={2.5} />}
      iconClass={ready ? "bg-ready-soft text-ready" : checks ? "bg-fixing-soft text-fixing" : "bg-waiting-soft text-ink-muted"}
      action={
        <Tip text="See what TaskOS needs on this computer, and how to fix anything missing.">
          <Link to="/setup" className={buttonClass("secondary")}>Fix setup</Link>
        </Tip>
      }>
      {checks && (
        <StatusChip tone={ready ? "ready" : "fixing"} className="mb-2">{ok} of {total} ready</StatusChip>
      )}
      <p aria-live="polite">{summary}</p>
    </ChoiceCard>
  );
}

/* ---------------------------------------------------------------- how it works */
function HowItWorks() {
  return (
    <section aria-labelledby="how-title" className="mt-8">
      <h2 id="how-title" className="text-[15px] font-semibold text-ink">
        How it works <span className="ml-1 font-normal text-ink-muted">— the whole idea in five steps</span>
      </h2>
      <ol className="mt-3 flex flex-wrap items-center gap-x-1 gap-y-3">
        {HOW_IT_WORKS.map((s, i) => (
          <Fragment key={s.lines.join(" ")}>
            {i > 0 && <li aria-hidden className="flex items-center"><SketchArrow width={28} seed={i + 4} /></li>}
            <li className="w-[140px]">
              <RoughBox seed={i + 11} fill={s.fill ?? "#FFFFFF"} className="h-[64px]">
                <div className="flex h-[64px] flex-col items-center justify-center px-2 text-center font-hand text-[15px] leading-tight text-ink">
                  <span className="sr-only">Step {i + 1}: </span>
                  <span>{s.lines[0]}</span><span>{s.lines[1]}</span>
                </div>
              </RoughBox>
            </li>
          </Fragment>
        ))}
      </ol>
    </section>
  );
}

/* ---------------------------------------------------------------- recent runs */
function stepOf(r: RunSummary) {
  const i = STAGES.findIndex((s) => s.id === r.stage);
  return i >= 0 ? i + 1 : Math.min(STAGES.length, r.completed_stages.length + 1);
}

function RunRow({ run, onResume, resuming }: { run: RunSummary; onResume: (id: string) => void; resuming: boolean }) {
  const st = runStatus(run.status);
  const resumable = RESUMABLE.has(run.status) && !run.active;
  const project = `${repoName(run.repository)} ${run.ref}`;
  let detail = `${project} · ${run.n_tasks} tasks · ${fmtUsd(run.spent_usd)}`;
  if (resumable) detail += ` · stopped at step ${stepOf(run)} of ${STAGES.length} · progress saved`;
  else if (run.status === "running" || run.status === "queued") {
    const stage = STAGES.find((s) => s.id === run.stage);
    detail += ` · step ${stepOf(run)} of ${STAGES.length}${stage ? `: ${stage.label.toLowerCase()}` : ""}`;
  }
  const done = run.status === "completed";
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card border border-line bg-card px-4 py-3 shadow-card">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-ink">{runTitle(run.started_at)}</div>
        <div className="mt-0.5 text-[13px] text-ink-muted">{detail}</div>
      </div>
      <div className="flex items-center gap-2">
        {done
          ? <StatusChip tone={run.accepted >= run.n_tasks ? "ready" : "fixing"}>{run.accepted} of {run.n_tasks} ready</StatusChip>
          : <>
              <StatusChip tone={st.tone}>{st.label}</StatusChip>
              {run.accepted > 0 && <span className="text-xs text-ink-muted">{run.accepted} of {run.n_tasks} ready</span>}
            </>}
      </div>
      <div className="w-24 text-right">
        {resumable ? (
          <Tip text={OPEN_TIP}>
            <button type="button" disabled={resuming} onClick={() => onResume(run.id)}
              className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-sm font-semibold text-accent hover:bg-accent-soft disabled:opacity-60">
              {resuming && <Spinner />} Resume →
            </button>
          </Tip>
        ) : (
          <Tip text={OPEN_TIP}>
            <Link to={`/runs/${run.id}`} className="rounded-md px-1.5 py-1 text-sm font-semibold text-accent hover:bg-accent-soft">Open →</Link>
          </Tip>
        )}
      </div>
    </li>
  );
}

function RecentRuns() {
  const nav = useNavigate();
  const setLastRun = useUi((s) => s.setLastRun);
  const runs = useQuery({
    queryKey: ["runs"], queryFn: api.runs,
    refetchInterval: (q) => (q.state.data?.some((r) => r.active) ? 8000 : false),
  });
  const resume = useMutation({
    mutationFn: (id: string) => api.resume(id),
    onSuccess: (r) => { setLastRun(r.id); nav(`/runs/${r.id}`); },
  });

  return (
    <section aria-labelledby="runs-title" className="mt-8">
      <h2 id="runs-title" className="mb-3 text-[15px] font-semibold text-ink">Recent runs</h2>
      {runs.isLoading && (
        <div className="flex items-center gap-2 rounded-card border border-line bg-card px-4 py-4 text-sm text-ink-muted"><Spinner /> Looking for your runs…</div>
      )}
      {runs.error ? (
        isUnreachable(runs.error)
          ? <EngineNotice what="Your runs are saved on this computer, but the engine that reads them isn't answering. The demo needs it too." />
          : <Notice tone="problem" title="We couldn't load your runs.">{errorText(runs.error)}</Notice>
      ) : null}
      {resume.error ? (
        <div className="mb-3">
          <Notice tone="problem" title="That run couldn't be resumed.">
            {errorText(resume.error)} Open it to see what happened, or check your computer on the setup page.
          </Notice>
        </div>
      ) : null}
      {runs.data && runs.data.length === 0 && (
        <EmptyState title="You haven't built any tasks yet."
          action={<>
            <Tip text="Build five new practice tasks from the Click project.">
              <Link to="/new" className={buttonClass("secondary")}>Start a run</Link>
            </Tip>
            <Tip text="Look around safely. Nothing real runs and nothing costs money.">
              <Link to={`/runs/${DEMO_ID}`} className={buttonClass("quiet")}>Watch the demo first</Link>
            </Tip>
          </>}>
          A run reads the Click project, invents five new features and turns each into a checked practice task.
        </EmptyState>
      )}
      {runs.data && runs.data.length > 0 && (
        <ul className="space-y-2">
          {runs.data.slice(0, 8).map((r) => (
            <RunRow key={r.id} run={r} onResume={(id) => resume.mutate(id)} resuming={resume.isPending && resume.variables === r.id} />
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- page */
export default function Home() {
  const system = useQuery({ queryKey: ["system"], queryFn: api.systemCheck, staleTime: 60_000, retry: false });
  return (
    <div>
      <PageHeader eyebrow="Welcome back" title="What would you like to do?"
        purpose="TaskOS builds practice coding exercises for AI assistants and proves each one is fair." />

      <div className="grid gap-4 md:grid-cols-3">
        <ChoiceCard highlight title="Build new tasks" icon={<Plus size={18} strokeWidth={2.5} />} iconClass="bg-accent-soft text-accent"
          action={
            <Tip text="Build five new practice tasks from the Click project.">
              <Link to="/new" className={buttonClass("primary")}>Start a run</Link>
            </Tip>
          }>
          Creates 5 new exercises from the Click project. About 40 minutes.
        </ChoiceCard>

        <ChoiceCard title="Watch a demo" icon={<Play size={15} strokeWidth={2.5} />} iconClass="bg-waiting-soft text-ink"
          action={
            <Tip text="Look around safely. Nothing real runs and nothing costs money.">
              <Link to={`/runs/${DEMO_ID}`} className={buttonClass("secondary")}>Open demo</Link>
            </Tip>
          }>
          A recorded run you can click through. Nothing real happens.
        </ChoiceCard>

        <SetupCard checks={system.data} loading={system.isLoading} error={system.error} />
      </div>

      <HowItWorks />
      <RecentRuns />
    </div>
  );
}
