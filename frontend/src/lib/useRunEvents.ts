import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { RunEvent } from "./types";

/**
 * Live run events over SSE. On (re)connect the browser sends Last-Event-ID, the server replays
 * anything missed from SQLite, and we refetch run state first so the board is never stale.
 */
export function useRunEvents(runId: string | undefined) {
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const seen = useRef<Set<number>>(new Set());
  const qc = useQueryClient();

  useEffect(() => {
    if (!runId) return;
    seen.current = new Set();
    setEvents([]);
    const es = new EventSource(`/api/runs/${runId}/events`);
    const onEvent = (e: MessageEvent) => {
      const ev = JSON.parse(e.data) as RunEvent;
      if (seen.current.has(ev.id)) return;
      seen.current.add(ev.id);
      setEvents((prev) => [...prev.slice(-999), ev]);
      if (ev.type.startsWith("task.") || ev.type.startsWith("run.") || ev.type.startsWith("candidate.")) {
        qc.invalidateQueries({ queryKey: ["run", runId] });
        if (ev.task_id) qc.invalidateQueries({ queryKey: ["task", ev.task_id] });
      }
    };
    const types = ["run.created", "run.stage", "run.completed", "run.failed", "run.cancelled", "run.resumed",
      "candidate.ideated", "candidate.filtered", "task.state", "task.log", "task.validation", "task.repair",
      "budget.update", "log"];
    types.forEach((t) => es.addEventListener(t, onEvent as EventListener));
    es.onmessage = onEvent;
    es.onopen = () => { setConnected(true); qc.invalidateQueries({ queryKey: ["run", runId] }); };
    es.onerror = () => setConnected(false);
    return () => es.close();
  }, [runId, qc]);

  return { events, connected };
}
