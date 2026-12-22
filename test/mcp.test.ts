import { expect, test } from 'bun:test';
import { FORMATS } from '../src/formats';
import { handle } from '../src/server/mcp';

const call = (name: string, args: object) =>
  handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, 'test') as { result: { content: { text: string }[]; isError?: boolean } };

test('initialize negotiates a known protocol version and lists tools', () => {
  const init = handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, 'test') as { result: { protocolVersion: string } };
  expect(init.result.protocolVersion).toBe('2025-06-18');
  const odd = handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, 'test') as { result: { protocolVersion: string } };
  expect(odd.result.protocolVersion).toMatch(/^20\d\d-/);
  const tools = handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, 'test') as { result: { tools: { name: string }[] } };
  expect(tools.result.tools.map((t) => t.name)).toEqual(['search_formats', 'get_format', 'parse_bytes']);
  expect(handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, 'test')).toBeNull();
  expect(handle({ jsonrpc: '2.0', id: 3, method: 'nope' }, 'test')).toMatchObject({ error: { code: -32601 } });
});

test('search finds formats by extension and get_format returns the FAQ in the asked language', () => {
  expect(call('search_formats', { query: '.dll' }).result.content[0]!.text).toStartWith('- pe:');
  // a disc image with either extension may hold either file system
  for (const query of ['.iso', '.img']) expect(call('search_formats', { query }).result.content[0]!.text).toMatch(/^- iso:.*\n- udf:/);
  const tr = call('get_format', { format: 'png', lang: 'tr' }).result.content[0]!.text;
  expect(tr).toContain('Sık sorulan sorular');
  expect(tr).toContain('IHDR');
  expect(call('get_format', { format: 'nope' }).result.isError).toBe(true);
});

test('parse_bytes maps a sample and rejects oversized input', async () => {
  const png = FORMATS.find((f) => f.key === 'png')!;
  const b64 = Buffer.from(await Bun.file(`samples/${png.sample}`).arrayBuffer()).toString('base64');
  const text = call('parse_bytes', { base64: b64, max_fields: 5 }).result.content[0]!.text;
  expect(text).toStartWith('Format: PNG');
  expect(text.split('\n').length).toBe(3 + 5);
  expect(call('parse_bytes', { base64: 'A'.repeat(2_000_000) }).result.isError).toBe(true);
});

test('the server rate-limits /mcp per address', async () => {
  const port = 41000 + Math.floor(Math.random() * 1000);
  const proc = Bun.spawn(['bun', 'src/server/main.ts'], { env: { ...process.env, PORT: String(port) }, stdout: 'pipe' });
  try {
    await new Response(proc.stdout).body!.getReader().read(); // first log line: listening
    const ping = () => fetch(`http://localhost:${port}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"ping"}' });
    const codes = [];
    for (let i = 0; i < 31; i++) codes.push((await ping()).status);
    expect(codes.slice(0, 30).every((c) => c === 200)).toBe(true);
    expect(codes[30]).toBe(429);
    expect((await fetch(`http://localhost:${port}/mcp`)).status).toBe(405);
  } finally {
    proc.kill();
  }
});
