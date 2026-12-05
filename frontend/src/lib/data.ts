/**
 * Data hooks shared by every screen. The run id "demo" switches to the recorded, clearly labelled
 * demo bundle; every other id reads the live API (the same orchestrator the CLI drives).
 */
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { useUi } from "./store";
import { api } from "./api";
import type { CandidateOut, RunDetail, RunEvent, TaskDetail, ValidationOut, VariationMatrix } from "./types";

export const DEMO_ID = "demo";
export const isDemo = (id?: string) => id === DEMO_ID;

function useDemoBundle(enabled: boolean) {
  return useQuery({ queryKey: ["demo"], queryFn: api.demo, enabled, staleTime: Infinity });
}

interface Result<T> { data: T | undefined; isLoading: boolean; error: unknown }

export function useRun(id?: string): Result<RunDetail> {
  const demo = isDemo(id);
  const d = useDemoBundle(demo);
  const r = useQuery({
    queryKey: ["run", id], queryFn: () => api.run(id!), enabled: !!id && !demo,
    refetchInterval: (q) => (q.state.data?.active ? 5000 : false),
  });
  return demo ? { data: d.data?.run, isLoading: d.isLoading, error: d.error } : r;
}

export function useTask(runId?: string, taskId?: string): Result<TaskDetail> {
  const demo = isDemo(runId);
  const d = useDemoBundle(demo);
  const r = useQuery({ queryKey: ["task", taskId], queryFn: () => api.task(taskId!), enabled: !!taskId && !demo });
  return demo ? { data: taskId ? d.data?.task_details[taskId] : undefined, isLoading: d.isLoading, error: d.error } : r;
}

export function useValidation(runId?: string, taskId?: string): Result<ValidationOut[]> {
  const demo = isDemo(runId);
  const d = useDemoBundle(demo);
  const r = useQuery({ queryKey: ["validation", taskId], queryFn: () => api.validation(taskId!), enabled: !!taskId && !demo });
  return demo ? { data: taskId ? d.data?.validations[taskId] ?? [] : undefined, isLoading: d.isLoading, error: d.error } : r;
}

export function useCandidates(runId?: string): Result<CandidateOut[]> {
  const demo = isDemo(runId);
  const d = useDemoBundle(demo);
  const r = useQuery({ queryKey: ["candidates", runId], queryFn: () => api.candidates(runId!), enabled: !!runId && !demo });
  return demo ? { data: d.data?.candidates, isLoading: d.isLoading, error: d.error } : r;
}

export function useVariation(runId?: string): Result<VariationMatrix> {
  const demo = isDemo(runId);
  const d = useDemoBundle(demo);
  const r = useQuery({ queryKey: ["variation", runId], queryFn: () => api.variation(runId!), enabled: !!runId && !demo, retry: false });
  return demo ? { data: d.data?.variation, isLoading: d.isLoading, error: d.error } : r;
}

export function useEventHistory(runId?: string): Result<RunEvent[]> {
  const demo = isDemo(runId);
  const d = useDemoBundle(demo);
  const r = useQuery({ queryKey: ["events", runId], queryFn: () => api.events(runId!), enabled: !!runId && !demo });
  return demo ? { data: d.data?.events, isLoading: d.isLoading, error: d.error } : r;
}

export function fmtUsd(n: number | null | undefined) {
  return `$${(n ?? 0).toFixed(2)}`;
}

export function fmtDuration(fromIso?: string | null, toIso?: string | null) {
  if (!fromIso) return "—";
  const from = new Date(fromIso.endsWith("Z") || fromIso.includes("+") ? fromIso : fromIso + "Z").getTime();
  const to = toIso ? new Date(toIso.endsWith("Z") || toIso.includes("+") ? toIso : toIso + "Z").getTime() : Date.now();
  const s = Math.max(0, Math.round((to - from) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}h ${m}m` : m ? `${m}m ${sec}s` : `${sec}s`;
}

export function fmtTime(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso.endsWith("Z") || iso.includes("+") ? iso : iso + "Z");
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/** The run the user is looking at (route) or last opened, for run-scoped navigation. */
export function useCurrentRunId(): string | null {
  const { runId } = useParams();
  const lastRunId = useUi((s) => s.lastRunId);
  return runId ?? lastRunId;
}
