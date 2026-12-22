import { expect, test } from 'bun:test';

test('the worker opens a file even when copying it for the strings fails', async () => {
  const g = globalThis as unknown as { postMessage: unknown; onmessage: ((e: { data: unknown }) => Promise<void>) | null };
  const posted: Record<string, unknown>[] = [];
  const keep = { post: g.postMessage, slice: Uint8Array.prototype.slice };
  g.postMessage = (m: Record<string, unknown>) => posted.push(m);
  try {
    await import('../src/client/parse-worker');
    const size = 1 << 20;
    // the copy of the whole file runs out of memory, as it can near the 512 MiB file limit
    Uint8Array.prototype.slice = function (this: Uint8Array, ...a: [number?, number?]) {
      if (!a.length && this.length === size) throw new RangeError('Array buffer allocation failed');
      return keep.slice.apply(this, a);
    };
    const data = new Uint8Array(size);
    data.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    await g.onmessage!({ data: { src: data.buffer, lang: 'en' } });
  } finally {
    Uint8Array.prototype.slice = keep.slice;
    g.postMessage = keep.post;
    g.onmessage = null;
  }
  expect(posted.map((p) => Object.keys(p).sort().join())).toEqual(['buf,entries,m,size,viz', 'strings']);
  expect(posted[1]!.strings).toBeNull();
});
