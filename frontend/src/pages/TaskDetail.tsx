import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, RefreshCw, XCircle } from "lucide-react";
import { api } from "../lib/api";
import { isDemo, useTask, useValidation } from "../lib/data";
import type { ValidationOut } from "../lib/types";
import { DiffView } from "../components/DiffView";
import { Badge, Button, Card, CardHeader, Code, Empty, ErrorBox, Spinner, Tabs } from "../components/ui";

type Tab = "overview" | "spec" | "tests" | "solution" | "validation" | "package" | "repairs";

function stateTone(s: string) {
  return s === "ACCEPTED" || s === "PACKAGED" ? "good" : s === "REJECTED" ? "bad" : s === "REPAIRING" ? "warn" : s === "QUEUED" ? "neutral" : "busy";
}

function LogViewer({ taskId, path, onClose }: { taskId: string; path: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ["log", taskId, path], queryFn: async () => {
    const res = await fetch(`/api/tasks/${taskId}/log?path=${encodeURIComponent(path)}`);
    if (!res.ok) throw new Error((await res.json()).detail ?? res.statusText);
    return res.json() as Promise<{ text?: string; files?: string[]; directory?: string }>;
  } });
  return (
    <Card className="mt-4">
      <CardHeader title="Log" subtitle={<code className="break-all">{path}</code>} right={<Button variant="ghost" onClick={onClose}>Close</Button>} />
      <div className="p-4">
        {q.isLoading && <Spinner />}
        <ErrorBox error={q.error} />
        {q.data?.text != null && <Code text={q.data.text} />}
        {q.data?.files && <Code text={q.data.files.join("\n")} />}
      </div>
    </Card>
  );
}

function ValidationTable({ rows, taskId, demo }: { rows: ValidationOut[]; taskId: string; demo: boolean }) {
  const [log, setLog] = useState<string | null>(null);
  const mutation = [...rows].reverse().find((r) => r.check_type === "mutation");
  if (!rows.length) return <Empty>No checks have run yet.</Empty>;
  return (
    <div className="space-y-4">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-slate-500">
          <tr><th className="pb-2 font-normal">Attempt</th><th className="pb-2 font-normal">Check</th><th className="pb-2 font-normal">Run</th>
            <th className="pb-2 font-normal">Result</th><th className="pb-2 font-normal">Reward / score</th><th className="pb-2 font-normal">Time</th><th /></tr>
        </thead>
        <tbody className="divide-y divide-slate-800">
          {rows.map((v) => (
            <tr key={v.id} className="text-slate-300">
              <td className="py-2 tabular-nums">{v.attempt}</td>
              <td>{v.check_type.replace(/_/g, " ")}</td>
              <td className="tabular-nums">{v.run_index + 1}</td>
              <td>{v.status === "passed" ? <span className="inline-flex items-center gap-1 text-emerald-300"><CheckCircle2 size={14} /> passed</span>
                : v.status === "failed" ? <span className="inline-flex items-center gap-1 text-rose-300"><XCircle size={14} /> failed</span>
                : <Badge>{v.status}</Badge>}</td>
              <td className="tabular-nums">{v.reward != null ? v.reward.toFixed(2) : v.mutation_score != null ? `${Math.round(v.mutation_score * 100)}%` : "—"}</td>
              <td className="tabular-nums text-slate-500">{v.duration_sec ? `${v.duration_sec.toFixed(0)}s` : ""}</td>
              <td className="text-right">{v.log_path && !demo && <button className="text-xs text-blue-300 hover:text-blue-200" onClick={() => setLog(v.log_path)}>view log</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {log && <LogViewer taskId={taskId} path={log} onClose={() => setLog(null)} />}
      {mutation?.details?.mutants && (
        <Card>
          <CardHeader title={`Mutants (${mutation.details.mutants.length})`} subtitle="Each mutant changes one line the solution added. A good test suite fails on (kills) the mutant." />
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-xs">
              <tbody className="divide-y divide-slate-800">
                {mutation.details.mutants.map((m: any, i: number) => (
                  <tr key={i}>
                    <td className="px-4 py-1.5 font-mono text-slate-500">{m.path}:{m.line}</td>
                    <td className="text-slate-400">{m.operator}</td>
                    <td className="font-mono text-slate-300"><span className="text-rose-300/80">{m.original}</span> → <span className="text-emerald-300/80">{m.mutated}</span></td>
                    <td className="pr-4 text-right">{m.killed ? <Badge tone="good">killed</Badge> : <Badge tone="bad">survived</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

export default function TaskDetail() {
  const { runId, taskId } = useParams();
  const demo = isDemo(runId);
  const task = useTask(runId, taskId);
  const vals = useValidation(runId, taskId);
  const [tab, setTab] = useState<Tab>("overview");
  const reval = useMutation({ mutationFn: () => api.revalidate(taskId!) });

  if (task.error) return <ErrorBox error={task.error} />;
  const t = task.data;
  if (!t) return <div className="flex items-center gap-2 text-slate-400"><Spinner /> Loading task…</div>;
  const c = t.candidate || {};
  const g = t.gate || {};

  return (
    <div className="space-y-5">
      <Link to={`/runs/${runId}`} className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-slate-200"><ArrowLeft size={14} /> Back to board</Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500">Task {t.slot} {t.category && <Badge>{t.category.replace(/_/g, " ")}</Badge>}</div>
          <h1 className="mt-1 text-2xl font-semibold text-white">{t.title}</h1>
          <div className="mt-2 flex items-center gap-2">
            <Badge tone={stateTone(t.state)}>{t.label}</Badge>
            {t.attempt > 0 && <Badge tone="warn">{t.attempt} repair attempt{t.attempt > 1 ? "s" : ""}</Badge>}
            {t.status_note && <span className="text-sm text-slate-400">{t.status_note}</span>}
          </div>
        </div>
        {!demo && t.package_dir && (
          <Button variant="secondary" onClick={() => reval.mutate()} disabled={reval.isPending || reval.isSuccess}>
            <RefreshCw size={15} /> {reval.isSuccess ? "Re-validation started" : "Re-run Harbor checks"}
          </Button>
        )}
      </div>
      <ErrorBox error={reval.error} />

      <Tabs<Tab> value={tab} onChange={setTab} tabs={[
        { id: "overview", label: "Overview" }, { id: "spec", label: "Specification" }, { id: "tests", label: "Hidden tests" },
        { id: "solution", label: "Solution diff" }, { id: "validation", label: "Validation" }, { id: "package", label: "Package" },
        { id: "repairs", label: `Repairs (${t.repairs.length})` },
      ]} />

      {tab === "overview" && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader title="Feature idea" />
            <div className="space-y-4 p-5 text-sm">
              <p className="leading-relaxed text-slate-300">{c.behaviour ?? c.summary ?? "—"}</p>
              {Array.isArray(c.acceptance_criteria) && (
                <div>
                  <div className="mb-1.5 text-xs uppercase tracking-wide text-slate-500">Acceptance criteria</div>
                  <ul className="list-disc space-y-1 pl-5 text-slate-300">{c.acceptance_criteria.map((a: string, i: number) => <li key={i}>{a}</li>)}</ul>
                </div>
              )}
              {Array.isArray(c.new_api) && c.new_api.length > 0 && (
                <div className="flex flex-wrap gap-1.5">{c.new_api.map((a: string) => <code key={a} className="rounded bg-slate-800 px-1.5 py-0.5 text-xs text-slate-200">{a}</code>)}</div>
              )}
            </div>
          </Card>
          <Card>
            <CardHeader title="Quality gates" />
            <dl className="divide-y divide-slate-800 text-sm">
              {[
                ["NOP (unchanged repo)", g.nop_rewards?.map((x) => x ?? "–").join(" · "), "must be 0"],
                ["Oracle (reference)", g.oracle_rewards?.map((x) => x ?? "–").join(" · "), "must be 1"],
                ["Mutation score", g.mutation_score != null ? `${Math.round(g.mutation_score * 100)}%` : undefined, "≥ 80%"],
                ["Fail-to-pass tests", g.precheck?.f2p ?? t.files.fail_to_pass.length ?? undefined, "≥ 5"],
                ["Regression tests", t.files.pass_to_pass_count || undefined, "must stay green"],
                ["Second solver", g.second_solver_review, "spec is sufficient"],
                ["Upstream leak", g.upstream_leak, "not already upstream"],
              ].map(([k, v, h]) => (
                <div key={k as string} className="flex items-start justify-between gap-3 px-5 py-2.5">
                  <dt><div className="text-slate-300">{k}</div><div className="text-[11px] text-slate-500">{h}</div></dt>
                  <dd className="text-right tabular-nums text-slate-100">{v ?? <span className="text-slate-600">—</span>}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      )}
      {tab === "spec" && <Code text={t.files.instruction} className="whitespace-pre-wrap text-[13px]" />}
      {tab === "tests" && (
        <div className="space-y-3">
          <p className="text-sm text-slate-400">The solver never sees these. They are written from the specification only, without the solution.</p>
          <Code text={t.files.tests} />
        </div>
      )}
      {tab === "solution" && (
        <div className="space-y-4">
          <DiffView patch={t.files.patch} />
          {t.files.second_solver_patch && (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-slate-200">Second solver's independent patch</h3>
              <DiffView patch={t.files.second_solver_patch} />
            </div>
          )}
        </div>
      )}
      {tab === "validation" && (vals.isLoading ? <Spinner /> : <ValidationTable rows={vals.data ?? []} taskId={t.id} demo={demo} />)}
      {tab === "package" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div><h3 className="mb-2 text-sm font-semibold text-slate-200">task.toml</h3><Code text={t.files.task_toml} /></div>
          <div><h3 className="mb-2 text-sm font-semibold text-slate-200">environment/Dockerfile</h3><Code text={t.files.dockerfile} /></div>
          <div className="lg:col-span-2">
            <h3 className="mb-2 text-sm font-semibold text-slate-200">FAIL_TO_PASS ({t.files.fail_to_pass.length}) · PASS_TO_PASS ({t.files.pass_to_pass_count})</h3>
            <Code text={t.files.fail_to_pass.join("\n") || null} />
          </div>
          {t.package_dir && <p className="text-xs text-slate-500 lg:col-span-2">Folder: <code>{t.package_dir}</code></p>}
        </div>
      )}
      {tab === "repairs" && (
        t.repairs.length === 0 ? <Empty>No repairs were needed.</Empty> : (
          <ol className="space-y-3">
            {t.repairs.map((rp, i) => (
              <Card key={i} className="p-4">
                <div className="text-xs text-slate-500">Repair attempt {rp.attempt}</div>
                <div className="mt-1 text-sm text-slate-200"><span className="text-amber-300">Why:</span> {rp.reason}</div>
                <div className="mt-1 text-sm text-slate-300"><span className="text-sky-300">Action:</span> {rp.action}</div>
              </Card>
            ))}
          </ol>
        )
      )}
    </div>
  );
}
