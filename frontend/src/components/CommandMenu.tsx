/** Ctrl/⌘K "Search or ask": jump anywhere, run an action, or send a question to Explain. */
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Command } from "cmdk";
import { Activity, BookOpen, Columns3, House, ListChecks, PlayCircle, Plus, Send, ShieldCheck, Sparkles, SquareCheck } from "lucide-react";
import { DEMO_ID, useCurrentRunId, useRun } from "../lib/data";
import { useUi } from "../lib/store";

export function CommandMenu() {
  const open = useUi((s) => s.commandOpen);
  const setOpen = useUi((s) => s.setCommandOpen);
  const ask = useUi((s) => s.ask);
  const setGlossary = useUi((s) => s.setGlossaryOpen);
  const nav = useNavigate();
  const { runId: routeRun } = useParams();
  const runId = useCurrentRunId();
  const run = useRun(runId ?? undefined);
  const [q, setQ] = useState("");

  const close = () => { setOpen(false); setQ(""); };
  const go = (to: string) => { close(); nav(to); };
  const askIt = () => {
    const question = q.trim();
    close();
    ask(question);
    if (!routeRun) nav(`/runs/${runId ?? DEMO_ID}`);
  };

  return (
    <Command.Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())} label="Search or ask"
      overlayClassName="fixed inset-0 z-40 bg-ink/20"
      contentClassName="fixed left-1/2 top-[14vh] z-50 w-[min(600px,92vw)] -translate-x-1/2 overflow-hidden rounded-xl border border-line bg-card shadow-pop">
      <Command.Input value={q} onValueChange={setQ} placeholder="Search screens and tasks, or type a question…"
        className="w-full border-b border-line bg-transparent px-4 py-3.5 text-[15px] outline-none placeholder:text-ink-faint" />
      <Command.List className="max-h-[400px] overflow-y-auto p-2">
        {q.trim().length <= 2 && <Command.Empty>No matching screen or task.</Command.Empty>}
        {q.trim().length > 2 && (
          <Command.Group heading="Ask" forceMount>
            <Command.Item value={`ask ${q}`} onSelect={askIt} forceMount>
              <Sparkles size={16} className="text-accent" /> Ask Explain: “{q.trim()}”
            </Command.Item>
          </Command.Group>
        )}
        <Command.Group heading="Go to">
          <Command.Item onSelect={() => go("/")}><House size={16} /> Home</Command.Item>
          <Command.Item onSelect={() => go("/setup")}><ShieldCheck size={16} /> Check my computer</Command.Item>
          <Command.Item onSelect={() => go("/new")}><Plus size={16} /> Start new run</Command.Item>
          <Command.Item onSelect={() => go(`/runs/${DEMO_ID}`)}><PlayCircle size={16} /> Watch the demo</Command.Item>
        </Command.Group>
        {runId && (
          <Command.Group heading={runId === DEMO_ID ? "Demo run" : "This run"}>
            <Command.Item onSelect={() => go(`/runs/${runId}`)}><Activity size={16} /> Live run</Command.Item>
            <Command.Item onSelect={() => go(`/runs/${runId}/tasks`)}><ListChecks size={16} /> Tasks</Command.Item>
            <Command.Item onSelect={() => go(`/runs/${runId}/compare`)}><Columns3 size={16} /> Compare tasks</Command.Item>
            <Command.Item onSelect={() => go(`/runs/${runId}/submit`)}><Send size={16} /> Submit</Command.Item>
            {(run.data?.tasks ?? []).map((t) => (
              <Command.Item key={t.id} value={`task ${t.slot} ${t.title}`} onSelect={() => go(`/runs/${runId}/tasks/${t.id}`)}>
                <SquareCheck size={16} /> Task {t.slot} · {t.title}
              </Command.Item>
            ))}
          </Command.Group>
        )}
        <Command.Group heading="Help">
          <Command.Item onSelect={() => { close(); setGlossary(true); }}><BookOpen size={16} /> Open the glossary</Command.Item>
        </Command.Group>
      </Command.List>
      <div className="flex justify-between border-t border-line px-4 py-2 text-[11.5px] text-ink-faint">
        <span>↑ ↓ to move · Enter to open</span><span>Esc to close</span>
      </div>
    </Command.Dialog>
  );
}
