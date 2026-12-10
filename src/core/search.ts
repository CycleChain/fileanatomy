// Format search shared by the header box (in the browser) and the MCP server.
/** One format in assets/search-<lang>.json, written by scripts/build.ts. */
export interface Entry {
  n: string; // name
  e: string[]; // extensions, no dot
  m: string; // MIME type
  c: string; // category name
  s: string; // summary
  p: string; // page path from the site root
  k: string; // format key
}

/** Ranks formats for a query: exact extension, extension prefix, name prefix, then substring matches. */
export function rank(entries: Entry[], query: string): Entry[] {
  const q = query.trim().toLowerCase().replace(/^\*?\./, '');
  if (!q) return entries;
  const score = (x: Entry) => {
    const name = x.n.toLowerCase();
    if (x.e.includes(q)) return 0;
    if (x.e.some((e) => e.startsWith(q))) return 1;
    if (name.startsWith(q)) return 2;
    if (name.includes(q) || x.m.includes(q)) return 3;
    if (x.c.toLowerCase().includes(q) || x.s.toLowerCase().includes(q)) return 4;
    return 9;
  };
  return entries
    .map((x) => [score(x), x] as const)
    .filter(([s]) => s < 9)
    .sort((a, b) => a[0] - b[0])
    .map(([, x]) => x);
}

