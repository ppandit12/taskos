/**
 * App shell (blueprint Section 11 "Layout"): top bar with Search-or-ask, Help and Demo switch;
 * left menu named as plain actions in workflow order; optional Explain panel on the right.
 */
import { useEffect } from "react";
import { Link, NavLink, Outlet, useLocation, useMatch, useNavigate, useParams } from "react-router-dom";
import * as Switch from "@radix-ui/react-switch";
import { Activity, BookOpen, Columns3, House, ListChecks, Plus, Search, Send, ShieldCheck, Sparkles, type LucideIcon } from "lucide-react";
import { DEMO_ID, isDemo, useCurrentRunId, useRun } from "../lib/data";
import { runTitle } from "../lib/plain";
import { useUi } from "../lib/store";
import { CommandMenu } from "./CommandMenu";
import { ExplainPanel } from "./ExplainPanel";
import { GlossaryDrawer } from "./GlossaryDrawer";
import { Tip, cn } from "./ui";

interface NavItem { label: string; icon: LucideIcon; to?: string; run?: string; end?: boolean; hint: string }
const NAV: NavItem[] = [
  { label: "Home", icon: House, to: "/", end: true, hint: "Start here: build tasks, watch the demo, or reopen a run." },
  { label: "Check my computer", icon: ShieldCheck, to: "/setup", hint: "Make sure everything TaskOS needs is installed and running." },
  { label: "Start new run", icon: Plus, to: "/new", hint: "Build five new practice tasks, one decision at a time." },
  { label: "Live run", icon: Activity, run: "", end: true, hint: "Watch the factory work, step by step." },
  { label: "Tasks", icon: ListChecks, run: "/tasks", hint: "Every task of this run and whether it is ready." },
  { label: "Compare tasks", icon: Columns3, run: "/compare", hint: "Proof that the five tasks are really different." },
  { label: "Submit", icon: Send, run: "/submit", hint: "Everything the judges asked for, in one place." },
];

function MenuLink({ item, runId }: { item: NavItem; runId: string | null }) {
  const Icon = item.icon;
  const base = "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[14px]";
  if (item.run !== undefined && !runId) {
    return (
      <Tip title={item.label} text="Start a run or open the demo first." side="right">
        <span className={cn(base, "cursor-not-allowed text-ink-faint")} aria-disabled tabIndex={0}><Icon size={17} /> {item.label}</span>
      </Tip>
    );
  }
  const to = item.to ?? `/runs/${runId}${item.run}`;
  return (
    // NavLink's className is a function, which Radix's asChild cannot merge, so the tooltip anchors to a wrapper.
    <Tip title={item.label} text={item.hint} side="right">
      <span className="block">
        <NavLink to={to} end={item.end}
          className={({ isActive }) => cn(base, isActive ? "bg-accent-soft font-semibold text-accent" : "text-ink hover:bg-white/70")}>
          <Icon size={17} /> {item.label}
        </NavLink>
      </span>
    </Tip>
  );
}

export function DemoBanner() {
  const nav = useNavigate();
  return (
    <div className="flex items-center justify-center gap-3 border-b border-fixing/30 bg-fixing-soft px-6 py-1.5 text-[13px] text-ink">
      <span><b className="font-semibold text-fixing">Demo mode · simulated data.</b> A recorded example, not a live Harbor run. Nothing here costs money.</span>
      <button type="button" className="font-semibold text-accent hover:underline" onClick={() => nav("/")}>Leave demo</button>
    </div>
  );
}

export function Layout() {
  const { runId: routeRun } = useParams();
  const runId = useCurrentRunId();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const run = useRun(routeRun);
  const ui = useUi();
  const onLive = useMatch("/runs/:runId");
  const onTask = useMatch("/runs/:runId/tasks/:taskId");
  const demo = isDemo(routeRun);

  // Explain opens by default on Live run and Task pages; elsewhere only when asked.
  useEffect(() => {
    if (!routeRun) { ui.setExplainOpen(false); return; }
    if (onLive || onTask) { if (!ui.explainClosedByUser) ui.setExplainOpen(true); }
    else if (!ui.pendingQuestion) ui.setExplainOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, routeRun]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); ui.setCommandOpen(true); return; }
      const t = e.target as HTMLElement;
      const typing = t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName);
      const question = e.key === "?" || (e.key === "/" && e.shiftKey);
      if (question && !typing && !e.ctrlKey && !e.metaKey) { e.preventDefault(); ui.setGlossaryOpen(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const crumb = routeRun ? (demo ? "Demo run" : runTitle(run.data?.started_at)) : "Click 8.5.1";
  const showExplain = !!routeRun && ui.explainOpen;

  return (
    <div className="flex h-screen flex-col bg-paper">
      <header className="flex h-[52px] shrink-0 items-center gap-3 border-b border-line bg-card px-4">
        <Link to="/" className="flex items-center gap-2" aria-label="TaskOS home">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-accent text-[13px] font-bold text-white">T</span>
          <span className="text-[15px] font-semibold text-ink">TaskOS</span>
        </Link>
        <span className="truncate text-[13px] text-ink-muted">/ {crumb}</span>
        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={() => ui.setCommandOpen(true)}
            className="hidden w-64 items-center gap-2 rounded-full bg-[#F3F1EC] px-3.5 py-1.5 text-[13px] text-ink-muted hover:bg-[#ECE9E2] md:flex">
            <Search size={14} /> Search or ask… <kbd className="ml-auto font-sans text-[11px] text-ink-faint">Ctrl K</kbd>
          </button>
          <Tip text="Plain meanings of every word TaskOS uses. Shortcut: ?">
            <button type="button" onClick={() => ui.setGlossaryOpen(true)} className="rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-ink hover:bg-paper">? Help</button>
          </Tip>
          <Tip title="Demo mode" text="Practise on a recorded run. Nothing real runs and nothing costs money.">
            <label className="flex cursor-pointer items-center gap-2 rounded-full bg-waiting-soft px-2.5 py-1 text-[12.5px] text-ink-muted">
              Demo
              <Switch.Root checked={demo} onCheckedChange={(on) => nav(on ? `/runs/${DEMO_ID}` : "/")} aria-label="Demo mode"
                className="relative h-4 w-7 rounded-full bg-line-strong transition-colors data-[state=checked]:bg-fixing">
                <Switch.Thumb className="block h-3 w-3 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[13px]" />
              </Switch.Root>
            </label>
          </Tip>
        </div>
      </header>
      {demo && <DemoBanner />}

      <div className="flex min-h-0 flex-1">
        <nav className="flex w-[228px] shrink-0 flex-col border-r border-line bg-rail px-2.5 py-4" aria-label="Main menu">
          <div className="space-y-0.5">{NAV.map((item) => <MenuLink key={item.label} item={item} runId={runId} />)}</div>
          <div className="mx-2 my-4 border-t border-line" />
          <button type="button" onClick={() => ui.setGlossaryOpen(true)}
            className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[14px] text-ink-muted hover:bg-white/70 hover:text-ink">
            <BookOpen size={17} /> Glossary
          </button>
          <div className="mt-auto px-2.5 text-[11.5px] leading-relaxed text-ink-faint">Team MARG · Innodata Track 1<br />Harbor 0.25 · pallets/click</div>
        </nav>

        <main className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1200px] px-8 py-7"><Outlet /></div>
        </main>

        {showExplain && <ExplainPanel runId={routeRun!} onClose={() => ui.setExplainOpen(false, true)} />}
      </div>

      {routeRun && !showExplain && (
        <button type="button" onClick={() => ui.setExplainOpen(true, true)}
          className="fixed bottom-5 right-5 flex items-center gap-1.5 rounded-full bg-accent px-4 py-2.5 text-sm font-semibold text-white shadow-pop hover:bg-accent-hover">
          <Sparkles size={15} /> Explain
        </button>
      )}

      <CommandMenu />
      <GlossaryDrawer />
    </div>
  );
}
