/**
 * Small helpers shared by Home, Setup, New run and Compare (owned by this set of pages only).
 * Kept local so the shared kit in components/ui.tsx stays untouched.
 */
import type { ReactNode } from "react";
import { ApiError } from "../../lib/api";
import { CopyButton, Notice, Tip, cn } from "../../components/ui";

/** Same look as <Button>, for <Link>s that navigate (a Link forwards refs, so it works inside <Tip>). */
const LINK_VARIANTS = {
  primary: "bg-accent text-white shadow-card hover:bg-accent-hover",
  secondary: "bg-card text-ink border border-line hover:border-line-strong hover:bg-paper",
  quiet: "text-accent hover:bg-accent-soft",
} as const;

export function buttonClass(variant: keyof typeof LINK_VARIANTS = "primary", size: "sm" | "md" = "md", className?: string) {
  return cn("inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors",
    size === "sm" ? "px-2.5 py-1.5 text-[13px]" : "px-3.5 py-2 text-sm", LINK_VARIANTS[variant], className);
}

/** "click" -> "Click". */
export function repoName(repo?: string | null) {
  if (!repo) return "the project";
  return repo.charAt(0).toUpperCase() + repo.slice(1);
}

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
export const numberWord = (n: number) => WORDS[n] ?? String(n);

export const ENGINE_CMD = "python -m backend ui";

/** True when the browser could not reach the engine at all (as opposed to the engine saying "no"). */
export function isUnreachable(err: unknown) {
  if (!err) return false;
  if (err instanceof ApiError) return err.status >= 500 || err.status === 0;
  return true;
}

export function errorText(err: unknown) {
  return err instanceof Error ? err.message : String(err ?? "");
}

/** Shown when the TaskOS engine (the Python back end) is not answering. */
export function EngineNotice({ what, tone = "problem" }: { what?: ReactNode; tone?: "problem" | "fixing" }) {
  return (
    <Notice tone={tone} title="TaskOS can't reach its engine right now."
      action={
        <Tip title={`Copies "${ENGINE_CMD}"`} text="Paste it into a terminal to fix this item.">
          <span className="inline-flex shrink-0"><CopyButton text={ENGINE_CMD} label="Copy command" /></span>
        </Tip>
      }>
      {what ?? "The engine is the part of TaskOS that does the work. The demo needs it too."}{" "}
      Start the engine with <code className="rounded bg-waiting-soft px-1 font-mono text-[12px] text-ink">{ENGINE_CMD}</code>,
      then reload this page.
    </Notice>
  );
}

/** A row of choices where exactly one is picked (real radio inputs, so arrow keys work). */
export function Segmented<T extends string | number>({ name, legend, options, value, onChange, className }: {
  name: string; legend: string; value: T; onChange: (v: T) => void; className?: string;
  options: { value: T; label: ReactNode }[];
}) {
  return (
    <fieldset className={cn("flex flex-wrap gap-2", className)}>
      <legend className="sr-only">{legend}</legend>
      {options.map((o) => {
        const id = `${name}-${o.value}`;
        const checked = o.value === value;
        return (
          <label key={id} htmlFor={id} className="cursor-pointer">
            <input id={id} type="radio" name={name} className="peer sr-only" checked={checked} onChange={() => onChange(o.value)} />
            <span className={cn("inline-flex min-w-[64px] items-center justify-center rounded-lg border px-4 py-2 text-sm transition-colors",
              "peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
              checked ? "border-accent bg-accent font-semibold text-white shadow-card" : "border-line bg-card text-ink hover:border-line-strong hover:bg-paper")}>
              {o.label}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
