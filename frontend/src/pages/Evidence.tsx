import { Link, useParams } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CheckCircle2, Download, FileJson, FileText, XCircle } from "lucide-react";
import { api } from "../lib/api";
import { fmtDuration, fmtUsd, isDemo, useRun } from "../lib/data";
import type { TaskSummary } from "../lib/types";
import { Badge, Card, CardHeader, Empty, ErrorBox, Spinner, Stat } from "../components/ui";

const BLUE = "#338ced"; // single-series hue, dark-surface step
const INK = "#94a3b8";
const GRID = "#1e293b";

function Check({ ok, label }: { ok: boolean | null; label: string }) {
  if (ok == null) return <span className="text-slate-600">—</span>;
  return ok
    ? <span className="inline-flex items-center gap-1 text-emerald-300"><CheckCircle2 size={13} /> {label}</span>
    : <span className="inline-flex items-center gap-1 text-rose-300"><XCircle size={13} /> {label}</span>;
}

function gateRow(t: TaskSummary) {
  const g = t.gate || {};
  const nop = g.nop_rewards?.length ? g.nop_rewards.every((r) => r === 0) : null;
  const oracle = g.oracle_rewards?.length ? g.oracle_rewards.every((r) => r === 1) : null;
  const mut = g.mutation_score != null ? g.mutation_score >= 0.8 : null;
  return { nop, oracle, mut };
}

function ChartTip({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-200 shadow-lg">
      <div className="font-medium">{d.full}</div>
      <div className="mt-0.5 text-slate-400">Mutation score <b className="text-slate-100">{d.score}%</b>{d.killed != null && ` · ${d.killed}/${d.total} mutants killed`}</div>
    </div>
  );
}

export default function Evidence() {
  const { runId } = useParams();
  const demo = isDemo(runId);
  const run = useRun(runId);
  if (run.error) return <ErrorBox error={run.error} />;
  const r = run.data;
  if (!r) return <div className="flex items-center gap-2 text-slate-400"><Spinner /> Loading…</div>;

  const accepted = r.tasks.filter((t) => t.state === "ACCEPTED" || t.state === "PACKAGED");
  const scored = r.tasks.filter((t) => t.gate?.mutation_score != null);
  const chart = scored.map((t) => ({
    name: `T${t.slot}`, full: t.title, score: Math.round((t.gate.mutation_score ?? 0) * 100),
    killed: t.gate.mutation?.killed, total: t.gate.mutation?.total,
  }));
  const meanMut = scored.length ? Math.round(scored.reduce((a, t) => a + (t.gate.mutation_score ?? 0), 0) / scored.length * 100) : null;
  const f2p = r.tasks.reduce((a, t) => a + (t.gate?.precheck?.f2p ?? 0), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white">Evidence & export</h1>
          <p className="mt-1 text-sm text-slate-400">{r.repository} @ <code className="text-slate-300">{r.base_commit ?? r.ref}</code></p>
        </div>
        {demo ? (
          <Badge tone="warn">Demo: exports are produced by real runs only</Badge>
        ) : (
          <div className="flex flex-wrap gap-2">
            <a className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-slate-800 px-3.5 py-2 text-sm text-slate-100 hover:bg-slate-700" href={api.reportUrl(r.id, "html")} target="_blank" rel="noreferrer"><FileText size={15} /> HTML report</a>
            <a className="inline-flex items-center gap-2 rounded-md border border-slate-700 bg-slate-800 px-3.5 py-2 text-sm text-slate-100 hover:bg-slate-700" href={api.reportUrl(r.id, "json")} target="_blank" rel="noreferrer"><FileJson size={15} /> JSON report</a>
            <a className="inline-flex items-center gap-2 rounded-md bg-blue-500 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-400" href={api.exportUrl(r.id)}><Download size={15} /> Download task packages (.zip)</a>
          </div>
        )}
      </div>

      <Card className="grid grid-cols-2 gap-4 p-5 md:grid-cols-5">
        <Stat label="Tasks accepted" value={`${accepted.length} / ${r.n_tasks}`} />
        <Stat label="Mean mutation score" value={meanMut != null ? `${meanMut}%` : "—"} hint="gate ≥ 80% per task" />
        <Stat label="Fail-to-pass tests" value={f2p || "—"} hint="across all tasks" />
        <Stat label="Model spend" value={fmtUsd(r.spent_usd)} hint={`of ${fmtUsd(r.budget_usd)} budget`} />
        <Stat label="Wall time" value={fmtDuration(r.started_at, r.completed_at)} />
      </Card>

      <Card>
        <CardHeader title="Quality gates per task" subtitle="A task is accepted only when every gate passes on every repeat." />
        {r.tasks.length === 0 ? <div className="p-5"><Empty>No tasks yet.</Empty></div> : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr><th className="px-5 py-2 font-normal">Task</th><th className="py-2 font-normal">Result</th><th className="py-2 font-normal">NOP = 0</th>
                <th className="py-2 font-normal">Oracle = 1</th><th className="py-2 font-normal">Mutation ≥ 80%</th><th className="py-2 font-normal">Second solver</th>
                <th className="py-2 font-normal">Upstream</th><th className="py-2 pr-5 font-normal">Repairs</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {r.tasks.map((t) => {
                const g = gateRow(t);
                const ok = t.state === "ACCEPTED" || t.state === "PACKAGED";
                return (
                  <tr key={t.id} className="text-slate-300">
                    <td className="px-5 py-2.5"><Link className="hover:text-blue-300" to={`/runs/${r.id}/tasks/${t.id}`}>T{t.slot} · {t.title}</Link></td>
                    <td><Badge tone={ok ? "good" : t.state === "REJECTED" ? "bad" : "neutral"}>{t.label}</Badge></td>
                    <td><Check ok={g.nop} label={t.gate.nop_rewards?.join(" · ") ?? ""} /></td>
                    <td><Check ok={g.oracle} label={t.gate.oracle_rewards?.join(" · ") ?? ""} /></td>
                    <td><Check ok={g.mut} label={t.gate.mutation_score != null ? `${Math.round(t.gate.mutation_score * 100)}%` : ""} /></td>
                    <td className="text-xs text-slate-400">{t.gate.second_solver_review ?? "—"}</td>
                    <td className="text-xs text-slate-400">{t.gate.upstream_leak?.replace(/_/g, " ") ?? "—"}</td>
                    <td className="pr-5 tabular-nums">{t.attempt}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      <Card>
        <CardHeader title="Mutation score by task" subtitle="Share of mutants (one-line changes to the solution) that the hidden tests detect. Dashed line: 80% gate." />
        <div className="p-5">
          {chart.length === 0 ? <Empty>No mutation results yet.</Empty> : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chart} margin={{ top: 8, right: 16, bottom: 0, left: -12 }} barCategoryGap="30%">
                  <CartesianGrid vertical={false} stroke={GRID} />
                  <XAxis dataKey="name" tick={{ fill: INK, fontSize: 12 }} axisLine={{ stroke: GRID }} tickLine={false} />
                  <YAxis domain={[0, 100]} ticks={[0, 20, 40, 60, 80, 100]} tickFormatter={(v) => `${v}%`} tick={{ fill: INK, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <ReferenceLine y={80} stroke="#cbd5e1" strokeDasharray="4 4" label={{ value: "gate 80%", fill: INK, fontSize: 11, position: "insideTopRight" }} />
                  <Tooltip content={<ChartTip />} cursor={{ fill: "rgba(148,163,184,0.08)" }} />
                  <Bar dataKey="score" fill={BLUE} radius={[4, 4, 0, 0]} maxBarSize={48} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </Card>

      {!demo && (
        <Card>
          <CardHeader title="What the export contains" />
          <ul className="list-disc space-y-1 px-10 py-4 text-sm text-slate-400">
            <li><code>output/{r.id}/task_00N_slug/</code>: Harbor 0.25 task folders (instruction.md, task.toml, environment/, solution/, tests/).</li>
            <li><code>validation_report.json</code> in every task folder, with rewards, mutation results and SHA-256 checksums.</li>
            <li><code>reports/{r.id}/report.html</code> and <code>report.json</code>: the evidence report for judges.</li>
            <li><code>output/{r.id}.zip</code>: everything above in one archive.</li>
          </ul>
        </Card>
      )}
    </div>
  );
}
