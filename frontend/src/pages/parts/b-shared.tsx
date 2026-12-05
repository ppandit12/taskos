/**
 * Helpers shared by the Live run, Tasks, Task and Submit screens.
 * Everything here reads real run data and never claims a check passed unless the data says so.
 */
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useQueries, useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { isDemo } from "../../lib/data";
import { CHECKS, type Tone } from "../../lib/plain";
import type { Gate, TaskDetail, TaskState, TaskSummary, VariationMatrix } from "../../lib/types";
import { Button, Tip, cn } from "../../components/ui";

/* ------------------------------------------------------------------ states */
export const MAX_TRIES = 3;
export const isReadyState = (s: TaskState) => s === "ACCEPTED" || s === "PACKAGED";
export const isFinalState = (s: TaskState) => isReadyState(s) || s === "REJECTED";

/** By slot; a task that did not pass sorts after the reserve idea that replaced it. */
export function sortTasks(tasks: TaskSummary[]) {
  return [...tasks].sort((a, b) =>
    a.slot - b.slot || Number(a.state === "REJECTED") - Number(b.state === "REJECTED") || a.id.localeCompare(b.id));
}

export const pct = (x: number) => `${Math.round(x * 100)}%`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ------------------------------------------------------------------ checks */
export interface CheckResult {
  id: string; name: string; technical: string; explain: string;
  tone: Tone; status: string; detail: string;
}

export interface CheckContext {
  task: TaskSummary;
  /** Number of existing Click tests (pass_to_pass), when the task details are loaded. */
  p2pCount?: number;
  variation?: VariationMatrix;
  /** All tasks of the run, to name the most similar task by its number. */
  tasks?: TaskSummary[];
  mutationThreshold?: number;
}

const NOT_RUN = { tone: "waiting" as Tone, status: "Not run yet", detail: "Not run yet" };

function rewardResult(rewards: (number | null)[] | undefined, expected: number, label: string) {
  if (!rewards || rewards.length === 0) return NOT_RUN;
  const n = rewards.length;
  const k = rewards.filter((r) => r != null && Math.abs(r - expected) < 1e-9).length;
  const ok = k === n;
  const got = ok ? "" : ` (got ${rewards.map((r) => (r == null ? "crash" : r.toFixed(2))).join(", ")})`;
  return {
    tone: (ok ? "ready" : "problem") as Tone, status: ok ? "Passed" : "Failed",
    detail: `${label} · reward ${expected.toFixed(1)} in ${k} of ${plural(n, "run")}${got}`,
  };
}

function regressionResult(g: Gate, p2pCount?: number) {
  const pre = g.precheck;
  if (!pre) return NOT_RUN;
  if (!pre.apply_ok) return { tone: "problem" as Tone, status: "Failed", detail: "The answer key could not be applied to Click" };
  if (pre.regressions > 0) return { tone: "problem" as Tone, status: "Failed", detail: `${plural(pre.regressions, "existing Click test")} broke` };
  return {
    tone: "ready" as Tone, status: "Passed",
    detail: p2pCount ? `${p2pCount.toLocaleString()} existing Click tests still pass` : "No existing Click tests broke",
  };
}

function mutationResult(g: Gate, final: boolean, threshold: number) {
  if (g.mutation_score != null) {
    const ok = g.mutation_score >= threshold;
    const m = g.mutation;
    const base = m && m.total ? `${m.killed} of ${m.total} broken versions caught (${pct(g.mutation_score)})`
      : `${pct(g.mutation_score)} of broken versions caught`;
    return { tone: (ok ? "ready" : "problem") as Tone, status: ok ? "Passed" : "Failed", detail: ok ? base : `${base}; needs ${pct(threshold)}` };
  }
  if (final && "mutation_score" in g) return { tone: "waiting" as Tone, status: "Skipped", detail: "Turned off for this run" };
  return NOT_RUN;
}

function solverResult(g: Gate) {
  const rv = g.second_solver_review;
  const info = (g.second_solver ?? {}) as Record<string, unknown>;
  if (rv === "acceptable") {
    if (info.outcome === "solver_failed_to_produce_patch")
      return { tone: "waiting" as Tone, status: "No result", detail: "The second AI gave no answer, so this was not counted" };
    if (info.outcome === "failed")
      return { tone: "ready" as Tone, status: "Passed", detail: "The second AI slipped, and a review found the AI (not the text) at fault" };
    return { tone: "ready" as Tone, status: "Passed", detail: "A second AI solved it from the text alone" };
  }
  if (rv === "skipped") return { tone: "waiting" as Tone, status: "Skipped", detail: "Turned off for this run" };
  if (rv === "needs_repair") return { tone: "problem" as Tone, status: "Failed", detail: "A second AI could not solve it from the text alone" };
  if (rv) return { tone: "problem" as Tone, status: "Failed", detail: `Second solver: ${rv.replace(/_/g, " ")}` };
  return NOT_RUN;
}

function leakResult(g: Gate) {
  if (g.upstream_leak === "not_found") return { tone: "ready" as Tone, status: "Passed", detail: "No match in Click's later history" };
  if (g.upstream_leak) return { tone: "problem" as Tone, status: "Failed", detail: `Found in Click's later history (${g.upstream_leak.replace(/_/g, " ")})` };
  return NOT_RUN;
}

function variationResult(task: TaskSummary, variation?: VariationMatrix, tasks?: TaskSummary[]) {
  if (!variation) return { tone: "waiting" as Tone, status: "Not run yet", detail: "Not compared yet" };
  const row = variation.rows.find((r) => r.title === task.title);
  if (!row) return { tone: "waiting" as Tone, status: "Not run yet", detail: "Not in the comparison grid yet" };
  const pairs = variation.pairs.filter((p) => p.a === row.candidate_id || p.b === row.candidate_id);
  if (!pairs.length) return { tone: "waiting" as Tone, status: "Not run yet", detail: "Nothing to compare with yet" };
  const sim = (p: (typeof pairs)[number]) => Math.max(p.behaviour_similarity, p.criteria_similarity);
  const best = pairs.reduce((a, b) => (sim(b) > sim(a) ? b : a));
  const otherId = best.a === row.candidate_id ? best.b : best.a;
  const otherRow = variation.rows.find((r) => r.candidate_id === otherId);
  const otherTask = otherRow && tasks?.find((t) => t.title === otherRow.title);
  const name = otherTask ? `task ${otherTask.slot}` : otherRow ? `“${otherRow.title}”` : "another task";
  const ok = sim(best) < variation.threshold;
  return {
    tone: (ok ? "ready" : "problem") as Tone, status: ok ? "Passed" : "Failed",
    detail: `Most similar: ${name} at ${pct(sim(best))} (limit ${pct(variation.threshold)})`,
  };
}

/** The seven checks for one task, judged only from recorded results. */
export function taskChecks({ task, p2pCount, variation, tasks, mutationThreshold = 0.8 }: CheckContext): CheckResult[] {
  const g = task.gate || {};
  const final = isFinalState(task.state);
  const byId: Record<string, { tone: Tone; status: string; detail: string }> = {
    nop: rewardResult(g.nop_rewards, 0, "Harbor NOP"),
    oracle: rewardResult(g.oracle_rewards, 1, "Harbor Oracle"),
    regression: regressionResult(g, p2pCount),
    mutation: mutationResult(g, final, mutationThreshold),
    solver: solverResult(g),
    leak: leakResult(g),
    variation: variationResult(task, variation, tasks),
  };
  // Results from an earlier try are stale while the task is rebuilt and checked again.
  const stale = (task.state === "GENERATING" || task.state === "VALIDATING") && g.attempt != null && g.attempt < task.attempt;
  return CHECKS.map((c) => {
    let r = byId[c.id] ?? NOT_RUN;
    if (stale && c.id !== "variation" && r !== NOT_RUN) r = { tone: "working", status: "Checking again", detail: `Last try: ${r.detail}` };
    return { id: c.id, name: c.name, technical: c.technical, explain: c.explain, ...r };
  });
}

/** One-line verdict for a task card. */
export function taskVerdict(task: TaskSummary, checks: CheckResult[], allTasks?: TaskSummary[]): { tone: Tone; text: string } {
  const passed = checks.filter((c) => c.tone === "ready").length;
  switch (task.state) {
    case "ACCEPTED":
    case "PACKAGED":
      return passed === checks.length
        ? { tone: "ready", text: "Passed all 7 checks" }
        : { tone: "ready", text: `Ready · ${passed} of 7 checks passed, the others were not run` };
    case "REPAIRING":
      return { tone: "fixing", text: `Fixing: try ${Math.min(MAX_TRIES, Math.max(1, task.attempt))} of ${MAX_TRIES}` };
    case "REJECTED": {
      const replaced = /reserve/i.test(task.status_note ?? "") ||
        !!allTasks?.some((t) => t.id !== task.id && t.slot === task.slot && t.state !== "REJECTED");
      return { tone: "problem", text: replaced ? "Not passed — replaced by a reserve idea" : `Not passed${task.status_note ? ` — ${task.status_note}` : ""}` };
    }
    case "VALIDATING":
      return { tone: "working", text: task.attempt > 0 ? `Running the checks again (try ${task.attempt + 1})` : "Running the 7 checks" };
    case "GENERATING":
      return { tone: "working", text: task.attempt > 0 ? "Rewriting the part that failed" : "Writing instructions, tests and answer key" };
    default:
      return { tone: "waiting", text: "Waiting for its turn" };
  }
}

/* --------------------------------------------------------- repair reasons */
/** Turns a recorded failure reason into plain words: what was wrong and what TaskOS does about it. */
export function plainProblem(reason: string): { problem: string; fix: string } {
  const r = reason.toLowerCase();
  const cat = reason.match(/\[([a-z_]+)\]|\(([a-z_]+)\)/)?.slice(1).find(Boolean) ?? "";
  const has = (...keys: string[]) => keys.some((k) => cat === k || r.includes(k));
  if (has("upstream_leak", "upstream")) return { problem: "the feature already exists in later Click", fix: "this cannot be fixed, so a reserve idea takes its place" };
  if (has("mutation_low", "mutation", "mutant")) return { problem: "tests too easy to fool", fix: "making them stricter" };
  if (has("too_few_fail_to_pass", "already pass")) return { problem: "some tests already passed without the feature", fix: "rewriting the tests" };
  if (has("harbor_nop")) return { problem: "tests passed on the untouched project", fix: "rewriting the tests" };
  if (has("repeatab", "differ between runs", "not deterministic")) return { problem: "results changed between runs", fix: "making the tests steadier" };
  if (has("harbor_null", "null reward", "crash")) return { problem: "the sealed test box crashed", fix: "checking again" };
  if (has("regressions", "existing tests break")) return { problem: "the answer key broke existing Click tests", fix: "rewriting the answer key" };
  if (has("apply_failed", "solution_scope", "does not apply")) return { problem: "the answer key could not be applied to Click", fix: "rewriting the answer key" };
  if (has("solver_spec_ambiguous", "solver")) return { problem: "a second AI misread the instructions", fix: "making the instructions clearer" };
  if (has("harbor_oracle", "feature_tests_fail_with_solution", "oracle")) return { problem: "the answer key did not pass every test", fix: "fixing the part that was wrong" };
  if (has("nop")) return { problem: "tests passed on the untouched project", fix: "rewriting the tests" };
  if (has("generation_error", "unusable")) return { problem: "the AI's output was unusable", fix: "writing it again" };
  if (has("structure")) return { problem: "the task folder was incomplete", fix: "rebuilding it" };
  return { problem: reason.replace(/^\[[a-z_]+\]\s*/, "").replace(/^repair \d+:\s*/i, ""), fix: "fixing it" };
}

export const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/* ----------------------------------------------------------- task folders */
export function slugify(text: string, n = 40) {
  const s = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s.slice(0, n).replace(/^-+|-+$/g, "") || "task";
}

/** Folder name of a packed task: from its package_dir, or the exporter's own naming rule. */
export function taskFolder(packageDir: string | null | undefined, readyIndex: number, title: string) {
  const base = packageDir?.split(/[\\/]/).filter(Boolean).pop();
  return base || `task_${String(readyIndex).padStart(3, "0")}_${slugify(title, 32)}`;
}

/** Task details for several tasks at once (demo bundle or live API, same cache as useTask). */
export function useTaskDetails(runId: string | undefined, ids: string[]): (TaskDetail | undefined)[] {
  const demo = isDemo(runId);
  const bundle = useQuery({ queryKey: ["demo"], queryFn: api.demo, enabled: demo, staleTime: Infinity });
  const live = useQueries({ queries: ids.map((id) => ({ queryKey: ["task", id], queryFn: () => api.task(id), enabled: !demo })) });
  return demo ? ids.map((id) => bundle.data?.task_details[id]) : live.map((q) => q.data);
}

/* -------------------------------------------------------------- utilities */
/** Re-renders every `ms` while enabled; returns the current time. */
export function useNow(ms: number, enabled = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms, enabled]);
  return now;
}

/** Width of an element, for layouts that depend on the space the page really has (Explain panel open or not). */
export function useElementWidth<T extends HTMLElement>() {
  // A callback ref, so it also works when the element appears after a loading state.
  const [el, setEl] = useState<T | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    setWidth(el.offsetWidth);
    const ro = new ResizeObserver(() => setWidth(el.offsetWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width] as const;
}

export const parseTime = (iso?: string | null) =>
  iso ? new Date(iso.endsWith("Z") || iso.includes("+") ? iso : iso + "Z").getTime() : NaN;

export function hhmm(iso?: string | null) {
  const t = parseTime(iso);
  return Number.isNaN(t) ? "" : new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** Same look as the shared Button, for links (ui.tsx does not export its variant classes). */
export function buttonClass(variant: "primary" | "secondary" | "quiet" | "danger" = "primary", size: "sm" | "md" = "md") {
  const v = {
    primary: "bg-accent text-white shadow-card hover:bg-accent-hover",
    secondary: "bg-card text-ink border border-line hover:border-line-strong hover:bg-paper",
    quiet: "text-accent hover:bg-accent-soft",
    danger: "bg-card text-problem border border-problem/60 hover:bg-problem-soft",
  }[variant];
  return cn("inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors",
    size === "sm" ? "px-2.5 py-1.5 text-[13px]" : "px-3.5 py-2 text-sm", v);
}

/**
 * Tooltip around a shared Button (which does not forward refs, so it cannot be a Radix trigger
 * itself). Focus on the inner button bubbles to the wrapper, so keyboard users get the tip too.
 */
export function TipWrap({ text, title, side, children, className }: {
  text: ReactNode; title?: ReactNode; side?: "top" | "bottom" | "left" | "right"; children: ReactNode; className?: string;
}) {
  return (
    <Tip title={title} text={text} side={side}>
      <span className={cn("inline-flex", className)}>{children}</span>
    </Tip>
  );
}

/** Tooltip on something disabled: disabled buttons get no pointer or focus events, so the wrapper takes focus. */
export function DisabledTip({ text, title, children, className }: { text: ReactNode; title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Tip title={title} text={text}>
      <span tabIndex={0} className={cn("inline-flex rounded-lg", className)}>{children}</span>
    </Tip>
  );
}

/** Confirmation dialog (Radix): destructive buttons ask first. */
export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel, cancelLabel = "Cancel", onConfirm, busy }: {
  open: boolean; onOpenChange: (v: boolean) => void; title: ReactNode; description: ReactNode;
  confirmLabel: ReactNode; cancelLabel?: ReactNode; onConfirm: () => void; busy?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 rounded-card border border-line bg-card p-5 shadow-pop">
          <Dialog.Title className="text-[17px] font-semibold text-ink">{title}</Dialog.Title>
          <Dialog.Description className="mt-1.5 text-[14px] text-ink-muted">{description}</Dialog.Description>
          <div className="mt-5 flex justify-end gap-2">
            {/* Plain onClick: the shared Button doesn't forward refs, so it can't be a Radix asChild target. */}
            <Button variant="secondary" onClick={() => onOpenChange(false)}>{cancelLabel}</Button>
            <Button variant="danger" onClick={onConfirm} disabled={busy}>{confirmLabel}</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
