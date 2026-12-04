import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, Copy, RefreshCw, XCircle, MinusCircle } from "lucide-react";
import { api } from "../lib/api";
import { Badge, Button, Card, CardHeader, ErrorBox, Spinner } from "../components/ui";

export default function Setup() {
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["system"], queryFn: api.systemCheck });
  const ready = q.data?.every((c) => c.ok || !c.required);
  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-white">Setup check</h1>
          <p className="mt-1 text-sm text-slate-400">The same checks as <code className="text-slate-200">taskos doctor</code>. Each failure shows the command that fixes it.</p>
        </div>
        <Button variant="secondary" onClick={() => q.refetch()} disabled={q.isFetching}>
          {q.isFetching ? <Spinner /> : <RefreshCw size={15} />} Retry
        </Button>
      </div>
      <ErrorBox error={q.error} />
      {q.data && (
        <div className={`rounded-lg border px-5 py-4 text-sm ${ready ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-amber-500/30 bg-amber-500/10 text-amber-200"}`}>
          {ready ? "Everything required is in place. You can start a real run." :
            "Some required tools are missing. Fix them below and press Retry. You can still explore the demo meanwhile."}
        </div>
      )}
      <Card>
        <CardHeader title="Requirements" />
        <ul className="divide-y divide-slate-800">
          {q.isLoading && <li className="flex items-center gap-2 px-5 py-4 text-slate-400"><Spinner /> Checking…</li>}
          {q.data?.map((c) => (
            <li key={c.key} className="flex items-start gap-4 px-5 py-4">
              {c.ok ? <CheckCircle2 className="mt-0.5 text-emerald-400" size={18} /> :
                c.required ? <XCircle className="mt-0.5 text-rose-400" size={18} /> : <MinusCircle className="mt-0.5 text-slate-500" size={18} />}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-slate-100">{c.label}</span>
                  {!c.required && <Badge>optional</Badge>}
                </div>
                <div className="mt-0.5 break-words text-sm text-slate-400">{c.detail}</div>
                {!c.ok && c.fix && (
                  <div className="mt-2 flex items-start gap-2">
                    <pre className="flex-1 whitespace-pre-wrap rounded-md border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-300">{c.fix}</pre>
                    <Button variant="ghost" className="px-2" title="Copy command" onClick={() => navigator.clipboard.writeText(c.fix!)}><Copy size={14} /></Button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>
      <div className="flex gap-3">
        <Button disabled={!ready} onClick={() => nav("/new")}>Continue to new run</Button>
        <Button variant="secondary" onClick={() => nav("/runs/demo")}>Open demo instead</Button>
      </div>
    </div>
  );
}
