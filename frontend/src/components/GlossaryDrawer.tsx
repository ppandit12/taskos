/** "?" glossary drawer: the plain meaning of every word TaskOS uses, plus the seven checks. */
import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Search, X } from "lucide-react";
import { CHECKS, GLOSSARY } from "../lib/plain";
import { useUi } from "../lib/store";

export function GlossaryDrawer() {
  const open = useUi((s) => s.glossaryOpen);
  const setOpen = useUi((s) => s.setGlossaryOpen);
  const [q, setQ] = useState("");
  const f = q.trim().toLowerCase();
  const terms = GLOSSARY.filter((g) => !f || g.term.toLowerCase().includes(f) || g.plain.toLowerCase().includes(f));
  const checks = CHECKS.filter((c) => !f || `${c.name} ${c.technical} ${c.explain}`.toLowerCase().includes(f));
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/20" />
        <Dialog.Content className="fixed right-0 top-0 z-50 flex h-full w-[min(420px,100vw)] flex-col bg-card shadow-pop focus:outline-none">
          <div className="flex items-start justify-between border-b border-line px-5 py-4">
            <div>
              <Dialog.Title className="text-lg font-semibold text-ink">Glossary</Dialog.Title>
              <Dialog.Description className="text-[13px] text-ink-muted">Plain meanings of the words TaskOS uses.</Dialog.Description>
            </div>
            <Dialog.Close className="rounded p-1 text-ink-muted hover:bg-paper hover:text-ink" aria-label="Close the glossary"><X size={18} /></Dialog.Close>
          </div>
          <div className="border-b border-line px-5 py-3">
            <label className="flex items-center gap-2 rounded-lg border border-line bg-paper px-3 py-2 focus-within:border-accent">
              <Search size={15} className="text-ink-faint" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a word…" aria-label="Find a word"
                className="flex-1 bg-transparent text-sm outline-none" />
            </label>
          </div>
          <div className="flex-1 space-y-6 overflow-y-auto px-5 py-4">
            <dl className="space-y-3.5">
              {terms.map((g) => (
                <div key={g.term}>
                  <dt className="text-sm font-semibold text-ink">{g.term}</dt>
                  <dd className="text-[13.5px] leading-relaxed text-ink-muted">{g.plain}</dd>
                </div>
              ))}
            </dl>
            {checks.length > 0 && (
              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-faint">The seven checks</h3>
                <dl className="space-y-3.5">
                  {checks.map((c) => (
                    <div key={c.id}>
                      <dt className="text-sm font-semibold text-ink">{c.name}</dt>
                      <dd className="text-[13.5px] leading-relaxed text-ink-muted">{c.explain}</dd>
                      <dd className="mt-0.5 font-mono text-[11.5px] text-ink-faint">{c.technical}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
            {terms.length === 0 && checks.length === 0 && <p className="text-sm text-ink-muted">No word matches “{q}”.</p>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
