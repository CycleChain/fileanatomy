import { describe, expect, test } from 'bun:test';
import { deb, debEntries, debMatch } from '../../src/formats/deb';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const ar = (members: [string, Uint8Array][]) => {
  const parts: Uint8Array[] = [Buffer.from('!<arch>\n')];
  for (const [name, data] of members) {
    parts.push(Buffer.from(`${name.padEnd(16)}${'0'.padEnd(12)}${'0'.padEnd(6)}${'0'.padEnd(6)}${'100644'.padEnd(8)}${String(data.length).padEnd(10)}\`\n`));
    parts.push(data);
    if (data.length & 1) parts.push(Buffer.from('\n'));
  }
  return new Uint8Array(Buffer.concat(parts));
};

describe('deb', () => {
  test('sample: three members, gzip tars, padding', async () => {
    const b = await load('deb/sample.deb');
    expect(debMatch(b)).toBe(true);
    const m = run(deb, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual(['ar header', 'debian-binary', 'control.tar.gz', 'data.tar.gz']);
    expect(field(m, 'Format version')?.val).toBe('2.0\\n');
    expect(field(m, 'Modification time')?.val).toBe('2026-01-01T00:00:00Z');
    expect(field(m, 'File mode')?.val).toBe('0100644');
    expect(m.fields.filter((f) => f.name === 'Compressed tar').length).toBe(2);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(debEntries(b).map((e) => e.path)).toEqual(['debian-binary', 'control.tar.gz', 'data.tar.gz']);
  });

  test('odd member gets a pad byte; uncompressed tar members are walked', () => {
    const tar = new Uint8Array(2048);
    tar.set(Buffer.from('hello.txt'), 0);
    tar.set(Buffer.from('00000000005\0'), 124);
    tar.set(Buffer.from('ustar\0'), 257);
    tar.set(Buffer.from('hello'), 512);
    const b = ar([['debian-binary', Buffer.from('2.0\n')], ['control.tar', tar], ['odd', Buffer.from('abc')]]);
    const m = run(deb, b);
    expectCoverage(m, b.length);
    expect(field(m, 'tar header')?.val).toBe('hello.txt');
    expect(field(m, 'hello.txt')?.val).toBe('5 byte');
    expect(field(m, 'Pad byte')?.val).toBe('\\n');
  });

  test('BSD long names and GNU trailing slash', () => {
    const b = ar([['debian-binary', Buffer.from('2.0\n')], ['#1/20', Buffer.from('a-very-long-name.txtDATA')], ['short.txt/', Buffer.from('xy')]]);
    expect(debEntries(b).map((e) => e.path)).toEqual(['debian-binary', 'a-very-long-name.txt', 'short.txt']);
    const m = run(deb, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Long name')?.val).toBe('a-very-long-name.txt');
  });

  test('truncated and absurd sizes stay mapped', async () => {
    const b = await load('deb/sample.deb');
    for (const n of [8, 30, 68, 70, 200, b.length - 1]) expectCoverage(run(deb, b.subarray(0, n)), n);
    const big = ar([['debian-binary', Buffer.from('2.0\n')]]);
    big.set(Buffer.from('9999999999'), 8 + 48);
    expectCoverage(run(deb, big), big.length);
    const bad = big.slice();
    bad.set(Buffer.from('-5        '), 8 + 48);
    expectCoverage(run(deb, bad), bad.length);
  });

  test('a plain ar archive or other files are not matched', async () => {
    expect(debMatch(ar([['foo.o', Buffer.from('x')]]))).toBe(false);
    expect(debMatch(await load('tar/sample.tar'))).toBe(false);
  });

  test('mutations never throw and keep coverage', async () => {
    const b = await load('deb/sample.deb');
    for (const c of mutations(b, 300)) {
      const m = run(deb, c);
      expectCoverage(m, c.length);
      debEntries(c);
    }
  });

  test('a member header without its closing 60 0A is not healthy', async () => {
    const b = (await load('deb/sample.deb')).slice();
    const end = run(deb, b).fields.filter((f) => f.name === 'Header end').at(-1)!;
    b[end.o + 1] = 0x0b;
    const m = run(deb, b);
    expect(diagnose(m, b, translator('en'))).toMatchObject({ status: 'suspicious', findings: [{ why: 'value' }] });
  });
});
