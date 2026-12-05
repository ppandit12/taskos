/**
 * Task page (blueprint Section 12, screen 5): "Is this task ready?" The verdict comes first, then
 * the seven checks (plain names, technical result underneath), then the files: the order a
 * reviewer asks questions in.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, RotateCw, Sparkles } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { fmtTime, isDemo, useRun, useTask, useValidation, useVariation } from "../lib/data";
import { TASK_STATE, categoryLabel, type Tone } from "../lib/plain";
import { useUi } from "../lib/store";
import type { TaskDetail, ValidationOut } from "../lib/types";
import { DiffView } from "../components/DiffView";
import {
  Button, Card, CardHeader, Code, CopyButton, Empty, EmptyState, ErrorBox, InfoTip, Loading, Notice, PageHeader,
  StatusChip, StatusDot, Tabs, Tag, cn,
} from "../components/ui";
import { Markdown } from "./parts/b-markdown";
import {
  DisabledTip, MAX_TRIES, TipWrap, buttonClass, capitalize, isReadyState, plainProblem, taskChecks, useElementWidth,
  type CheckResult,
} from "./parts/b-shared";

type TabId = "instructions" | "tests" | "answer" | "files" | "history";

const BANNER: Record<Tone, string> = {
  ready: "border-ready/30 bg-ready-soft", fixing: "border-fixing/30 bg-fixing-soft", problem: "border-problem/30 bg-problem-soft",
  working: "border-accent/25 bg-accent-soft", waiting: "border-line bg-waiting-soft",
};
const BANNER_TITLE: Record<Tone, string> = {
  ready: "text-ready", fixing: "text-fixing", problem: "text-problem", working: "text-accent", waiting: "text-ink",
};

const CHECK_TYPE: Record<string, string> = {
  precheck: "Quick check (in Docker)", structure: "Folder shape", nop: "Not already solved · Harbor NOP",
  oracle: "Answer key works · Harbor Oracle", mutation: "Tests catch wrong answers · mutation",
  second_solver: "Instructions are enough · second solver", regression: "Nothing else broke",
};

function verdictFor(t: TaskDetail, checks: CheckResult[], replaced: boolean): { tone: Tone; title: string; text: string } {
  const passed = checks.filter((c) => c.tone === "ready").length;
  const last = t.repairs[t.repairs.length - 1];
  const fixes = t.repairs.length || t.attempt;
  if (isReadyState(t.state)) {
    const head = passed === checks.length ? "It passed all 7 checks." : `It passed every check that ran (${passed} of 7).`;
    const tail = fixes === 0 ? " Nothing needed fixing." : ` It needed ${fixes} fix${fixes === 1 ? "" : "es"} first; see History.`;
    return { tone: "ready", title: "Ready to hand in", text: head + tail };
  }
  if (t.state === "REPAIRING") {
    const why = last ? plainProblem(last.reason) : t.status_note ? plainProblem(t.status_note) : null;
    return {
      tone: "fixing", title: `Being fixed · try ${Math.min(MAX_TRIES, Math.max(1, t.attempt))} of ${MAX_TRIES}`,
      text: why ? `${capitalize(why.problem)}. TaskOS is ${why.fix}, and leaves the rest as it is.` : TASK_STATE.REPAIRING.explain,
    };
  }
  if (t.state === "REJECTED") {
    const why = last ? plainProblem(last.reason) : null;
    const reason = why ? `${capitalize(why.problem)}.` : t.status_note ? `${t.status_note}.` : "It failed its checks too many times.";
    return { tone: "problem", title: "Not passed", text: `${reason}${fixes ? ` TaskOS tried ${fixes} fix${fixes === 1 ? "" : "es"}.` : ""}${replaced ? " A reserve idea took its place." : ""}` };
  }
  const s = TASK_STATE[t.state];
  return { tone: s.tone, title: t.state === "QUEUED" ? "Waiting for its turn" : `${s.label}…`, text: s.explain };
}

function CheckRow({ c }: { c: CheckResult }) {
  return (
    <li className="flex items-start gap-3 px-5 py-3">
      <span className="mt-0.5"><StatusDot tone={c.tone} /></span>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-medium text-ink">{c.name}</div>
        <div className="mt-0.5 text-[12.5px] leading-snug text-ink-muted">
          {c.tone !== "ready" && c.status !== c.detail && <span className="font-semibold">{c.status} · </span>}
          {c.detail}
        </div>
      </div>
      <InfoTip title={c.name} label={`About the check “${c.name}”`} side="left"
        text={<>{c.explain}<span className="mt-1 block text-[#C9C4BA]">{c.technical}</span><span className="mt-1 block">Result: {c.status.toLowerCase()} · {c.detail}</span></>} />
    </li>
  );
}

function ResultChip({ v }: { v: ValidationOut }) {
  const tone: Tone = v.status === "passed" ? "ready" : v.status === "failed" || v.status === "error" ? "problem" : v.status === "skipped" ? "waiting" : "working";
  const word = v.status === "passed" ? "Passed" : v.status === "failed" ? "Failed" : v.status === "error" ? "Crashed" : v.status === "skipped" ? "Skipped" : capitalize(v.status);
  const num = v.reward != null ? ` · reward ${v.reward.toFixed(2)}` : v.mutation_score != null ? ` · ${Math.round(v.mutation_score * 100)}% caught` : "";
  return <StatusChip tone={tone}>{word}{num}</StatusChip>;
}

function History({ t, vals, loading }: { t: TaskDetail; vals: ValidationOut[]; loading: boolean }) {
  const groups = useMemo(() => {
    const m = new Map<number, ValidationOut[]>();
    [...vals].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.run_index - b.run_index)
      .forEach((v) => m.set(v.attempt, [...(m.get(v.attempt) ?? []), v]));
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
  }, [vals]);
  const final = isReadyState(t.state) || t.state === "REJECTED";

  return (
    <div className="space-y-6">
      <section>
        <h3 className="mb-2 text-[14px] font-semibold text-ink">Fixes</h3>
        {t.repairs.length === 0 ? (
          <p className="text-[13.5px] text-ink-muted">{final ? "No fixes were needed. It was built right on the first try." : "No fixes so far."}</p>
        ) : (
          <ol className="space-y-2.5">
            {t.repairs.map((rp, i) => {
              const plain = plainProblem(rp.reason);
              return (
                <li key={i} className="rounded-lg border border-line bg-card px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusChip tone="fixing">Fix {rp.attempt} of {MAX_TRIES}</StatusChip>
                    <span className="text-xs text-ink-faint">{fmtTime(rp.created_at)}</span>
                  </div>
                  <p className="mt-1.5 text-[14px] text-ink"><span className="font-semibold">What was wrong:</span> {capitalize(plain.problem)}.</p>
                  <p className="mt-0.5 text-[14px] text-ink"><span className="font-semibold">What TaskOS did:</span> {rp.action}</p>
                  <p className="mt-1.5 break-words font-mono text-[11.5px] text-ink-faint">{rp.reason}</p>
                </li>
              );
            })}
          </ol>
        )}
      </section>
      <section>
        <h3 className="mb-2 text-[14px] font-semibold text-ink">Check runs</h3>
        {loading ? <Loading>Loading the check runs…</Loading> : groups.length === 0 ? (
          <p className="text-[13.5px] text-ink-muted">No checks have run yet.</p>
        ) : (
          <div className="space-y-4">
            {groups.map(([attempt, rows]) => (
              <div key={attempt} className="overflow-hidden rounded-lg border border-line">
                <div className="bg-paper px-3.5 py-2 text-[13px] font-semibold text-ink">{attempt === 0 ? "First build" : `After fix ${attempt}`}</div>
                <table className="w-full text-[13px]">
                  <thead className="sr-only"><tr><th>Time</th><th>Check</th><th>Result</th></tr></thead>
                  <tbody className="divide-y divide-line bg-card">
                    {rows.map((v) => (
                      <tr key={v.id}>
                        <td className="w-24 whitespace-nowrap px-3.5 py-2 tabular-nums text-ink-faint">{fmtTime(v.created_at)}</td>
                        <td className="py-2 pr-3 text-ink">
                          {CHECK_TYPE[v.check_type] ?? capitalize(v.check_type.replace(/_/g, " "))}
                          {(v.check_type === "nop" || v.check_type === "oracle") && <span className="text-ink-faint"> · run {v.run_index + 1}</span>}
                        </td>
                        <td className="py-2 pr-3.5 text-right"><ResultChip v={v} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default function Task() {
  const { runId, taskId } = useParams();
  const demo = isDemo(runId);
  const ask = useUi((s) => s.ask);
  const setLastRun = useUi((s) => s.setLastRun);
  useEffect(() => { if (runId) setLastRun(runId); }, [runId, setLastRun]);

  const task = useTask(runId, taskId);
  const vals = useValidation(runId, taskId);
  const run = useRun(runId);
  const variation = useVariation(runId);
  const qc = useQueryClient();
  const [tab, setTab] = useState<TabId>("instructions");
  const [showSolver, setShowSolver] = useState(false);
  const [gridRef, width] = useElementWidth<HTMLDivElement>();
  const reval = useMutation({
    mutationFn: () => api.revalidate(taskId!),
    onSuccess: () => { setTimeout(() => qc.invalidateQueries({ queryKey: ["validation", taskId] }), 4000); },
  });
  useEffect(() => { setTab("instructions"); reval.reset(); /* new task, fresh page */ }, [taskId]); // eslint-disable-line react-hooks/exhaustive-deps

  const tasksHref = `/runs/${runId}/tasks`;
  if (task.error) {
    const missing = task.error instanceof ApiError && task.error.status === 404;
    return (
      <div>
        <PageHeader eyebrow={<Link to={tasksHref} className="hover:text-accent hover:underline">Tasks</Link>} title="Task" />
        {missing
          ? <EmptyState title="We couldn't find this task." action={<Link to={tasksHref} className={buttonClass("primary")}>See all tasks</Link>}>The link may be old, or the task belongs to another run.</EmptyState>
          : <ErrorBox error={task.error} />}
      </div>
    );
  }
  const t = task.data;
  if (!t) {
    if (!task.isLoading && demo) {
      return <EmptyState title="We couldn't find this task." action={<Link to={tasksHref} className={buttonClass("primary")}>See all tasks</Link>}>The demo run has no task with this id.</EmptyState>;
    }
    return <Loading>Loading the task…</Loading>;
  }

  const r = run.data;
  const all = r?.tasks ?? [];
  const threshold = Number((r?.settings as Record<string, unknown> | undefined)?.mutation_threshold ?? 0.8) || 0.8;
  const checks = taskChecks({ task: t, p2pCount: t.files.pass_to_pass_count || undefined, variation: variation.data, tasks: all, mutationThreshold: threshold });
  const replaced = t.state === "REJECTED" && (/reserve/i.test(t.status_note ?? "") || all.some((o) => o.id !== t.id && o.slot === t.slot && o.state !== "REJECTED"));
  const verdict = verdictFor(t, checks, replaced);
  const fixes = t.repairs.length || t.attempt;
  const wide = width >= 880;
  const f = t.files;
  const repoName = r ? `${capitalize(r.repository)} ${r.ref}` : null;

  const checkAgain = demo ? (
    <DisabledTip text="Not available in the demo">
      <Button variant="secondary" size="sm" disabled><RotateCw size={14} aria-hidden /> Check again</Button>
    </DisabledTip>
  ) : !t.package_dir ? (
    <DisabledTip text="Available once this task has been packed.">
      <Button variant="secondary" size="sm" disabled><RotateCw size={14} aria-hidden /> Check again</Button>
    </DisabledTip>
  ) : (
    <TipWrap text="Get fresh proof, for example after a manual edit.">
      <Button variant="secondary" size="sm" onClick={() => reval.mutate()} disabled={reval.isPending}>
        <RotateCw size={14} aria-hidden className={reval.isPending ? "animate-spin" : undefined} /> Check again
      </Button>
    </TipWrap>
  );

  const tabs: { id: TabId; label: string }[] = [
    { id: "instructions", label: "Instructions" }, { id: "tests", label: "Hidden tests" }, { id: "answer", label: "Answer key" },
    { id: "files", label: "Files" }, { id: "history", label: "History" },
  ];

  return (
    <div>
      <PageHeader
        eyebrow={
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5">
            <Link to={tasksHref} className="hover:text-accent hover:underline">Tasks</Link>
            <span aria-hidden>›</span>
            <span aria-current="page">Task {t.slot}</span>
          </nav>
        }
        title={t.title}
        actions={
          <TipWrap text="Ask in your own words. Answers come from this run's saved events.">
            <Button variant="quiet" onClick={() => ask(`How did task ${t.slot} go?`)}><Sparkles size={15} aria-hidden /> Ask about this task</Button>
          </TipWrap>
        }
      >
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {t.category && <Tag accent>{categoryLabel(t.category)}</Tag>}
          {repoName && <Tag>{repoName}</Tag>}
          {fixes > 0 ? <Tag>Needed {fixes} fix{fixes === 1 ? "" : "es"}</Tag>
            : isReadyState(t.state) ? <Tag>Built on first try</Tag> : null}
        </div>
      </PageHeader>

      <div className={cn("flex flex-wrap items-center gap-3 rounded-card border px-4 py-3", BANNER[verdict.tone])} role={verdict.tone === "problem" ? "alert" : "status"}>
        <StatusDot tone={verdict.tone} size={26} />
        <div className="min-w-0 flex-1 basis-[240px]">
          <div className={cn("text-[15px] font-semibold", BANNER_TITLE[verdict.tone])}>{verdict.title}</div>
          <div className="text-[13.5px] text-ink">{verdict.text}</div>
        </div>
        {checkAgain}
      </div>

      <div className="mt-3 space-y-3">
        <ErrorBox error={reval.error} />
        {reval.isSuccess && (
          <Notice tone="working" title="Checking again…">
            Harbor's two checks (Not already solved, Answer key works) are running. New results appear under History and in the Live run feed.
          </Notice>
        )}
      </div>

      <div ref={gridRef} className={cn("mt-5 grid gap-5", wide ? "grid-cols-[minmax(300px,380px)_minmax(0,1fr)] items-start" : "grid-cols-1")}>
        <Card>
          <CardHeader title="The 7 checks" right={<span className="text-xs text-ink-faint">hover ⓘ for details</span>} />
          <ul className="divide-y divide-line">{checks.map((c) => <CheckRow key={c.id} c={c} />)}</ul>
        </Card>

        <div className="min-w-0">
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1"><Tabs<TabId> tabs={tabs} value={tab} onChange={setTab} /></div>
            <span className="mb-1.5"><InfoTip title="Tabs" text="Instructions is all the tested AI sees; the rest is hidden from it." /></span>
          </div>
          <div className="pt-4" role="tabpanel" aria-label={tabs.find((x) => x.id === tab)?.label}>
            {tab === "instructions" && (
              <>
                <p className="mb-2 flex items-center gap-1.5 text-[13px] text-ink-muted"><Eye size={14} aria-hidden /> The only part the AI being tested will see.</p>
                <Card className="p-5">
                  {f.instruction ? <Markdown text={f.instruction} previewBlocks={12} /> : <Empty>The instructions have not been written yet.</Empty>}
                </Card>
              </>
            )}
            {tab === "tests" && (
              <div className="space-y-4">
                <p className="text-[13px] text-ink-muted">The AI being tested never sees these. They were written from the instructions alone, without the answer key.</p>
                <div>
                  <h3 className="mb-1.5 text-[14px] font-semibold text-ink">
                    Tests that must go from failing to passing ({f.fail_to_pass.length})
                    <span className="ml-1 align-middle"><InfoTip title="Fail-to-pass tests" text="Each one fails on the untouched project and passes once the feature is built. Harbor calls these FAIL_TO_PASS." /></span>
                  </h3>
                  {f.fail_to_pass.length ? (
                    <ul className="max-h-48 overflow-auto rounded-lg border border-line bg-card px-3.5 py-2 font-mono text-[12px] leading-6 text-ink">
                      {f.fail_to_pass.map((n) => <li key={n} className="truncate" title={n}>{n}</li>)}
                    </ul>
                  ) : <Empty>No list yet. It is made during the checks.</Empty>}
                  {f.pass_to_pass_count > 0 && <p className="mt-1.5 text-[12.5px] text-ink-muted">Plus {f.pass_to_pass_count.toLocaleString()} existing Click tests that must keep passing.</p>}
                </div>
                <div>
                  <h3 className="mb-1.5 text-[14px] font-semibold text-ink">The hidden test file</h3>
                  <Code text={f.tests} />
                </div>
              </div>
            )}
            {tab === "answer" && (
              <div className="space-y-4">
                <p className="flex items-center gap-1.5 text-[13px] text-ink-muted">
                  Our own working version of the feature. It proves the task can be solved.
                  <InfoTip title="Reading the changes" text="Green lines were added, red lines removed." />
                </p>
                <DiffView patch={f.patch} />
                {f.second_solver_patch && (
                  <div>
                    <Button variant="quiet" size="sm" onClick={() => setShowSolver((v) => !v)} aria-expanded={showSolver}>
                      {showSolver ? "Hide the second AI's answer ‹" : "Show the second AI's answer ›"}
                    </Button>
                    {showSolver && (
                      <div className="mt-2 space-y-2">
                        <p className="text-[13px] text-ink-muted">A different AI built this from the instructions alone, without the tests or our answer key.</p>
                        <DiffView patch={f.second_solver_patch} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            {tab === "files" && (
              <div className="space-y-4">
                <div>
                  <h3 className="mb-1.5 text-[14px] font-semibold text-ink">Task folder</h3>
                  {t.package_dir ? (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-card px-3.5 py-2">
                      <code className="min-w-0 flex-1 break-all font-mono text-[12.5px] text-ink">{t.package_dir}</code>
                      <CopyButton text={t.package_dir} label="Copy path" />
                    </div>
                  ) : <p className="text-[13.5px] text-ink-muted">Not packed yet. The folder is written at step 7 (Pack), for tasks that passed.</p>}
                </div>
                <div>
                  <h3 className="mb-1.5 text-[14px] font-semibold text-ink">task.toml <span className="font-normal text-ink-muted">· the task's settings for Harbor</span></h3>
                  <Code text={f.task_toml} />
                </div>
                <div>
                  <h3 className="mb-1.5 text-[14px] font-semibold text-ink">environment/Dockerfile <span className="font-normal text-ink-muted">· the sealed box the tests run in</span></h3>
                  <Code text={f.dockerfile} />
                </div>
              </div>
            )}
            {tab === "history" && <History t={t} vals={vals.data ?? []} loading={vals.isLoading} />}
          </div>
        </div>
      </div>
    </div>
  );
}
