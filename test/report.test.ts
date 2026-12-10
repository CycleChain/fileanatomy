import { expect, test } from 'bun:test';
import { parse } from '../src/formats';
import { fileReport, issueBody, readReport } from '../src/server/report';

const form = (extra: Record<string, string | Blob> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ ext: 'XYZ!', guess: 'Unknown', size: '12', head: '01 02 ff', note: 'made by\nTool 3', lang: 'tr', ...extra })) f.set(k, v);
  return f;
};

test('an unknown file is marked raw; known ones are not', () => {
  expect(parse(new Uint8Array([1, 2, 3, 4])).raw).toBe(true);
  expect(parse(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0, 0, 0x3b])).raw).toBeUndefined();
});

test('a report form is checked and cleaned', () => {
  const r = readReport(form());
  if (typeof r === 'string') throw new Error(r);
  expect(r).toMatchObject({ ext: 'xyz', size: 12, lang: 'tr', file: null });
  expect(readReport(form({ head: '<script>' }))).toBe('Bad header bytes');
  expect(readReport(form({ size: '-1' }))).toBe('Bad size');
  expect(readReport(form({ cut: '0-5;rm' }))).toBe('Bad ranges');
  const cut = readReport(form({ cut: '0-9,20-29' }));
  if (typeof cut === 'string') throw new Error(cut);
  expect(issueBody(cut, 'https://x/y')).toContain('bytes 0-9 and 20-29 of the original');
  expect(readReport(form({ file: new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'big') }))).toBe('The file is larger than 10 MB');
  expect(issueBody(r, null)).toContain('```text\nmade by\nTool 3\n```');
  const evil = readReport(form({ note: '@someone ```\n#12', guess: '@x #3 `y`' }));
  if (typeof evil === 'string') throw new Error(evil);
  expect(issueBody(evil, null)).toContain('```text\n@someone ˋˋˋ\n#12\n```');
  expect(evil.guess).not.toMatch(/[@#`]/);
});

test('filing uploads the sample to the samples branch and links it from the issue', async () => {
  const calls: { method: string; path: string; body: Record<string, unknown> | null }[] = [];
  const fake = (async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname;
    const method = init.method ?? 'GET';
    calls.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : null });
    const reply = (status: number, data: unknown) => new Response(JSON.stringify(data), { status });
    if (path.endsWith('/git/ref/heads/format-samples')) return reply(404, {});
    if (path === '/repos/o/r') return reply(200, { default_branch: 'main' });
    if (path.endsWith('/git/ref/heads/main')) return reply(200, { object: { sha: 'abc' } });
    if (path.endsWith('/git/refs')) return reply(201, {});
    if (method === 'PUT') return reply(201, {});
    if (path.endsWith('/issues')) return reply(201, { html_url: 'https://github.com/o/r/issues/7' });
    return reply(500, {});
  }) as unknown as typeof fetch;
  const r = readReport(form({ file: new File([new Uint8Array([1, 2, 3])], 'x') }));
  if (typeof r === 'string') throw new Error(r);
  const url = await fileReport({ token: 't', repo: 'o/r', branch: 'format-samples', fetch: fake }, r);
  expect(url).toBe('https://github.com/o/r/issues/7');
  const put = calls.find((c) => c.method === 'PUT')!;
  expect(put.path).toMatch(/^\/repos\/o\/r\/contents\/samples\/[0-9a-f]{16}\/sample\.xyz$/);
  expect(put.body).toMatchObject({ branch: 'format-samples', content: 'AQID' });
  expect(calls.find((c) => c.path.endsWith('/git/refs'))!.body).toEqual({ ref: 'refs/heads/format-samples', sha: 'abc' });
  const issue = calls.at(-1)!.body!;
  expect(issue.title).toBe('Format request: .xyz (Unknown)');
  expect(String(issue.body)).toContain('/blob/format-samples/samples/');
  await expect(fileReport({ repo: 'o/r', branch: 'b' }, r)).rejects.toThrow('not configured');
});

test('every format has its SPEC.md section', async () => {
  const { FORMATS } = await import('../src/formats');
  const { specOf } = await import('../src/site/spec');
  for (const f of FORMATS) expect(specOf(f.name), f.name).not.toBe('');
});

test('a file over 10 MB is trimmed to its first 7 MB and last 3 MB', async () => {
  const { trimmed } = await import('../src/client/actions/report');
  const MB = 1024 * 1024;
  const big = new Uint8Array(12 * MB);
  big[0] = 1;
  big[12 * MB - 1] = 2;
  big[7 * MB] = 3; // in the dropped middle
  const { blob, cut } = trimmed(new Blob([big]));
  const out = new Uint8Array(await blob.arrayBuffer());
  expect(out.length).toBe(10 * MB);
  expect([out[0], out[7 * MB - 1 + 1 - 1], out[out.length - 1]]).toEqual([1, 0, 2]);
  expect(out.includes(3)).toBe(false);
  expect(cut).toBe(`0-${7 * MB - 1},${9 * MB}-${12 * MB - 1}`);
  expect(trimmed(new Blob([new Uint8Array(5)])).cut).toBe('');
});
