import { describe, expect, test } from 'bun:test';
import zlib from 'node:zlib';
import { inflateJs } from '../src/core/bytes';
import { archiveEntries } from '../src/core/archive';

describe('inflate (JS)', () => {
  test('a small stream at the start of a large range keeps a buffer sized to its output, not to the range', () => {
    const member = zlib.deflateRawSync(new Uint8Array(512));
    const b = new Uint8Array(4 << 20);
    b.set(member);
    const r = inflateJs(b, 0, b.length, 'deflate')!;
    expect(r.end).toBe(true);
    expect(r.out.length).toBe(512);
    expect(r.out.buffer.byteLength).toBeLessThan(1 << 16);
  });

  test('a tar split into many gzip members is listed from every member in turn', () => {
    const hdr = new Uint8Array(512);
    const enc = new TextEncoder();
    hdr.set(enc.encode('a.txt'));
    hdr.set(enc.encode('0000644\0'), 100);
    hdr.set(enc.encode('00000000000\0'), 124);
    hdr[156] = 48;
    hdr.set(enc.encode('ustar\0'), 257);
    const members = [zlib.gzipSync(hdr), ...Array.from({ length: 2000 }, () => zlib.gzipSync(new Uint8Array(512)))];
    const e = archiveEntries('gzip', new Uint8Array(Buffer.concat(members)));
    expect(e).toHaveLength(1);
  });
});
