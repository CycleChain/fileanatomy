// The LZMA, LZMA2 and .xz decoder on tiny files made with Python's lzma, xz and 7-Zip, which are the reference for what comes out.
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { archiveEntries } from '../src/core/archive';
import { crc32 } from '../src/core/bytes';
import { gather, held } from '../src/core/listing';
import type { Coder, EntryData } from '../src/core/listing';
import { canUncode, crc64, sha256, uncode, unxz } from '../src/core/lzma';
import type { Unpacked } from '../src/core/lzma';
import { unpack } from '../src/core/unpack';

const bin = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));
const text = (s: string) => new TextEncoder().encode(s);
const TEXT = text(Array.from({ length: 40 }, (_, i) => `line ${i} of the text\n`).join(''));
/** Calls and jumps of every machine that has a filter, close together. */
const CODE = bin('FgAUjQQWACgaCSwAUDQSWBAAFI0EFgAoGgksAFA0EljoECAAAJDp6AABAABV6OjpAf///w+E6AQDAv+QAAAAACMBAJQA//+XYQQAsPD//5AKAADr/v//6wHwEvj/9/7/SAABAUv///FAAABAf///8A==');
/** CODE as .xz with one filter each; 'two' has Delta, then x86 from offset 4096. */
const FILTERED = {
  delta: '/Td6WFoAAAFpIt42AgEDAQIhAQCjXRmwAQBvFgAUdwQCcyQECQTmRwgSCNzuvH0EAnMkBAkE5kcIEgi0/sgY8HDp6HAYGABU6OiUGRcW/hCF6fV/GvuN/gFwACMBAHH//2uXYgVpT+z/T6ALAXDh/v8U7QLxJ/cP5QYAUQICuUv+/qZBAQ8Af/+/cQBet1xcAAGEAXAAAAA/CysQPjANiwIAAAAAAVla',
  x86: '/Td6WFoAAAFpIt42AgEEACEBAADaM60D4ABvAGRdAAr//zn7btZDImaTNKLCJATKoo+xp45x3S5RDPKHHWeKZTLKKBxHBTa6ItPc8XqmScJjFYYU15LHcMCocpwHXyVHowsmQdhUHn1CGVud4R/gOMQUn8LSHPJJ9iRYeUvEBwMOQwAAXrdcXAABfHDt8gnzkEKZDQEAAAAAAVla',
  ppc: '/Td6WFoAAAFpIt42AgEFACEBAAB/4PHI4ABvAGNdAAr//zn7btZDImaTNKLCJATKoo+xp09pkA9ruBUp6kbzWyVQCqSrWytnqhNS74XTlwwUcsGyArM8qSWZFLS4pQ3AfYVUms/m1ACEaDqXgErHGIZjcjFSkcURgnKTXci6W/EGAAAAXrdcXAABe3AqZEi8kEKZDQEAAAAAAVla',
  ia64: '/Td6WFoAAAFpIt42AgEGACEBAADRkmVO4ABvAGZdAAr//zn7btZDImaTNKLCJATKonRrpsVGA4zwN0uNrLbTV7Cr+fbdzbQyUMXJxGGtNCfg+AtWDJanQlX8ZqklBQ5e8WlLOJ2gQFkse1UIgjSqHUNr65gRJINFYfZbY10ZiM/YFvWaAAAAAF63XFwAAX5wb5A/wZBCmQ0BAAAAAAFZWg==',
  arm: '/Td6WFoAAAFpIt42AgEHACEBAAB0QTmF4ABvAGRdAAr//zn7btZDImaTNKLCJATKoo+xp09pkA9ruBUp6kbzWyVQCqSrWytnqhNS74XTlwwUcsGyArM8qSWZFLS4pQ3AfZVZsYVSa7p0wnvLI1lX02f30hP/VqvFU5hjcwSVWAktnwAAXrdcXAABfHDt8gnzkEKZDQEAAAAAAVla',
  thumb: '/Td6WFoAAAFpIt42AgEIACEBAACh82904ABvAGVdAAr//zn7btZDImaTNKLCJATKoo+xp09pkA9ruBUp6kbzWyVQCqSrWytnqhNS74XTlwwUcsGyArM8qSWZFLS4pQ3AfYVUms/m1ACEaDv27E7qsE/ORBEuw71V/euTDHWgqaoDqsAAAAAAAF63XFwAAX1wrMMS6pBCmQ0BAAAAAAFZWg==',
  sparc: '/Td6WFoAAAFpIt42AgEJACEBAAAEIDO/4ABvAGNdAAr//zn7btZDImaTNKLCJATKoo+xp09pkA9ruBUp6kbzWyVQCqSrWytnqhNS74XTlwwUcsGyArM8qSWZFLS4pQ3AfYVUms/m1ACEaDqXgErHGIZjcipYVKOFceJyuCswTCcq/gAAXrdcXAABe3AqZEi8kEKZDQEAAAAAAVla',
  arm64: '/Td6WFoAAAFpIt42BMFscAoAIQEAAAAAAAAAALChAkTgAG8AZF0ACv//Oftu1kMiZpM0osIkBMqij7GnT2mQD2u4FSnqRvNbJVAKpKtbK2eqE1LvhdOXDBRzEUyeh508p25bJl0XhNvy15lJpnyuBE98i39eqeOyjBTTNg+4eyFOjqnRZtk1KUlCAABet1xcAAGEAXAAAAA/CysQPjANiwIAAAAAAVla',
  two: '/Td6WFoAAAFpIt42BAIDAQAEBAAQAAAhAQAAAB/Jb7DgAG8AbV0ACzqqc1ilY1hmI+6VYDy/GpDRLaNpWePFuKaWzO44yXXDEBu47T2yc/hEn0OAllHUs9Jh8HJO9w44JEc855Je30owOhNVM2Hc2Aro4PBlilThw6XrZSfDin6QSmw+kua850cpSPdQahVm3bRIAAAAAABet1xcAAGNAXAAAAD3WiQ3PjANiwIAAAAAAVla',
};
/** TEXT: with lc 1, lp 2, pb 1 and a CRC-64, with a SHA-256, with no check, and in blocks of 300 byte. */
const XZ = {
  crc64: '/Td6WFoAAATm1rRGAgAhAQAAAAA3J5fW4AMVAHJAADYaSjS3tZnt95Fp00Amj+gO2WHdrT/sBYK744cUVzt/RKw+0GNgGrk2YwQG3uvte6J1iMayTNeTxbszTifkjT8STuDE9pEFV8Ni+PDt/i+Vba109+5UZdBkiatHB0o9ss/yWW5ZpUzbleo9lO9WmOySrwAAAAYA5UVhnQuwAAGOAZYGAAAPSilGscRn+wIAAAAABFla',
  sha: '/Td6WFoAAArh+wyhAgAhAQAAAAA3J5fW4AMVAG9dADYaSh8IoCYDTQad+LKKIkUYs3IS1S1x72Wfti/hVx3CTxD+GW/qXJgNnwbYiq8dreVh7rjJv3jF5Fs36gUBzxY7MNrS0lfe7k8hp5DnjrTDu+6UDfjjpGTr6se26jvy8M1h19GQum6hPet670UuAAAAJtBxbN467c8pFomxacuprVS+MWXt6IUOTYA3qsHwcW4AAaMBlgYAAOdcG/226d8cAgAAAAAKWVo=',
  none: '/Td6WFoAAAD/EtlBAgAhAQAAAAA3J5fW4AMVAG9dADYaSh8IoCYDTQad+LKKIkUYs3IS1S1x72Wfti/hVx3CTxD+GW/qXJgNnwbYiq8dreVh7rjJv3jF5Fs36gUBzxY7MNrS0lfe7k8hp5DnjrTDu+6UDfjjpGTr6se26jvy8M1h19GQum6hPet670UuAAAAAAGDAZYGAADRWbf6qAAK/AIAAAAAAFla',
  blocks: '/Td6WFoAAATm1rRGA8BJrAIhAQAAAAAAjYNuLeABKwBBXQA2GkofCKAmA00GnfiyiiJFGLNyEtUtce9ln7Yv4Vcdwk8Q/hlv6lyYDZ8G2IqvHa3lYe64yb94xeRbN+n8LTs3AAAAAABvl0+/QaB7jgPARqwCIQEAAAAAAADYZdzgASsAPl0AEB0JBm8tYcBWkm/PdTFBfmXVS3ppZjrNUnp8qPH+2ZLvfSQvbMnqRarrSgIoU5lXU7YDn54z7LVOnYYwYAAAAAAyrvrpOdTh8wPAN74BIQEAAAAAALJbV8ngAL0AL10AEB0JBm8tYcBWkm/PdTFBfoTCrhqBSKhwiNi7fDiyJe3ubLtiRnyU2Lr7gQTMNAAAAJqSaPmNlpplAANhrAJerAJPvgEAigP/7hQXOzADAAAAAARZWg==',
};
/** TEXT as .lzma with an end marker, and what 7-Zip wrote without one: 5 property bytes, then the data. */
const ALONE = bin('kAAQAAD//////////wA2Gkoc6r/3mCSVhmh9Nw0bbvgmT/H0zkqRPhWH2j5Aa2i+DTEiNopj2LgXpcVnXPR0YEZywzmfOJ/3u1C2K3+MN+ZOjwKLwcRKqde9+l2+8XIrpBM2lAWPtS4fgX5FQ09cCpfQbPY9vltGItuSEQgU8Mvx//q3xUA=');
const RAW = bin('ZgAQAAAANhpJxmdCC8NeoNLtOJFVGROBq5HZPvlcILhJFGdr8bLIKoAE5kaJhvlxVb4laaHJXUdbYG/rsEC4jvxs3y/z0vaPEYFGAO9QctDx1clg9xOyhbbrOU+O55z5nt4T37y5s/LiKj2bfJCqguMXWlr++GIA');
/** An .xz file of an .xz file of 64 MB and 1 byte of zeros. */
const BOMB = bin('/Td6WFoAAATm1rRGAgAhAQAAAAA3J5fW4CajAb9dAH6Ny0WC5oM4jvsMIA1yWuF+MTal5u6eBrjfnuzj7NMLY+VYKzqtizlVvVpOTcH/3t4rVuiWhzalfnhAqqdPGj2/583eWvVaEoGuxnwFE59EZ6XDVhf9r32JLxOV/Pghy/OaVBFecY5W4uIgtc7aLFPkuRVKx7pRYCeBML2MGIdA0B1PCjVOTwVm6RQIZwmNL6LjF+bToDqZtJsO9oNgzclcwoUpV2PfCu+BADD5ULROh7mUwQ+zLwCcnr5Y/poTxlUFmClGd+X+umWW1Wum+p3d4wwjJjq10ZrzBr2QwzVJc4jfwGEDvpSAzO+mgfluPRI81A/YWRUCRPDzbAdGo6ZUJBYZ7JWKMS4pFczTfisVb5/Dwia0PWEiJGMnhcvwfvp+b055Xnfgz/PhGdORlnzJ8TokxWnXfbEd0FmlOCb3VI0SlsxYzR228w3D7nKOclf/qG3rZjx86W7+DrXHSIUvG+VuS59KPjgJF6x/vSGDKsrsF1Ix5OTNptm8HuX5wY6eYlvFVPYFpJ2JIdnfA37ryub0fBi2ktTunuKIX9DqNWFhvn6ojpt3hfDtorzkS0oOMq7k3aS5E+zUGcxQtgAAtUir/ZFHe/4AAdsDpE0AACDSR0axxGf7AgAAAAAEWVo=');
/** ZIP archives of t.txt: LZMA by 7-Zip, LZMA by Python, XZ put together by hand and tested with 7-Zip. */
const ZIPS = {
  sevenZip: 'UEsDBD8DAgAOAFetll2yk3UHfgAAABYDAAAFAAAAdC50eHQRBAUAXQAQAAAANhpKHwigJgNNBp34sooiRRizchLVLXHvZZ+2L+FXHcJPEP4Zb+pcmA2fBtiKrx2t5WHuuMm/eMXkWzfqBQHPFjsw2tLSV97uTyGnkOeOtMO77pQN+OOkZOvqx7bqO/LwzWHX0ZC6bqE963szilV//+OCoKBQSwECPwM/AwIADgBXrZZdspN1B34AAAAWAwAABQAkAAAAAAAAACCApIEAAAAAdC50eHQKACAAAAAAAAEAGACAgNE7RJLdAYCA0TtEkt0BgIDRO0SS3QFQSwUGAAAAAAEAAQBXAAAAoQAAAAAA',
  python: 'UEsDBD8AAgAOAAAAIQCyk3UHfgAAABYDAAAFAAAAdC50eHQJBAUAXQAAgAAANhpKHwigJgNNBp34sooiRRizchLVLXHvZZ+2L+FXHcJPEP4Zb+pcmA2fBtiKrx2t5WHuuMm/eMXkWzfqBQHPFjsw2tLSV97uTyGnkOeOtMO77pQN+OOkZOvqx7bqO/LwzWHX0ZC6bqE963szilV//+OCoKBQSwECPwM/AAIADgAAACEAspN1B34AAAAWAwAABQAAAAAAAAAAAAAAgAEAAAAAdC50eHRQSwUGAAAAAAEAAQAzAAAAoQAAAAAA',
  xz: 'UEsDBDMAAABfAAAAAACyk3UHrAAAABYDAAAFAAAAdC50eHT9N3pYWgAAAWki3jYCACEBAAAAADcnl9bgAxUAb10ANhpKHwigJgNNBp34sooiRRizchLVLXHvZZ+2L+FXHcJPEP4Zb+pcmA2fBtiKrx2t5WHuuMm/eMXkWzfqBQHPFjsw2tLSV97uTyGnkOeOtMO77pQN+OOkZOvqx7bqO/LwzWHX0ZC6bqE963rvRS4AAACyk3UHAAGHAZYGAADHGyZhPjANiwIAAAAAAVlaUEsBAj8AMwAAAF8AAAAAALKTdQesAAAAFgMAAAUAAAAAAAAAAAAAAAAAAAAAAHQudHh0UEsFBgAAAAABAAEAMwAAAM8AAAAAAA==',
};

const whole = { end: true, err: false, over: false };
const how = ({ end, err, over }: Unpacked) => ({ end, err, over });
const join = (...p: Uint8Array[]) => new Uint8Array(Buffer.concat(p));
const lzmaOf = (b: Uint8Array, size?: number, upTo?: number, cap?: number) => uncode([b.subarray(b === ALONE ? 13 : 5)], [['030101', [...b.subarray(0, 5)]]], size, upTo, cap)!;
/** The LZMA2 data of the first block. */
const lzma2Of = (b: Uint8Array) => b.subarray(unxz(b).starts[1]);

test('every filter is undone', () => {
  for (const [name, s] of Object.entries(FILTERED)) {
    const b = bin(s);
    const r = unxz(b);
    expect([name, Buffer.from(r.out).toString('hex')]).toEqual([name, Buffer.from(CODE).toString('hex')]);
    expect(r).toMatchObject({ ...whole, used: b.length, wrong: '', unchecked: '', no: '' });
    // the filter did have something to undo
    expect(uncode([lzma2Of(b)], [['21', [0]]])!.out, name).not.toEqual(CODE);
  }
  const x86 = lzma2Of(bin(FILTERED.x86));
  for (const id of ['04', '03030103']) expect(uncode([x86], [['21', [0]], [id, []]], CODE.length)!.out).toEqual(CODE);
});

test('a part of a filtered stream is the same as in the whole', () => {
  for (const [id, name] of [['04', 'x86'], ['06', 'ia64'], ['08', 'thumb'], ['0a', 'arm64']] as const) {
    const b = lzma2Of(bin(FILTERED[name]));
    for (let n = 1; n < CODE.length; n++) expect(uncode([b], [['21', [0]], [id, []]], CODE.length, n)).toMatchObject({ ...whole, out: CODE.subarray(0, n) });
  }
});

test('.xz: checks, blocks, streams and padding', () => {
  for (const [name, s] of Object.entries(XZ)) {
    const r = unxz(bin(s));
    expect(r.out, name).toEqual(TEXT);
    expect(r).toMatchObject({ ...whole, wrong: '', unchecked: '', checks: r.checks.map(() => (name === 'none' ? null : true)) });
  }
  expect(unxz(bin(XZ.blocks)).starts.filter((_, i) => !(i & 1))).toEqual([0, 300, 600]);
  const two = join(bin(XZ.crc64), new Uint8Array(8), bin(XZ.none), new Uint8Array(4));
  expect(unxz(two)).toMatchObject({ ...whole, out: join(TEXT, TEXT), used: two.length });
  // what is no stream is left alone
  expect(unxz(join(bin(XZ.none), text('tail')))).toMatchObject({ ...whole, out: TEXT, used: bin(XZ.none).length });
  // the check value of CRC-64/XZ
  expect(crc64(text('123456789')).map((x) => x.toString(16))).toEqual(['df1939fa', '995dc9bb']);
});

test('raw LZMA with a known size, an end marker, or both', () => {
  expect(lzmaOf(ALONE)).toMatchObject({ ...whole, out: TEXT, used: ALONE.length - 13 });
  expect(lzmaOf(ALONE, TEXT.length)).toMatchObject({ ...whole, out: TEXT, used: ALONE.length - 13 });
  expect(lzmaOf(RAW, TEXT.length)).toMatchObject({ ...whole, out: TEXT, used: RAW.length - 5 });
  // without the size nothing says where data without a marker ends, but what the size covers came out
  expect(lzmaOf(RAW)).toMatchObject({ end: false, over: false });
  expect(lzmaOf(RAW).out.subarray(0, TEXT.length - 1)).toEqual(TEXT.subarray(0, -1));
  // a wrong size
  expect(how(lzmaOf(ALONE, TEXT.length + 9))).toEqual({ end: false, err: true, over: false });
  expect(how(lzmaOf(RAW, TEXT.length - 9))).toEqual({ end: false, err: true, over: false });
});

test('cut data gives what came before the cut', () => {
  for (const b of [bin(XZ.crc64), bin(XZ.blocks), bin(XZ.sha)])
    for (let n = 0; n < b.length; n++) {
      const r = unxz(b.subarray(0, n));
      expect([n, how(r)]).toEqual([n, { end: false, err: false, over: false }]);
      expect(r.out).toEqual(TEXT.subarray(0, r.out.length));
      expect(r.used).toBeLessThanOrEqual(n);
    }
  for (let n = 5; n < RAW.length; n++) {
    const r = lzmaOf(RAW.subarray(0, n), TEXT.length);
    expect([n, how(r)]).toEqual([n, { end: false, err: false, over: false }]);
    expect(r.out).toEqual(TEXT.subarray(0, r.out.length));
  }
});

test('a changed byte in an .xz file is noticed', () => {
  for (const s of [XZ.crc64, XZ.sha, XZ.blocks, FILTERED.two]) {
    const b = bin(s);
    for (let i = 0; i < b.length; i++) {
      const c = b.slice();
      c[i]! ^= 0x41;
      const r = unxz(c);
      expect([i, r.err || !r.end]).toEqual([i, true]);
    }
  }
  const b = bin(XZ.crc64);
  b[b.length - 28]! ^= 1; // the check stands before 12 byte of index and 12 of footer
  expect(unxz(b)).toMatchObject({ out: TEXT, end: true, err: true, wrong: 'CRC-64' });
});

test('nonsense never throws and stays within the size asked for', () => {
  let v = 1;
  const rnd = (n: number) => (v = (v * 48271) % 0x7fffffff) % n;
  const ids = ['03', '04', '05', '06', '07', '08', '09', '0a'];
  for (let k = 0; k < 20_000; k++) {
    const b = Uint8Array.from({ length: rnd(200) }, () => rnd(256));
    if (k & 1) b[0] = 0;
    const chain: Coder[] = [[k & 2 ? '21' : '030101', rnd(9) ? [rnd(256)] : []], [ids[rnd(8)]!, rnd(2) ? [] : [rnd(256), 2, 3, 255]]];
    const size = rnd(3) ? rnd(3000) : -1;
    const r = uncode([b], chain, size)!;
    if (size >= 0) expect(r.out.length).toBeLessThanOrEqual(size);
    expect(r.used).toBeLessThanOrEqual(b.length);
    expect(+r.end + +r.err + +r.over).toBeLessThanOrEqual(1);
  }
  for (const chain of [[], [['0b', []]], [['030101', [93]], ['0303011b', []]], [['030101', [93]], ['21', [0]]], Array(6).fill(['03', []])] as Coder[][]) {
    expect(canUncode(chain)).toBe(false);
    expect(uncode([RAW], chain, 5)).toMatchObject({ err: true, end: false, used: 0 });
  }
});

/** XZ.sha with check ID 11 in its header and footer, an ID the format reserves for another check of 32 byte. */
function reserved() {
  const b = bin(XZ.sha);
  const v = new DataView(b.buffer);
  b[7] = b[b.length - 3] = 11;
  v.setUint32(8, crc32(b, 6, 8), true);
  v.setUint32(b.length - 12, crc32(b, b.length - 8, b.length - 2), true);
  return b;
}

test('SHA-256 as node has it, at every length around a block', () => {
  for (const n of [...Array(130).keys(), 100_000]) {
    const b = Uint8Array.from({ length: n }, (_, i) => (i * 7) >> 3);
    expect([n, Buffer.from(sha256(b)).toString('hex')]).toEqual([n, createHash('sha256').update(b).digest('hex')]);
  }
});

/** Packs with BCJ2 as its specification has it: the four streams, with `moved` deciding which targets are taken out. `late` also writes a bit for an opcode the data ends on. */
function bcj2(b: Uint8Array, moved: (i: number) => boolean, late: boolean): Uint8Array[] {
  const [main, call, jump, rc] = [[], [], [], []] as number[][] as [number[], number[], number[], number[]];
  const probs = Array(258).fill(1024) as number[];
  let low = 0n;
  let range = 0xffffffff;
  let shifts = 0;
  let prev = 0;
  const bit = (i: number, x: boolean) => {
    const bound = (range >>> 11) * probs[i]!;
    if (x) {
      low += BigInt(bound);
      range -= bound;
      probs[i]! -= probs[i]! >> 5;
    } else {
      range = bound;
      probs[i]! += (2048 - probs[i]!) >> 5;
    }
    if (range < 2 ** 24) {
      range = (range * 256) >>> 0;
      low <<= 8n;
      shifts++;
    }
  };
  for (let i = 0; i < b.length; i++) {
    const c = b[i]!;
    main.push(c);
    const k = c === 0xe8 ? prev : c === 0xe9 ? 256 : prev === 15 && c >> 4 === 8 ? 257 : -1;
    prev = c;
    if (k < 0 || (i + 1 === b.length && !late)) continue;
    const take = i + 5 <= b.length && moved(i);
    bit(k, take);
    if (!take) continue;
    const to = (b[i + 1]! | (b[i + 2]! << 8) | (b[i + 3]! << 16) | (b[i + 4]! << 24)) + i + 5;
    (c === 0xe8 ? call : jump).push((to >> 24) & 255, (to >> 16) & 255, (to >> 8) & 255, to & 255);
    prev = b[(i += 4)]!;
  }
  // the whole of `low`, after a zero byte
  rc.push(0);
  for (let n = shifts + 3; n >= 0; n--) rc.push(Number((low >> BigInt(8 * n)) & 255n));
  return [main, call, jump, rc].map((x) => Uint8Array.from(x));
}

test('BCJ2: raw streams of random code, whatever was taken out and wherever the data ends', () => {
  let v = 7;
  const rnd = (n: number) => (v = (v * 48271) % 0x7fffffff) % n;
  const graph: Coder[] = [['0303011b', [], [~0, ~1, ~2, ~3]]];
  for (let k = 0; k < 2000; k++) {
    const b = Uint8Array.from({ length: rnd(300) }, () => [0xe8, 0xe9, 0x0f, 0x80, 0x8f, 0, 255, rnd(256)][rnd(8)]!);
    const odds = rnd(5);
    const s = bcj2(b, () => rnd(4) < odds, !(k & 1));
    expect(uncode(s, graph, b.length)).toMatchObject({ ...whole, out: b });
    const n = rnd(b.length + 1);
    expect(uncode(s, graph, b.length, n)).toMatchObject({ ...whole, out: b.subarray(0, n) });
    // a byte too many in a stream, or one too few
    const i = rnd(3);
    const more = s.map((x, j) => (j === i ? join(x, Uint8Array.of(1)) : x));
    expect(uncode(more, graph, b.length)!.end).toBe(false);
    if (s[i]!.length) expect(uncode(s.map((x, j) => (j === i ? x.subarray(1) : x)), graph, b.length)!.end).toBe(false);
  }
});

test('a declared size is not believed, and output stops at the cap', () => {
  const r = lzmaOf(ALONE, 2 ** 50);
  expect(how(r)).toEqual({ end: false, err: true, over: false });
  expect(r.out.buffer.byteLength).toBeLessThan(10_000);
  expect(lzmaOf(ALONE, -1, -1, 100)).toMatchObject({ end: false, err: false, over: true, out: TEXT.subarray(0, 100) });
  const inner = unxz(BOMB).out;
  const x = unxz(inner);
  expect([x.out.length, how(x)]).toEqual([64 << 20, { end: false, err: false, over: true }]);
  expect(how(unxz(inner, (64 << 20) + 1))).toEqual(whole);
});

test('ZIP entries packed with LZMA or XZ open', async () => {
  for (const s of Object.values(ZIPS)) {
    const b = bin(s);
    const [e] = archiveEntries('ZIP', b)!;
    expect(await unpack(new Uint8Array(gather(b, e!.data!)), e!.data!, 'en')).toEqual({ b: TEXT, warn: '' });
  }
});

test('what unpack() says about LZMA and .xz data', async () => {
  const xz = bin(XZ.sha);
  const all: EntryData = { codec: 'xz', runs: [[0, xz.length]], size: -1 };
  expect(await unpack(xz, all, 'en')).toEqual({ b: TEXT, warn: '' });
  const sha = xz.slice();
  sha[xz.length - 40]! ^= 1; // the last of its 32 byte stands before 16 byte of index and 12 of footer
  expect(await unpack(sha, all, 'en')).toEqual({ b: TEXT, warn: 'Its SHA-256 does not match the one in the XZ data, so the data is damaged.' });
  expect((await unpack(reserved(), all, 'en')).warn).toBe('The archive has a #11 checksum for this data, which this page did not check.');
  // a CRC-32 the archive has was compared, so nothing is left to say
  const crc = archiveEntries('ZIP', bin(ZIPS.xz))![0]!.data!.crc!;
  expect((await unpack(xz, { ...all, crc }, 'en')).warn).toBe('');
  expect(await unpack(text('hello'), { codec: 'stored', runs: [[0, 5]], size: 5, unchecked: 'BLAKE2sp' }, 'tr')).toEqual({ b: text('hello'), warn: 'Arşivde bu veri için BLAKE2sp sağlaması var; bu sayfa onu denetlemedi.' });
  const good = bin(XZ.crc64);
  const bad = good.slice();
  bad[good.length - 28]! ^= 1;
  const wrong = await unpack(bad, all, 'en');
  expect(wrong).toEqual({ b: TEXT, warn: 'Its CRC-64 does not match the one in the XZ data, so the data is damaged.' });
  const cut = good.subarray(0, good.length - 50);
  expect(await unpack(cut, { ...all, size: 6, part: [0, 6] }, 'en')).toEqual({ b: text('line 0'), warn: 'The XZ stream it is in is damaged or cut short after it, so its checksum could not be checked.' });
  expect((await unpack(cut, all, 'en')).warn).toStartWith('The compressed data is damaged');
  await expect(unpack(unxz(BOMB).out, all, 'en')).rejects.toThrow('more than 64 MB');
  // a file in the middle of a 7z folder
  const { data } = held(RAW, 'lzma', [[5, RAW.length - 5]], 6, undefined, [22, 6], { coders: [['030101', [...RAW.subarray(0, 5)]]], full: TEXT.length });
  expect(await unpack(new Uint8Array(gather(RAW, data!)), data!, 'en')).toEqual({ b: TEXT.slice(22, 28), warn: '' });
  expect(held(RAW, 'lzma', [[5, 9]], 6, undefined, [64 << 20, 6]).no).toBe('big');
});
