/**
 * Shared UI kit — "Calm workshop" design system (blueprint Section 11).
 * Rules: one primary button per screen; status = colour + icon + word; every ⓘ answers
 * "what happens if I click?" and "why would I?".
 */
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { forwardRef, useState, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from "react";
import * as Tooltip from "@radix-ui/react-tooltip";
import * as Switch from "@radix-ui/react-switch";
import { Check, Circle, Copy, Info, RotateCcw, X } from "lucide-react";
import type { TaskState } from "../lib/types";
import { TASK_STATE, type Tone } from "../lib/plain";
import { bannerDismissed, dismissBanner } from "../lib/store";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/* ------------------------------------------------------------------ buttons */
type Variant = "primary" | "secondary" | "quiet" | "danger" | "ghost";
const VARIANTS: Record<Variant, string> = {
  primary: "bg-accent text-white shadow-card hover:bg-accent-hover disabled:bg-accent/40",
  secondary: "bg-card text-ink border border-line hover:border-line-strong hover:bg-paper disabled:opacity-50",
  quiet: "text-accent hover:bg-accent-soft disabled:opacity-50",
  ghost: "text-accent hover:bg-accent-soft disabled:opacity-50",
  danger: "bg-card text-problem border border-problem/60 hover:bg-problem-soft disabled:opacity-50",
};

/** Button look, also usable on links: <Link className={buttonClass("secondary")}>. */
export function buttonClass(variant: Variant = "primary", size: "sm" | "md" = "md", className?: string) {
  return cn("inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed",
    size === "sm" ? "px-2.5 py-1.5 text-[13px]" : "px-3.5 py-2 text-sm", VARIANTS[variant], className);
}

/** Forwards its ref so it can sit directly inside <Tip> and Radix `asChild` triggers. */
export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" }>(
  function Button({ variant = "primary", size = "md", className, type = "button", ...props }, ref) {
    return <button ref={ref} type={type} className={buttonClass(variant, size, className)} {...props} />;
  },
);

/* -------------------------------------------------------------------- cards */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-card border border-line bg-card shadow-card", className)} {...props} />;
}

export function CardHeader({ title, subtitle, right }: { title: ReactNode; subtitle?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-3.5">
      <div>
        <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
        {subtitle && <p className="mt-0.5 text-[13px] text-ink-muted">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

/* ------------------------------------------------------------------- status */
const TONE_CLASS: Record<Tone, string> = {
  waiting: "bg-waiting-soft text-waiting",
  working: "bg-accent-soft text-accent",
  fixing: "bg-fixing-soft text-fixing",
  ready: "bg-ready-soft text-ready",
  problem: "bg-problem-soft text-problem",
};

export function ToneIcon({ tone, size = 12 }: { tone: Tone; size?: number }) {
  if (tone === "ready") return <Check size={size} strokeWidth={3} aria-hidden />;
  if (tone === "problem") return <X size={size} strokeWidth={3} aria-hidden />;
  if (tone === "fixing") return <RotateCcw size={size} strokeWidth={2.5} aria-hidden />;
  if (tone === "working") return <span className="relative inline-flex h-2 w-2" aria-hidden>
    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-50" />
    <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" /></span>;
  return <Circle size={size - 2} strokeWidth={2.5} aria-hidden />;
}

/** Status chip: colour + icon + word, never colour alone. */
export function StatusChip({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold",
      TONE_CLASS[tone], className)}>
      <ToneIcon tone={tone} /> {children}
    </span>
  );
}

export function TaskStateChip({ state, className }: { state: TaskState; className?: string }) {
  const s = TASK_STATE[state];
  return (
    <Tip title={s.label} text={s.explain}>
      <span className={cn("inline-flex", className)}><StatusChip tone={s.tone}>{s.label}</StatusChip></span>
    </Tip>
  );
}

/** Small round status icon, e.g. in check lists. */
export function StatusDot({ tone, size = 20 }: { tone: Tone; size?: number }) {
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-full", TONE_CLASS[tone])} style={{ width: size, height: size }}>
      <ToneIcon tone={tone} size={Math.round(size * 0.55)} />
    </span>
  );
}

/** Legacy badge (kept for older screens); maps old tones onto the new palette. */
type LegacyTone = "neutral" | "good" | "bad" | "warn" | "info" | "busy";
const LEGACY: Record<LegacyTone, Tone> = { neutral: "waiting", good: "ready", bad: "problem", warn: "fixing", info: "working", busy: "working" };
export function Badge({ tone = "neutral", children, className }: { tone?: LegacyTone; children: ReactNode; className?: string }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", TONE_CLASS[LEGACY[tone]], className)}>{children}</span>;
}

/** Neutral tag, e.g. a feature area. */
export function Tag({ children, accent, className }: { children: ReactNode; accent?: boolean; className?: string }) {
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium",
    accent ? "bg-accent-soft text-accent" : "bg-waiting-soft text-ink-muted", className)}>{children}</span>;
}

/* ------------------------------------------------------------------ tooltip */
/** Wraps any trigger with a tooltip that opens on hover and on keyboard focus. */
export function Tip({ title, text, children, side = "top" }:
  { title?: ReactNode; text: ReactNode; children: ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content side={side} sideOffset={6} collisionPadding={12}
          className="z-50 max-w-[280px] rounded-lg bg-ink px-3 py-2 text-[12.5px] leading-snug text-[#E9E6E0] shadow-pop">
          {title && <div className="mb-0.5 font-semibold text-white">{title}</div>}
          {text}
          <Tooltip.Arrow className="fill-ink" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

/** The ⓘ icon button: explains a control or a number without leaving the page. */
export function InfoTip({ title, text, label, side }: { title?: ReactNode; text: ReactNode; label?: string; side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <Tip title={title} text={text} side={side}>
      <button type="button" aria-label={label ?? (typeof title === "string" ? `About ${title}` : "More information")}
        className="inline-grid h-5 w-5 place-items-center rounded-full text-ink-faint hover:bg-accent-soft hover:text-accent">
        <Info size={14} />
      </button>
    </Tip>
  );
}

/* ------------------------------------------------------------- page header */
/**
 * Every page: plain title (a question or statement), one-line purpose, optional dismissable
 * purpose banner, and the page's actions on the right.
 */
export function PageHeader({ eyebrow, title, purpose, banner, bannerKey, actions, children }: {
  eyebrow?: ReactNode; title: ReactNode; purpose?: ReactNode; banner?: ReactNode; bannerKey?: string;
  actions?: ReactNode; children?: ReactNode;
}) {
  const [hidden, setHidden] = useState(() => (bannerKey ? bannerDismissed(bannerKey) : false));
  return (
    <header className="mb-6 space-y-4">
      {banner && !hidden && (
        <div className="flex items-center gap-2.5 rounded-lg bg-accent-soft px-3.5 py-2 text-[13px] text-ink">
          <Info size={15} className="shrink-0 text-accent" aria-hidden />
          <span className="flex-1">{banner}</span>
          <button type="button" aria-label="Hide this note" className="rounded p-0.5 text-ink-muted hover:bg-white/70 hover:text-ink"
            onClick={() => { setHidden(true); if (bannerKey) dismissBanner(bannerKey); }}>
            <X size={14} />
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          {eyebrow && <div className="mb-1 text-[13px] text-ink-muted">{eyebrow}</div>}
          <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.01em] text-ink">{title}</h1>
          {purpose && <p className="mt-1.5 max-w-2xl text-[14.5px] text-ink-muted">{purpose}</p>}
          {children}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ inputs */
export function Toggle({ checked, onChange, label, disabled, id }: {
  checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean; id: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <Switch.Root id={id} checked={checked} onCheckedChange={onChange} disabled={disabled}
        className="relative h-[18px] w-8 shrink-0 rounded-full bg-line-strong transition-colors data-[state=checked]:bg-accent disabled:opacity-60">
        <Switch.Thumb className="block h-3.5 w-3.5 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[15px]" />
      </Switch.Root>
      <label htmlFor={id} className={cn("text-sm text-ink", disabled && "text-ink-muted")}>{label}</label>
    </div>
  );
}

export function CopyButton({ text, label = "Copy", className }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button variant="secondary" size="sm" className={className}
      onClick={() => { navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }}>
      {done ? <Check size={14} /> : <Copy size={14} />} {done ? "Copied" : label}
    </Button>
  );
}

/* ---------------------------------------------------------------- feedback */
export function ProgressRing({ value, total, size = 44 }: { value: number; total: number; size?: number }) {
  const r = (size - 6) / 2, c = 2 * Math.PI * r, frac = total ? value / total : 0;
  return (
    <svg width={size} height={size} role="img" aria-label={`${value} of ${total}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#E8E4DC" strokeWidth={5} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={frac >= 1 ? "#2F7D4F" : "#4A55C9"} strokeWidth={5}
        strokeDasharray={`${c * frac} ${c}`} strokeLinecap="round" transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontSize={11} fontWeight={650} fill="#1F1E1B">{value}/{total}</text>
    </svg>
  );
}

/** A problem with its fix right next to it (UX rule 5). */
export function Notice({ tone = "problem", title, children, action }: { tone?: Tone; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  const border: Record<Tone, string> = { problem: "border-problem/50", fixing: "border-fixing/50", ready: "border-ready/40", working: "border-accent/40", waiting: "border-line" };
  return (
    <div className={cn("flex items-start gap-3 rounded-card border bg-card px-4 py-3", border[tone])} role={tone === "problem" ? "alert" : undefined}>
      <StatusDot tone={tone} />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-ink">{title}</div>
        {children && <div className="mt-0.5 text-[13px] text-ink-muted">{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-card border border-dashed border-line-strong bg-card/60 px-6 py-10 text-center">
      <div className="text-[15px] font-semibold text-ink">{title}</div>
      {children && <p className="mx-auto mt-1 max-w-md text-[13.5px] text-ink-muted">{children}</p>}
      {action && <div className="mt-4 flex justify-center gap-2">{action}</div>}
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-ink-muted">{label}</div>
      <div className="mt-0.5 truncate text-lg font-semibold tabular-nums text-ink">{value}</div>
      {hint && <div className="text-xs text-ink-muted">{hint}</div>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-card border border-dashed border-line-strong p-8 text-center text-sm text-ink-muted">{children}</div>;
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return <Notice tone="problem" title="Something went wrong">{msg}</Notice>;
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn("inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-line-strong border-t-accent", className)} aria-hidden />;
}

export function Loading({ children = "Loading…" }: { children?: ReactNode }) {
  return <div className="flex items-center gap-2 py-10 text-sm text-ink-muted"><Spinner /> {children}</div>;
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-line" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm",
            value === t.id ? "border-accent font-semibold text-ink" : "border-transparent text-ink-muted hover:text-ink")}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Code({ text, className }: { text: string | null | undefined; className?: string }) {
  if (!text) return <Empty>Not available yet.</Empty>;
  return (
    <pre className={cn("max-h-[560px] overflow-auto rounded-lg border border-line bg-[#F3F1EC] p-4 font-mono text-xs leading-relaxed text-ink", className)}>
      {text}
    </pre>
  );
}
