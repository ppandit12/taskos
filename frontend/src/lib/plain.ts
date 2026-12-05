/**
 * Plain-language vocabulary shared by every screen (blueprint Sections 7, 10 and 13).
 * Screens show `label`/`name`; the technical wording appears only in tooltips and detail views.
 */
import type { TaskState } from "./types";

export type Tone = "waiting" | "working" | "fixing" | "ready" | "problem";

export const TASK_STATE: Record<TaskState, { label: string; tone: Tone; explain: string }> = {
  QUEUED: { label: "Waiting", tone: "waiting", explain: "Waiting for its turn. TaskOS builds two tasks at a time." },
  GENERATING: { label: "Creating", tone: "working", explain: "Writing the instructions, the hidden tests and the answer key." },
  VALIDATING: { label: "Checking", tone: "working", explain: "Running the seven checks inside sealed Docker boxes." },
  REPAIRING: { label: "Fixing", tone: "fixing", explain: "A check failed. TaskOS is rewriting only the part that was wrong (up to 3 tries)." },
  ACCEPTED: { label: "Ready", tone: "ready", explain: "Passed every check." },
  PACKAGED: { label: "Ready", tone: "ready", explain: "Passed every check and is packed for hand-in." },
  REJECTED: { label: "Not passed", tone: "problem", explain: "Failed its checks too many times, so a reserve idea took its place." },
};

/** Columns of the factory map, left to right. The last one only appears when it has cards. */
export const LANES: { id: string; label: string; states: TaskState[] }[] = [
  { id: "waiting", label: "Waiting", states: ["QUEUED"] },
  { id: "creating", label: "Creating", states: ["GENERATING"] },
  { id: "checking", label: "Checking", states: ["VALIDATING"] },
  { id: "fixing", label: "Fixing", states: ["REPAIRING"] },
  { id: "ready", label: "Ready", states: ["ACCEPTED", "PACKAGED"] },
  { id: "rejected", label: "Not passed", states: ["REJECTED"] },
];

export const STAGES: { id: string; short: string; label: string; explain: string }[] = [
  { id: "prepare", short: "Prepare", label: "Preparing the project", explain: "Downloading Click and locking it to one exact saved version (a commit)." },
  { id: "analyze", short: "Read code", label: "Reading the code", explain: "Learning Click's public features and how its tests are written." },
  { id: "baseline", short: "Old tests", label: "Running Click's own tests", explain: "Running Click's 2,356 existing tests to make sure the starting point is healthy. Usually 2–3 minutes." },
  { id: "ideate", short: "Ideas", label: "Inventing feature ideas", explain: "An AI proposes about 18 new features across seven areas of Click." },
  { id: "filter", short: "Pick 5", label: "Picking five different ideas", explain: "Bug fixes, ideas already in Click and look-alikes are dropped; the five most different are kept." },
  { id: "build", short: "Build", label: "Building and checking tasks", explain: "Writing each task and running the seven checks. Failed checks are fixed automatically." },
  { id: "package", short: "Pack", label: "Packing for hand-in", explain: "Writing the official Harbor folders and one zip file." },
  { id: "report", short: "Report", label: "Writing the evidence report", explain: "One page of proof for the judges." },
];

export const CHECKS: { id: string; name: string; technical: string; explain: string; required: boolean }[] = [
  { id: "nop", name: "Not already solved", technical: "Harbor NOP check · reward must be 0.0", explain: "We run the tests on the untouched project. The feature isn't there yet, so its tests must fail.", required: true },
  { id: "oracle", name: "Answer key works", technical: "Harbor Oracle check · reward must be 1.0", explain: "We apply our model answer and every test must pass.", required: true },
  { id: "regression", name: "Nothing else broke", technical: "pass_to_pass regression tests", explain: "All of Click's existing tests still pass with the answer applied.", required: true },
  { id: "mutation", name: "Tests catch wrong answers", technical: "Mutation testing · at least 80% of mutants caught", explain: "We break the answer on purpose in small ways. Good tests notice.", required: false },
  { id: "solver", name: "Instructions are enough", technical: "Independent second solver", explain: "A different AI builds the feature from the instructions alone, without tests or answer key.", required: false },
  { id: "leak", name: "Not copied from Click", technical: "Upstream-leak check", explain: "The feature must not already exist in later versions of Click.", required: true },
  { id: "variation", name: "Different from the others", technical: "Variation matrix · similarity below the limit", explain: "Each task must change behaviour that the other four don't.", required: true },
];

export const GLOSSARY: { term: string; plain: string }[] = [
  { term: "Task", plain: "A practice exercise for an AI coding assistant: instructions, hidden tests and an answer key." },
  { term: "Task factory", plain: "Software that produces many coding exercises automatically. That is what TaskOS is." },
  { term: "Run", plain: "One trip through the factory: from reading the project to five packed tasks." },
  { term: "Click", plain: "An open-source Python library for building command-line programs. It is the project we build tasks from." },
  { term: "Commit", plain: "One exact saved version of a project, named by a 40-character code." },
  { term: "Instructions", plain: "What the AI being tested reads. It is the only part of a task it can see." },
  { term: "Hidden tests", plain: "Small programs that check whether the feature was built correctly. The tested AI never sees them." },
  { term: "Answer key", plain: "Our own working version of the feature, used to prove the task can be solved." },
  { term: "Harbor", plain: "The official grading tool of the hackathon. It runs each task in a sealed box and gives a score from 0 to 1." },
  { term: "Docker container", plain: "A sealed box on your computer where tests run, with no internet, so results are repeatable." },
  { term: "Reward", plain: "Harbor's score: 0 = feature missing, 1 = feature fully working and nothing else broken." },
  { term: "Regression test", plain: "One of Click's existing tests. It proves old behaviour still works." },
  { term: "Broken answer (mutant)", plain: "A copy of the answer key we broke on purpose, to check that the tests notice." },
  { term: "Demo mode", plain: "A recorded run you can click through. Nothing real runs and nothing costs money." },
];

export const RUN_STATUS: Record<string, { label: string; tone: Tone }> = {
  queued: { label: "Starting", tone: "waiting" },
  running: { label: "Running", tone: "working" },
  completed: { label: "Finished", tone: "ready" },
  failed: { label: "Stopped with a problem", tone: "problem" },
  paused: { label: "Paused", tone: "fixing" },
  interrupted: { label: "Paused", tone: "fixing" },
  cancelled: { label: "Stopped", tone: "fixing" },
};
export const runStatus = (s: string) => RUN_STATUS[s] ?? { label: s, tone: "waiting" as Tone };

export const CATEGORY_LABEL: Record<string, string> = {
  parameter_processing: "Parameter handling",
  command_interaction: "Command behaviour",
  context_management: "Context & settings",
  help_documentation: "Help text",
  completion: "Shell completion",
  testing_utilities: "Testing helpers",
  termui_output: "Terminal output",
};
export const categoryLabel = (c?: string | null) => (c ? CATEGORY_LABEL[c] ?? c.replace(/_/g, " ") : "");

/** "6 Dec, 14:02" style label for a run start time. */
export function runTitle(startedAt?: string | null) {
  if (!startedAt) return "Run";
  const d = new Date(startedAt.endsWith("Z") || startedAt.includes("+") ? startedAt : startedAt + "Z");
  return `Run · ${d.toLocaleDateString([], { day: "numeric", month: "short" })}, ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}
