export type TaskState =
  | "QUEUED" | "GENERATING" | "VALIDATING" | "REPAIRING" | "ACCEPTED" | "REJECTED" | "PACKAGED";

export interface SystemCheck {
  key: string; label: string; ok: boolean; detail: string; fix: string | null; required: boolean;
}

export interface Repository {
  name: string; slug: string; language: string; adapter: boolean; url?: string; default_ref?: string; license?: string;
}

export interface Gate {
  nop_rewards?: (number | null)[];
  oracle_rewards?: (number | null)[];
  mutation_score?: number | null;
  mutation?: { total: number; killed: number; survived: number };
  second_solver_review?: string;
  second_solver?: Record<string, unknown>;
  upstream_leak?: string;
  precheck?: { f2p: number; feature_p2p: number; broken: number; regressions: number; apply_ok: boolean };
  attempt?: number;
}

export interface TaskSummary {
  id: string; slot: number; title: string; state: TaskState; label: string; attempt: number;
  status_note: string; category?: string | null; gate: Gate; updated_at?: string | null;
}

export interface RunSummary {
  id: string; repository: string; ref: string; base_commit: string | null; status: string; stage: string;
  stage_label: string; completed_stages: string[]; settings: Record<string, unknown>; budget_usd: number;
  spent_usd: number; started_at: string; completed_at: string | null; error: string | null; active: boolean;
  accepted: number; n_tasks: number; task_counts: Record<string, number>;
}

export interface RunDetail extends RunSummary {
  tasks: TaskSummary[]; candidate_counts: Record<string, number>;
}

export interface RunEvent {
  id: number; run_id: string; task_id: string | null; stage: string | null; type: string; level: string;
  message: string; payload: Record<string, unknown>; created_at: string;
}

export interface CandidateOut {
  id: string; ordinal: number; title: string; category: string; behaviour: string; verdict: string;
  reason: string | null; acceptance_criteria: string[]; new_api: string[]; files: string[]; difficulty?: string;
  scores?: Record<string, unknown>;
}

export interface VariationMatrix {
  rows: { candidate_id: string; title: string; category: string; behaviour: string; new_api: string[];
          acceptance_criteria: string[]; files: string[]; symbols: string[] }[];
  pairs: { a: string; b: string; behaviour_similarity: number; criteria_similarity: number;
           file_overlap: string[]; symbol_overlap: string[]; api_overlap: string[] }[];
  threshold: number; note: string;
}

export interface TaskDetail extends TaskSummary {
  run_id: string;
  candidate: Record<string, any>;
  repairs: { attempt: number; reason: string; action: string; created_at: string }[];
  package_dir: string | null;
  files: {
    instruction: string | null; tests: string | null; patch: string | null; task_toml: string | null;
    dockerfile: string | null; fail_to_pass: string[]; pass_to_pass_count: number; second_solver_patch: string | null;
  };
  metadata: Record<string, unknown>;
}

export interface ValidationOut {
  id: string; attempt: number; check_type: string; run_index: number; status: string; reward: number | null;
  mutation_score: number | null; duration_sec: number; log_path: string | null; details: Record<string, any>;
  created_at: string;
}

export interface DemoBundle {
  demo_label: string;
  run: RunDetail;
  events: RunEvent[];
  candidates: CandidateOut[];
  variation: VariationMatrix;
  task_details: Record<string, TaskDetail>;
  validations: Record<string, ValidationOut[]>;
}

export interface ExplainOut {
  answer: string;
  /** "rules": built directly from saved events; "model": written by the fast model from those events. */
  mode: "rules" | "model";
  source_event_id: number | null;
  source_time: string | null;
}
