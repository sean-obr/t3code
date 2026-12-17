import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { resolveStorage } from "./lib/storage";

interface SidebarKanbanState {
  kanbanExpanded: boolean;
  archiveLeftOpen: boolean;
  setKanbanExpanded: (expanded: boolean) => void;
  toggleKanbanExpanded: () => void;
  setArchiveLeftOpen: (open: boolean) => void;
  toggleArchiveLeftOpen: () => void;
}

export const useSidebarKanbanStore = create<SidebarKanbanState>()(
  persist(
    (set) => ({
      kanbanExpanded: false,
      archiveLeftOpen: false,
      setKanbanExpanded: (kanbanExpanded) => set({ kanbanExpanded }),
      toggleKanbanExpanded: () => set((state) => ({ kanbanExpanded: !state.kanbanExpanded })),
      setArchiveLeftOpen: (archiveLeftOpen) => set({ archiveLeftOpen }),
      toggleArchiveLeftOpen: () => set((state) => ({ archiveLeftOpen: !state.archiveLeftOpen })),
    }),
    {
      name: "t3code:sidebar-kanban",
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      partialize: (state) => ({
        kanbanExpanded: state.kanbanExpanded,
        archiveLeftOpen: state.archiveLeftOpen,
      }),
    },
  ),
);
