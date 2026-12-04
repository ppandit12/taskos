import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, PlayCircle, ShieldCheck, Sparkles } from "lucide-react";
import { api } from "../lib/api";
import { DEMO_ID, fmtDuration, fmtUsd } from "../lib/data";
import { Badge, Button, Card, CardHeader, Empty, ErrorBox } from "../components/ui";

export function statusTone(status: string) {
  return status === "completed" ? "good" : status === "failed" ? "bad" : status === "running" ? "busy"
    : status === "paused" || status === "interrupted" || status === "cancelled" ? "warn" : "neutral";
}

const STEPS = [
  ["Pin", "Clone pallets/click and resolve the ref to a full 40-character commit SHA."],
  ["Baseline", "Run the original test suite in Docker. Stop if it is not green."],
  ["Ideate & filter", "Generate ~18 feature ideas, reject bug fixes and upstream leaks, keep 5 distinct ones."],
  ["Build & check", "Spec, hidden tests and reference solution, kept apart. NOP must score 0, Oracle must score 1, three times."],
  ["Harden", "Mutation score ≥ 80%, a second independent solver, upstream-leak check, automatic repair."],
  ["Package", "Harbor 0.25 task folders, checksums, HTML and JSON evidence report, a zip."],
];

export default function Welcome() {
  const nav = useNavigate();
  const runs = useQuery({ queryKey: ["runs"], queryFn: api.runs, refetchInterval: 8000 });
  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-gradient-to-br from-slate-900 to-slate-950 p-8">
        <Badge tone="info">Innodata Track 1 · Coding Task Factory</Badge>
        <h1 className="mt-3 text-3xl font-semibold text-white">Turn one repository into five verified feature-development tasks.</h1>
        <p className="mt-3 max-w-3xl text-slate-400">
          TaskOS reads <code className="text-slate-200">pallets/click</code> at a pinned commit, invents genuinely new features,
          writes the specification, hidden tests and reference solution, then proves each task with Harbor:
          the untouched repository must score 0, and the reference solution must score 1.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button onClick={() => nav("/new")}><Sparkles size={16} /> Start a real run</Button>
          <Button variant="secondary" onClick={() => nav(`/runs/${DEMO_ID}`)}><PlayCircle size={16} /> Open demo (simulated)</Button>
          <Button variant="ghost" onClick={() => nav("/setup")}><ShieldCheck size={16} /> Check my setup</Button>
        </div>
      </section>

      <section className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
        {STEPS.map(([t, d], i) => (
          <Card key={t} className="p-4">
            <div className="text-xs text-slate-500">Step {i + 1}</div>
            <div className="mt-1 font-medium text-slate-100">{t}</div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{d}</p>
          </Card>
        ))}
      </section>

      <Card>
        <CardHeader title="Recent runs" subtitle="Runs are stored locally in SQLite and can be resumed after a restart." />
        <div className="p-5">
          <ErrorBox error={runs.error} />
          {runs.data && runs.data.length === 0 && <Empty>No runs yet. Start one, or open the demo to see what a finished run looks like.</Empty>}
          {runs.data && runs.data.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr><th className="pb-2 font-normal">Run</th><th className="pb-2 font-normal">Repository</th><th className="pb-2 font-normal">Status</th>
                  <th className="pb-2 font-normal">Stage</th><th className="pb-2 font-normal">Accepted</th><th className="pb-2 font-normal">Cost</th>
                  <th className="pb-2 font-normal">Duration</th><th /></tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {runs.data.map((r) => (
                  <tr key={r.id} className="text-slate-300">
                    <td className="py-2.5 font-mono text-xs">{r.id}</td>
                    <td>{r.repository} <span className="text-slate-500">@ {r.ref}</span></td>
                    <td><Badge tone={statusTone(r.status)}>{r.status}</Badge></td>
                    <td className="text-slate-400">{r.stage_label}</td>
                    <td className="tabular-nums">{r.accepted}/{r.n_tasks}</td>
                    <td className="tabular-nums">{fmtUsd(r.spent_usd)}</td>
                    <td className="tabular-nums text-slate-400">{fmtDuration(r.started_at, r.completed_at)}</td>
                    <td className="text-right"><Link to={`/runs/${r.id}`} className="inline-flex items-center gap-1 text-blue-300 hover:text-blue-200">Open <ArrowRight size={14} /></Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>
    </div>
  );
}
