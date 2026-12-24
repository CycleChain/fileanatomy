// The bzip2, Deflate64 and PPMd decoders on small streams made with bzip2 and 7-Zip, which are the reference for what comes out.
import { expect, test } from 'bun:test';
import { unbzip2 } from '../src/core/bzip2';
import { inflate64 } from '../src/core/inflate64';
import type { Unpacked } from '../src/core/lzma';
import { PPMD_MEM_MAX, unppmd7 } from '../src/core/ppmd';

const bin = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));
const TEXT = new TextEncoder().encode(Array.from({ length: 40 }, (_, i) => `line ${i} of the text\n`).join(''));
/** Runs of 4, 5, 260 and more equal bytes, which bzip2 counts in its own way. */
const RUNS = new Uint8Array(3000).map((_, i) => (i < 4 ? 1 : i < 9 ? 2 : i < 700 ? 0 : i < 960 ? 255 : (i * i) >> 15));
/** The same 100 bytes more than 32 KB apart, and a match far longer than 258 bytes between them. */
const FAR = new Uint8Array(41000);
FAR.set(TEXT.subarray(0, 100));
FAR.set(TEXT.subarray(0, 100), 40500);
/** Letters without order, enough to fill a model of 64 KB at order 32 once. */
let x = 1;
const NOISE = new Uint8Array(4000).map(() => 97 + (((x = (Math.imul(x, 1103515245) + 12345) >>> 0) >>> 16) % 5));

/** `seven` is by 7-Zip; `old` was put together by hand with the bit of a randomised block, as bzip2 0.9.0 wrote them, and bzip2 1.0.8 unpacks it to TEXT. */
const BZ = {
  text: 'QlpoOTFBWSZTWWWEuKsAAP9ZgAAQQAB/4ANlhEAgAIQSlN+qp+on+pTaQAKlKf6qGgZNNpPoFGgKNXttvx3mfHOuJMSSSTeSMkkl3d3eQKOgKOs5zhXBQuHYoVaoVVVtttttuMW8CNxH0RkRgRkRwIyI8iORGAjUR/F3JFOFCQZYS4qw',
  runs: 'QlpoMTFBWSZTWXbVse4AAAr/////8Af/////////////////////////////////////wAK6CwDtEl/qoaBoAGgAANBpoAAAAAMgNAaBkAAAAAAAAAA0ADQ0aZBpoGmJmTU9MTGhppgNGCqJf/6lVP/VFAAAD1APUAH6oAB+qAAD9U0AAAfqmQAAAAD/VRoAAAAAAAf6qAAAAAAAAAABXqj1FR6mTT8oyCGgGhkYmE0MjQAGg0yaMAjARiAZA0GQAAZGhk0xADQaaGI00xA0ZGjQMgNAAB/qozKJf/lVT/VNJ6jQ0MmhoAAaA0MQ0A0AANAZDQ0BiNAGgAGjQA0Bo0aGIyZDRppvU0EA0NAAaAABppn+pFN6oj/jEQMZBAEiFpImMmsYrXbFWZh8Pv/LJemqFFEQZmWrmdoaWq28qg9kpKy3y+kxM/f8/uam5ydnp9pQNv83oXDqidvHpz5/APgoQkUk1FVlwsMiGTGlNjgYCW+cxM/j9TX8nJ3+z7RrQNm9C4cuqJ28enPn8A+ChCRSTUVWXCwyIZCm1QNXNzzVs3cOXTt49OfP4B8FCEikmoqsuFhkQyFNzQZNy8OfnwUISSaiqy4WGRDIU3uBWoCCKSaqy4WGRDIU0qDGIpqrLhYZEMhTNQWNNYLDIhkKZoCursCGQpjwVgLIyFMcCqKiIUwQVIQyFMoGRgvFq/QSXgv2CYGJaCWBcoGNQKqhBUILggyhYuBW4EziFCFlYsIWELNRJeQ4YsxFhiwxZ+JNhybiuCTggOCuCuCOCOCOCUwSgDrotCFdFdFdEdEdEdEdErglNHqcK8JTyA8K8K8JUhHiC8K8I8JcRK6PxAsQI+JXiC+LXxXxbAK+K+K+I+JZBHyNPiviPiPiZES5DIkWJEYJFEGKFYJcyAwW6CsFuorBWCsEvAjCCwVgjBGCMEYIwRgjBGCMEYIwRgnAEyQ3JitEiyBFitEyhAaLlRWi5YVouXFaK0XMiNIDRWiZwRpBaK0RojRNCI0jbRWiNEaI0RojRGiUYKw4ywUsCsCsCiCltAzaBTQFAZkMpkKQGaDdNBSBDrBI4KnBHBVAI4KpBHBdcEcEcF2QgcJdoEcEcFOgoG5ApAe8CgZIFID4AUDJApAUBQFAfMCgZoFICgKAoCgKAoCgKAoCgLAK49y4UuCuCuCuCwC1DNqFNQWoLALYN7YKbAsA4Olf4N9JSBkwCwCaYMa0JPv/F3JFOFCQdtWx7g==',
  empty: 'QlpoORdyRThQkAAAAAA=',
  seven: 'QlpoOTFBWSZTWWWEuKsAAP9ZgAAQQAB/4ANlhEAgAIQSlN+qp+on+pR6QGCpSn+qgAYaPwFGgKNXttvx3mfHnXEmJJJJvJGSSS7u7vIFHIFHOc5wrgoXDsUKtUKqq222223GLdxGojQRkRgRkRuIyI9COBGAj8I5F3JFOFCQZYS4qw==',
  old: 'QlpoOTFBWSZTWWWEuKuAAP9ZgAAQYAB/4ANlhEAgAICQAAAEgAAABUAAAAAEAA8AAAAAEAA8DgIBAgEgoFgwGg4HggFAoBgoFAoFAoFAoDgoFAMEgkEgkEgkDAYDAYDAYFgAAAAAgAIAAAAAAgAGA8BAsFgMCAQCAMAAEAAQCAMCAIAAEAAQCAQCAEAgACAQCAQCAQCAQCAQCAQCAQCAQCAQCAQBAICAQKAAAAAAgAJAAAAAAgAIAAAAAAgAKgAAAAAgABAAAAAAgAKgAAAAAgAJgAAAAAgAKgAAAAAgAFAAAgAAhUBAEAAELAAAAAAgABAAAAAAAEAA8AAAAAEABcXckU4UJBlhLirA',
};
const D64 = {
  text: 'bdKxDYAwDAXRnikyQhInthkoCCQETQrGR6JDvvZV/2SfxzVSTveW5j7SHM9cPiqRaiSJ1CL1SBrJInmkFabS/AJWwQSsgXUwBTMwB4OOmsHoDhVMwBpYB1MwA3Mw6JAMVsDooQSsgXUwBTMwB/t3vA==',
  far: '5d6rDYBAEABRNFVsCfxaOgIJAbOC8kmwq06/J6eKuc67xRTPHnm0yPbm+Ke5pqWmtaatpoHH4/F4PB6Px+PxeDwej8fj8Xg8Ho/H4/F4PB6Px+PxeDwej8fj8Xg8Ho/H4/F4PB6Px+PxeDwej8fj8Xg8Ho/H4/F4PB6Px+PxeDwej8fj8Xg8Ho/H4/F4PB6Px+PxeDwej8fj8Xg8Ho/H4/F4PB6Px+PxeDwej8fj8Xg8Ho/H4/F4PB6Px+PxeP34ZzzQBw==',
};
const PPMD: Record<string, [props: number[], data: string, out: Uint8Array]> = {
  text: [[6, 0, 0, 1, 0], 'AGv7ccZPfzmo5auLtYxQXmtWxYFTOLQIQFLxy2nUQs0lnnq/d8r4JNOKYmb0r5uycLhLCqePgNlrShLZS3MWLfykhIVastH3sDCH99vNGP+AudzRvXwA', TEXT],
  runs: [[2, 0, 0, 1, 0], 'AAEC3CkpngUbr9xf4PpirnnlgGbv4KEdC5lTAGZrC62qoV3mxhx4eALJy+6ji1A/dZHPL7yqkp7nD8uCcgFl5zh0YEM8Wvd1WYQiEKi0kR3nSaOXNH3U69jxmP6M0CAx9AAS6EO6HSubQOZUeX7LujeqTyjvg44Y7r1I8bcfPfxPOL6vNcL6sxGqj7VkTGmlAfgfcUHkwTIVcd4z9v7rM9VleWo2gcRZ5hCtnWYM1jxJ9gwewowOWb2U2XwOSCM1pnIcMZ017qU/BS+8D+0xXsJ0XawbU0pLOaehSWOcf6xRaR7q5zwnNSVVFGWNhwQkRow/0uGELdYeEqIBMGX9QzASjT+xRwMEg5HIh6L02khKm1huv3K/Uz3qhQe1F+qwZr0h4wd1Wn9wgnO1rjiyltXWqnE0k1dVL6F3zylTa1ztdEL2O56X1IIcpcy8sU8LyRj2i07dy0xfkvPAwPtHmu1P6HFwqdLSril3VU+VLJyHAUcS4pzHgzvnnyNKE84lGyZFJoNVGhMeveLHSVLzA9YUJGtD8hKlxbs25vcQ3h5B1GaX+NGSe4L1SrqdSn1C2KBbf3/bfzYjc0dJiZ7lXB7AO8Jp3tjr0z1MA4MOlbFufN0qhgtpqbk1ibArN1kP4x0eFFQ1I4qLEGHEIQflBRm98DpD+KkFN25eADSDUnilo+il14j2XOmEuVAhO8sUAwATx3u8omOMMSQWMAa8eUfze9gjrYJRHhhCxbdudCZUcu1cPPflgmfY6rcL40gsXh4It2e5h/5g5/eWl0fKW4lcMDNGlZIoefriP2hEBWSdfmBqQeDdUIuif7pCVv8AS7hAhiAMA8FsL2ZnBrx4NDulH0eHinW0Mf9YNHZsGhmZycGBbScihd82arTRL81TUcCf6oJO9IRUBjpEomi4FSwqj3mS8dveSApLT9zCtjMh0hk0gUZhDyGYkSmJTY86AAA=', RUNS],
  noise: [[32, 0, 0, 1, 0], 'AGP8h6lqqUz/3sBMx4pGGCQ601bDAwGYroRAKAjqo5MIfbZbHQEyJIVYuHgDop3hnltov2aMy3EJON8mEzfvn1hzQGKSZlprgkdn6Vr/IOEN1fCvK3gHvWvZqFxFLJO756A6y6scTjm2PXAm/1k2FU6526PBoBKrz9U8zmChzXemwUbWzkLUZzelDRANWMG1/44ha49GDeu8EvxzDkREfAknOXJRN+WGqnlKxbA5w0Tw+5va+GzFrMOx/FpvuyuQ5SCVAVyQ0SX8PYYKeFPT/0walrNZ7I1yextd5/jvceZQaHFjYugEyaUyH97ggwTxKs9kWwwpZcINBJwQq5m1QT7StbkmUSJsvIRYUz47/54d8HkllY6KDiou45EcnRLblfpITymuqnil3pHVTwaVAPrUE+qkbKDxgu7mnoidiJHBgd/YpKLhEkSpl+zon4cBYzWGSDmrlUq6Cxi4UyoxpL26S9+Wf9FF4E0yEHWrRUQiySbiT2bsVJk5ruCJvnb5OxIgc+w8xGgfmFow7z/oPqvEmjgTSQxSCTwdx1a2KvSaXtlO/hvamsRkoeE6txC42R+JprOOU341+wFH4OSjZKb1scXT7mgTSuS8z8PW3QDCE7FyMOZPBNmNo33XIS/bRdj7ISp7AZCpvPkidKPNKg0UbXOaWxYJ8/gd0yDUFsWrXMGunz3V3CCHju6NAK30f/By6PZIaQdU0JFr5q0vdtOK9FnFkBRK9fKqpwKjNtyEqv1bCLEstEm5u/TC37+GDeg26ekn5BJTjXf0ZYIFD9pcRpE6a6OoO1Le2MkBVOa5DRvkl6APfGPmFOBGxeKxzt5BHHBwOyn5mzWieYzNklVlJ4oCBovbzJoTd2nfC2BNz8qUdLrhsbF1GgEwJNAaTzRl3E3X2UDqkMTG5HcGMJ1Nv6/UNmzDV8GNFBbduX+Alg0pVlfLcEh2Qrz+kv4JmztZIU7HgZqcO7npLP/tOnNL42wMqO189LyiHxJ+gjEdFNoH91Hk2e406wXNKMjFpmCKx1SNpUDT6Hbf6FdHKJ0qC7YoD81TE8HHLmLiYC1c8giOnK6CZLfilCAX48ZmHU8OuF5yyLsANONLhNgg4fwFqm1lkQ8ZluWcgBCtlNoTJToskLTJupBNOruWRoz4/X93jHfImIXgK/4mgKXYbW7s4w0b0ZccyaCcXzGh5M0QOV8cQGVcFUMH+q2sOT1lfR0QPht1XjANVODriZ9Wv4awg/ky7Rszs3Inv0wvaFCg20rKy0YG++lBNL3W2KWaIadOyiUq77eJWpPbnRykgY6pZcRfQD6v1A3OtiEUR3wnF1Qn2Obsn5cu0Tv2ENO4YEV3nshJQfOaCePabBz+ow3VPWEYrbwPB2Z4kuXrfvHgBw+0nbgmJjrqnWu9TBXx6gyID8D+fbk33fi95MJB3H5L6enaav/uZ1Id+6SkNG18VsQfuL/fcNpjsizPAREf7BBWWBxHmu9nxoPdf/pUurTBP2h3AdlGDarUjXxolSKpi/TUyNLPjgENneAgc4SdVaX07OEd37BurRAZ7SbAuLddZn1QB4bsB21FVvtTeGqSIs5y492nb2Lvuw+35x6+LpqfGbTYBQg/JhyUXzeAOmV14HViZO5uiofaDQr8u+eIKiAvScK0BbcSFnwJ2hOra8E4qu8OYLqUdm7rq5+EeFxGDHJgwcQcsniPQEhoX9RZ2n/M/wWyX5Zuxov0pFLy/LQscA6arJ/VAGxz7HxTMHUchn7asqehSrK6s1oGH4IgrZaE7+DBAh17Nz0VCE0TvP7Qc+Wj1C5zDwuxSZxYkseQGoC3SEBrcA==', NOISE],
};

const join = (...b: Uint8Array[]) => new Uint8Array(Buffer.concat(b));
/** All of b came out as `want`, and all of b was read. */
const whole = (r: Unpacked, want: Uint8Array, used: number) => {
  expect(Buffer.compare(r.out, want)).toBe(0);
  expect([r.end, r.err, r.over, r.used]).toEqual([true, false, false, used]);
};
/** A cut stream gives what comes before the cut and is neither whole nor corrupt. */
const cuts = (b: Uint8Array, want: Uint8Array, f: (b: Uint8Array) => Unpacked) => {
  for (let i = 0; i < b.length; i += b.length > 600 ? 37 : 1) {
    const r = f(b.subarray(0, i));
    expect([i, r.end, r.err, r.over]).toEqual([i, false, false, false]);
    expect(Buffer.compare(r.out, want.subarray(0, r.out.length))).toBe(0);
  }
};
const flip = (b: Uint8Array, bit: number) => {
  const c = b.slice();
  c[bit >> 3]! ^= 1 << (bit & 7);
  return c;
};

test('bzip2: text, runs, an empty file, 7-Zip and a randomised block', () => {
  for (const [k, want] of [['text', TEXT], ['runs', RUNS], ['empty', new Uint8Array()], ['seven', TEXT], ['old', TEXT]] as const) whole(unbzip2(bin(BZ[k])), want, bin(BZ[k]).length);
});

test('bzip2: streams one after another are joined, and other bytes after them are left', () => {
  const b = join(bin(BZ.text), bin(BZ.empty), bin(BZ.runs));
  whole(unbzip2(b), join(TEXT, RUNS), b.length);
  whole(unbzip2(join(b, new Uint8Array(5))), join(TEXT, RUNS), b.length);
  const r = unbzip2(b.subarray(0, -5));
  expect([r.out.length, r.end, r.err]).toEqual([TEXT.length + RUNS.length, false, false]);
});

test('bzip2: the cap stops the output, and a stream of just that size is whole', () => {
  const b = bin(BZ.runs);
  const r = unbzip2(b, 500);
  expect([Buffer.compare(r.out, RUNS.subarray(0, 500)), r.end, r.err, r.over]).toEqual([0, false, false, true]);
  whole(unbzip2(b, RUNS.length), RUNS, b.length);
});

test('bzip2: cuts, and no flipped bit gives other bytes that pass for whole', () => {
  const b = bin(BZ.text);
  cuts(b, TEXT, unbzip2);
  for (let i = 0; i < b.length * 8; i++) {
    const r = unbzip2(flip(b, i));
    // some bits say nothing: the block size, a code that is not used, the bits that fill the last byte
    if (r.end && !r.err) expect(Buffer.compare(r.out, TEXT)).toBe(0);
  }
  // the CRC of the block and the one of the stream; the data comes out all the same
  for (const at of [10 * 8, (b.length - 3) * 8]) {
    const r = unbzip2(flip(b, at));
    expect([Buffer.compare(r.out, TEXT), r.end, r.err]).toEqual([0, true, true]);
  }
});

test('Deflate64: text, a long match and a distance past 32 KB', () => {
  whole(inflate64(bin(D64.text)), TEXT, bin(D64.text).length);
  whole(inflate64(bin(D64.far)), FAR, bin(D64.far).length);
  whole(inflate64(join(bin(D64.far), TEXT)), FAR, bin(D64.far).length);
  whole(inflate64(Uint8Array.of(1, 2, 0, 0xfd, 0xff, 65, 66)), Uint8Array.of(65, 66), 7);
});

test('Deflate64: the cap, cuts and damage', () => {
  const b = bin(D64.far);
  const r = inflate64(b, 20000);
  expect([Buffer.compare(r.out, FAR.subarray(0, 20000)), r.end, r.err, r.over]).toEqual([0, false, false, true]);
  whole(inflate64(b, FAR.length), FAR, b.length);
  cuts(b, FAR, inflate64);
  cuts(bin(D64.text), TEXT, inflate64);
  // a block type that does not exist, a stored length that does not match its complement, a distance before the start
  for (const bad of [[7], [1, 2, 0, 0, 0, 65, 66], [3, 2]]) expect(inflate64(Uint8Array.from(bad)).err).toBe(true);
  for (let i = 0; i < b.length * 8; i++) expect(inflate64(flip(b, i), 1 << 17).out.length).toBeLessThanOrEqual(1 << 17);
});

test('PPMd: orders 2, 6 and 32, one with a model that fills up and starts over', () => {
  for (const [props, data, want] of Object.values(PPMD)) whole(unppmd7(bin(data), props, want.length), want, bin(data).length);
});

test('PPMd: the cap, cuts and damage', () => {
  for (const [props, data, want] of Object.values(PPMD)) {
    const b = bin(data);
    cuts(b, want, (c) => unppmd7(c, props, want.length));
    const r = unppmd7(b, props, want.length, 300);
    expect([Buffer.compare(r.out, want.subarray(0, 300)), r.end, r.err, r.over]).toEqual([0, false, false, true]);
    for (let i = 0; i < b.length * 8; i += b.length > 600 ? 97 : 1) {
      const d = unppmd7(flip(b, i), props, want.length);
      expect(d.end && !d.err).toBe(false);
    }
  }
});

test('PPMd: properties that no model has, or one too large for a tab, give nothing', () => {
  const b = bin(PPMD.text![1]);
  const mem = PPMD_MEM_MAX + 1;
  for (const props of [[], [1, 0, 0, 1, 0], [65, 0, 0, 1, 0], [6, 0, 1, 0, 0], [6, mem & 255, (mem >> 8) & 255, (mem >> 16) & 255, mem >>> 24]]) {
    expect(unppmd7(b, props, TEXT.length)).toEqual({ out: new Uint8Array(), used: 0, end: false, err: true, over: false });
  }
  // the smallest model there is, on bytes that are no PPMd stream
  expect(unppmd7(join(new Uint8Array(1), TEXT), [64, 0, 8, 0, 0], 1 << 20).end).toBe(false);
});
