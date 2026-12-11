import { afterAll, expect, test } from 'bun:test';

// compare.ts runs in the browser: stand in for the few DOM and Worker parts it touches
const els: Record<string, { innerHTML: string; hidden: boolean }> = {};
const workers: { terminated: boolean; onmessage: ((e: { data: unknown }) => void) | null }[] = [];
const saved = { document: globalThis.document, Worker: globalThis.Worker };
afterAll(() => Object.assign(globalThis, saved));
Object.assign(globalThis, {
  document: { documentElement: { lang: 'en' }, getElementById: (id: string) => (els[id] ??= { innerHTML: '', hidden: false }) },
  Worker: class {
    terminated = false;
    onmessage: ((e: { data: unknown }) => void) | null = null;
    constructor() {
      workers.push(this);
    }
    postMessage() {}
    terminate() {
      this.terminated = true;
    }
  },
});

test('an oversized pick cancels the parse still running for that side and drops its late result', async () => {
  const { open } = await import('../src/client/actions/compare');
  const pick = (size: number, name: string) => open({ element: { dataset: { slot: 'a' }, files: [{ size, name }] } } as never);
  const first = pick(10, 'small.bin');
  expect(workers.length).toBe(1);
  await pick(600 * 1024 * 1024, 'huge.bin');
  expect(workers[0]!.terminated).toBe(true);
  // a message already on its way when the worker was stopped
  workers[0]!.onmessage?.({ data: { m: { fmt: 'x', fields: [] }, buf: new ArrayBuffer(1) } });
  await Promise.race([first, Bun.sleep(10)]);
  expect(els['cr-a']!.innerHTML).toContain('larger than 512 MB');
});
