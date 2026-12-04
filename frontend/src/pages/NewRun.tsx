import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight, Rocket } from "lucide-react";
import { api, type NewRun as NewRunBody } from "../lib/api";
import { useUi } from "../lib/store";
import { Badge, Button, Card, CardHeader, ErrorBox, cn } from "../components/ui";

const STEPS = ["Repository", "Tasks & checks", "Limits", "Review"] as const;

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-200">{label}</span>
      {hint && <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>}
      <div className="mt-2">{children}</div>
    </label>
  );
}

const input = "w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-blue-400 focus:outline-none";

export default function NewRun() {
  const nav = useNavigate();
  const setLastRun = useUi((s) => s.setLastRun);
  const repos = useQuery({ queryKey: ["repos"], queryFn: api.repositories });
  const system = useQuery({ queryKey: ["system"], queryFn: api.systemCheck });
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<NewRunBody>({
    repository: "click", ref: "8.5.1", n_tasks: 5, budget_usd: 40, harbor_repeats: 3, mutation: true,
    second_solver: true, concurrency: 2, max_minutes: 360,
  });
  const set = <K extends keyof NewRunBody>(k: K, v: NewRunBody[K]) => setForm((f) => ({ ...f, [k]: v }));
  const create = useMutation({
    mutationFn: () => api.createRun(form),
    onSuccess: (run) => { setLastRun(run.id); nav(`/runs/${run.id}`); },
  });
  const blockers = system.data?.filter((c) => c.required && !c.ok) ?? [];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-white">New run</h1>
        <p className="mt-1 text-sm text-slate-400">Equivalent to <code className="text-slate-200">taskos run --repo {form.repository} --ref {form.ref} --n {form.n_tasks}</code></p>
      </div>
      <ol className="flex gap-2">
        {STEPS.map((s, i) => (
          <li key={s} className={cn("flex-1 rounded-md border px-3 py-2 text-xs",
            i === step ? "border-blue-400/60 bg-blue-500/10 text-blue-200" : i < step ? "border-slate-700 text-slate-300" : "border-slate-800 text-slate-500")}>
            <span className="tabular-nums">{i + 1}.</span> {s}
          </li>
        ))}
      </ol>
      <Card>
        <CardHeader title={STEPS[step]} />
        <div className="space-y-5 p-5">
          {step === 0 && (
            <>
              <Field label="Repository" hint="Only approved repositories can be used. Click has a full adapter.">
                <div className="grid gap-2">
                  {repos.data?.map((r) => (
                    <button key={r.name} type="button" disabled={!r.adapter} onClick={() => set("repository", r.name)}
                      className={cn("flex items-center justify-between rounded-md border px-4 py-3 text-left",
                        form.repository === r.name ? "border-blue-400/60 bg-blue-500/10" : "border-slate-700",
                        !r.adapter && "cursor-not-allowed opacity-50")}>
                      <div>
                        <div className="font-medium text-slate-100">{r.slug}</div>
                        <div className="text-xs text-slate-500">{r.language}{r.license ? ` · ${r.license}` : ""}</div>
                      </div>
                      {r.adapter ? <Badge tone="good">adapter ready</Badge> : <Badge>no adapter yet</Badge>}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Git ref" hint="A tag, branch or SHA. It is resolved to a full 40-character commit and pinned.">
                <input className={input} value={form.ref ?? ""} onChange={(e) => set("ref", e.target.value)} />
              </Field>
            </>
          )}
          {step === 1 && (
            <>
              <Field label={`Tasks to produce: ${form.n_tasks}`} hint="The challenge asks for 5 substantively different features.">
                <input type="range" min={1} max={10} value={form.n_tasks} onChange={(e) => set("n_tasks", +e.target.value)} className="w-full" />
              </Field>
              <Field label={`Harbor repeats: ${form.harbor_repeats}`} hint="NOP and Oracle each run this many times. Every run must give the same result.">
                <input type="range" min={1} max={5} value={form.harbor_repeats} onChange={(e) => set("harbor_repeats", +e.target.value)} className="w-full" />
              </Field>
              <label className="flex items-center gap-3 text-sm text-slate-200">
                <input type="checkbox" checked={form.mutation} onChange={(e) => set("mutation", e.target.checked)} />
                Mutation testing gate (hidden tests must kill ≥ 80% of mutants of the solution)
              </label>
              <label className="flex items-center gap-3 text-sm text-slate-200">
                <input type="checkbox" checked={form.second_solver} onChange={(e) => set("second_solver", e.target.checked)} />
                Second independent solver (solves from the spec alone; checks the spec is sufficient)
              </label>
            </>
          )}
          {step === 2 && (
            <>
              <Field label="Model budget (USD)" hint="The run pauses when spending reaches this limit. Resume after raising it.">
                <input type="number" min={1} className={input} value={form.budget_usd} onChange={(e) => set("budget_usd", +e.target.value)} />
              </Field>
              <Field label="Time limit (minutes)">
                <input type="number" min={10} className={input} value={form.max_minutes} onChange={(e) => set("max_minutes", +e.target.value)} />
              </Field>
              <Field label={`Tasks processed in parallel: ${form.concurrency}`} hint="2 is the tested default for a laptop.">
                <input type="range" min={1} max={4} value={form.concurrency} onChange={(e) => set("concurrency", +e.target.value)} className="w-full" />
              </Field>
            </>
          )}
          {step === 3 && (
            <>
              <dl className="grid grid-cols-2 gap-x-8 gap-y-3 text-sm">
                {Object.entries(form).map(([k, v]) => (
                  <div key={k} className="flex justify-between border-b border-slate-800 pb-1.5">
                    <dt className="text-slate-500">{k.replace(/_/g, " ")}</dt><dd className="text-slate-200">{String(v)}</dd>
                  </div>
                ))}
              </dl>
              {blockers.length > 0 && (
                <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
                  Missing: {blockers.map((b) => b.label).join(", ")}. The run will stop at the first step that needs them;
                  fix them on the Setup check page and resume.
                </div>
              )}
              <ErrorBox error={create.error} />
            </>
          )}
        </div>
      </Card>
      <div className="flex justify-between">
        <Button variant="ghost" disabled={step === 0} onClick={() => setStep((s) => s - 1)}><ChevronLeft size={16} /> Back</Button>
        {step < STEPS.length - 1
          ? <Button onClick={() => setStep((s) => s + 1)}>Next <ChevronRight size={16} /></Button>
          : <Button onClick={() => create.mutate()} disabled={create.isPending}><Rocket size={16} /> Start run</Button>}
      </div>
    </div>
  );
}
