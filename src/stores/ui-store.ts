import { create } from 'zustand';

export type ViewMode = 'graph' | 'code' | 'split' | 'api';

interface UIState {
  viewMode: ViewMode;
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  activeTab: 'entities' | 'enums' | 'settings';
  darkMode: boolean;
  generatePanelOpen: boolean;
  starterOpen: boolean;
  searchOpen: boolean;
  agentPanelOpen: boolean;
  snapshotsOpen: boolean;
  layoutDirection: 'TB' | 'LR';
  setViewMode: (mode: ViewMode) => void;
  toggleLeftPanel: () => void;
  toggleRightPanel: () => void;
  setActiveTab: (tab: 'entities' | 'enums' | 'settings') => void;
  toggleDarkMode: () => void;
  setGeneratePanelOpen: (open: boolean) => void;
  setStarterOpen: (open: boolean) => void;
  setSearchOpen: (open: boolean) => void;
  setAgentPanelOpen: (open: boolean) => void;
  setSnapshotsOpen: (open: boolean) => void;
  setLayoutDirection: (dir: 'TB' | 'LR') => void;
  setLeftPanelOpen: (open: boolean) => void;
  setRightPanelOpen: (open: boolean) => void;
}

export const useUIStore = create<UIState>((set) => ({
  viewMode: 'graph',
  leftPanelOpen: true,
  rightPanelOpen: true,
  activeTab: 'entities',
  darkMode: true,
  generatePanelOpen: false,
  // Closed by default; App opens it after boot when no share/autosave
  // restore landed, so returning users never see it flash.
  starterOpen: false,
  searchOpen: false,
  agentPanelOpen: false,
  snapshotsOpen: false,
  layoutDirection: 'TB',

  setViewMode: (mode) => set({ viewMode: mode }),
  toggleLeftPanel: () => set((s) => ({ leftPanelOpen: !s.leftPanelOpen })),
  toggleRightPanel: () => set((s) => ({ rightPanelOpen: !s.rightPanelOpen })),
  setActiveTab: (tab) => set({ activeTab: tab }),
  toggleDarkMode: () => set((s) => ({ darkMode: !s.darkMode })),
  setGeneratePanelOpen: (open) => set({ generatePanelOpen: open }),
  setStarterOpen: (open) => set({ starterOpen: open }),
  setSearchOpen: (open) => set({ searchOpen: open }),
  setAgentPanelOpen: (open) => set({ agentPanelOpen: open }),
  setSnapshotsOpen: (open) => set({ snapshotsOpen: open }),
  setLayoutDirection: (dir) => set({ layoutDirection: dir }),
  setLeftPanelOpen: (open) => set({ leftPanelOpen: open }),
  setRightPanelOpen: (open) => set({ rightPanelOpen: open }),
}));
