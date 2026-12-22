import { describe, expect, test } from 'bun:test';
import { parse } from '../src/formats';
import { MAX_STEPS } from '../src/core/model';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync(path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const latin = (b: Uint8Array) => Buffer.from(b).toString('latin1');
const SAMPLE = 'samples/pdf/sample.pdf';
const PRESETS = ['encrypted', 'linearized', 'objstm', 'update'].map((x) => `samples/pdf/presets/${x}.pdf`);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;

/** A PDF of the given objects (number, body) with a right xref table, one subsection per object; `trailer` adds keys. */
function make(objs: [number, string][], trailer = '/Root 1 0 R', base = '%PDF-1.4\n') {
  let s = base;
  const table = objs.map(([k, body]) => {
    const row = `${k} 1\n${String(s.length).padStart(10, '0')} 00000 n \n`;
    s += `${k} 0 obj\n${body}\nendobj\n`;
    return row;
  }).join('');
  const x = s.length;
  return `${s}xref\n${table}trailer\n<< ${trailer} >>\nstartxref\n${x}\n%%EOF\n`;
}
const stream = (body: string) => `<< /Length ${body.length} >>\nstream\n${body}\nendstream`;

describe('PDF read-order tour', () => {
  test('from the end: %%EOF, startxref, xref table, trailer, catalog, page tree, page, contents', () => {
    const b = load(SAMPLE);
    const s = latin(b);
    const steps = tour(b);
    const entry = (k: number) => s.indexOf('0000000000 65535') + 20 * k;
    expect(steps.map((x) => x.o)).toEqual([
      0, s.lastIndexOf('%%EOF'), s.lastIndexOf('startxref'), s.indexOf('xref'), s.indexOf('<< /Size'), entry(1),
      s.indexOf('1 0 obj'), s.indexOf('2 0 obj'), s.indexOf('3 0 obj'), s.indexOf('BT /F1'), s.indexOf('stream\n', s.indexOf('6 0 obj')) + 7,
    ]);
    expect(steps[2]!.say).toContain('587 (0x24B)');
    expect(steps[5]!.n).toBe(20);
    expect(steps[5]!.say).toContain('0x254 + 20 × (1 − 0) = 0x268');
    expect(steps[5]!.say).toContain('offset 15 (0xF)');
    expect(steps.at(-1)!.n).toBe(32);
  });

  test('an update is read newest section first, then /Prev, and the older table gives the catalog', () => {
    const steps = tour(load('samples/pdf/presets/update.pdf'));
    expect(steps.slice(3, 9).map((x) => x.o)).toEqual([896, 957, 587, 764, 616, 15]);
    expect(steps[3]!.say).toContain('2 subsections (“0 1”, “7 1”)');
    expect(steps[7]!.say).toContain('The sections read before do not list it; the one at 0x24B does.');
  });

  test('the newest entry of an object wins over the one in the older table', () => {
    const old = latin(load(SAMPLE));
    const at = old.length;
    const x = `${old}3 0 obj\n<< /Type /Page /MediaBox [0 0 9 9] >>\nendobj\n`;
    const s = `${x}xref\n3 1\n${String(at).padStart(10, '0')} 00000 n \ntrailer\n<< /Size 8 /Root 1 0 R /Prev 587 >>\nstartxref\n${x.length}\n%%EOF\n`;
    const steps = tour(bytes(s));
    expect(steps.at(-1)!.o).toBe(at);
    expect(steps.at(-1)!.say).toContain('[0 0 9 9]. It has no content streams');
  });

  test('a linearized file still starts at the end, reads the front section first and then /Prev', () => {
    const b = load('samples/pdf/presets/linearized.pdf');
    const steps = tour(b);
    expect(steps[1]!.o).toBe(15);
    expect(steps[1]!.say).toContain(`/L ${b.length} matches the file size`);
    expect([steps[4]!.o, steps[6]!.o]).toEqual([216, 1256]);
    expect(steps[6]!.say).not.toContain('earlier save');
    expect(steps[8]!.o).toBe(0xe1 + 20);
    expect(tour(bytes(latin(b) + ' '))[1]!.say).toContain(`/L ${b.length} is not the file size ${b.length + 1}`);
  });

  test('an encrypted file reads /Encrypt before the catalog and decrypts the streams, not the structure', () => {
    const steps = tour(load('samples/pdf/presets/encrypted.pdf'));
    expect(steps[5]!.o).toBe(853);
    expect(steps[5]!.say).toContain('/Filter /Standard, /V 5, /R 6');
    expect(steps.slice(6, 8).map((x) => x.o)).toEqual([1409 + 20, 15]);
    expect(steps.at(-1)!.say).toContain('Decrypt it with the key, undo /Filter /FlateDecode');
  });

  test('an xref stream is not decoded, and the chain stops at the object stream that packs the catalog', () => {
    const steps = tour(load('samples/pdf/presets/objstm.pdf'));
    expect(steps.slice(3).map((x) => x.o)).toEqual([558, 566, 15]);
    expect(steps[3]!.say).toContain('1 + 2 + 1 = 4 bytes');
    expect(steps[3]!.say).toContain('does not decode it');
    expect(steps[5]!.say).toContain('/N 5 objects in 219 bytes');
    expect(steps[5]!.say).toContain('the tour ends here');
  });

  test('damaged pointers: the reader rebuilds the table by scanning', () => {
    const s = latin(load(SAMPLE));
    const bad = (x: string) => tour(bytes(x)).find((y) => y.say.includes('scans from the start'))!.say;
    expect(bad(s.replace('startxref\n587', 'startxref\n600'))).toContain('At 0x258 there is neither');
    expect(bad(s.replace('startxref\n587', 'startxref\n99999'))).toContain('past the end of the file');
    expect(bad(s.replace('startxref\n587', 'startxref\n'))).toContain('No usable offset follows');
    expect(bad(s.replace('startxref', 'startxxxx'))).toContain('There is no startxref');
    expect(bad(s.replace('startxref\n587', 'startxref\n600'))).toContain('7 object numbers');
    expect(last(bytes(s.replace('startxref\n587', 'startxref\n600')))).toContain('last content stream');
    expect(bad(s.slice(0, 700))).toContain('take object 1, which says /Type /Catalog');
    // a wrong entry costs only that object a scan
    expect(tour(bytes(s.replace('0000000064 00000 n', '0000000065 00000 n'))).find((y) => y.o === 64)!.say).toContain('does not lead to it');
    expect(last(bytes(s.replace('0000000064 00000 n', '0000000000 00001 f')))).toContain('marks it free');
  });

  test('a /Prev loop, a /Prev into nothing and a page tree loop end', () => {
    const s = latin(load('samples/pdf/presets/update.pdf'));
    expect(tour(bytes(s.replace('/Prev 587', '/Prev 896'))).some((x) => x.say.includes('the chain is a loop'))).toBe(true);
    expect(tour(bytes(s.replace('/Prev 587', '/Prev 588'))).some((x) => x.say.includes('/Prev points to 0x24C, where there is neither'))).toBe(true);
    expect(last(bytes(make([[1, '<< /Pages 2 0 R >>'], [2, '<< /Kids [3 0 R] >>'], [3, '<< /Kids [2 0 R] >>']])))).toContain('the page tree is a loop');
  });

  test('nested dictionaries, strings, comments and escaped names do not pass for top-level keys', () => {
    const s = make([
      [1, '<< /X << /Pages 9 0 R >> /S (/Pages 8 0 R \\) >>) % /Pages 7 0 R\n/P#61ges 2 0 R >>'],
      [2, '<< /Kids 4 0 R /Count 1 >>'],
      [3, '<< /Type /Page /Contents 5 0 R /Resources << /Contents 1 0 R >> >>'],
      [4, '[3 0 R]'],
      [5, stream('0 0 m')],
    ]);
    const steps = tour(bytes(s));
    expect(steps.slice(-4).map((x) => x.o)).toEqual([s.indexOf('1 0 obj'), s.indexOf('2 0 obj'), s.indexOf('3 0 obj'), s.indexOf('0 0 m')]);
  });

  test('empty /Kids, missing objects and unreadable keys are said, not guessed', () => {
    expect(last(bytes(make([[1, '<< /Pages 2 0 R >>'], [2, '<< /Kids [] /Count 0 >>']])))).toContain('no reference this tool can follow');
    expect(last(bytes(make([[1, '<< /Pages 2 0 R >>']])))).toContain('counts as null');
    expect(last(bytes(make([[1, '<< /Pages 2 >>']])))).toContain('no usable /Pages');
    expect(last(bytes(make([[1, '<< /Type /Catalog'], [2, 'null']])))).toContain('no dictionary that can be read to its end');
  });

  test('a hybrid file sends an object the table marks free to the /XRefStm stream', () => {
    const head = `%PDF-1.5\n9 0 obj\n<< /Type /XRef /Size 3 /Index [2 1] /W [1 2 1] /Length 4 >>\nstream\nabcd\nendstream\nendobj\n`;
    const s = make([[1, '<< /Pages 2 0 R >>']], '/Root 1 0 R /XRefStm 9', head).replace('trailer', '2 1\n0000000000 65535 f \ntrailer');
    const steps = tour(bytes(s));
    expect(steps.some((x) => x.o === 9 && x.say.startsWith('Follow /XRefStm to 0x9'))).toBe(true);
    expect(steps.at(-1)!.say).not.toContain('marks it free');
  });

  test('long chains, deep trees and many streams keep the real last move inside the step limit', () => {
    const ids = Array.from({ length: 12 }, (_, i) => i + 100);
    let s = make([
      [1, '<< /Pages 10 0 R >>'],
      ...Array.from({ length: 30 }, (_, i): [number, string] => [10 + i, `<< /Kids [${11 + i} 0 R] >>`]),
      [40, `<< /Type /Page /Contents [${ids.map((i) => `${i} 0 R`).join(' ')}] >>`],
      ...ids.map((i): [number, string] => [i, stream('q Q')]),
    ]);
    for (let i = 0; i < 30; i++) {
      const prev = /startxref\n(\d+)\n%%EOF\n$/.exec(s)![1];
      s += `xref\n0 0\ntrailer\n<< /Root 1 0 R /Prev ${prev} >>\nstartxref\n${s.length}\n%%EOF\n`;
    }
    const steps = tour(bytes(s));
    expect(steps.length).toBeLessThan(MAX_STEPS);
    expect(steps.some((x) => x.say.includes('through 27 more sections'))).toBe(true);
    expect(steps.at(-1)!.say).toContain('The other 9 streams');
  });

  test('overlapping hostile sections do not multiply the work', () => {
    let s = '%PDF-1.4\n';
    for (let i = 0, prev = 0; i < 2000; i++) {
      const o = s.length;
      s += `xref\n0 0\ntrailer\n<< /Prev ${prev} /Root 1 0 R /A\n`;
      prev = o;
    }
    const at = s.lastIndexOf('xref');
    const t0 = performance.now();
    expect(tour(bytes(`${s}${'( '.repeat(1_000_000)}\nstartxref\n${at}\n%%EOF\n`)).length).toBeGreaterThan(0);
    expect(performance.now() - t0).toBeLessThan(3000);
  });

  test('the stream length comes from /Length, also an indirect one, not from the first endstream in the data', () => {
    const page: [number, string][] = [[1, '<< /Pages 2 0 R >>'], [2, '<< /Kids [3 0 R] >>'], [3, '<< /Type /Page /Contents 4 0 R /T (a stream\n of endobj) >>']];
    const body = 'BT (endstream) Tj ET % endobj\nq Q\n';
    const s = make([...page, [4, `<< /Length 5 0 R >>\nstream\n${body}endstream`], [5, String(body.length)]]);
    expect(tour(bytes(s)).at(-1)).toMatchObject({ o: s.indexOf('BT ('), n: body.length });
    expect(last(bytes(s))).toContain(`Its stream holds ${body.length} bytes.`);
    expect(last(bytes(make([...page, [4, '<< /Length 9 0 R >>\nstream\nq Q\nendstream']])))).toContain('/Length cannot be confirmed, so this tool takes the 3 bytes up to endstream');
    expect(last(bytes(make([...page, [4, '<< /Length 0 >>\nstream\n\nendstream']])))).toContain('holds 0 bytes, so it draws nothing. That was the last');
  });

  test('an object that complete sections do not list is null, even when the file holds its header', () => {
    const s = make([[1, '<< /Pages 2 0 R >>'], [2, '<< /Kids [3 0 R] >>'], [3, '<< /Type /Page >>']]);
    const cut = s.replace(/3 1\n\d{10} 00000 n \n/, '');
    expect(last(bytes(cut))).toContain('none of the sections read lists it');
    // with a broken chain the missing entry may be in the lost part, so the scan counts
    expect(last(bytes(cut.replace('/Root 1 0 R', '/Root 1 0 R /Prev 3')))).toContain('No section read lists object 3');
    expect(last(bytes(s))).toContain('the page itself draws nothing');
    expect(last(bytes(s.replace('[3 0 R]', '[3 7 R]')))).toContain('has generation 0, but the reference asks for generation 7');
  });

  test('an object freed in a hybrid table stays free when its /XRefStm does not list it', () => {
    const s = make([[1, '<< /Pages 2 0 R >>'], [2, '<< >>']]);
    const prev = /startxref\n(\d+)/.exec(s)![1];
    const x = `${s}9 0 obj\n<< /Type /XRef /Size 20 /Index [12 1] /W [1 2 1] /Length 4 >>\nstream\nabcd\nendstream\nendobj\n`;
    expect(last(bytes(`${x}xref\n2 1\n0000000000 00001 f \ntrailer\n<< /Root 1 0 R /Prev ${prev} /XRefStm ${s.length} >>\nstartxref\n${x.length}\n%%EOF\n`))).toContain('marks it free');
  });

  test('a header found by scanning is not sold as the newest copy when an object stream follows it', () => {
    const s = make([[1, '<< /Pages 2 0 R >>'], [2, '<< /Kids [] >>']]);
    const x = `${s}8 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Length 15 >>\nstream\n2 0 << /Kids []>>\nendstream\nendobj\n`;
    const steps = tour(bytes(`${x}9 0 obj\n<< /Type /XRef /Size 10 /W [1 2 1] /Root 1 0 R /Length 4 >>\nstream\nabcd\nendstream\nendobj\nstartxref\n${x.length}\n%%EOF\n`));
    expect(steps.at(-1)!.say).toContain('may hold a newer copy');
  });

  test('more than 10,000 subsections are read, odd entry sizes and odd header values are not misreported', () => {
    const many = Array.from({ length: 10_500 }, (_, i): [number, string] => [100 + 2 * i, 'null']);
    const s = make([[1, '<< /Pages 2 0 R >>'], [2, '<< /Kids [] >>']]);
    expect(tour(bytes(make([[1, '<< /Pages 2 0 R >>'], ...many])))[3]!.say).toContain('10,501 subsections');
    expect(tour(bytes(s.replaceAll(' n \n', ' n  x\n')))[3]!.say).toContain('Counting 20 bytes for each entry');
    // 19-byte entries, a common flaw readers accept: the whole walk goes through them
    const short = tour(bytes(make([[1, '<< /Pages 2 0 R >>'], [2, '<< /Kids [] >>']], '/Root 1 0 R', '%PDF-1.4\n').replaceAll(' n \n', ' n\n')));
    expect(short.some((y) => y.say.includes('An entry is 19 bytes'))).toBe(true);
    expect(short.some((y) => y.say.includes('+ 19 × (1 − 1)') && y.n === 19)).toBe(true);
    expect(tour(bytes(s.replace('%PDF-1.4', '%PDF-abc')))[0]!.say).toContain('No readable version');
    expect(tour(bytes(`${s}x`))[1]!.say).toContain('The 1 byte after it belongs to no finished save.');
    expect(tour(bytes(s.replace(/startxref\n/, 'startxref\n9999999999999'))).some((y) => y.say.startsWith('No usable offset'))).toBe(true);
  });

  test('a loop at the end of a long chain comes after the sections it closes', () => {
    let s = make([[1, '<< /Pages 2 0 R >>']], '/Root 1 0 R /Prev 000000');
    for (let i = 0; i < 8; i++) {
      const prev = /startxref\n(\d+)\n%%EOF\n$/.exec(s)![1];
      s += `xref\n0 0\ntrailer\n<< /Root 1 0 R /Prev ${prev} >>\nstartxref\n${s.length}\n%%EOF\n`;
    }
    const says = tour(bytes(s.replace('000000 >>', `${String(s.lastIndexOf('xref\n0 0')).padStart(6, '0')} >>`))).map((x) => x.say);
    const at = says.findIndex((x) => x.startsWith('The chain goes on'));
    expect(at).toBeGreaterThan(0);
    expect(says[at + 1]).toContain('the chain is a loop');
  });

  test('both languages name the same bytes, inside the file, whole or cut anywhere', () => {
    for (const p of [SAMPLE, ...PRESETS]) {
      const b = load(p);
      const seen = new Set<string>();
      for (let n = 5; n <= b.length; n += n < b.length - 90 ? 13 : 1) {
        const c = b.slice(0, n);
        const en = tour(c);
        const tr = tour(c, 'tr');
        expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
        expect(en.length).toBeGreaterThan(2);
        expect(en.length).toBeLessThan(MAX_STEPS);
        for (const [i, s] of en.entries()) {
          expect(s.o >= 0 && s.n > 0 && s.o + s.n <= n).toBe(true);
          expect(tr[i]!.say).not.toBe(s.say);
          expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|Infinity/);
          seen.add(s.say);
        }
      }
      expect(seen.size).toBeGreaterThan(10);
    }
  });
});
