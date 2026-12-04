import { Link, NavLink, Outlet, useParams } from "react-router-dom";
import { Boxes, FlaskConical, Grid3x3, LayoutDashboard, PlusCircle, ShieldCheck, FileCheck2 } from "lucide-react";
import { cn } from "./ui";
import { isDemo } from "../lib/data";
import { useUi } from "../lib/store";

function Item({ to, icon: Icon, children, end }: { to: string; icon: typeof Boxes; children: React.ReactNode; end?: boolean }) {
  return (
    <NavLink to={to} end={end}
      className={({ isActive }) => cn("flex items-center gap-2.5 rounded-md px-3 py-2 text-sm",
        isActive ? "bg-slate-800 text-white" : "text-slate-400 hover:bg-slate-900 hover:text-slate-200")}>
      <Icon size={16} /> {children}
    </NavLink>
  );
}

export function DemoBanner() {
  return (
    <div className="border-b border-amber-500/40 bg-amber-500/15 px-6 py-2 text-center text-xs font-semibold tracking-wide text-amber-200">
      DEMO MODE · SIMULATED DATA — recorded example, not a live Harbor validation run
    </div>
  );
}

export function Layout() {
  const { runId } = useParams();
  const lastRunId = useUi((s) => s.lastRunId);
  const current = runId ?? lastRunId;
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-56 shrink-0 flex-col border-r border-slate-800 bg-slate-950 px-3 py-4">
        <Link to="/" className="mb-6 flex items-center gap-2 px-2">
          <div className="grid h-8 w-8 place-items-center rounded-md bg-blue-500/20 text-blue-300"><Boxes size={18} /></div>
          <div>
            <div className="text-sm font-semibold text-white">TaskOS</div>
            <div className="text-[11px] text-slate-500">Coding task factory</div>
          </div>
        </Link>
        <nav className="space-y-1">
          <Item to="/" icon={LayoutDashboard} end>Home</Item>
          <Item to="/setup" icon={ShieldCheck}>Setup check</Item>
          <Item to="/new" icon={PlusCircle}>New run</Item>
        </nav>
        {current && (
          <>
            <div className="mb-1 mt-6 px-3 text-[11px] uppercase tracking-wide text-slate-600">
              {isDemo(current) ? "Demo run" : "Current run"}
            </div>
            <nav className="space-y-1">
              <Item to={`/runs/${current}`} icon={FlaskConical} end>Live board</Item>
              <Item to={`/runs/${current}/variation`} icon={Grid3x3}>Variation matrix</Item>
              <Item to={`/runs/${current}/evidence`} icon={FileCheck2}>Evidence & export</Item>
            </nav>
          </>
        )}
        <div className="mt-auto px-3 text-[11px] leading-relaxed text-slate-600">
          Local-first · Harbor 0.25 · pallets/click<br />Innodata Track 1 · Team MARG
        </div>
      </aside>
      <main className="min-w-0 flex-1">
        {isDemo(runId) && <DemoBanner />}
        <div className="mx-auto max-w-[1400px] px-8 py-6"><Outlet /></div>
      </main>
    </div>
  );
}
