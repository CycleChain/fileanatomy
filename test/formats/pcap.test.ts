import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { builder } from '../../src/core/model';
import { pcap, pcapMatch } from '../../src/formats/pcap';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const FILES = ['sample.pcap', 'presets/blocks.pcapng', 'presets/nanoseconds.pcap', 'presets/snaplen.pcap', 'presets/cut.pcap'].map((f) => 'pcap/' + f);
const state = (b: Uint8Array) => diagnose(run(pcap, b), b, translator('en')).status;
const all = (b: Uint8Array, name: string) => run(pcap, b).fields.filter((f) => f.name === name).map((f) => f.val);
const w = (...x: number[]) => x.flatMap((n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24]);
const h = (...x: number[]) => x.flatMap((n) => [n & 255, n >>> 8]);
/** A little-endian pcap file around one or more packets. */
const file = (link: number, ...packets: number[][]) => new Uint8Array([...w(0xa1b2c3d4), ...h(2, 4), ...w(0, 0, 65535, link), ...packets.flatMap((p) => [...w(1_700_000_000, 5, p.length, p.length), ...p])]);
const block = (type: number, body: number[]) => [...w(type, body.length + 12), ...body, ...w(body.length + 12)];
const SHB = block(0x0a0d0d0a, [...w(0x1a2b3c4d), ...h(1, 0), ...w(0xffffffff, 0xffffffff)]);
const IDB = block(1, [...h(101, 0), ...w(0)]);
const ip = (proto: number, body: number[]) => [0x45, 0, 0, 20 + body.length, 0, 0, 0, 0, 64, proto, 0, 0, 192, 0, 2, 1, 192, 0, 2, 2, ...body];

describe('pcap', () => {
  test('the four byte orders of the magic, and pcapng, are recognised; near misses are not', () => {
    for (const m of [[0xd4, 0xc3, 0xb2, 0xa1], [0xa1, 0xb2, 0xc3, 0xd4], [0x4d, 0x3c, 0xb2, 0xa1], [0xa1, 0xb2, 0x3c, 0x4d]]) expect(pcapMatch(new Uint8Array(m))).toBe(true);
    expect(pcapMatch(new Uint8Array(SHB))).toBe(true);
    for (const m of [[], [0xa1, 0xb2, 0xc3], [0xa1, 0xb2, 0xc3, 0xd5], [10, 13, 13, 10], [10, 13, 13, 10, 28, 0, 0, 0, 1, 2, 3, 4]]) expect(pcapMatch(new Uint8Array(m))).toBe(false);
  });

  test('sample: header, a DNS query, ARP, a TCP connection', async () => {
    const b = await load('pcap/sample.pcap');
    const m = run(pcap, b);
    expect(m.err).toBe('');
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Link type')?.val).toBe('1 · ETHERNET');
    expect(m.groups.map((g) => g.name)).toEqual([
      'File header', 'Packet 1 · DNS query A example.com', 'Packet 2 · DNS response A example.com', 'Packet 3 · ARP who has 192.0.2.80? Tell 192.0.2.10', 'Packet 4 · ARP 192.0.2.80 is at 02:00:00:00:00:80',
      'Packet 5 · TCP 192.0.2.10:49152 → 192.0.2.80:80 [SYN]', 'Packet 6 · TCP 192.0.2.80:80 → 192.0.2.10:49152 [SYN, ACK]', 'Packet 7 · TCP 192.0.2.10:49152 → 192.0.2.80:80 [ACK]', 'Packet 8 · TCP 192.0.2.10:49152 → 192.0.2.80:80 [PSH, ACK]',
      'Packet 9 · TCP 192.0.2.80:80 → 192.0.2.10:49152 [PSH, ACK]', 'Packet 10 · TCP 192.0.2.10:49152 → 192.0.2.80:80 [FIN, ACK]', 'Packet 11 · TCP 192.0.2.80:80 → 192.0.2.10:49152 [FIN, ACK]', 'Packet 12 · TCP 192.0.2.10:49152 → 192.0.2.80:80 [ACK]',
    ]);
    expect(all(b, 'DNS · Answer · Data')).toEqual(['192.0.2.80']);
    expect(all(b, 'HTTP · Payload')).toEqual(['37 byte · GET / HTTP/1.1', '70 byte · HTTP/1.1 200 OK']);
    expect(m.fields.filter((f) => f.k === 'chk').every((f) => f.val.endsWith('· valid'))).toBe(true);
    expect(run(pcap, b, 'tr').groups[0]!.name).toBe('Dosya başlığı');
  });

  test('presets: covered, the same shape in both languages; only the cut one is broken', async () => {
    for (const f of FILES) {
      const b = await load(f);
      expect(pcapMatch(b)).toBe(true);
      const [en, tr] = (['en', 'tr'] as const).map((l) => { const B = builder(translator(l)); pcap(b, B); return B.done(b); });
      expectCoverage({ fmt: '', err: '', ...en! }, b.length);
      expect(tr!.fields.map((x) => [x.o, x.n, x.k])).toEqual(en!.fields.map((x) => [x.o, x.n, x.k]));
      expect(tr!.tour!.map((x) => [x.o, x.n])).toEqual(en!.tour!.map((x) => [x.o, x.n]));
      expect({ f, state: state(b) }).toEqual({ f, state: f.endsWith('cut.pcap') ? 'broken' : 'healthy' });
    }
  });

  test('pcapng: options, names, nanoseconds from if_tsresol, statistics', async () => {
    const b = await load('pcap/presets/blocks.pcapng');
    const m = run(pcap, b);
    expect(field(m, 'Byte-order magic')?.val).toBe('0x1A2B3C4D · little-endian');
    expect(field(m, 'if_name')?.val).toBe('eth0');
    expect(all(b, 'nrb_record_ipv6')).toEqual(['2001:db8::10 → laptop.example', '2001:db8::80 → example.com']);
    expect(all(b, 'Timestamp')[1]).toBe('1767268800000250500 · 2026-01-01 12:00:00.000250500 UTC');
    expect(field(m, 'opt_comment')?.val).toBe('The connection starts here');
    expect(field(m, 'isb_ifrecv')?.val).toBe('5');
    expect(field(m, 'TCP · Checksum')?.val).toBe('0x53E6 · valid');
  });

  test('a packet that was cut by SnapLen is no fault; its checksum is not judged', async () => {
    const b = await load('pcap/presets/snaplen.pcap');
    expect(all(b, 'Original length')[0]).toBe('71 byte · 11 not captured');
    expect(all(b, 'UDP · Checksum')[0]).toContain('not checked');
  });

  test('damage shows: a length past the end, a wrong version, microseconds over a second, a changed packet', async () => {
    const at = async (name: string, o: number, ...v: number[]) => { const b = (await load(name)).slice(); b.set(v, o); return b; };
    expect(state(await at('pcap/sample.pcap', 0x23, 0x7f))).toBe('broken');
    expect(state(await at('pcap/sample.pcap', 4, 9))).toBe('broken');
    expect(state(await at('pcap/sample.pcap', 0x1f, 0x7f))).toBe('suspicious');
    expect(state(await at('pcap/sample.pcap', 0x60, 0x7a))).toBe('suspicious');
    // pcapng: a length that is no multiple of 4, a second length that differs, a missing interface
    const ng = 'pcap/presets/blocks.pcapng';
    expect(state(await at(ng, 0x44, 0x35))).toBe('broken');
    expect(state(await at(ng, 0x70, 0x38))).toBe('broken');
    expect(state(await at(ng, 0xd0, 7))).toBe('broken');
    const b = await load(ng);
    expect(state(b.subarray(0, 0xc8 + 40))).toBe('broken');
  });

  test('a checksum left to the network card is said so and is no fault', () => {
    const udp = [0x30, 0x39, 0x27, 0x0f, 0, 12, 0, 0, 1, 2, 3, 4];
    // pseudo-header only: 192.0.2.1, 192.0.2.2, protocol 17, length 12
    const sum = 0xc000 + 0x0201 + 0xc000 + 0x0202 + 17 + 12;
    const c = (sum & 0xffff) + (sum >>> 16);
    udp.splice(6, 2, c >> 8, c & 255);
    const b = file(101, ip(17, udp));
    expect(field(run(pcap, b), 'UDP · Checksum')?.val).toContain('the network card does the rest');
    expect(field(run(pcap, b), 'IPv4 · Header checksum')?.val).toContain('left to the network card');
    expect(state(b)).toBe('healthy');
    udp[6]! ^= 1;
    expect(state(file(101, ip(17, udp)))).toBe('suspicious');
  });

  test('other link layers: loopback, Linux cooked v1 and v2, VLAN; an unknown one stays whole', () => {
    const p = ip(47, [1, 2, 3, 4]);
    const last = (b: Uint8Array) => { const m = run(pcap, b); expectCoverage(m, b.length); return m.groups.at(-1)!.name; };
    const gre = 'Packet 1 · GRE 192.0.2.1 → 192.0.2.2';
    expect(last(file(0, [2, 0, 0, 0, ...p]))).toBe(gre);
    expect(last(file(0, [0, 0, 0, 2, ...p]))).toBe(gre);
    expect(last(file(108, [0, 0, 0, 2, ...p]))).toBe(gre);
    expect(last(file(113, [0, 4, 0, 1, 0, 6, 2, 0, 0, 0, 0, 1, 0, 0, 8, 0, ...p]))).toBe(gre);
    expect(last(file(276, [8, 0, 0, 0, 0, 0, 0, 2, 0, 1, 4, 6, 2, 0, 0, 0, 0, 1, 0, 0, ...p]))).toBe(gre);
    expect(last(file(1, [2, 0, 0, 0, 0, 1, 2, 0, 0, 0, 0, 2, 0x81, 0, 0, 42, 8, 0, ...p]))).toBe(gre);
    expect(last(file(147, p))).toBe('Packet 1 · 24 bytes');
  });

  test('files of version 2.2 have the two lengths the other way round', () => {
    const b = file(147, [1, 2, 3, 4]);
    b[6] = 2;
    b.set(w(9, 4), 24 + 8);
    const m = run(pcap, b);
    expect(field(m, 'Captured length')).toMatchObject({ o: 36, val: '4 byte' });
    expect(field(m, 'Original length')).toMatchObject({ o: 32, val: '9 byte · 5 not captured' });
  });

  test('a DNS name that points to itself or forward ends there', () => {
    for (const ptr of [12, 40]) {
      const dns = [0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0xc0, ptr, 0, 1, 0, 1];
      const b = file(101, ip(17, [0xd4, 0x31, 0, 53, 0, 8 + dns.length, 0, 0, ...dns]));
      const m = run(pcap, b);
      expectCoverage(m, b.length);
      expect(m.fields.some((f) => /unreadable/.test(f.name))).toBe(true);
    }
  });

  test('pcapng: a simple packet, the obsolete packet block, secrets, a second big-endian section', () => {
    const p = ip(47, [1, 2, 3, 4]);
    const be = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    const b = new Uint8Array([
      ...SHB, ...IDB, ...block(3, [...w(24), ...p]), ...block(2, [...h(0, 0xffff), ...w(0, 5, 24, 24), ...p]),
      ...block(10, [...w(0x544c534b, 5), 1, 2, 3, 4, 5, 0, 0, 0]), ...block(0xbad, [...w(32473), 1, 2, 3, 4]), ...block(0x80000001, [9, 9, 9, 9]),
      0x0a, 0x0d, 0x0d, 0x0a, ...be(28), ...be(0x1a2b3c4d), 0, 1, 0, 0, ...Array(8).fill(255), ...be(28),
    ]);
    const m = run(pcap, b);
    expectCoverage(m, b.length);
    expect(state(b)).toBe('healthy');
    expect(m.groups.filter((g) => g.name.includes('GRE'))).toHaveLength(2);
    expect(field(m, 'Secrets type')?.val).toBe('0x544C534B · TLS Key Log');
    expect(all(b, 'Byte-order magic')).toEqual(['0x1A2B3C4D · little-endian', '0x1A2B3C4D · big-endian']);
    // the interfaces of the first section do not count in the second
    const lost = new Uint8Array([...SHB, ...IDB, ...SHB, ...block(3, [...w(24), ...p])]);
    expect(state(lost)).toBe('broken');
  });

  test('strange time units are said in words, never NaN or Infinity', () => {
    for (const res of [0, 9, 18, 127, 128, 160, 191, 255]) {
      const b = new Uint8Array([...SHB, ...block(1, [...h(101, 0), ...w(0), ...h(9, 1), res, 0, 0, 0, ...h(14, 8), ...w(0xffffffff, 0x7fffffff)]), ...block(6, [...w(0, 0xffffffff, 0xffffffff, 0, 0)])]);
      expect(field(run(pcap, b), 'Timestamp')?.val).toContain('not a usable time');
    }
  });

  test('many packets and blocks: grouped, bounded and quick; damage behind the cap still shows', () => {
    const n = 300_000;
    const one = [...w(1_700_000_000, 5, 24, 24), ...ip(47, [1, 2, 3, 4])];
    const big = new Uint8Array(24 + n * one.length);
    big.set(file(101).subarray(0, 24));
    for (let i = 0; i < n; i++) big.set(one, 24 + i * one.length);
    const t0 = performance.now();
    const m = run(pcap, big);
    expect(performance.now() - t0).toBeLessThan(3000);
    expectCoverage(m, big.length);
    expect(m.fields.length).toBeLessThan(60_000);
    expect(m.fields.at(-1)).toMatchObject({ name: 'More packets', val: `280000 packets · ${280_000 * 40} byte` });
    expect(state(big)).toBe('healthy');
    new DataView(big.buffer).setUint32(24 + 250_000 * 40 + 8, 0x7fffffff, true);
    expect(state(big)).toBe('broken');

    const start = [...SHB, ...IDB];
    const epb = block(6, [...w(0, 0, 5, 24, 24), ...ip(47, [1, 2, 3, 4])]);
    const ng = new Uint8Array(start.length + 100_000 * epb.length);
    ng.set(start);
    for (let i = 0; i < 100_000; i++) ng.set(epb, start.length + i * epb.length);
    const g = run(pcap, ng);
    expectCoverage(g, ng.length);
    expect(g.fields.at(-1)!.val).toStartWith('80002 blocks, 80002 packets');
    expect(state(ng)).toBe('healthy');
    ng[start.length + 90_000 * epb.length + 8] = 3;
    expect(state(ng)).toBe('broken');
  });

  test('damage inside a packet: records a DNS message promises but does not hold, no IP header where one is due', async () => {
    const b = (await load('pcap/sample.pcap')).slice();
    // authority and additional records of the query; adding FFFF twice leaves the checksum valid
    b.fill(255, 0x5a, 0x5e);
    const m = run(pcap, b);
    expect(field(m, 'UDP · Checksum')?.val).toContain('valid');
    expect(field(m, 'DNS · Authority records')).toMatchObject({ val: '65535', bad: 'warn' });
    expect(state(b)).toBe('suspicious');
    const c = file(101, [0xf5, ...ip(17, []).slice(1)]);
    expect(field(run(pcap, c), 'Not an IP header')).toMatchObject({ n: 20, bad: 'warn' });
    expect(state(c)).toBe('suspicious');
  });

  test('pcapng: a wrong original length shows in the first blocks, in those with one line and in the grouped rest', () => {
    const epb = (orig: number) => block(6, [...w(0, 0, 0, 20, orig), ...ip(59, [])]);
    const good = epb(20);
    for (const [n, at] of [[5, 3], [1500, 1200], [21_000, 20_500]] as const) {
      const b = new Uint8Array(SHB.length + IDB.length + n * good.length);
      b.set([...SHB, ...IDB]);
      for (let i = 0; i < n; i++) b.set(good, SHB.length + IDB.length + i * good.length);
      expect(state(b)).toBe('healthy');
      b.set(epb(1), SHB.length + IDB.length + at * good.length);
      expect([n, state(b)]).toEqual([n, 'suspicious']);
    }
  });

  test('a block of a million empty options stays small', () => {
    const b = new Uint8Array([...SHB, ...new Uint8Array(4_000_020)]);
    const v = new DataView(b.buffer);
    const o = SHB.length;
    v.setUint32(o, 1, true); v.setUint32(o + 4, 4_000_020, true); v.setUint32(b.length - 4, 4_000_020, true);
    for (let q = o + 16; q < b.length - 4; q += 4) b[q] = 1;
    const m = run(pcap, b);
    expectCoverage(m, b.length);
    expect(m.fields.length).toBeLessThan(25_000);
  });

  test('never throws on truncated or mutated input, and never shows NaN, Infinity or undefined', async () => {
    for (const f of FILES) {
      const b = await load(f);
      const check = (c: Uint8Array) => {
        const m = run(pcap, c);
        expectCoverage(m, c.length);
        const bad = m.fields.find((x) => /NaN|Infinity|undefined|null/.test(x.name + x.val + m.groups[x.gi]!.name));
        expect(bad).toBeUndefined();
        return m;
      };
      for (let n = 1; n <= b.length; n++) check(b.subarray(0, n));
      for (const c of mutations(b, 1500)) {
        const m = check(c);
        expect(run(pcap, c, 'tr').fields.length).toBe(m.fields.length);
      }
    }
  });
});
