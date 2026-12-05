import type {
  CandidateOut, DemoBundle, ExplainOut, Repository, RunDetail, RunEvent, RunSummary, SystemCheck, TaskDetail,
  TaskSummary, ValidationOut, VariationMatrix,
} from "./types";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...init });
  if (!res.ok) {
    let msg = res.statusText;
    try { const body = await res.json(); msg = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail ?? body); } catch { /* ignore */ }
    throw new ApiError(res.status, msg);
  }
  return res.json() as Promise<T>;
}

export interface NewRun {
  repository: string; ref?: string | null; n_tasks: number; budget_usd: number; harbor_repeats: number;
  mutation: boolean; second_solver: boolean; concurrency: number; max_minutes: number;
}

export const api = {
  systemCheck: () => req<SystemCheck[]>("/api/system/check"),
  repositories: () => req<Repository[]>("/api/repositories"),
  runs: () => req<RunSummary[]>("/api/runs"),
  run: (id: string) => req<RunDetail>(`/api/runs/${id}`),
  createRun: (body: NewRun) => req<RunSummary>("/api/runs", { method: "POST", body: JSON.stringify(body) }),
  resume: (id: string) => req<RunSummary>(`/api/runs/${id}/resume`, { method: "POST" }),
  cancel: (id: string) => req<{ ok: boolean }>(`/api/runs/${id}/cancel`, { method: "POST" }),
  tasks: (id: string) => req<TaskSummary[]>(`/api/runs/${id}/tasks`),
  candidates: (id: string) => req<CandidateOut[]>(`/api/runs/${id}/candidates`),
  variation: (id: string) => req<VariationMatrix>(`/api/runs/${id}/variation`),
  events: (id: string) => req<RunEvent[]>(`/api/runs/${id}/events/history`),
  task: (id: string) => req<TaskDetail>(`/api/tasks/${id}`),
  validation: (id: string) => req<ValidationOut[]>(`/api/tasks/${id}/validation`),
  revalidate: (id: string) => req<{ started: boolean }>(`/api/tasks/${id}/validate`, { method: "POST" }),
  demo: () => req<DemoBundle>("/api/demo"),
  explain: (id: string, question: string) =>
    req<ExplainOut>(`/api/runs/${id}/explain`, { method: "POST", body: JSON.stringify({ question }) }),
  reportUrl: (id: string, format: "html" | "json") => `/api/runs/${id}/report?format=${format}`,
  exportUrl: (id: string) => `/api/runs/${id}/export`,
};
