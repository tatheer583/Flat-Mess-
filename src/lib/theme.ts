export type AppTheme = 'normal' | 'gray' | 'dark';

export const THEME_STORAGE_KEY = 'ghareeb-khana-theme-v1';

export const APP_THEMES: ReadonlyArray<{
  id: AppTheme;
  label: string;
  themeColor: string;
}> = [
  { id: 'normal', label: 'Normal', themeColor: '#F6F7F9' },
  { id: 'gray', label: 'Gray', themeColor: '#E2E6EC' },
  { id: 'dark', label: 'Dark', themeColor: '#0D1117' },
];

export function isValidAppTheme(value: unknown): value is AppTheme {
  return value === 'normal' || value === 'gray' || value === 'dark';
}

export function getThemeMetaColor(theme: AppTheme): string {
  return APP_THEMES.find((t) => t.id === theme)?.themeColor ?? '#F6F7F9';
}

export function loadSavedTheme(): AppTheme {
  if (typeof window === 'undefined') return 'normal';
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isValidAppTheme(raw) ? raw : 'normal';
  } catch {
    return 'normal';
  }
}

export function applyThemeToDocument(theme: AppTheme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', getThemeMetaColor(theme));
  }
}

export function saveAndApplyTheme(theme: AppTheme): void {
  applyThemeToDocument(theme);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage quota / private mode errors
  }
}
