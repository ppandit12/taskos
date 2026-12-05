import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, Lock, Sparkles } from "lucide-react";
import { api, type NewRun as NewRunBody } from "../lib/api";
import { CHECKS } from "../lib/plain";
import { useUi } from "../lib/store";
import type { Repository } from "../lib/types";
import { Button, Card, InfoTip, Loading, Notice, PageHeader, Spinner, StatusChip, Tip, Toggle, cn } from "../components/ui";
import { EngineNotice, Segmented, buttonClass, errorText, isUnreachable, repoName } from "./parts/a-kit";
import { SHORT_NAME } from "./parts/a-checks";

const STEPS = ["Project", "Tasks & checks", "Limits", "Review"] as const;
const NAV_TIP = "One decision at a time, with safe defaults already chosen.";
const FALLBACK_REF = "8.5.1";

const DEFAULTS: NewRunBody = {
  repository: "click", ref: null, n_tasks: 5, budget_usd: 20, harbor_repeats: 3,
  mutation: true, second_solver: true, concurrency: 2, max_minutes: 360,
};

const check = (id: string) => CHECKS.find((c) => c.id === id)!;

/* ---------------------------------------------------------------- small pieces */
function Stepper({ step, onJump }: { step: number; onJump: (i: number) => void }) {
  return (
    <nav aria-label="Steps" className="mb-5">
      <ol className="flex items-center gap-3">
        {STEPS.map((label, i) => {
          const done = i < step, current = i === step;
          return (
            <Fragment key={label}>
              {i > 0 && <li aria-hidden className={cn("h-0.5 min-w-[12px] flex-1 rounded-full", i <= step ? "bg-accent" : "bg-line")} />}
              <li className="shrink-0">
                <button type="button" disabled={!done} onClick={() => onJump(i)} aria-current={current ? "step" : undefined}
                  className={cn("flex items-center gap-2 rounded-md px-1 py-0.5 text-sm disabled:cursor-default", done && "hover:bg-accent-soft")}>
                  <span className={cn("grid h-6 w-6 place-items-center rounded-full text-xs font-semibold",
                    done ? "bg-ready text-white" : current ? "bg-accent text-white" : "border border-line-strong bg-card text-ink-muted")}>
                    {done ? <Check size={13} strokeWidth={3} aria-hidden /> : i + 1}
                  </span>
                  <span className={cn(current ? "font-semibold text-ink" : "hidden text-ink-muted sm:inline")}>
                    {label}{done && <span className="sr-only"> (done)</span>}
                  </span>
                </button>
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}

function Question({ title, hint, children, id }: { title: string; hint?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <div>
        <h2 id={id} className="text-[15px] font-semibold text-ink">{title}</h2>
        {hint && <p className="mt-0.5 text-[13px] text-ink-muted">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Explain({ step, form }: { step: number; form: NewRunBody }) {
  const body: ReactNode[][] = [
    [
      "A project is the real code we build exercises from. Today that's Click, a popular Python library for building command-line programs.",
      "A version is one exact saved state of that project. Using the same version every time makes the results repeatable.",
      <b key="t">Tip: keep the recommended version.</b>,
    ],
    [
      "A task is a practice exercise for an AI coding assistant.",
      "Checks are how we prove an exercise is fair before we hand it in.",
      "“Tests catch wrong answers” breaks our answer on purpose and makes sure the tests notice.",
      <b key="t">Tip: keep the defaults. They match the hackathon rules exactly.</b>,
    ],
    [
      "Limits keep a run safe and predictable.",
      "The budget is the most TaskOS may spend on the AI that writes the tasks. The time limit is how long it may keep working.",
      "If either is reached, TaskOS stops cleanly and saves its progress. You can raise the limit and resume.",
      <b key="t">Tip: the defaults are plenty for a first run.</b>,
    ],
    [
      "Nothing has started yet. Check the summary, then press Start run.",
      `You'll see the factory map with each of the ${form.n_tasks} tasks moving along as it is built and checked.`,
      "You can stop at any time. Progress is saved, so nothing is lost.",
    ],
  ];
  return (
    <aside aria-label="What this means" className="h-fit rounded-card bg-accent-soft p-5">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold text-accent"><Sparkles size={15} aria-hidden /> What this means</h2>
      <div className="mt-3 space-y-3 text-[13.5px] leading-relaxed text-ink">
        {body[step].map((p, i) => <p key={i}>{p}</p>)}
      </div>
    </aside>
  );
}

function NumberField({ id, label, prefix, suffix, value, onChange, min, max, error, hint }: {
  id: string; label: string; prefix?: string; suffix?: string; value: number; onChange: (v: number) => void;
  min: number; max: number; error?: string | null; hint: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="text-sm font-semibold text-ink">{label}</label>
      <p id={`${id}-hint`} className="mt-0.5 text-[13px] text-ink-muted">{hint}</p>
      <div className={cn("mt-2 flex w-56 items-center rounded-lg border bg-card focus-within:border-accent",
        error ? "border-problem" : "border-line-strong")}>
        {prefix && <span className="pl-3 text-sm text-ink-muted">{prefix}</span>}
        <input id={id} type="number" inputMode="decimal" min={min} max={max} value={Number.isFinite(value) ? value : ""}
          onChange={(e) => onChange(e.target.value === "" ? NaN : +e.target.value)}
          aria-describedby={`${id}-hint${error ? ` ${id}-err` : ""}`} aria-invalid={!!error}
          className="w-full rounded-lg bg-transparent px-2.5 py-2 text-sm tabular-nums text-ink focus:outline-none" />
        {suffix && <span className="pr-3 text-sm text-ink-muted">{suffix}</span>}
      </div>
      {error && <p id={`${id}-err`} className="mt-1 text-[13px] text-problem">{error}</p>}
    </div>
  );
}

function hours(min: number) {
  if (!Number.isFinite(min)) return "";
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? `${h} hour${h === 1 ? "" : "s"}${m ? ` ${m} min` : ""}` : `${m} minutes`;
}

/* ---------------------------------------------------------------- steps */
function ProjectStep({ form, set, repos, refDefault }: {
  form: NewRunBody; set: <K extends keyof NewRunBody>(k: K, v: NewRunBody[K]) => void;
  repos: { data?: Repository[]; isLoading: boolean; error: unknown }; refDefault: string;
}) {
  const ref = form.ref ?? "";
  return (
    <div className="space-y-7">
      <Question id="q-project" title="Which project should we build tasks from?"
        hint="Only projects approved by the hackathon can be used. Click is fully supported today.">
        {repos.isLoading && <Loading>Looking up projects…</Loading>}
        {repos.error ? (
          isUnreachable(repos.error)
            ? <EngineNotice what="We couldn't load the list of projects." />
            : <Notice tone="fixing" title="We couldn't load the list of projects.">{errorText(repos.error)} We'll use Click, the default.</Notice>
        ) : null}
        {repos.data && (
          <fieldset className="grid gap-2">
            <legend className="sr-only">Project</legend>
            {repos.data.map((r) => {
              const id = `repo-${r.name}`;
              const selected = form.repository === r.name;
              const option = (
                <label htmlFor={id} className={cn("flex items-center justify-between gap-3 rounded-lg border px-4 py-3",
                  r.adapter ? "cursor-pointer" : "cursor-not-allowed opacity-60",
                  selected ? "border-accent bg-accent-soft" : "border-line bg-card", r.adapter && !selected && "hover:border-line-strong")}>
                  <input id={id} type="radio" name="repository" className="peer sr-only" disabled={!r.adapter} checked={selected}
                    onChange={() => { set("repository", r.name); set("ref", r.default_ref ?? null); }} />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-ink">{repoName(r.name)} <span className="font-normal text-ink-muted">· {r.slug}</span></span>
                    <span className="block text-[12.5px] text-ink-muted">{r.language}{r.license ? ` · ${r.license} licence` : ""}</span>
                  </span>
                  {r.adapter
                    ? <StatusChip tone="ready">{selected ? "Selected" : "Ready to use"}</StatusChip>
                    : <StatusChip tone="waiting">Not supported yet</StatusChip>}
                </label>
              );
              return r.adapter ? <Fragment key={r.name}>{option}</Fragment> : (
                <Tip key={r.name} title="Not supported yet"
                  text={`TaskOS doesn't yet know how to build and test ${repoName(r.name)}, so it can't make tasks from it.`}>
                  {option}
                </Tip>
              );
            })}
          </fieldset>
        )}
      </Question>

      <Question id="q-version" title="Which version of it?"
        hint={<>A version is one exact saved state of the project, named by a tag such as <b>{refDefault}</b>. TaskOS locks it to an exact commit so every check sees the same code.</>}>
        <div>
          <label htmlFor="ref" className="text-sm font-semibold text-ink">Version</label>
          <div className="mt-1.5 flex flex-wrap items-center gap-3">
            <input id="ref" value={ref} onChange={(e) => set("ref", e.target.value)} placeholder={refDefault} spellCheck={false}
              className="w-56 rounded-lg border border-line-strong bg-card px-3 py-2 font-mono text-sm text-ink focus:border-accent focus:outline-none" />
            {ref.trim() === refDefault
              ? <StatusChip tone="ready">Recommended</StatusChip>
              : <button type="button" onClick={() => set("ref", refDefault)} className={buttonClass("quiet", "sm")}>Use the recommended {refDefault}</button>}
            <InfoTip title="Version (git ref)" text="A tag, branch or 40-character commit. It is resolved to one exact commit and pinned for the whole run." />
          </div>
        </div>
      </Question>
    </div>
  );
}

function TasksStep({ form, set }: { form: NewRunBody; set: <K extends keyof NewRunBody>(k: K, v: NewRunBody[K]) => void }) {
  const [advanced, setAdvanced] = useState(form.harbor_repeats !== DEFAULTS.harbor_repeats || form.concurrency !== DEFAULTS.concurrency);
  const locked = ["nop", "oracle", "regression"].map(check);
  const mutation = check("mutation"), solver = check("solver");
  return (
    <div className="space-y-7">
      <Question id="q-count" title="How many tasks should we build?" hint="The hackathon asks for five. More takes longer and costs more.">
        <Segmented name="n_tasks" legend="Number of tasks" value={form.n_tasks} onChange={(v) => set("n_tasks", v)}
          options={[{ value: 3, label: "3" }, { value: 5, label: "5 · recommended" }, { value: 8, label: "8" }]} />
      </Question>

      <Question id="q-checks" title="Which checks should run?" hint="All are on. The first three are required by the hackathon rules.">
        <ul className="space-y-2.5">
          {locked.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3">
              <Toggle id={`chk-${c.id}`} checked disabled onChange={() => undefined} label={<span className="text-ink">{c.name}</span>} />
              <Tip title={c.technical} text={`${c.explain} Required by the rules, so it can't be turned off.`}>
                <span tabIndex={0} className="inline-flex items-center gap-1 rounded-md px-1 text-xs text-ink-muted">
                  <Lock size={12} aria-hidden /> required
                </span>
              </Tip>
            </li>
          ))}
          <li className="flex items-center justify-between gap-3">
            <Toggle id="chk-mutation" checked={form.mutation} onChange={(v) => set("mutation", v)} label={mutation.name} />
            <InfoTip title={mutation.technical} text={mutation.explain} label="About Tests catch wrong answers" />
          </li>
          <li className="flex items-center justify-between gap-3">
            <Toggle id="chk-solver" checked={form.second_solver} onChange={(v) => set("second_solver", v)} label="Instructions are enough on their own" />
            <InfoTip title={solver.technical} text={solver.explain} label="About Instructions are enough on their own" />
          </li>
        </ul>
        <p className="text-[12.5px] text-ink-muted">
          Two more checks always run: <b className="font-medium text-ink">Not copied from Click</b> and <b className="font-medium text-ink">Different from the others</b>.
        </p>
        <Tip text="Only needed if you want to change how strict the checks are.">
          <button type="button" aria-expanded={advanced} aria-controls="advanced" onClick={() => setAdvanced((a) => !a)}
            className={buttonClass("quiet", "sm", "-ml-2.5")}>
            {advanced ? "Hide advanced settings ‹" : "Show advanced settings ›"}
          </button>
        </Tip>
        {advanced && (
          <div id="advanced" className="space-y-5 rounded-lg border border-line bg-paper p-4">
            <div>
              <div className="text-sm font-semibold text-ink">How many times to repeat each grading check</div>
              <p className="mb-2 mt-0.5 text-[13px] text-ink-muted">Harbor runs “Not already solved” and “Answer key works” this many times. Every run must give the same result. Recommended: 3.</p>
              <Segmented name="repeats" legend="Harbor repeats" value={form.harbor_repeats} onChange={(v) => set("harbor_repeats", v)}
                options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: n === 3 ? "3 · recommended" : String(n) }))} />
            </div>
            <div>
              <div className="text-sm font-semibold text-ink">Tasks built at the same time</div>
              <p className="mb-2 mt-0.5 text-[13px] text-ink-muted">More is faster but needs a stronger computer. 2 suits most laptops.</p>
              <Segmented name="concurrency" legend="Concurrency" value={form.concurrency} onChange={(v) => set("concurrency", v)}
                options={[1, 2, 3, 4].map((n) => ({ value: n, label: n === 2 ? "2 · recommended" : String(n) }))} />
            </div>
          </div>
        )}
      </Question>
    </div>
  );
}

function budgetError(v: number) {
  if (!Number.isFinite(v) || v <= 0) return "Enter an amount above $0.";
  if (v > 500) return "The most TaskOS allows is $500.";
  return null;
}
function minutesError(v: number) {
  if (!Number.isFinite(v) || v < 10) return "Enter at least 10 minutes.";
  if (v > 1440) return "The most TaskOS allows is 1,440 minutes (24 hours).";
  return null;
}

function LimitsStep({ form, set }: { form: NewRunBody; set: <K extends keyof NewRunBody>(k: K, v: NewRunBody[K]) => void }) {
  return (
    <div className="space-y-7">
      <Question id="q-limits" title="How much may this run use?" hint="Two safety limits. TaskOS stops cleanly if it reaches either one.">
        <div className="space-y-6">
          <NumberField id="budget" label="Budget for AI (US dollars)" prefix="$" min={1} max={500}
            value={form.budget_usd} onChange={(v) => set("budget_usd", v)} error={budgetError(form.budget_usd)}
            hint="The most TaskOS may spend on the AI that writes tasks. TaskOS stops cleanly if it reaches this. Recommended: $20." />
          <NumberField id="minutes" label="Time limit" suffix="minutes" min={10} max={1440}
            value={form.max_minutes} onChange={(v) => set("max_minutes", v)} error={minutesError(form.max_minutes)}
            hint={<>How long the run may keep working{Number.isFinite(form.max_minutes) && form.max_minutes >= 60 ? <> ({hours(form.max_minutes)})</> : null}. TaskOS stops cleanly if it reaches this. Recommended: 360.</>} />
        </div>
      </Question>
    </div>
  );
}

function ReviewStep({ form, goTo, repoLabel, blockers, systemError }: {
  form: NewRunBody; goTo: (i: number) => void; repoLabel: string; blockers: string[]; systemError: boolean;
}) {
  const optionalOff = [!form.mutation && "Tests catch wrong answers", !form.second_solver && "Instructions are enough on their own"].filter(Boolean) as string[];
  const checksLine = optionalOff.length
    ? `Run ${CHECKS.length - optionalOff.length} of ${CHECKS.length} checks on every task (turned off: ${optionalOff.join(", ")}).`
    : `Run all ${CHECKS.length} checks on every task.`;
  const lines: { text: ReactNode; step: number }[] = [
    { text: <>Build <b>{form.n_tasks} tasks</b> from <b>{repoLabel}</b>, version <b className="font-mono">{form.ref?.trim() || FALLBACK_REF}</b>.</>, step: 0 },
    { text: checksLine, step: 1 },
    { text: <>Repeat each grading check {form.harbor_repeats} {form.harbor_repeats === 1 ? "time" : "times"}, and build {form.concurrency} {form.concurrency === 1 ? "task" : "tasks"} at a time.</>, step: 1 },
    { text: <>Spend at most <b>${form.budget_usd.toFixed(2)}</b> on AI, and stop after <b>{hours(form.max_minutes)}</b> at the latest.</>, step: 2 },
  ];
  return (
    <div className="space-y-5">
      <Question id="q-review" title="Here's what will happen" hint="Read it once. You can change anything before starting.">
        <ul className="divide-y divide-line rounded-lg border border-line">
          {lines.map((l, i) => (
            <li key={i} className="flex items-start justify-between gap-3 px-4 py-3 text-sm text-ink">
              <span className="flex items-start gap-2.5">
                <Check size={15} strokeWidth={2.5} className="mt-0.5 shrink-0 text-ready" aria-hidden />
                <span>{l.text}</span>
              </span>
              <button type="button" onClick={() => goTo(l.step)} className={buttonClass("quiet", "sm", "shrink-0 py-0.5")}
                aria-label={`Change: ${STEPS[l.step]}`}>Change</button>
            </li>
          ))}
        </ul>
      </Question>
      {blockers.length > 0 && (
        <Notice tone="fixing" title={`Your computer isn't fully ready: ${blockers.join(", ")}.`}
          action={<Link to="/setup" className={buttonClass("secondary", "sm")}>Fix setup</Link>}>
          You can still start. The run will pause at the first step that needs them; fix them and press Resume.
        </Notice>
      )}
      {systemError && (
        <Notice tone="fixing" title="We couldn't check your computer.">
          If the run stops early, open “Check my computer” to see what's missing.
        </Notice>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- page */
function createErrorHint(err: unknown) {
  const msg = errorText(err);
  if (isUnreachable(err)) return null;
  if (/ref|tag|commit|version|resolve/i.test(msg)) return "The version on step 1 may be wrong. Check it, or use the recommended one.";
  if (/budget/i.test(msg)) return "Check the budget on step 3.";
  if (/adapter|allowlist|repository/i.test(msg)) return "Pick Click on step 1. It's the only project fully supported today.";
  return "Check the settings above and try again. If it keeps happening, open “Check my computer”.";
}

export default function NewRun() {
  const nav = useNavigate();
  const setLastRun = useUi((s) => s.setLastRun);
  const repos = useQuery({ queryKey: ["repos"], queryFn: api.repositories, staleTime: Infinity, retry: false });
  const system = useQuery({ queryKey: ["system"], queryFn: api.systemCheck, staleTime: 60_000, retry: false });
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<NewRunBody>(DEFAULTS);
  const set = <K extends keyof NewRunBody>(k: K, v: NewRunBody[K]) => setForm((f) => ({ ...f, [k]: v }));

  const selectedRepo = repos.data?.find((r) => r.name === form.repository);
  const refDefault = selectedRepo?.default_ref ?? FALLBACK_REF;

  // Pre-fill the recommended version once the project list arrives.
  useEffect(() => {
    if (form.ref == null && selectedRepo?.default_ref) set("ref", selectedRepo.default_ref);
  }, [selectedRepo?.default_ref, form.ref]);

  const create = useMutation({
    mutationFn: () => api.createRun({ ...form, ref: form.ref?.trim() || refDefault }),
    onSuccess: (run) => { setLastRun(run.id); nav(`/runs/${run.id}`); },
  });

  const blockers = (system.data ?? []).filter((c) => c.required && !c.ok).map((c) => SHORT_NAME[c.key] ?? c.label);
  const stepError =
    step === 0 && form.ref != null && !form.ref.trim() ? "Enter a version, or use the recommended one." :
    step === 2 ? budgetError(form.budget_usd) ?? minutesError(form.max_minutes) : null;
  const last = step === STEPS.length - 1;

  return (
    <div>
      <PageHeader title="Start a new run" purpose="Four quick choices. The recommended answers are already picked." />
      <Stepper step={step} onJump={setStep} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="p-6">
          {step === 0 && <ProjectStep form={form} set={set} repos={repos} refDefault={refDefault} />}
          {step === 1 && <TasksStep form={form} set={set} />}
          {step === 2 && <LimitsStep form={form} set={set} />}
          {step === 3 && <ReviewStep form={form} goTo={setStep} repoLabel={repoName(form.repository)} blockers={blockers} systemError={!!system.error} />}
        </Card>
        <Explain step={step} form={form} />
      </div>

      {create.error ? (
        <div className="mt-4">
          {isUnreachable(create.error)
            ? <EngineNotice what="The run couldn't start because the engine isn't answering." />
            : <Notice tone="problem" title="The run couldn't start.">{errorText(create.error)} {createErrorHint(create.error)}</Notice>}
        </div>
      ) : null}

      <div className="mt-5 flex items-center justify-between gap-3">
        <div>
          {step > 0 && (
            <Tip text={NAV_TIP}>
              <span className="inline-flex"><Button variant="secondary" onClick={() => setStep((s) => s - 1)}>← Back</Button></span>
            </Tip>
          )}
        </div>
        <div className="flex items-center gap-3">
          {stepError && <span className="text-[13px] text-problem" role="status">{stepError}</span>}
          {last ? (
            <Tip text="Starts the factory. You can stop and resume at any time.">
              <span className="inline-flex">
                <Button onClick={() => create.mutate()} disabled={create.isPending}>
                  {create.isPending && <Spinner className="border-white/40 border-t-white" />} Start run
                </Button>
              </span>
            </Tip>
          ) : (
            <Tip text={NAV_TIP}>
              <span className="inline-flex">
                <Button onClick={() => setStep((s) => s + 1)} disabled={!!stepError}>Next: {STEPS[step + 1]} →</Button>
              </span>
            </Tip>
          )}
        </div>
      </div>
    </div>
  );
}
