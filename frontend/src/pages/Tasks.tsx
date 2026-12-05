/**
 * Tasks: every task of the run, each with its verdict in one line and its seven checks as dots.
 */
import { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { ApiError } from "../lib/api";
import { isDemo, useRun, useVariation } from "../lib/data";
import { categoryLabel } from "../lib/plain";
import { useUi } from "../lib/store";
import type { TaskSummary, VariationMatrix } from "../lib/types";
import { Card, EmptyState, ErrorBox, Loading, PageHeader, StatusChip, StatusDot, Tag, TaskStateChip, Tip } from "../components/ui";
import { buttonClass, isReadyState, sortTasks, taskChecks, taskVerdict } from "./parts/b-shared";

function TaskCard({ task, runId, all, variation, threshold }: {
  task: TaskSummary; runId: string; all: TaskSummary[]; variation?: VariationMatrix; threshold: number;
}) {
  const checks = taskChecks({ task, variation, tasks: all, mutationThreshold: threshold });
  const verdict = taskVerdict(task, checks, all);
  const to = `/runs/${runId}/tasks/${task.id}`;
  return (
    <Card className="flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-4">
      <div className="min-w-0 flex-1 basis-[280px]">
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-muted">
          <span className="font-semibold text-ink">Task {task.slot}</span>
          {task.category && <Tag accent>{categoryLabel(task.category)}</Tag>}
          <TaskStateChip state={task.state} />
        </div>
        <h2 className="mt-1.5 text-[15.5px] font-semibold leading-snug text-ink">
          <Link to={to} className="hover:text-accent hover:underline">{task.title}</Link>
        </h2>
        <p className="mt-1 text-[13.5px] text-ink-muted">
          <StatusChip tone={verdict.tone} className="mr-1.5 bg-transparent px-0">{verdict.text}</StatusChip>
        </p>
      </div>
      <div className="flex items-center gap-4">
        <ul className="flex items-center gap-1" aria-label={`The 7 checks for task ${task.slot}`}>
          {checks.map((c) => (
            <li key={c.id}>
              <Tip title={c.name} text={<>{c.status}: {c.detail}</>}>
                <span tabIndex={0} role="img" aria-label={`${c.name}: ${c.status}`} className="inline-flex rounded-full">
                  <StatusDot tone={c.tone} size={18} />
                </span>
              </Tip>
            </li>
          ))}
        </ul>
        <Tip text="See what this task asks for and how its checks went.">
          <Link to={to} className={buttonClass("secondary", "sm")} aria-label={`Open task ${task.slot}: ${task.title}`}>
            Open <ChevronRight size={14} aria-hidden />
          </Link>
        </Tip>
      </div>
    </Card>
  );
}

export default function Tasks() {
  const { runId } = useParams();
  const setLastRun = useUi((s) => s.setLastRun);
  useEffect(() => { if (runId) setLastRun(runId); }, [runId, setLastRun]);
  const run = useRun(runId);
  const variation = useVariation(runId);

  const header = <PageHeader title="Tasks" purpose="Every task in this run and whether it is ready to hand in." />;
  if (run.error) {
    const missing = run.error instanceof ApiError && run.error.status === 404;
    return (
      <div>
        {header}
        {missing
          ? <EmptyState title="We couldn't find this run." action={<Link to="/" className={buttonClass("primary")}>Go to Home</Link>}>The link may be old.</EmptyState>
          : <ErrorBox error={run.error} />}
      </div>
    );
  }
  const r = run.data;
  if (!r) return <div>{header}<Loading>Loading the tasks…</Loading></div>;

  const tasks = sortTasks(r.tasks ?? []);
  const ready = tasks.filter((t) => isReadyState(t.state)).length;
  const replaced = tasks.filter((t) => t.state === "REJECTED").length;
  const threshold = Number((r.settings as Record<string, unknown>)?.mutation_threshold ?? 0.8) || 0.8;
  const demo = isDemo(runId);

  return (
    <div>
      {header}
      {tasks.length === 0 ? (
        <EmptyState title="No tasks yet."
          action={<Link to={`/runs/${runId}`} className={buttonClass("primary")}>Watch the live run</Link>}>
          {r.active
            ? "Tasks appear here at step 6, once five different ideas have been picked."
            : "This run stopped before any task was built."}
        </EmptyState>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <p className="text-[15px] font-semibold text-ink">
              <span className={ready >= r.n_tasks ? "text-ready" : undefined}>{ready} of {r.n_tasks} ready</span>
            </p>
            <p className="text-[13px] text-ink-muted">
              {replaced > 0 && `${replaced} did not pass its checks. `}
              Hover a dot to see that check's result{demo ? " (recorded demo data)" : ""}.
            </p>
          </div>
          <ul className="space-y-3">
            {tasks.map((t) => (
              <li key={t.id}>
                <TaskCard task={t} runId={runId!} all={tasks} variation={variation.data} threshold={threshold} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
