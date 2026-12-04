import { create } from "zustand";

interface UiState {
  lastRunId: string | null;
  showTechnical: boolean;
  setLastRun: (id: string) => void;
  toggleTechnical: () => void;
}

export const useUi = create<UiState>((set) => ({
  lastRunId: localStorage.getItem("taskos.lastRun"),
  showTechnical: false,
  setLastRun: (id) => { localStorage.setItem("taskos.lastRun", id); set({ lastRunId: id }); },
  toggleTechnical: () => set((s) => ({ showTechnical: !s.showTechnical })),
}));
