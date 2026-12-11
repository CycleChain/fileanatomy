import { expect, test } from 'bun:test';
import { rowIds, rowRedirect } from '../src/server/rows';
import type { Entry } from '../src/server/static';

const file = (html = '') => ({ body: new TextEncoder().encode(html) }) as unknown as Entry;

test('only real index rows without a page redirect to the index; made-up slugs are 404s', () => {
  const files = new Map<string, Entry>([
    ['magic/index.html', file('<tr id="89-50-4e-47"><tr id="50-4b-05-06">')],
    ['magic/89-50-4e-47/index.html', file()],
    ['tr/glossary/index.html', file('<tr id="vlq">')],
    ['pattern/index.html', file('<tr id="deadbeef"><output id="idt-out">')],
  ]);
  const rows = rowIds(files);
  expect(rowRedirect('magic/50-4b-05-06/', rows)).toBe('/magic/#50-4b-05-06');
  expect(rowRedirect('tr/glossary/vlq', rows)).toBe('/tr/glossary/#vlq');
  expect(rowRedirect('pattern/deadbeef/', rows)).toBe('/pattern/#deadbeef');
  // junk, a non-row id on the index, a row with its own page, the wrong language
  for (const p of ['magic/zzzz-not-real/', 'pattern/foo', 'pattern/idt-out/', 'magic/89-50-4e-47/', 'glossary/vlq/', 'tr/glossary/nonexistent-term/'])
    expect(rowRedirect(p, rows), p).toBeNull();
});
