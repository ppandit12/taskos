import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useCandidates, useRun, useVariation } from "../lib/data";
import { categoryLabel, type Tone } from "../lib/plain";
import type { CandidateOut, TaskSummary, VariationMatrix } from "../lib/types";
import { Card, CardHeader, EmptyState, InfoTip, Loading, Notice, PageHeader, StatusChip, Tag, Tip, cn } from "../components/ui";
import { buttonClass, errorText, numberWord, repoName } from "./parts/a-kit";

const RULE_TIP = "Proves the five tasks are really different, as the rules require.";
const PREVIEW = 5;

type Pair = VariationMatrix["pairs"][number];

interface Item {
  cid: string;
  title: string;
  category: string;
  /** The task number people see ("task 3"). */
  num: number;
  taskId?: string;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const sim = (p?: Pair) => (p ? Math.max(p.behaviour_similarity ?? 0, p.criteria_similarity ?? 0) : 0);
const pct = (v: number) => Math.round(v * 100);
const shortFile = (f: string) => f.split("/").pop() ?? f;

/**
 * Variation rows carry candidate ids, tasks carry slots. Match by title (tasks are named after their idea);
 * anything unmatched takes the next unused live task in slot order, then falls back to row order.
 */
function mapRows(rows: VariationMatrix["rows"], tasks: TaskSummary[] | undefined): Item[] {
  const live = [...(tasks ?? [])].filter((t) => t.state !== "REJECTED").sort((a, b) => a.slot - b.slot);
  const used = new Set<string>();
  const byTitle = new Map(live.map((t) => [norm(t.title), t]));
  const first = rows.map((r) => {
    const t = byTitle.get(norm(r.title));
    if (t && !used.has(t.id)) { used.add(t.id); return t; }
    return undefined;
  });
  const items = rows.map((r, i) => {
    let t = first[i];
    if (!t) { t = live.find((x) => !used.has(x.id)); if (t) used.add(t.id); }
    return { cid: r.candidate_id, title: r.title, category: r.category, num: t?.slot ?? i + 1, taskId: t?.id };
  });
  // Slots must be unique to be useful as names; if not, number by row order.
  if (new Set(items.map((x) => x.num)).size !== items.length) items.forEach((x, i) => { x.num = i + 1; });
  return items.sort((a, b) => a.num - b.num);
}

/* ---------------------------------------------------------------- rejected-idea chips */
function reasonChip(c: CandidateOut, items: Item[], repo: string, replaced: boolean): { label: string; tone: Tone; why: string } {
  const r = (c.reason ?? "").toLowerCase();
  const raw = c.reason ?? c.verdict;
  if (replaced) return { label: "Failed its checks", tone: "problem", why: "It was picked, but its task failed the checks too many times, so a spare idea took its place." };
  const named = (c.reason ?? "").match(/'([^']+)'/)?.[1];
  if (r.includes("bug fix") || r.includes("refactor")) return { label: "Bug fix · not allowed", tone: "problem", why: raw };
  if (r.includes("upstream") || r.includes("leak")) return { label: `Already in later ${repo}`, tone: "fixing", why: raw };
  if (r.includes("network") || r.includes("credential") || r.includes("internet") || r.includes("security"))
    return { label: "Needs internet", tone: "problem", why: raw };
  if (r.includes("overlap") || r.includes("same api") || r.includes("similar")) {
    const hit = named ? items.find((x) => norm(x.title) === norm(named)) : undefined;
    return { label: hit ? `Too close to task ${hit.num}` : "Too close to another task", tone: "waiting", why: raw };
  }
  if (r.includes("too big") || r.includes("too large") || r.includes("scope")) return { label: "Too big for one task", tone: "waiting", why: raw };
  if (r.includes("untestable") || r.includes("acceptance criteria")) return { label: "Too vague to test", tone: "waiting", why: raw };
  if (c.verdict === "reserve" || r.includes("reserve"))
    return { label: "Kept as a spare", tone: "waiting", why: "A good idea kept in reserve, in case one of the chosen tasks fails its checks." };
  let clean = (c.reason ?? c.verdict ?? "Not used").replace(/\([^)]*\)/g, "").replace(/_/g, " ").trim();
  clean = clean.charAt(0).toUpperCase() + clean.slice(1);
  if (clean.length > 34) clean = clean.slice(0, 32).trimEnd() + "…";
  return { label: clean, tone: "waiting", why: raw };
}

const TONE_ORDER: Record<Tone, number> = { problem: 0, fixing: 1, working: 2, waiting: 3, ready: 4 };

function UnusedIdeas({ candidates, items, tasks, repo, loading, error }: {
  candidates?: CandidateOut[]; items: Item[]; tasks?: TaskSummary[]; repo: string; loading: boolean; error: unknown;
}) {
  const [all, setAll] = useState(false);
  const rejectedTitles = new Set((tasks ?? []).filter((t) => t.state === "REJECTED").map((t) => norm(t.title)));
  const unused = (candidates ?? [])
    .map((c) => {
      const replaced = c.verdict === "selected" && rejectedTitles.has(norm(c.title));
      return { c, replaced, chip: reasonChip(c, items, repo, replaced) };
    })
    .filter((x) => x.c.verdict !== "selected" || x.replaced)
    // Rejected ideas first (that's the proof), spares last.
    .sort((a, b) => (a.c.verdict === "reserve" ? 1 : 0) - (b.c.verdict === "reserve" ? 1 : 0)
      || TONE_ORDER[a.chip.tone] - TONE_ORDER[b.chip.tone] || a.c.ordinal - b.c.ordinal);
  const shown = all ? unused : unused.slice(0, PREVIEW);

  return (
    <Card>
      <CardHeader title={`Ideas we didn't use${candidates ? ` (${unused.length})` : ""}`} subtitle="Every idea we left out, with the reason." />
      <div className="px-5 py-3">
        {loading && <Loading>Loading the ideas…</Loading>}
        {error ? <Notice tone="fixing" title="We couldn't load the ideas.">{errorText(error)}</Notice> : null}
        {candidates && unused.length === 0 && <p className="py-4 text-sm text-ink-muted">Every idea was used. Nothing was left out.</p>}
        <ul className="divide-y divide-line">
          {shown.map(({ c, chip }) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2.5">
              <span className="min-w-0 flex-1 text-[13.5px] text-ink">{c.title}</span>
              <Tip title={chip.label} text={chip.why}>
                <span tabIndex={0} className="inline-flex rounded-full"><StatusChip tone={chip.tone}>{chip.label}</StatusChip></span>
              </Tip>
            </li>
          ))}
        </ul>
        {unused.length > PREVIEW && (
          <Tip text={RULE_TIP}>
            <button type="button" aria-expanded={all} onClick={() => setAll((a) => !a)} className={buttonClass("quiet", "sm", "-ml-2.5 mt-1")}>
              {all ? "Show fewer ‹" : `Show ${unused.length - PREVIEW} more ›`}
            </button>
          </Tip>
        )}
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------------- grid */
function cellStyle(v: number) {
  const a = Math.min(0.9, 0.05 + v * 1.25);
  return { background: `rgba(74, 85, 201, ${a})`, color: a > 0.5 ? "#fff" : "#1F1E1B" };
}

function pairText(p: Pair | undefined) {
  if (!p) return "No shared files or features.";
  const files = p.file_overlap.map(shortFile);
  const apis = [...p.api_overlap, ...p.symbol_overlap];
  const parts: string[] = [];
  if (files.length) parts.push(`Both touch ${files.join(", ")}.`);
  if (apis.length) parts.push(`Shared code names: ${apis.join(", ")}.`);
  return parts.length ? parts.join(" ") : "No shared files or features.";
}

function Grid({ items, pairs, threshold, top, runId }: {
  items: Item[]; pairs: Map<string, Pair>; threshold: number; top: [string, string] | null; runId: string;
}) {
  const [picked, setPicked] = useState<[Item, Item] | null>(null);
  const isTop = (a: string, b: string) => !!top && ((top[0] === a && top[1] === b) || (top[0] === b && top[1] === a));
  const limit = pct(threshold);
  const pp = picked ? pairs.get(`${picked[0].cid}|${picked[1].cid}`) : undefined;

  return (
    <Card>
      <CardHeader title="How alike each pair is"
        right={<InfoTip title="Similarity" text="Word overlap of what each feature does and of its acceptance criteria (Jaccard). We show the higher of the two." />} />
      <div className="px-5 py-4">
        <div className="overflow-x-auto">
          <table className="border-separate" style={{ borderSpacing: 3 }}>
            <caption className="sr-only">Percent alike for every pair of tasks</caption>
            <thead>
              <tr>
                <td />
                {items.map((c) => (
                  <th key={c.cid} scope="col" className="w-12 pb-1 text-center text-xs font-semibold text-ink-muted">
                    <span className="sr-only">Task </span>{c.num}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.cid}>
                  <th scope="row" className="pr-2 text-right text-xs font-semibold text-ink-muted"><span className="sr-only">Task </span>{r.num}</th>
                  {items.map((c) => {
                    if (r.cid === c.cid) {
                      return <td key={c.cid} className="h-12 w-12 rounded-md bg-waiting-soft text-center text-xs text-ink-faint" aria-label="Same task">—</td>;
                    }
                    const p = pairs.get(`${r.cid}|${c.cid}`);
                    const v = sim(p);
                    const bold = isTop(r.cid, c.cid);
                    const active = picked && picked[0].cid === r.cid && picked[1].cid === c.cid;
                    return (
                      <td key={c.cid} className="p-0">
                        <Tip title={`Task ${r.num} and task ${c.num} · ${pct(v)}% alike`}
                          text={<><span className="block">{r.num}. {r.title}</span><span className="block">{c.num}. {c.title}</span>
                            <span className="mt-1 block">{pairText(p)}</span></>}>
                          <button type="button" onClick={() => setPicked([r, c])} onFocus={() => setPicked([r, c])}
                            aria-label={`Task ${r.num} and task ${c.num}: ${pct(v)}% alike`}
                            className={cn("h-12 w-12 rounded-md text-center text-[13px] tabular-nums",
                              bold ? "font-bold" : "font-normal", active && "ring-2 ring-ink ring-offset-1",
                              v >= threshold && "outline outline-2 outline-problem")}
                            style={cellStyle(v)}>
                            {pct(v)}
                          </button>
                        </Tip>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-ink-muted">
          <span className="h-2.5 w-24 rounded-full" aria-hidden
            style={{ background: `linear-gradient(to right, ${cellStyle(0).background}, ${cellStyle(threshold).background})` }} />
          <span>% alike. Darker = more alike. Under {limit}% counts as different.</span>
        </div>

        <div className="mt-3 min-h-[56px] rounded-lg border border-line bg-paper px-3.5 py-2.5 text-[13px] text-ink" aria-live="polite">
          {picked ? (
            <>
              <div className="font-semibold">Task {picked[0].num} and task {picked[1].num} are {pct(sim(pp))}% alike.</div>
              <div className="mt-0.5 text-ink-muted">{pairText(pp)}</div>
            </>
          ) : <span className="text-ink-muted">Click a square to see what two tasks have in common.</span>}
        </div>

        <h3 className="mb-2 mt-5 text-[13px] font-semibold text-ink">The {numberWord(items.length)} tasks</h3>
        <ol className="space-y-1.5">
          {items.map((it) => (
            <li key={it.cid} className="flex flex-wrap items-center gap-2 text-[13.5px]">
              <span className="w-5 shrink-0 text-right font-semibold tabular-nums text-ink-muted">{it.num}</span>
              {it.taskId
                ? <Link to={`/runs/${runId}/tasks/${it.taskId}`} className="min-w-0 text-ink hover:text-accent hover:underline">{it.title}</Link>
                : <span className="min-w-0 text-ink">{it.title}</span>}
              {it.category && <Tag accent>{categoryLabel(it.category)}</Tag>}
            </li>
          ))}
        </ol>
      </div>
    </Card>
  );
}

/* ---------------------------------------------------------------- page */
export default function Compare() {
  const { runId = "" } = useParams();
  const vm = useVariation(runId);
  const run = useRun(runId);
  const cands = useCandidates(runId);
  const repo = repoName(run.data?.repository ?? "click");

  const items = useMemo(() => (vm.data ? mapRows(vm.data.rows, run.data?.tasks) : []), [vm.data, run.data?.tasks]);
  const pairs = useMemo(() => {
    const m = new Map<string, Pair>();
    vm.data?.pairs.forEach((p) => { m.set(`${p.a}|${p.b}`, p); m.set(`${p.b}|${p.a}`, p); });
    return m;
  }, [vm.data]);

  const threshold = vm.data?.threshold ?? 0.34;
  const top = useMemo(() => {
    let best: { a: Item; b: Item; v: number } | null = null;
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const v = sim(pairs.get(`${items[i].cid}|${items[j].cid}`));
      if (!best || v > best.v) best = { a: items[i], b: items[j], v };
    }
    return best;
  }, [items, pairs]);

  const n = items.length;
  const N = numberWord(n);
  const tooClose = top ? top.v >= threshold : false;
  const title = n ? `How different are the ${N} tasks?` : "How different are the tasks?";

  return (
    <div>
      <PageHeader title={title}
        purpose={<>The rules ask for substantively different tasks. This page shows how alike each pair is, and every idea we left out. <InfoTip text={RULE_TIP} label="Why this page exists" /></>} />

      {vm.isLoading && <Loading>Loading the comparison…</Loading>}

      {vm.error && !vm.isLoading ? (
        <EmptyState title="Nothing to compare yet."
          action={<Link to={`/runs/${runId}`} className={buttonClass("secondary")}>Open Live run</Link>}>
          This page fills in once TaskOS has picked the {numberWord(run.data?.n_tasks ?? 5)} ideas (step 5 of 8, “Picking five different ideas”).
          If the run is still going, come back in a few minutes.
        </EmptyState>
      ) : null}

      {vm.data && n === 0 && (
        <EmptyState title="No tasks were picked in this run.">The idea list below shows why each idea was left out.</EmptyState>
      )}

      {vm.data && n > 0 && (
        <div className="space-y-5">
          <div className={cn("rounded-card px-5 py-3.5", tooClose ? "border border-fixing/50 bg-fixing-soft" : "bg-accent-soft")} role="status">
            {n === 1 ? (
              <div className="text-sm font-semibold text-ink">Only one task so far, so there is nothing to compare yet.</div>
            ) : tooClose && top ? (
              <>
                <div className="text-[15px] font-semibold text-ink">Two of the tasks may be too alike.</div>
                <p className="mt-0.5 text-[13.5px] text-ink">
                  Task {top.a.num} and task {top.b.num} are {pct(top.v)}% alike. The limit is {pct(threshold)}%, so one of them may need replacing.
                </p>
              </>
            ) : top ? (
              <>
                <div className="text-[15px] font-semibold text-ink">All {N} change different parts of {repo}.</div>
                <p className="mt-0.5 text-[13.5px] text-ink">
                  Most alike: task {top.a.num} and task {top.b.num} at {pct(top.v)}%. The limit is {pct(threshold)}%, so all {N} count as different.
                </p>
              </>
            ) : null}
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Grid items={items} pairs={pairs} threshold={threshold} top={top ? [top.a.cid, top.b.cid] : null} runId={runId} />
            <UnusedIdeas candidates={cands.data} items={items} tasks={run.data?.tasks} repo={repo} loading={cands.isLoading} error={cands.error} />
          </div>
        </div>
      )}
    </div>
  );
}
