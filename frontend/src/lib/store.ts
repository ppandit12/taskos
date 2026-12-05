import { create } from "zustand";

interface UiState {
  lastRunId: string | null;
  showTechnical: boolean;
  /** Explain panel (right side) */
  explainOpen: boolean;
  explainClosedByUser: boolean;
  pendingQuestion: string | null;
  /** Overlays */
  commandOpen: boolean;
  glossaryOpen: boolean;
  setLastRun: (id: string) => void;
  toggleTechnical: () => void;
  setExplainOpen: (open: boolean, byUser?: boolean) => void;
  ask: (question: string) => void;
  clearPending: () => void;
  setCommandOpen: (open: boolean) => void;
  setGlossaryOpen: (open: boolean) => void;
}

export const useUi = create<UiState>((set) => ({
  lastRunId: localStorage.getItem("taskos.lastRun"),
  showTechnical: false,
  explainOpen: false,
  explainClosedByUser: false,
  pendingQuestion: null,
  commandOpen: false,
  glossaryOpen: false,
  setLastRun: (id) => { localStorage.setItem("taskos.lastRun", id); set({ lastRunId: id }); },
  toggleTechnical: () => set((s) => ({ showTechnical: !s.showTechnical })),
  setExplainOpen: (open, byUser = false) =>
    set((s) => ({ explainOpen: open, explainClosedByUser: byUser ? !open : s.explainClosedByUser })),
  ask: (question) => set({ pendingQuestion: question, explainOpen: true, explainClosedByUser: false }),
  clearPending: () => set({ pendingQuestion: null }),
  setCommandOpen: (open) => set({ commandOpen: open }),
  setGlossaryOpen: (open) => set({ glossaryOpen: open }),
}));

/** A page-purpose banner the user dismissed stays dismissed (per browser). */
export const bannerDismissed = (key: string) => localStorage.getItem(`taskos.banner.${key}`) === "1";
export const dismissBanner = (key: string) => localStorage.setItem(`taskos.banner.${key}`, "1");
