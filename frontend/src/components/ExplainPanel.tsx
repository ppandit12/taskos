/**
 * Explain panel (blueprint Section 10, rule 8): ask about the current run in your own words.
 * Answers come only from the run's saved events; each answer names the event it relied on.
 */
import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ArrowUp, CornerDownRight, Sparkles, X } from "lucide-react";
import { api } from "../lib/api";
import { fmtTime, useRun } from "../lib/data";
import { useUi } from "../lib/store";
import type { ExplainOut } from "../lib/types";
import { cn } from "./ui";

type Msg = { role: "user"; text: string } | { role: "assistant"; text: string; out?: ExplainOut; failed?: boolean };

export function ExplainPanel({ runId, onClose }: { runId: string; onClose: () => void }) {
  const pending = useUi((s) => s.pendingQuestion);
  const clearPending = useUi((s) => s.clearPending);
  const run = useRun(runId);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => { setMsgs([]); }, [runId]);

  const ask = useMutation({
    mutationFn: (q: string) => api.explain(runId, q),
    onSuccess: (out) => setMsgs((m) => [...m, { role: "assistant", text: out.answer, out }]),
    onError: (e) => setMsgs((m) => [...m, { role: "assistant", failed: true,
      text: `I couldn't answer that right now (${e instanceof Error ? e.message : "unknown error"}). Try again in a moment.` }]),
  });

  const send = (raw: string) => {
    const q = raw.trim();
    if (!q || ask.isPending) return;
    setMsgs((m) => [...m, { role: "user", text: q }]);
    setInput("");
    ask.mutate(q);
  };

  useEffect(() => {
    if (pending) { send(pending); clearPending(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);

  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [msgs.length, ask.isPending]);

  const fixing = run.data?.tasks.find((t) => t.state === "REPAIRING");
  const firstFixed = run.data?.tasks.find((t) => t.attempt > 0);
  const suggestions = [
    fixing ? `Why is task ${fixing.slot} being fixed?` : firstFixed ? `Why did task ${firstFixed.slot} need fixing?` : "How did task 1 go?",
    "When will it finish?",
    "Is anything going wrong?",
    'What does "broken answer" mean?',
  ];

  return (
    <aside className="flex h-full w-[340px] shrink-0 flex-col border-l border-line bg-card" aria-label="Explain">
      <div className="flex items-start justify-between border-b border-line px-4 py-3">
        <div>
          <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-ink"><Sparkles size={15} className="text-accent" /> Explain</h2>
          <p className="text-xs text-ink-muted">Ask anything about this run</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close the Explain panel"
          className="rounded p-1 text-ink-muted hover:bg-paper hover:text-ink"><X size={16} /></button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {msgs.length === 0 && (
          <p className="text-[13.5px] leading-relaxed text-ink-muted">
            Ask in your own words. Answers come only from what this run has recorded, never from guesses.
          </p>
        )}
        {msgs.map((m, i) => m.role === "user" ? (
          <div key={i} className="ml-8 rounded-2xl rounded-br-md bg-waiting-soft px-3.5 py-2 text-[13.5px] text-ink">{m.text}</div>
        ) : (
          <div key={i} className="space-y-1.5">
            <p className={cn("text-[14px] leading-relaxed", m.failed ? "text-problem" : "text-ink")}>{m.text}</p>
            {m.out && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-ink-muted">
                {m.out.source_time && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-accent">
                    <CornerDownRight size={11} /> from event at {fmtTime(m.out.source_time)}
                  </span>
                )}
                <span>{m.out.mode === "model" ? "Written by AI from saved events" : "Built from saved events"}</span>
              </div>
            )}
          </div>
        ))}
        {ask.isPending && (
          <div className="flex gap-1 py-1" aria-label="Thinking">
            {[0, 1, 2].map((d) => <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-faint" style={{ animationDelay: `${d * 120}ms` }} />)}
          </div>
        )}
        <div className="pt-2">
          <div className="mb-1.5 text-xs font-semibold text-ink-muted">Try asking</div>
          <div className="flex flex-wrap gap-1.5">
            {suggestions.map((s) => (
              <button key={s} type="button" onClick={() => send(s)} disabled={ask.isPending}
                className="rounded-full border border-line px-2.5 py-1 text-left text-[12.5px] text-ink hover:border-accent/50 hover:bg-accent-soft disabled:opacity-50">
                {s}
              </button>
            ))}
          </div>
        </div>
        <div ref={bottom} />
      </div>

      <form className="border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <div className="flex items-center gap-2 rounded-full border border-line bg-paper py-1 pl-4 pr-1 focus-within:border-accent">
          <input value={input} onChange={(e) => setInput(e.target.value)} maxLength={500} placeholder="Ask about this run…"
            aria-label="Your question" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-faint" />
          <button type="submit" disabled={!input.trim() || ask.isPending} aria-label="Ask"
            className="grid h-7 w-7 place-items-center rounded-full bg-accent text-white disabled:bg-accent/40"><ArrowUp size={15} /></button>
        </div>
      </form>
    </aside>
  );
}
