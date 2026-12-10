const ORDER = ['system', 'light', 'dark'] as const;

/** Cycles system → light → dark; the choice is kept in localStorage and read back in <head>. */
export function cycle() {
  const root = document.documentElement;
  const current = (root.dataset.theme ?? 'system') as (typeof ORDER)[number];
  const next = ORDER[(ORDER.indexOf(current) + 1) % ORDER.length]!;
  if (next === 'system') delete root.dataset.theme;
  else root.dataset.theme = next;
  try {
    if (next === 'system') localStorage.removeItem('theme');
    else localStorage.setItem('theme', next);
  } catch {
    // storage blocked: the theme still applies for this page
  }
}
