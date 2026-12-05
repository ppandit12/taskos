/**
 * Hand-drawn shapes (rough.js), used only for the factory map and the "How it works" strip,
 * so the process feels approachable (blueprint Section 11).
 */
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import rough from "roughjs";
import { cn } from "./ui";

const gen = rough.generator();

interface PathInfo { d: string; stroke: string; strokeWidth: number; fill?: string }

function render(paths: PathInfo[]) {
  return paths.map((p, i) => (
    <path key={i} d={p.d} stroke={p.stroke} strokeWidth={p.strokeWidth} fill={p.fill ?? "none"} strokeLinecap="round" />
  ));
}

/** A box with a sketchy outline drawn behind its children; resizes with its content. */
export function RoughBox({ children, className, stroke = "#1F1E1B", fill, dashed, seed = 1, roughness = 1.1, strokeWidth = 1.3 }: {
  children?: ReactNode; className?: string; stroke?: string; fill?: string; dashed?: boolean; seed?: number;
  roughness?: number; strokeWidth?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.offsetWidth, h: el.offsetHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const paths = useMemo(() => {
    if (size.w < 8 || size.h < 8) return [];
    return gen.toPaths(gen.rectangle(2, 2, size.w - 4, size.h - 4, {
      stroke, strokeWidth, roughness, seed, bowing: 1.2,
      fill, fillStyle: "solid", strokeLineDash: dashed ? [6, 5] : undefined,
    })) as PathInfo[];
  }, [size.w, size.h, stroke, strokeWidth, roughness, seed, fill, dashed]);
  return (
    <div ref={ref} className={cn("relative", className)}>
      <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>{render(paths)}</svg>
      <div className="relative">{children}</div>
    </div>
  );
}

/** A short hand-drawn arrow pointing right. */
export function SketchArrow({ width = 30, color = "#1F1E1B", seed = 3, className }: { width?: number; color?: string; seed?: number; className?: string }) {
  const paths = useMemo(() => {
    const o = { stroke: color, strokeWidth: 1.4, roughness: 0.9, seed };
    return [gen.line(2, 10, width - 3, 10, o), gen.line(width - 10, 4, width - 3, 10, o), gen.line(width - 10, 16, width - 3, 10, o)]
      .flatMap((d) => gen.toPaths(d)) as PathInfo[];
  }, [width, color, seed]);
  return <svg width={width} height={20} className={cn("shrink-0 overflow-visible", className)} aria-hidden>{render(paths)}</svg>;
}
