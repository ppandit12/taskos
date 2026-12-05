/**
 * A small, safe Markdown renderer for instruction.md: headings, paragraphs, bullet and numbered
 * lists, block quotes, inline code, bold/italic, links (http/https only) and fenced code blocks.
 * It builds React elements only; no HTML string is ever injected.
 */
import { useMemo, useState, type ReactNode } from "react";

type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "para"; text: string }
  | { kind: "list"; ordered: boolean; start: number; items: string[] }
  | { kind: "code"; lang: string; text: string }
  | { kind: "quote"; text: string }
  | { kind: "rule" };

const BULLET = /^\s{0,3}[-*+]\s+(.*)$/;
const NUMBERED = /^\s{0,3}(\d+)[.)]\s+(.*)$/;

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    const fence = line.match(/^\s*(```|~~~)\s*([\w+-]*)/);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++; // closing fence
      blocks.push({ kind: "code", lang: fence[2], text: body.join("\n") });
      continue;
    }
    const h = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) { blocks.push({ kind: "heading", level: h[1].length, text: h[2] }); i++; continue; }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { blocks.push({ kind: "rule" }); i++; continue; }

    if (/^\s{0,3}>/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) body.push(lines[i++].replace(/^\s{0,3}>\s?/, ""));
      blocks.push({ kind: "quote", text: body.join(" ") });
      continue;
    }

    const b = line.match(BULLET), n = line.match(NUMBERED);
    if (b || n) {
      const ordered = !b;
      const items: string[] = [];
      const start = n ? parseInt(n[1], 10) : 1;
      while (i < lines.length) {
        const cur = lines[i];
        const m = ordered ? cur.match(NUMBERED) : cur.match(BULLET);
        if (m) { items.push(ordered ? m[2] : m[1]); i++; continue; }
        // Indented continuation of the previous item.
        if (cur.trim() && /^\s{2,}/.test(cur) && items.length && !cur.trim().startsWith("```")) {
          items[items.length - 1] += " " + cur.trim(); i++; continue;
        }
        // A blank line inside a list continues it only when the next line is another item.
        if (!cur.trim() && i + 1 < lines.length && (ordered ? NUMBERED : BULLET).test(lines[i + 1])) { i++; continue; }
        break;
      }
      blocks.push({ kind: "list", ordered, start, items });
      continue;
    }

    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^\s*(```|~~~|#{1,6}\s|>)/.test(lines[i]) &&
      !BULLET.test(lines[i]) && !NUMBERED.test(lines[i])) para.push(lines[i++].trim());
    blocks.push({ kind: "para", text: para.join(" ") });
  }
  return blocks;
}

const INLINE = /(`+)([\s\S]*?[^`])\1(?!`)|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;

function inline(text: string, keyBase = "i"): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0, k = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const key = `${keyBase}-${k++}`;
    if (m[1]) out.push(<code key={key} className="rounded bg-[#F3F1EC] px-1 py-px font-mono text-[0.88em] text-ink">{m[2].trim()}</code>);
    else if (m[3]) out.push(<strong key={key} className="font-semibold text-ink">{inline(m[3], key)}</strong>);
    else if (m[4]) out.push(<em key={key}>{inline(m[4], key)}</em>);
    else if (m[5]) {
      const href = m[6];
      out.push(/^https?:\/\//i.test(href)
        ? <a key={key} href={href} target="_blank" rel="noreferrer noopener" className="text-accent underline underline-offset-2">{m[5]}</a>
        : <span key={key}>{m[5]}</span>);
    }
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function renderBlock(b: Block, i: number): ReactNode {
  switch (b.kind) {
    case "heading": {
      const cls = b.level <= 1 ? "text-[18px] font-semibold text-ink" : b.level === 2 ? "mt-5 text-[15px] font-semibold text-ink" : "mt-4 text-[14px] font-semibold text-ink";
      const Tag = (`h${Math.min(6, b.level + 2)}`) as "h3" | "h4" | "h5" | "h6";
      return <Tag key={i} className={cls}>{inline(b.text, `h${i}`)}</Tag>;
    }
    case "para":
      return <p key={i} className="text-[14px] leading-relaxed text-ink">{inline(b.text, `p${i}`)}</p>;
    case "list": {
      const items = b.items.map((it, j) => <li key={j} className="pl-1 leading-relaxed">{inline(it, `l${i}-${j}`)}</li>);
      return b.ordered
        ? <ol key={i} start={b.start} className="list-decimal space-y-1.5 pl-6 text-[14px] text-ink">{items}</ol>
        : <ul key={i} className="list-disc space-y-1.5 pl-6 text-[14px] text-ink">{items}</ul>;
    }
    case "code":
      return (
        <pre key={i} className="overflow-x-auto rounded-lg bg-[#F3F1EC] px-3.5 py-2.5 font-mono text-[12.5px] leading-relaxed text-ink">
          <code>{b.text}</code>
        </pre>
      );
    case "quote":
      return <blockquote key={i} className="border-l-2 border-line-strong pl-3 text-[14px] text-ink-muted">{inline(b.text, `q${i}`)}</blockquote>;
    case "rule":
      return <hr key={i} className="border-line" />;
  }
}

/** Renders Markdown as readable text. With `previewBlocks`, long documents start collapsed. */
export function Markdown({ text, previewBlocks }: { text: string; previewBlocks?: number }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  const [full, setFull] = useState(false);
  const cut = previewBlocks != null && !full && blocks.length > previewBlocks + 2;
  const shown = cut ? blocks.slice(0, previewBlocks) : blocks;
  return (
    <div className="space-y-3">
      {shown.map(renderBlock)}
      {previewBlocks != null && blocks.length > previewBlocks + 2 && (
        <button type="button" onClick={() => setFull((v) => !v)} aria-expanded={full}
          className="rounded text-[13px] font-medium text-accent hover:underline">
          {full ? "Show less ‹" : "Show the full instructions ›"}
        </button>
      )}
    </div>
  );
}
