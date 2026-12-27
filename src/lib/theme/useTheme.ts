import { create } from 'zustand';

export type ThemeMode = 'dark' | 'light' | 'system';

interface ThemeState {
  mode: ThemeMode;
  resolved: 'dark' | 'light';
  setMode: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  initTheme: () => void;
}

const STORAGE_KEY = 'webonlive_theme_mode';

function resolveTheme(mode: ThemeMode): 'dark' | 'light' {
  if (mode === 'system') {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'dark';
  }
  return mode;
}

function applyThemeToDom(resolved: 'dark' | 'light'): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (resolved === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  root.style.colorScheme = resolved;
}

export const useTheme = create<ThemeState>((set, get) => ({
  mode: 'dark',
  resolved: 'dark',

  setMode: (mode) => {
    const resolved = resolveTheme(mode);
    applyThemeToDom(resolved);
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
    set({ mode, resolved });
  },

  toggleTheme: () => {
    const next: ThemeMode = get().resolved === 'dark' ? 'light' : 'dark';
    get().setMode(next);
  },

  initTheme: () => {
    let saved: ThemeMode = 'dark';
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw === 'dark' || raw === 'light' || raw === 'system') {
        saved = raw;
      }
    } catch {
      saved = 'dark';
    }
    const resolved = resolveTheme(saved);
    applyThemeToDom(resolved);
    set({ mode: saved, resolved });
  },
}));
