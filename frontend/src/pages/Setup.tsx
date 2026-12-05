import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import { api } from "../lib/api";
import type { SystemCheck } from "../lib/types";
import type { Tone } from "../lib/plain";
import { Button, Card, CopyButton, Notice, PageHeader, ProgressRing, Spinner, StatusDot, Tag, Tip, cn } from "../components/ui";
import { EngineNotice, buttonClass, errorText, isUnreachable } from "./parts/a-kit";
import { commandFrom, wordsFor } from "./parts/a-checks";

function toneOf(c: SystemCheck): Tone {
  if (c.ok) return "ready";
  return c.required ? "problem" : "fixing";
}

/** The engine's fix text says "click Retry"; on this page the button is called "Check again". */
const plainFix = (fix: string) => fix.replace(/click Retry/gi, "press Check again");

function CheckRow({ check }: { check: SystemCheck }) {
  const [open, setOpen] = useState(false);
  const w = wordsFor(check.key, check.label);
  const tone = toneOf(check);
  const cmd = commandFrom(check.fix);
  const howId = `how-${check.key}`;

  return (
    <li className={cn("rounded-card border bg-card px-4 py-3 shadow-card",
      tone === "problem" ? "border-problem/70" : tone === "fixing" ? "border-fixing/70" : "border-line")}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="pt-0.5"><StatusDot tone={tone} size={22} /></div>
        <div className="min-w-0 flex-1 basis-[260px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-ink">{check.ok ? w.name : w.failTitle}</span>
            <span className="sr-only">{check.ok ? "(ready)" : check.required ? "(needs fixing)" : "(optional, missing)"}</span>
            {!check.required && <Tag>optional</Tag>}
          </div>
          <p className="mt-0.5 text-[13px] text-ink-muted">
            {w.purpose}{!check.ok && <> {w.hint}</>}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <Tip title={check.label} text="What TaskOS found on this computer.">
            <span tabIndex={0} className="max-w-[260px] truncate font-mono text-[12px] text-ink-muted">{check.detail}</span>
          </Tip>
          {!check.ok && cmd && (
            <Tip title={`Copies "${cmd}"`} text="Paste it into a terminal to fix this item.">
              <span className="inline-flex"><CopyButton text={cmd} label="Copy command" /></span>
            </Tip>
          )}
          {!check.ok && check.fix && (
            <Button variant="secondary" size="sm" aria-expanded={open} aria-controls={howId} onClick={() => setOpen((o) => !o)}>
              {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />} Show me how
            </Button>
          )}
        </div>
      </div>

      {!check.ok && check.fix && open && (
        <div id={howId} className="ml-[38px] mt-3 rounded-lg border border-line bg-paper px-4 py-3 text-[13px] text-ink">
          <ol className="list-decimal space-y-1.5 pl-4">
            {cmd ? (
              <>
                <li>Open a terminal (on Windows: press Start, type <b>PowerShell</b>, press Enter).</li>
                <li>Paste this and press Enter:
                  <pre className="mt-1.5 whitespace-pre-wrap rounded-md border border-line bg-card px-3 py-2 font-mono text-[12px]">{cmd}</pre>
                </li>
                <li>Come back here and press <b>Check again</b>.</li>
              </>
            ) : (
              <>
                <li>{plainFix(check.fix)}</li>
                <li>Come back here and press <b>Check again</b>.</li>
              </>
            )}
          </ol>
          {cmd && plainFix(check.fix).trim() !== cmd && (
            <p className="mt-2.5 text-[12.5px] text-ink-muted">
              Full advice from TaskOS: <span className="font-mono text-[12px] text-ink">{plainFix(check.fix)}</span>
            </p>
          )}
        </div>
      )}
    </li>
  );
}

export default function Setup() {
  const q = useQuery({ queryKey: ["system"], queryFn: api.systemCheck, retry: false });
  const checks = q.data ?? [];
  const ok = checks.filter((c) => c.ok).length;
  const blockers = checks.filter((c) => !c.ok && c.required);
  const ready = !!q.data && blockers.length === 0;

  return (
    <div>
      <PageHeader title="Is my computer ready?"
        purpose="TaskOS needs a few things. Fix anything marked, then press Check again."
        actions={<>
          {q.data && <ProgressRing value={ok} total={checks.length} />}
          <Tip text="After fixing something, press this to confirm it is now ready.">
            <span className="inline-flex">
              <Button onClick={() => q.refetch()} disabled={q.isFetching}>
                {q.isFetching ? <Spinner className="border-white/40 border-t-white" /> : <RefreshCw size={15} />} Check again
              </Button>
            </span>
          </Tip>
        </>} />

      <div aria-live="polite" className="sr-only">
        {q.isFetching ? "Checking your computer." : q.data ? `${ok} of ${checks.length} ready.` : ""}
      </div>

      {q.isLoading && (
        <Card className="px-5 py-6">
          <div className="flex items-center gap-2.5 text-sm text-ink-muted"><Spinner /> Checking your computer… this takes a few seconds</div>
          <ul className="mt-4 space-y-2" aria-hidden>
            {["Python", "Git", "Docker", "Harbor", "AI model", "Disk space"].map((n) => (
              <li key={n} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2.5 text-[13px] text-ink-faint">
                <span className="h-5 w-5 rounded-full bg-waiting-soft" /> {n}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {q.error ? (
        isUnreachable(q.error)
          ? <EngineNotice what="The checks are done by the TaskOS engine, and it isn't answering." />
          : <Notice tone="problem" title="The check couldn't finish.">{errorText(q.error)} Press Check again to retry.</Notice>
      ) : null}

      {q.data && (
        <div className="space-y-4">
          {ready ? (
            <Notice tone="ready" title="Your computer is ready for a real run."
              action={<Link to="/new" className={buttonClass("secondary", "sm")}>Start a run →</Link>}>
              {checks.length - ok > 0 ? "Only optional items are missing. You can still fix them later." : "Every check passed."}
            </Notice>
          ) : (
            <Notice tone="fixing" title={`${blockers.length} ${blockers.length === 1 ? "thing needs" : "things need"} you before a real run.`}
              action={<Link to="/runs/demo" className={buttonClass("quiet", "sm")}>Try the demo meanwhile</Link>}>
              Each marked row below says what to do. The demo works without them.
            </Notice>
          )}
          <ul className="space-y-2">
            {checks.map((c) => <CheckRow key={c.key} check={c} />)}
          </ul>
        </div>
      )}
    </div>
  );
}
