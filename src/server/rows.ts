// Dictionary entries without their own page are rows on their section's index. /<section>/<id>/ redirects
// to that row only when the index really has it; any other slug is a 404, not a soft 404 to the index.
import type { Entry } from './static';

const INDEX = /^((?:tr\/)?(?:magic|pattern|glossary)\/)index\.html$/;
const ROW = /^((?:tr\/)?(?:magic|pattern|glossary)\/)([a-z0-9-]+)\/?$/;

/** "<section>/<id>" for every index row (<tr id>) that has no page of its own. */
export function rowIds(files: Map<string, Entry>) {
  const rows = new Set<string>();
  for (const [path, e] of files) {
    const s = INDEX.exec(path)?.[1];
    if (!s) continue;
    for (const [, id] of new TextDecoder().decode(e.body).matchAll(/<tr id="([a-z0-9-]+)"/g)) if (!files.has(`${s}${id}/index.html`)) rows.add(s + id);
  }
  return rows;
}

/** The index anchor a request path redirects to, or null. */
export function rowRedirect(path: string, rows: Set<string>) {
  const m = ROW.exec(path);
  return m && rows.has(m[1]! + m[2]!) ? `/${m[1]}#${m[2]}` : null;
}
