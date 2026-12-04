import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

type Variant = "primary" | "secondary" | "ghost" | "danger";
const VARIANTS: Record<Variant, string> = {
  primary: "bg-blue-500 text-white hover:bg-blue-400 disabled:bg-blue-500/40",
  secondary: "bg-slate-800 text-slate-100 border border-slate-700 hover:bg-slate-700 disabled:opacity-50",
  ghost: "text-slate-300 hover:bg-slate-800 disabled:opacity-50",
  danger: "bg-rose-600/90 text-white hover:bg-rose-500 disabled:opacity-50",
};

export function Button({ variant = "primary", className, ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      className={cn("inline-flex items-center justify-center gap-2 rounded-md px-3.5 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed",
        VARIANTS[variant], className)}
      {...props}
    />
  );
}

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-lg border border-slate-800 bg-slate-900/70", className)} {...props} />;
}

export function CardHeader({ title, subtitle, right }: { title: ReactNode; subtitle?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-slate-800 px-5 py-3.5">
      <div>
        <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
        {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

type Tone = "neutral" | "good" | "bad" | "warn" | "info" | "busy";
const TONES: Record<Tone, string> = {
  neutral: "bg-slate-800 text-slate-300 border-slate-700",
  good: "bg-emerald-500/10 text-emerald-300 border-emerald-500/30",
  bad: "bg-rose-500/10 text-rose-300 border-rose-500/30",
  warn: "bg-amber-500/10 text-amber-300 border-amber-500/30",
  info: "bg-sky-500/10 text-sky-300 border-sky-500/30",
  busy: "bg-violet-500/10 text-violet-300 border-violet-500/30",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium", TONES[tone], className)}>
      {children}
    </span>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-0.5 truncate text-lg font-semibold tabular-nums text-slate-100">{value}</div>
      {hint && <div className="text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">{children}</div>;
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{msg}</div>;
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn("inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-600 border-t-blue-400", className)} />;
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1 border-b border-slate-800" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={cn("-mb-px border-b-2 px-3 py-2 text-sm",
            value === t.id ? "border-blue-400 text-slate-100" : "border-transparent text-slate-400 hover:text-slate-200")}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Code({ text, className }: { text: string | null | undefined; className?: string }) {
  if (!text) return <Empty>Not available yet.</Empty>;
  return (
    <pre className={cn("max-h-[560px] overflow-auto rounded-md border border-slate-800 bg-slate-950 p-4 text-xs leading-relaxed text-slate-300", className)}>
      {text}
    </pre>
  );
}
