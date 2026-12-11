import { expect, test } from 'bun:test';

/** Just enough DOM for the scan announcer: elements by id, and #traits that takes a sibling. */
test('a full scan speaks through one status line that exists before it speaks and outlives the panel redraw', async () => {
  const ids = new Map<string, Record<string, unknown>>();
  const el = () => {
    const e: Record<string, unknown> = { attrs: new Map<string, string>(), textContent: '' };
    e.setAttribute = (k: string, v: string) => (e.attrs as Map<string, string>).set(k, v);
    return e;
  };
  const siblings: Record<string, unknown>[] = [];
  const traits = Object.assign(el(), { after: (x: Record<string, unknown>) => (siblings.push(x), ids.set(x.id as string, x)) });
  ids.set('traits', traits);
  const html = { lang: 'en' };
  const before = globalThis.document;
  globalThis.document = { documentElement: html, getElementById: (id: string) => ids.get(id) ?? null, createElement: el } as unknown as Document;
  const { scanSay } = await import('../src/client/actions/viewer');
  scanSay('start');
  expect(siblings).toHaveLength(1);
  const p = siblings[0]!;
  expect([p.id, p.className, (p.attrs as Map<string, string>).get('role'), p.textContent]).toEqual(['traits-say', 'vh', 'status', '']);
  // the panel's innerHTML is replaced, the status line is not part of it and is reused
  traits.innerHTML = '<h2 id=traits-h>Findings</h2>';
  scanSay('done', 0);
  expect(siblings).toHaveLength(1);
  expect(p.textContent).toBe('Full scan finished: every byte was searched. Findings: 0.');
  scanSay('cancel');
  expect(p.textContent).toBe('Full scan cancelled.');
  html.lang = 'tr';
  scanSay('error');
  expect(p.textContent).toBe('Tam tarama başarısız oldu.');
  globalThis.document = before;
});
