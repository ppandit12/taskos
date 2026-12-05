import { useMemo } from "react";
import { Empty, cn } from "./ui";

interface FileDiff { path: string; lines: { kind: "add" | "del" | "ctx" | "hunk"; text: string; oldNo?: number; newNo?: number }[] }

function parse(patch: string): FileDiff[] {
  const files: FileDiff[] = [];
  let cur: FileDiff | null = null;
  let o = 0, n = 0;
  for (const raw of patch.split("\n")) {
    if (raw.startsWith("diff --git")) {
      const m = raw.match(/ b\/(.+)$/);
      cur = { path: m ? m[1] : raw, lines: [] };
      files.push(cur);
      continue;
    }
    if (!cur || raw.startsWith("index ") || raw.startsWith("--- ") || raw.startsWith("+++ ") ||
        raw.startsWith("new file") || raw.startsWith("deleted file")) continue;
    if (raw.startsWith("@@")) {
      const m = raw.match(/@@ -(\d+)(?:,\d+)? \+(\d+)/);
      if (m) { o = +m[1]; n = +m[2]; }
      cur.lines.push({ kind: "hunk", text: raw });
    } else if (raw.startsWith("+")) cur.lines.push({ kind: "add", text: raw.slice(1), newNo: n++ });
    else if (raw.startsWith("-")) cur.lines.push({ kind: "del", text: raw.slice(1), oldNo: o++ });
    else if (raw.startsWith("\\")) continue;
    else cur.lines.push({ kind: "ctx", text: raw.slice(1), oldNo: o++, newNo: n++ });
  }
  return files;
}

export function DiffView({ patch }: { patch: string | null | undefined }) {
  const files = useMemo(() => (patch ? parse(patch) : []), [patch]);
  if (!patch) return <Empty>No patch available yet.</Empty>;
  return (
    <div className="space-y-4">
      {files.map((f) => {
        const adds = f.lines.filter((l) => l.kind === "add").length;
        const dels = f.lines.filter((l) => l.kind === "del").length;
        return (
          <div key={f.path} className="overflow-hidden rounded-lg border border-line">
            <div className="flex items-center justify-between bg-paper px-3 py-2 text-xs">
              <code className="font-mono text-ink">{f.path}</code>
              <span><span className="text-ready">+{adds}</span> <span className="text-problem">−{dels}</span></span>
            </div>
            <div className="max-h-[520px] overflow-auto bg-card">
              <table className="w-full border-collapse font-mono text-xs leading-5">
                <tbody>
                  {f.lines.map((l, i) => (
                    <tr key={i} className={cn(l.kind === "add" && "bg-ready-soft", l.kind === "del" && "bg-problem-soft",
                      l.kind === "hunk" && "bg-accent-soft text-accent")}>
                      <td className="w-10 select-none px-2 text-right text-ink-faint">{l.oldNo ?? ""}</td>
                      <td className="w-10 select-none px-2 text-right text-ink-faint">{l.newNo ?? ""}</td>
                      <td className={cn("w-4 select-none text-center", l.kind === "add" ? "text-ready" : l.kind === "del" ? "text-problem" : "text-ink-faint")}>
                        {l.kind === "add" ? "+" : l.kind === "del" ? "−" : ""}
                      </td>
                      <td className="whitespace-pre pr-4 text-ink">{l.text}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}
