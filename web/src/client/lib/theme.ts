export type ThemeChoice = 'auto' | 'light' | 'dark';

export const THEME_STORAGE_KEY = 'recepty-theme';

/** Same values as --bg in each theme and as the metas in index.html. */
const THEME_COLORS = { light: '#FAF8F5', dark: '#1C1917' } as const;

function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === 'auto' || value === 'light' || value === 'dark';
}

export function readTheme(): ThemeChoice {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeChoice(value) ? value : 'auto';
  } catch {
    return 'auto';
  }
}

export function saveTheme(choice: ThemeChoice): void {
  try {
    if (choice === 'auto') localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, choice);
  } catch {
    // Storage unavailable (private mode): the choice still applies for this page view.
  }
}

/** Sets or removes data-theme on <html> and keeps the theme-color metas in step. */
export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === 'auto') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', choice);

  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((meta) => {
    if (choice !== 'auto') {
      meta.content = THEME_COLORS[choice];
    } else {
      // Back to the media-based defaults from index.html.
      meta.content = (meta.getAttribute('media') ?? '').includes('dark') ? THEME_COLORS.dark : THEME_COLORS.light;
    }
  });
}

export function setTheme(choice: ThemeChoice): void {
  saveTheme(choice);
  applyTheme(choice);
}
