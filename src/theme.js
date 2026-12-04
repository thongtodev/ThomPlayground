import { useCallback, useEffect, useState } from 'react';

/* Notebook light: 'auto' follows the device (the default), 'light' keeps the lamp on,
   'dark' turns it off. The resolved value lands on <html data-theme>, which
   src/styles/19-notebook.css reads. index.html applies it before first paint. */
export const THEME_STORAGE_KEY = 'thom-theme';
export const THEME_ORDER = ['auto', 'light', 'dark'];
export const THEME_LABELS = { auto: 'Tự động theo máy', light: 'Sáng', dark: 'Tối' };

const media = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null);

export function readThemePreference() {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return THEME_ORDER.includes(value) ? value : 'auto';
  } catch {
    return 'auto';
  }
}

export function resolveTheme(preference) {
  if (preference === 'light' || preference === 'dark') return preference;
  return media()?.matches ? 'dark' : 'light';
}

export function applyTheme(preference) {
  const root = document.documentElement;
  const resolved = resolveTheme(preference);
  root.dataset.theme = resolved;
  root.dataset.themePreference = preference;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#16213f' : '#fafaf6');
}

export function useTheme() {
  const [preference, setPreference] = useState(readThemePreference);

  useEffect(() => {
    applyTheme(preference);
    if (preference !== 'auto') return undefined;
    const mq = media();
    if (!mq) return undefined;
    const onChange = () => applyTheme('auto');
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [preference]);

  const cycle = useCallback(() => {
    setPreference(current => {
      const next = THEME_ORDER[(THEME_ORDER.indexOf(current) + 1) % THEME_ORDER.length];
      try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch { /* storage unavailable */ }
      return next;
    });
  }, []);

  return { preference, cycle };
}
