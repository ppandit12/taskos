/**
 * Submit (blueprint Section 12, screen 7): the judges' list of deliverables as a checklist, so
 * nothing is forgotten on deadline night. The main button downloads everything.
 */
import { useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { Check, Copy, Download, ExternalLink, FileText } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { isDemo, useRun } from "../lib/data";
import { useUi } from "../lib/store";
import type { Tone } from "../lib/plain";
import { Button, Card, Code, EmptyState, ErrorBox, Loading, PageHeader, StatusDot, cn } from "../components/ui";
import { DisabledTip, TipWrap, buttonClass, isReadyState, sortTasks, taskFolder, useTaskDetails } from "./parts/b-shared";

interface Item { id: string; title: string; detail: ReactNode; done: boolean; action?: ReactNode }

const videoKey = (runId: string) => `taskos.video.${runId}`;
function readVideo(runId: string) {
  try { return localStorage.getItem(videoKey(runId)) ?? ""; } catch { return ""; }
}
function isHttpUrl(s: string) {
  try { const u = new URL(s); return (u.protocol === "http:" || u.protocol === "https:") && !!u.hostname; } catch { return false; }
}

function VideoItem({ runId, value, editing, setEditing, onChange }: {
  runId: string; value: string; editing: boolean; setEditing: (v: boolean) => void; onChange: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  useEffect(() => { if (editing) { setDraft(value); setError(null); } }, [editing, value]);

  const save = (e: FormEvent) => {
    e.preventDefault();
    const v = draft.trim();
    if (!isHttpUrl(v)) { setError("Enter a full link that starts with http:// or https://"); return; }
    try { localStorage.setItem(videoKey(runId), v); } catch { /* storage blocked: keep it for this visit */ }
    onChange(v); setEditing(false);
  };
  const remove = () => {
    try { localStorage.removeItem(videoKey(runId)); } catch { /* ignore */ }
    onChange(""); setEditing(false);
  };

  if (editing) {
    return (
      <form onSubmit={save} className="mt-2 space-y-1.5" noValidate>
        <label htmlFor={id} className="block text-[12.5px] font-medium text-ink">Link to your walkthrough video</label>
        <div className="flex flex-wrap gap-2">
          <input id={id} type="url" inputMode="url" autoFocus value={draft} placeholder="https://…"
            onChange={(e) => { setDraft(e.target.value); setError(null); }}
            aria-invalid={!!error} aria-describedby={error ? `${id}-err` : undefined}
            className={cn("min-w-0 flex-1 basis-[220px] rounded-lg border bg-card px-3 py-1.5 text-[13.5px] text-ink outline-none focus:border-accent",
              error ? "border-problem" : "border-line")} />
          <Button type="submit" variant="secondary" size="sm">Save link</Button>
          <Button type="button" variant="quiet" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
        </div>
        {error && <p id={`${id}-err`} className="text-[12.5px] text-problem">{error}</p>}
        <p className="text-[12px] text-ink-faint">Saved in this browser only. Nothing is uploaded.</p>
      </form>
    );
  }
  if (value) {
    return (
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
        <a href={value} target="_blank" rel="noreferrer noopener" className="inline-flex min-w-0 items-center gap-1 break-all text-[12.5px] text-accent hover:underline">
          {value} <ExternalLink size={12} aria-hidden className="shrink-0" />
        </a>
        <button type="button" className="text-[12.5px] font-medium text-accent hover:underline" onClick={() => setEditing(true)}>Edit</button>
        <button type="button" className="text-[12.5px] text-ink-muted hover:text-problem hover:underline" onClick={remove}>Remove</button>
      </div>
    );
  }
  return null;
}

export default function Submit() {
  const { runId } = useParams();
  const demo = isDemo(runId);
  const setLastRun = useUi((s) => s.setLastRun);
  useEffect(() => { if (runId) setLastRun(runId); }, [runId, setLastRun]);
  const run = useRun(runId);
  const r = run.data;

  const [video, setVideo] = useState(() => (runId ? readVideo(runId) : ""));
  const [editingVideo, setEditingVideo] = useState(false);
  useEffect(() => { if (runId) setVideo(readVideo(runId)); }, [runId]);

  const ready = useMemo(() => sortTasks((r?.tasks ?? []).filter((t) => isReadyState(t.state))), [r]);
  const details = useTaskDetails(runId, ready.map((t) => t.id));
  const commands = useMemo(() => ready.flatMap((t, i) => {
    const folder = `output/${runId}/${taskFolder(details[i]?.package_dir, i + 1, t.title)}`;
    return [
      `# Task ${t.slot}: ${t.title}`,
      `harbor run -p ${folder} -a nop -k 1 -o jobs --no-delete -y`,
      `harbor run -p ${folder} -a oracle -k 1 -o jobs --no-delete -y`,
    ];
  }).join("\n"), [ready, details, runId]);
  const [copied, setCopied] = useState(false);
  const [showCommands, setShowCommands] = useState(false);

  const header = <PageHeader title="Ready to submit?" purpose="Everything the judges asked for, in one place." />;
  if (run.error) {
    const missing = run.error instanceof ApiError && run.error.status === 404;
    return (
      <div>
        {header}
        {missing
          ? <EmptyState title="We couldn't find this run." action={<Link to="/" className={buttonClass("primary")}>Go to Home</Link>}>The link may be old.</EmptyState>
          : <ErrorBox error={run.error} />}
      </div>
    );
  }
  if (!r) return <div>{header}<Loading>Loading the checklist…</Loading></div>;

  const packed = (r.completed_stages ?? []).includes("package") || r.status === "completed";
  const enoughTasks = ready.length >= r.n_tasks;
  const commit = r.base_commit ? r.base_commit.slice(0, 8) : null;

  const items: Item[] = [
    { id: "code", title: "Runnable source code", detail: "Repository with step-by-step setup (docs/SETUP.md)", done: true },
    {
      id: "tasks", title: `${r.n_tasks} task packages`, done: enoughTasks && packed,
      detail: enoughTasks && packed
        ? (commit ? `Each tagged to commit ${commit}…` : "Each tagged to the run's commit")
        : !enoughTasks ? `${ready.length} of ${r.n_tasks} ready so far` : "Ready, waiting to be packed (step 7)",
    },
    {
      id: "proof", title: "Proof that they work", done: r.status === "completed",
      detail: r.status === "completed" ? "Harbor logs, broken-answer scores, fixes made" : "Ready once the run finishes and writes its evidence report",
    },
    { id: "docs", title: "Technical explanation", detail: "This blueprint and the docs folder", done: true },
    { id: "models", title: "Models and tools declared", detail: "Listed in docs/MODELS_AND_TOOLS.md", done: true },
    {
      id: "video", title: "Walkthrough video", done: !!video,
      detail: video ? "Link saved" : "Not added yet",
      action: !video && !editingVideo ? (
        <TipWrap text="Paste the link to your 3–5 minute walkthrough video, for example on YouTube or Google Drive. It is saved in this browser only.">
          <Button variant="secondary" size="sm" onClick={() => setEditingVideo(true)}>Add link</Button>
        </TipWrap>
      ) : undefined,
    },
    { id: "secrets", title: "No secrets in the files", detail: "TaskOS never writes API keys into task folders", done: true },
  ];
  const doneCount = items.filter((i) => i.done).length;

  const downloadBody = (
    <>
      <span className="flex items-center gap-2 text-[16px] font-semibold"><Download size={18} aria-hidden /> Download tasks</span>
      <span className="mt-1 block text-[12.5px] opacity-85">{ready.length} folder{ready.length === 1 ? "" : "s"} + evidence · .zip</span>
    </>
  );
  const cardBase = "block w-full rounded-card px-4 py-3.5 text-left";

  return (
    <div>
      {header}

      <div className="mb-5">
        <div className="h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={doneCount}
          aria-label="Submission checklist progress">
          <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${(doneCount / items.length) * 100}%` }} />
        </div>
        <p className="mt-1.5 text-right text-[12.5px] font-semibold text-ink">{doneCount} of {items.length} done</p>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Card>
          <ul className="divide-y divide-line" aria-label="What the judges asked for">
            {items.map((it) => {
              const tone: Tone = it.done ? "ready" : "waiting";
              return (
                <li key={it.id} className="flex items-start gap-3 px-5 py-3.5">
                  <span className="mt-0.5"><StatusDot tone={tone} /></span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-semibold text-ink">
                      {it.title}<span className="sr-only">{it.done ? " (done)" : " (not done yet)"}</span>
                    </div>
                    <div className="text-[12.5px] text-ink-muted">{it.detail}</div>
                    {it.id === "video" && runId && (
                      <VideoItem runId={runId} value={video} editing={editingVideo} setEditing={setEditingVideo} onChange={setVideo} />
                    )}
                  </div>
                  {it.action}
                </li>
              );
            })}
          </ul>
        </Card>

        <div className="space-y-3">
          {demo || !packed ? (
            <DisabledTip className="block w-full" text={demo ? "Not available in the demo. A real run produces the download." : "Available once the run has packed its tasks"}>
              <span aria-disabled className={cn(cardBase, "cursor-not-allowed bg-accent/40 text-white")}>{downloadBody}</span>
            </DisabledTip>
          ) : (
            <TipWrap className="block w-full" text="This is what we hand in as sample outputs.">
              <a href={api.exportUrl(runId!)} className={cn(cardBase, "bg-accent text-white shadow-card hover:bg-accent-hover")} download>{downloadBody}</a>
            </TipWrap>
          )}

          {demo ? (
            <DisabledTip className="block w-full" text="Not available in the demo">
              <span aria-disabled className={cn(cardBase, "cursor-not-allowed border border-line bg-card opacity-60")}>
                <span className="flex items-center gap-2 text-[14px] font-semibold text-ink"><FileText size={16} aria-hidden /> Open evidence report</span>
                <span className="mt-0.5 block text-[12.5px] text-ink-muted">The one page to show the judges</span>
              </span>
            </DisabledTip>
          ) : (
            <TipWrap className="block w-full" text="The one page to show the judges.">
              <a href={api.reportUrl(runId!, "html")} target="_blank" rel="noreferrer noopener"
                className={cn(cardBase, "border border-line bg-card shadow-card hover:border-line-strong hover:bg-paper")}>
                <span className="flex items-center gap-2 text-[14px] font-semibold text-ink"><FileText size={16} aria-hidden /> Open evidence report <ExternalLink size={13} aria-hidden className="text-ink-faint" /></span>
                <span className="mt-0.5 block text-[12.5px] text-ink-muted">The one page to show the judges · opens in a new tab</span>
              </a>
            </TipWrap>
          )}

          {ready.length === 0 ? (
            <DisabledTip className="block w-full" text="Available once at least one task is ready">
              <span aria-disabled className={cn(cardBase, "cursor-not-allowed border border-line bg-card opacity-60")}>
                <span className="flex items-center gap-2 text-[14px] font-semibold text-ink"><Copy size={16} aria-hidden /> Copy check commands</span>
                <span className="mt-0.5 block text-[12.5px] text-ink-muted">Anyone can re-run Harbor themselves</span>
              </span>
            </DisabledTip>
          ) : (
            <TipWrap className="block w-full" text="Lets anyone re-check our results with the official tool.">
              <button type="button"
                onClick={() => navigator.clipboard?.writeText(commands).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); })}
                className={cn(cardBase, "border border-line bg-card shadow-card hover:border-line-strong hover:bg-paper")}>
                <span className="flex items-center gap-2 text-[14px] font-semibold text-ink">
                  {copied ? <Check size={16} aria-hidden className="text-ready" /> : <Copy size={16} aria-hidden />}
                  {copied ? "Copied" : "Copy check commands"}
                </span>
                <span className="mt-0.5 block text-[12.5px] text-ink-muted">
                  Anyone can re-run Harbor themselves · {ready.length * 2} commands for {ready.length} ready task{ready.length === 1 ? "" : "s"}
                </span>
              </button>
            </TipWrap>
          )}
          {ready.length > 0 && (
            <button type="button" onClick={() => setShowCommands((v) => !v)} aria-expanded={showCommands}
              className="rounded px-1 text-[12.5px] font-medium text-accent hover:underline">
              {showCommands ? "Hide the commands ‹" : "Show the commands ›"}
            </button>
          )}
          <span className="sr-only" aria-live="polite">{copied ? "Check commands copied" : ""}</span>

          <p className="px-1 text-[12.5px] text-ink-muted">Nothing is uploaded anywhere. You submit the files yourself.</p>
        </div>
      </div>

      {showCommands && ready.length > 0 && (
        <div className="mt-5">
          <h2 className="mb-1.5 text-[14px] font-semibold text-ink">Check commands</h2>
          <p className="mb-2 text-[12.5px] text-ink-muted">Run them from the TaskOS folder. "nop" must score 0.0 and "oracle" must score 1.0.</p>
          <Code text={commands} />
        </div>
      )}
    </div>
  );
}
