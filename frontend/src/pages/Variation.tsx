import { useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useCandidates, useVariation } from "../lib/data";
import { Badge, Card, CardHeader, Empty, ErrorBox, Spinner, cn } from "../components/ui";

/** Sequential single hue (blue), stepped for the dark surface: low similarity recedes, high stands out. */
function cellColor(v: number) {
  const a = Math.min(1, Math.max(0, v));
  return `rgba(51, 140, 237, ${0.08 + a * 0.82})`;
}

function verdictTone(v: string) {
  return v === "selected" ? "good" : v === "reserve" ? "info" : v.startsWith("rejected") ? "bad" : "neutral";
}

export default function Variation() {
  const { runId } = useParams();
  const vm = useVariation(runId);
  const cands = useCandidates(runId);
  const [hover, setHover] = useState<string | null>(null);

  const idx = useMemo(() => {
    const m = new Map<string, NonNullable<typeof vm.data>["pairs"][number]>();
    vm.data?.pairs.forEach((p) => { m.set(`${p.a}|${p.b}`, p); m.set(`${p.b}|${p.a}`, p); });
    return m;
  }, [vm.data]);

  const rows = vm.data?.rows ?? [];
  const hp = hover ? idx.get(hover) : undefined;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-white">Variation matrix</h1>
        <p className="mt-1 text-sm text-slate-400">
          The five selected features must be substantively different: different behaviour, different acceptance criteria and,
          where possible, different code areas. Lower similarity is better.
        </p>
      </div>
      {vm.isLoading && <Spinner />}
      {vm.error ? <Empty>The variation matrix appears once the “Select 5” step has finished.</Empty> : null}
      {vm.data && (
        <div className="grid gap-4 xl:grid-cols-5">
          <Card className="xl:col-span-3">
            <CardHeader title="Behaviour similarity between selected features"
              subtitle={`Word-overlap (Jaccard) of the behaviour descriptions. Pairs above ${vm.data.threshold} would be rejected as too similar.`} />
            <div className="overflow-auto p-5">
              <table className="border-separate" style={{ borderSpacing: 2 }}>
                <thead>
                  <tr>
                    <th />
                    {rows.map((r, j) => <th key={r.candidate_id} className="w-16 pb-1 text-center text-[11px] font-normal text-slate-400">T{j + 1}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={r.candidate_id}>
                      <th className="max-w-[240px] truncate pr-3 text-left text-xs font-normal text-slate-300" title={r.title}>T{i + 1} · {r.title}</th>
                      {rows.map((c, j) => {
                        if (i === j) return <td key={c.candidate_id} className="h-12 w-16 rounded bg-slate-800/60 text-center text-[11px] text-slate-600">—</td>;
                        const p = idx.get(`${r.candidate_id}|${c.candidate_id}`);
                        const v = p?.behaviour_similarity ?? 0;
                        const key = `${r.candidate_id}|${c.candidate_id}`;
                        return (
                          <td key={c.candidate_id} onMouseEnter={() => setHover(key)} onMouseLeave={() => setHover(null)}
                            className={cn("h-12 w-16 cursor-default rounded text-center text-xs tabular-nums text-slate-100",
                              hover === key && "ring-2 ring-slate-200")}
                            style={{ background: cellColor(v / Math.max(vm.data!.threshold, 0.01)) }}>
                            {v.toFixed(2)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-4 flex items-center gap-3 text-[11px] text-slate-500">
                <span>0 (distinct)</span>
                <div className="h-2 w-40 rounded" style={{ background: `linear-gradient(to right, ${cellColor(0)}, ${cellColor(1)})` }} />
                <span>{vm.data.threshold} (rejection threshold)</span>
              </div>
              <div className="mt-4 min-h-[64px] rounded-md border border-slate-800 bg-slate-950 p-3 text-xs text-slate-400">
                {hp ? (
                  <div className="space-y-1">
                    <div>Behaviour similarity <b className="text-slate-200">{hp.behaviour_similarity.toFixed(2)}</b> · criteria similarity <b className="text-slate-200">{hp.criteria_similarity.toFixed(2)}</b></div>
                    <div>Shared files: {hp.file_overlap.length ? hp.file_overlap.join(", ") : "none"}</div>
                    <div>Shared symbols: {hp.symbol_overlap.length ? hp.symbol_overlap.join(", ") : "none"} · shared new API: {hp.api_overlap.length ? hp.api_overlap.join(", ") : "none"}</div>
                  </div>
                ) : "Hover a cell to see shared files, symbols and API between two features."}
              </div>
            </div>
          </Card>
          <Card className="xl:col-span-2">
            <CardHeader title="Selected features" />
            <ul className="divide-y divide-slate-800">
              {rows.map((r, i) => (
                <li key={r.candidate_id} className="px-5 py-3">
                  <div className="text-sm font-medium text-slate-100">T{i + 1} · {r.title}</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <Badge>{r.category.replace(/_/g, " ")}</Badge>
                    {r.files.map((f) => <Badge key={f} tone="info">{f.split("/").pop()}</Badge>)}
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-xs text-slate-400">{r.behaviour}</p>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader title="All ideas and filter decisions"
          subtitle="Bug fixes, out-of-scope ideas, near-duplicates and features that already exist upstream are rejected before any task is built." />
        <ErrorBox error={cands.error} />
        {cands.data && cands.data.length === 0 && <div className="p-5"><Empty>No ideas yet.</Empty></div>}
        {cands.data && cands.data.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr><th className="px-5 py-2 font-normal">#</th><th className="py-2 font-normal">Idea</th><th className="py-2 font-normal">Category</th>
                <th className="py-2 font-normal">Decision</th><th className="py-2 pr-5 font-normal">Reason</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {cands.data.map((c) => (
                <tr key={c.id} className="align-top text-slate-300">
                  <td className="px-5 py-2 tabular-nums text-slate-500">{c.ordinal}</td>
                  <td className="py-2 pr-4">{c.title}</td>
                  <td className="py-2 pr-4 text-slate-400">{c.category.replace(/_/g, " ")}</td>
                  <td className="py-2 pr-4"><Badge tone={verdictTone(c.verdict)}>{c.verdict.replace(/_/g, " ")}</Badge></td>
                  <td className="py-2 pr-5 text-xs text-slate-400">{c.reason ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
