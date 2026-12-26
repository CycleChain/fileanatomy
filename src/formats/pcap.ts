import { by, hx, reader } from '../core/bytes';
import type { Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { size } from '../core/model';
import type { Bit, Builder, Kind } from '../core/model';

/** Packets (pcap) or blocks (pcapng) shown field by field, then one line each; the rest of the file is one field. */
const MAX_FULL = 1000;
const MAX_ROWS = 20_000;
/** Options and name records of one file with fields of their own. */
const MAX_OPTIONS = 10_000;
/** Questions and records shown of one DNS message. */
const MAX_DNS = 24;

const MICRO = 0xa1b2c3d4;
const NANO = 0xa1b23c4d;
const SHB = 0x0a0d0d0a;
const BOM = 0x1a2b3c4d;

const be32 = (b: Uint8Array, o: number) => ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
const be16 = (b: Uint8Array, o: number) => (b[o]! << 8) | b[o + 1]!;
const le32 = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
/** Hex with its leading zeros: 0x0800. */
const h0 = (x: number, digits: number) => '0x' + x.toString(16).toUpperCase().padStart(digits, '0');
const isMagic = (x: number) => x === MICRO || x === NANO;

/** The four byte strings of a pcap file, or a Section Header Block with its byte-order magic. */
export function pcapMatch(b: Uint8Array) {
  if (b.length < 4) return false;
  if (isMagic(be32(b, 0)) || isMagic(le32(b, 0))) return true;
  return b.length >= 12 && be32(b, 0) === SHB && (be32(b, 8) === BOM || le32(b, 8) === BOM);
}

/** Names from the LinkType registry (draft-ietf-opsawg-pcaplinktype), with the ones met most often in words. */
const LINKS: Record<number, string> = {
  0: 'NULL', 1: 'ETHERNET', 6: 'IEEE802_5', 8: 'SLIP', 9: 'PPP', 10: 'FDDI', 50: 'PPP_HDLC', 51: 'PPP_ETHER', 101: 'RAW', 104: 'C_HDLC', 105: 'IEEE802_11', 107: 'FRELAY', 108: 'LOOP', 113: 'LINUX_SLL', 117: 'PFLOG', 119: 'IEEE802_11_PRISM',
  127: 'IEEE802_11_RADIOTAP', 163: 'IEEE802_11_AVS', 186: 'USB_FREEBSD', 187: 'BLUETOOTH_HCI_H4', 189: 'USB_LINUX', 192: 'PPI', 195: 'IEEE802_15_4_WITHFCS', 201: 'BLUETOOTH_HCI_H4_WITH_PHDR', 212: 'LIN', 220: 'USB_LINUX_MMAPPED', 227: 'CAN_SOCKETCAN',
  228: 'IPV4', 229: 'IPV6', 230: 'IEEE802_15_4_NOFCS', 239: 'NFLOG', 249: 'USBPCAP', 251: 'BLUETOOTH_LE_LL', 252: 'WIRESHARK_UPPER_PDU', 253: 'NETLINK', 254: 'BLUETOOTH_LINUX_MONITOR', 256: 'BLUETOOTH_LE_LL_WITH_PHDR', 258: 'PKTAP', 266: 'USB_DARWIN',
  271: 'VSOCK', 272: 'NORDIC_BLE', 276: 'LINUX_SLL2', 288: 'USB_2_0', 290: 'ETW',
};
const linkName = (t: T, x: number) => {
  const say: Record<number, string> = {
    0: t('BSD loopback', 'BSD loopback'), 105: 'Wi-Fi', 127: t('Wi-Fi with a radiotap header', 'radiotap başlıklı Wi-Fi'), 101: t('IP without a link layer', 'bağlantı katmanı olmadan IP'), 113: t('Linux cooked capture', 'Linux cooked yakalama'),
    276: t('Linux cooked capture v2', 'Linux cooked yakalama v2'), 187: 'Bluetooth HCI', 201: 'Bluetooth HCI', 249: 'USB (Windows)', 220: 'USB (Linux)',
  };
  return `${x} · ${LINKS[x] ?? '?'}${say[x] ? ` · ${say[x]}` : ''}`;
};

const ETHER: Record<number, string> = { 0x800: 'IPv4', 0x806: 'ARP', 0x842: 'Wake-on-LAN', 0x8035: 'RARP', 0x8100: 'VLAN (802.1Q)', 0x86dd: 'IPv6', 0x8809: 'Slow Protocols', 0x8847: 'MPLS', 0x8863: 'PPPoE Discovery', 0x8864: 'PPPoE Session', 0x888e: 'EAPOL', 0x88a8: 'VLAN (802.1ad)', 0x88cc: 'LLDP', 0x88f7: 'PTP' };
const PROTO: Record<number, string> = { 0: 'Hop-by-Hop Options', 1: 'ICMP', 2: 'IGMP', 4: 'IPv4', 6: 'TCP', 17: 'UDP', 41: 'IPv6', 43: 'Routing', 44: 'Fragment', 47: 'GRE', 50: 'ESP', 51: 'AH', 58: 'ICMPv6', 59: 'No Next Header', 60: 'Destination Options', 89: 'OSPF', 103: 'PIM', 112: 'VRRP', 132: 'SCTP' };
const PORTS: Record<number, string> = { 20: 'FTP data', 21: 'FTP', 22: 'SSH', 23: 'Telnet', 25: 'SMTP', 53: 'DNS', 67: 'DHCP', 68: 'DHCP', 69: 'TFTP', 80: 'HTTP', 110: 'POP3', 123: 'NTP', 137: 'NetBIOS', 138: 'NetBIOS', 143: 'IMAP', 161: 'SNMP', 162: 'SNMP', 179: 'BGP', 389: 'LDAP', 443: 'HTTPS', 445: 'SMB', 500: 'IKE', 514: 'syslog', 546: 'DHCPv6', 547: 'DHCPv6', 587: 'SMTP', 853: 'DNS over TLS', 993: 'IMAPS', 995: 'POP3S', 1883: 'MQTT', 1900: 'SSDP', 3306: 'MySQL', 3389: 'RDP', 5060: 'SIP', 5353: 'mDNS', 5355: 'LLMNR', 5432: 'PostgreSQL', 6379: 'Redis', 8080: 'HTTP' };
const ICMP: Record<number, string> = { 0: 'echo reply', 3: 'destination unreachable', 4: 'source quench', 5: 'redirect', 8: 'echo request', 9: 'router advertisement', 10: 'router solicitation', 11: 'time exceeded', 12: 'parameter problem', 13: 'timestamp', 14: 'timestamp reply' };
const ICMP6: Record<number, string> = { 1: 'destination unreachable', 2: 'packet too big', 3: 'time exceeded', 4: 'parameter problem', 128: 'echo request', 129: 'echo reply', 130: 'multicast listener query', 131: 'multicast listener report', 132: 'multicast listener done', 133: 'router solicitation', 134: 'router advertisement', 135: 'neighbor solicitation', 136: 'neighbor advertisement', 137: 'redirect', 143: 'multicast listener report v2' };
const RR: Record<number, string> = { 1: 'A', 2: 'NS', 5: 'CNAME', 6: 'SOA', 12: 'PTR', 13: 'HINFO', 15: 'MX', 16: 'TXT', 28: 'AAAA', 33: 'SRV', 35: 'NAPTR', 41: 'OPT', 43: 'DS', 46: 'RRSIG', 47: 'NSEC', 48: 'DNSKEY', 50: 'NSEC3', 52: 'TLSA', 64: 'SVCB', 65: 'HTTPS', 252: 'AXFR', 255: 'ANY', 257: 'CAA' };
const RCODE: Record<number, string> = { 0: 'NOERROR', 1: 'FORMERR', 2: 'SERVFAIL', 3: 'NXDOMAIN', 4: 'NOTIMP', 5: 'REFUSED' };
const TLS: Record<number, string> = { 20: 'change cipher spec', 21: 'alert', 22: 'handshake', 23: 'application data' };
const TCP_FLAGS: [number, string, string, string][] = [
  [0x100, 'AE', 'Accurate ECN (formerly NS).', 'Accurate ECN (eski adı NS).'],
  [0x80, 'CWR', 'Congestion window reduced.', 'Tıkanıklık penceresi küçültüldü.'],
  [0x40, 'ECE', 'ECN echo: the network reported congestion.', 'ECN yankısı: ağ tıkanıklık bildirdi.'],
  [0x20, 'URG', 'The urgent pointer counts.', 'Acil işaretçisi geçerli.'],
  [0x10, 'ACK', 'The acknowledgment number counts.', 'Onay numarası geçerli.'],
  [8, 'PSH', 'Hand the data to the program at once.', 'Veriyi programa hemen ver.'],
  [4, 'RST', 'The connection is broken off.', 'Bağlantı kesiliyor.'],
  [2, 'SYN', 'A connection starts.', 'Bağlantı başlıyor.'],
  [1, 'FIN', 'This side has no more data.', 'Bu tarafın göndereceği veri kalmadı.'],
];
const bitsOf = (t: T, rows: [number, string, string, string][]): Bit[] => rows.map(([m, name, en, tr]) => ({ at: 31 - Math.clz32(m), name, desc: t(en, tr) }));

const mac = (b: Uint8Array, o: number, n = 6) => Array.from(b.subarray(o, o + n), (x) => x.toString(16).padStart(2, '0')).join(':');
const ip4 = (b: Uint8Array, o: number) => b.subarray(o, o + 4).join('.');
/** RFC 5952: no leading zeros, the longest run of two or more zero groups as “::”. */
function ip6(b: Uint8Array, o: number) {
  const g = Array.from({ length: 8 }, (_, i) => be16(b, o + i * 2).toString(16));
  let [from, best] = [0, 1];
  for (let i = 0; i < 8; i++) {
    let n = 0;
    while (g[i + n] === '0') n++;
    if (n > best) [from, best] = [i, n];
  }
  return best > 1 ? `${g.slice(0, from).join(':')}::${g.slice(from + best).join(':')}` : g.join(':');
}
const clean = (s: string) => s.replace(/[\0-\x1f\x7f]/g, '·');
/** Text of an option or a name: ends at a zero byte, read no further than is shown. */
const text = (r: Reader, o: number, n: number) => clean(r.utf(o, Math.min(n, 640)).split('\0')[0]!);
const zero = (b: Uint8Array, o: number, z: number) => b.subarray(o, z).every((x) => !x);
/** The ones' complement sum of RFC 1071, not inverted. */
function sum16(b: Uint8Array, o: number, z: number, s = 0) {
  for (; o + 1 < z; o += 2) s += be16(b, o);
  if (o < z) s += b[o]! << 8;
  while (s > 0xffff) s = (s % 0x10000) + Math.floor(s / 0x10000);
  return s;
}

interface Row { o: number; n: number; k: Kind; name: string; val: string; desc: string; bad?: 'warn' | 'error'; bits?: Bit[] }
interface Pkt {
  link: number;
  /** All of the packet was captured, so a length inside it that says more is wrong. */
  whole: boolean;
  /** Bytes of the frame check sequence at the end, when the file says so. */
  fcs: number;
  /** Check checksums too. */
  deep: boolean;
}

/** Names the start of one packet, b[o..z): its link layer, IP, TCP, UDP, ICMP, ARP and DNS. `say` is the packet in one line. */
function dissect(b: Uint8Array, o: number, z: number, x: Pkt, t: T): { say: string; rows: Row[] } {
  const rows: Row[] = [];
  let say = '';
  const add = (p: number, n: number, k: Kind, name: string, val: string | number, desc = '', bad?: 'warn' | 'error', bits?: Bit[]) => {
    if (n > 0) rows.push({ o: p, n, k, name, val: String(val), desc, bad, bits });
    return p + n;
  };
  const rest = (p: number, e: number, name: string, desc = '') => add(p, e - p, 'dat', name, by(e - p), desc);
  const cut = (p: number, name: string) => rest(p, z, `${name} · ${t('cut header', 'yarım başlık')}`, t('The packet ends inside this header, so its fields are not read.', 'Paket bu başlığın içinde bitiyor; bu yüzden alanları okunmadı.'));
  const known = (map: Record<number, string>, v: number) => (map[v] ? `${v} · ${map[v]}` : String(v));
  const checked = (p: number, name: string, ok: boolean | null, why = '') => {
    const c = be16(b, p);
    add(p, 2, 'chk', name, h0(c, 4) + (ok === null ? why : ok ? t(' · valid', ' · geçerli') : t(' · does not match', ' · uyuşmuyor')), t('Ones’ complement sum of 16-bit words. On packets the capturing machine sent, the network card may fill it in only after the capture.', '16 bitlik sözcüklerin birler tümleyeni toplamı. Yakalamayı yapan makinenin gönderdiği paketlerde ağ kartı bu alanı yakalamadan sonra doldurmuş olabilir.'), ok === false ? 'warn' : undefined);
  };

  function dns(p: number, e: number, label: string) {
    const from = p;
    if (e - p < 12) return void rest(p, e, label);
    const flags = be16(b, p + 2);
    const response = !!(flags & 0x8000);
    add(p, 2, 'hdr', `${label} · ID`, h0(be16(b, p), 4), t('The answer repeats the number of the question.', 'Yanıt, sorunun numarasını yineler.'));
    add(p + 2, 2, 'hdr', `${label} · ${t('Flags', 'Bayraklar')}`, `${h0(flags, 4)} · ${response ? t('response', 'yanıt') : t('query', 'sorgu')}${response ? ` · ${RCODE[flags & 15] ?? flags & 15}` : ''}`, '', undefined, [
      { at: 15, name: 'QR', desc: t('0 for a query, 1 for a response.', 'Sorguda 0, yanıtta 1.') }, { at: 11, w: 4, name: 'Opcode' }, { at: 10, name: 'AA', desc: t('Authoritative answer.', 'Yetkili yanıt.') }, { at: 9, name: 'TC', desc: t('Truncated.', 'Kısaltılmış.') },
      { at: 8, name: 'RD', desc: t('Recursion desired.', 'Özyineleme isteniyor.') }, { at: 7, name: 'RA', desc: t('Recursion available.', 'Özyineleme var.') }, { at: 5, name: 'AD', desc: t('Authentic data (DNSSEC).', 'Doğrulanmış veri (DNSSEC).') }, { at: 4, name: 'CD', desc: t('Checking disabled (DNSSEC).', 'Denetim kapalı (DNSSEC).') }, { at: 0, w: 4, name: 'RCODE', vals: RCODE },
    ]);
    const counts = [0, 1, 2, 3].map((i) => be16(b, p + 4 + i * 2));
    [t('Questions', 'Soru sayısı'), t('Answers', 'Yanıt sayısı'), t('Authority records', 'Yetki kaydı sayısı'), t('Additional records', 'Ek kayıt sayısı')].forEach((n, i) => add(p + 4 + i * 2, 2, 'len', `${label} · ${n}`, counts[i]!));
    const at = rows.length - 4;
    /** A name and where it ends; a pointer must lead back, so a loop is not possible. */
    const name = (q: number): [string, number] | null => {
      const out: string[] = [];
      let end = 0;
      let back = q;
      for (let used = 0; used < 256; ) {
        if (q >= e) return null;
        const n = b[q]!;
        if (n >= 0xc0) {
          if (q + 2 > e) return null;
          end ||= q + 2;
          q = from + (be16(b, q) & 0x3fff);
          if (q >= back) return null;
          back = q;
          continue;
        }
        if (n > 63 || q + 1 + n > e) return null;
        if (!n) return [clean(out.join('.')) || '.', end || q + 1];
        out.push(String.fromCharCode(...b.subarray(q + 1, q + 1 + n)));
        used += n + 1;
        q += n + 1;
      }
      return null;
    };
    p += 12;
    let left = MAX_DNS;
    const names = [t('Question', 'Soru'), t('Answer', 'Yanıt'), t('Authority', 'Yetki'), t('Additional', 'Ek')];
    for (let s = 0; s < 4; s++) {
      for (let i = 0; i < counts[s]! && left-- > 0; i++) {
        const nm = name(p);
        const q = nm?.[1] ?? 0;
        const head = `${label} · ${names[s]}${counts[s]! > 1 ? ` ${i + 1}` : ''} · `;
        if (!nm || q + (s ? 10 : 4) > e) {
          // records are promised, but the message ends where they should start
          if (p >= e && x.whole) rows[at + s]!.bad = 'warn';
          add(p, e - p, 'dat', head + (x.whole ? t('unreadable', 'okunamıyor') : t('cut', 'yarım')), by(e - p), t('The name or the record does not end inside the message.', 'Ad ya da kayıt iletinin içinde bitmiyor.'), x.whole ? 'warn' : undefined);
          return;
        }
        add(p, q - p, 'str', head + t('Name', 'Ad'), nm[0], s ? t('C0 and up is a pointer: the name is written earlier in the message.', 'C0 ve üstü bir işaretçidir: ad iletinin daha önceki bir yerinde yazılıdır.') : t('Each part has its length in front; a zero ends the name.', 'Her parçanın önünde uzunluğu durur; adı bir sıfır bitirir.'));
        const type = be16(b, q);
        add(q, 2, 'hdr', head + t('Type', 'Tür'), known(RR, type));
        const opt = s && type === 41;
        add(q + 2, 2, 'hdr', head + (opt ? t('UDP payload size', 'UDP yük boyutu') : t('Class', 'Sınıf')), opt ? by(be16(b, q + 2)) : be16(b, q + 2) === 1 ? '1 · IN' : be16(b, q + 2));
        if (!s) {
          if (!i) say = `${label} ${response ? t('response', 'yanıtı') : t('query', 'sorgusu')} ${RR[type] ?? type} ${nm[0]}`;
          p = q + 4;
          continue;
        }
        const n = be16(b, q + 8);
        const d = q + 10;
        add(q + 4, 4, 'hdr', head + (opt ? t('Extended flags', 'Genişletilmiş bayraklar') : 'TTL'), opt ? hx(be32(b, q + 4)) : `${be32(b, q + 4)} s`, opt ? '' : t('Seconds the answer may be kept.', 'Yanıtın saklanabileceği saniye.'));
        const over = d + n > e;
        add(q + 8, 2, 'len', head + t('Data length', 'Veri uzunluğu'), by(n), '', over && x.whole ? 'warn' : undefined);
        if (over) return void rest(d, e, head + t('Data', 'Veri'));
        const to = [2, 5, 12].includes(type) ? name(d)?.[0] : type === 15 && n > 2 ? name(d + 2)?.[0] : undefined;
        add(d, n, to || type === 16 ? 'str' : 'dat', head + t('Data', 'Veri'), type === 1 && n === 4 ? ip4(b, d) : type === 28 && n === 16 ? ip6(b, d) : (to ?? (type === 16 ? clean(String.fromCharCode(...b.subarray(d + 1, d + Math.min(n, 200)))) : by(n))));
        p = d + n;
      }
    }
    if (p < e) rest(p, e, `${label} · ${left < 0 ? t('More records', 'Diğer kayıtlar') : t('Other bytes', 'Diğer byte’lar')}`, left < 0 ? t(`Only the first ${MAX_DNS} questions and records have fields of their own.`, `Yalnızca ilk ${MAX_DNS} soru ve kaydın kendi alanı var.`) : '');
  }

  /** What a program sent: named by its port, with the first line when it is text. */
  function payload(p: number, e: number, ports: number[], udp: boolean) {
    if (p >= e) return;
    const port = ports.find((q) => PORTS[q]);
    const app = port === undefined ? '' : PORTS[port]!;
    if (udp && ['DNS', 'mDNS', 'LLMNR'].includes(app)) return dns(p, e, app);
    const line = /^[\x20-\x7e]{4,}/.exec(String.fromCharCode(...b.subarray(p, Math.min(e, p + 80))))?.[0];
    const tls = !udp && b[p + 1] === 3 && e - p > 5 ? TLS[b[p]!] : undefined;
    const what = line ?? (tls ? `TLS · ${tls}` : '');
    add(p, e - p, line ? 'str' : 'dat', (app ? `${app} · ` : '') + t('Payload', 'Yük'), by(e - p) + (what ? ` · ${what}` : ''), app ? t('What the program sent. The protocol is only assumed from the port number.', 'Programın gönderdiği veri. Protokol yalnızca port numarasından tahmin edilir.') : t('What the program sent.', 'Programın gönderdiği veri.'));
  }

  /** The header behind IP. `pseudo` is the start value of the checksum, or -1 when the segment is not whole. */
  function l4(p: number, e: number, proto: number, pseudo: number, from: string, to: string) {
    const label = PROTO[proto] ?? t(`Protocol ${proto}`, `Protokol ${proto}`);
    say = `${label} ${from} → ${to}`;
    const min = { 1: 8, 6: 20, 17: 8, 58: 8 }[proto];
    if (!min) return void rest(p, e, label === PROTO[proto] ? `${label} · ${t('Data', 'Veri')}` : label);
    if (e - p < min) return void (p < e && (e === z ? cut(p, label) : rest(p, e, label)));
    const ok = pseudo < 0 || !x.deep ? null : sum16(b, p, e, pseudo) === 0xffff;
    const unread = pseudo < 0 ? t(' · not checked: the packet is not whole here', ' · denetlenmedi: paket burada bütün değil') : '';
    if (proto === 1 || proto === 58) {
      const name = (proto === 1 ? ICMP : ICMP6)[b[p]!];
      say = `${label} ${name ?? b[p]} ${from} → ${to}`;
      add(p, 1, 'hdr', `${label} · ${t('Type', 'Tür')}`, known(proto === 1 ? ICMP : ICMP6, b[p]!));
      add(p + 1, 1, 'hdr', `${label} · ${t('Code', 'Kod')}`, b[p + 1]!);
      checked(p + 2, `${label} · ${t('Checksum', 'Sağlama')}`, ok, unread);
      const echo = (proto === 1 ? [0, 8] : [128, 129]).includes(b[p]!);
      if (echo) {
        add(p + 4, 2, 'hdr', `${label} · ${t('Identifier', 'Kimlik')}`, be16(b, p + 4));
        add(p + 6, 2, 'hdr', `${label} · ${t('Sequence number', 'Sıra numarası')}`, be16(b, p + 6));
      } else add(p + 4, 4, 'hdr', `${label} · ${t('Rest of header', 'Başlığın kalanı')}`, hx(be32(b, p + 4)));
      return void rest(p + 8, e, `${label} · ${t('Data', 'Veri')}`);
    }
    const [s, d] = [be16(b, p), be16(b, p + 2)];
    const at = (host: string, port: number) => (host.includes(':') ? `[${host}]` : host) + ':' + port;
    say = `${label} ${at(from, s)} → ${at(to, d)}`;
    add(p, 2, 'hdr', `${label} · ${t('Source port', 'Kaynak port')}`, known(PORTS, s));
    add(p + 2, 2, 'hdr', `${label} · ${t('Destination port', 'Hedef port')}`, known(PORTS, d));
    // a value that is the start of the sum and no more is what a system leaves for its network card
    const c = be16(b, p + (proto === 6 ? 16 : 6));
    const half = ok === false && c === sum16(b, p, p, pseudo);
    const why = half ? t(' · not finished: the network card does the rest', ' · tamamlanmamış: kalanını ağ kartı yapar') : unread;
    // the lower port is nearly always the server’s
    const ports = s < d ? [s, d] : [d, s];
    if (proto === 17) {
      const n = be16(b, p + 4);
      add(p + 4, 2, 'len', `UDP · ${t('Length', 'Uzunluk')}`, by(n), t('Header and data; the header has 8 bytes.', 'Başlık ve veri; başlık 8 byte’tır.'), n && (n < 8 || (x.whole && pseudo >= 0 && n !== e - p)) ? 'warn' : undefined);
      checked(p + 6, `UDP · ${t('Checksum', 'Sağlama')}`, half || !c ? null : ok, c ? why : t(' · not used', ' · kullanılmıyor'));
      return payload(p + 8, e, ports, true);
    }
    const n = (b[p + 12]! >> 4) * 4;
    const flags = be16(b, p + 12) & 0xfff;
    const on = TCP_FLAGS.filter(([m]) => flags & m).map(([, f]) => f).reverse();
    say += ` [${on.join(', ')}]`;
    add(p + 4, 4, 'hdr', `TCP · ${t('Sequence number', 'Sıra numarası')}`, be32(b, p + 4), t('Place of the first data byte in the stream; it starts at a random number.', 'İlk veri byte’ının akıştaki yeri; rastgele bir sayıdan başlar.'));
    add(p + 8, 4, 'hdr', `TCP · ${t('Acknowledgment number', 'Onay numarası')}`, be32(b, p + 8), t('The next byte this side expects.', 'Bu tarafın beklediği sonraki byte.'));
    add(p + 12, 2, 'hdr', `TCP · ${t('Header length and flags', 'Başlık uzunluğu ve bayraklar')}`, `${by(n)} · ${on.join(' | ') || t('no flags', 'bayrak yok')}`, '', n < 20 || (x.whole && p + n > e) ? 'warn' : undefined, [{ at: 12, w: 4, name: t('Header length, in 4 bytes', 'Başlık uzunluğu, 4 byte’lık birimle') }, ...bitsOf(t, TCP_FLAGS)]);
    add(p + 14, 2, 'len', `TCP · ${t('Window', 'Pencere')}`, be16(b, p + 14), t('How much more this side can take, before the window scale.', 'Bu tarafın daha ne kadar alabileceği; pencere ölçeği uygulanmadan.'));
    checked(p + 16, `TCP · ${t('Checksum', 'Sağlama')}`, half ? null : ok, why);
    add(p + 18, 2, 'hdr', `TCP · ${t('Urgent pointer', 'Acil işaretçisi')}`, be16(b, p + 18));
    const h = Math.min(e, p + Math.max(20, n));
    const opts: string[] = [];
    for (let q = p + 20; q < h; ) {
      const kind = b[q]!;
      if (!kind) break;
      const len = kind === 1 ? 1 : (b[q + 1] ?? 0);
      if (len < 1 || (kind !== 1 && len < 2) || q + len > h) break;
      if (kind !== 1) opts.push(kind === 2 && len === 4 ? `MSS ${be16(b, q + 2)}` : kind === 3 && len === 3 ? t(`window scale ${b[q + 2]}`, `pencere ölçeği ${b[q + 2]}`) : kind === 4 ? 'SACK permitted' : kind === 5 ? 'SACK' : kind === 8 ? 'timestamps' : t(`option ${kind}`, `seçenek ${kind}`));
      q += len;
    }
    add(p + 20, h - p - 20, 'hdr', `TCP · ${t('Options', 'Seçenekler')}`, opts.join(', ') || by(h - p - 20));
    payload(h, e, ports, false);
  }

  function ip(p: number, end: number) {
    const v = b[p]! >> 4;
    if (v === 4) {
      if (end - p < 20) return void cut(p, 'IPv4');
      const n = (b[p]! & 15) * 4;
      const total = be16(b, p + 2);
      const frag = be16(b, p + 6);
      const proto = b[p + 9]!;
      add(p, 1, 'hdr', `IPv4 · ${t('Version and header length', 'Sürüm ve başlık uzunluğu')}`, `4 · ${by(n)}`, t('Four bits each; the length counts units of 4 bytes.', 'Dörder bit; uzunluk 4 byte’lık birimlerle sayılır.'), n < 20 || (x.whole && p + n > end) ? 'warn' : undefined);
      add(p + 1, 1, 'hdr', 'IPv4 · DSCP / ECN', hx(b[p + 1]!), t('Priority of the packet and congestion marks.', 'Paketin önceliği ve tıkanıklık işaretleri.'));
      add(p + 2, 2, 'len', `IPv4 · ${t('Total length', 'Toplam uzunluk')}`, total ? by(total) : t('0 · left to the network card', '0 · ağ kartına bırakılmış'), t('Header and everything behind it, without the Ethernet header.', 'Başlık ve arkasındaki her şey; Ethernet başlığı hariç.'), total && (total < n || (x.whole && p + total > end)) ? 'warn' : undefined);
      add(p + 4, 2, 'hdr', `IPv4 · ${t('Identification', 'Kimlik')}`, h0(be16(b, p + 4), 4));
      add(p + 6, 2, 'hdr', `IPv4 · ${t('Flags and fragment offset', 'Bayraklar ve parça ofseti')}`, `${h0(frag, 4)}${frag & 0x4000 ? ` · ${t('do not fragment', 'parçalama')}` : ''}${frag & 0x2000 ? ` · ${t('more fragments', 'devamı var')}` : ''}${frag & 0x1fff ? ` · ${t('offset', 'ofset')} ${(frag & 0x1fff) * 8}` : ''}`, '', undefined, [
        { at: 14, name: 'DF', desc: t('Do not fragment.', 'Paketi parçalama.') }, { at: 13, name: 'MF', desc: t('More fragments follow.', 'Başka parçalar gelecek.') }, { at: 0, w: 13, name: t('Fragment offset, in 8 bytes', 'Parça ofseti, 8 byte’lık birimle') }]);
      add(p + 8, 1, 'hdr', 'IPv4 · TTL', b[p + 8]!, t('Every router takes one away; at 0 the packet is dropped.', 'Her yönlendirici bir eksiltir; 0 olunca paket atılır.'));
      add(p + 9, 1, 'hdr', `IPv4 · ${t('Protocol', 'Protokol')}`, known(PROTO, proto));
      const h = Math.min(end, p + Math.max(20, n));
      const c = be16(b, p + 10);
      const fit = p + n <= end && n >= 20;
      checked(p + 10, `IPv4 · ${t('Header checksum', 'Başlık sağlaması')}`, !c || !fit || !x.deep ? null : sum16(b, p, h) === 0xffff, c ? '' : t(' · left to the network card', ' · ağ kartına bırakılmış'));
      const [from, to] = [ip4(b, p + 12), ip4(b, p + 16)];
      add(p + 12, 4, 'hdr', `IPv4 · ${t('Source address', 'Kaynak adres')}`, from);
      add(p + 16, 4, 'hdr', `IPv4 · ${t('Destination address', 'Hedef adres')}`, to);
      add(p + 20, h - p - 20, 'hdr', `IPv4 · ${t('Options', 'Seçenekler')}`, by(h - p - 20));
      const e = total >= n && total ? Math.min(end, p + total) : end;
      if (frag & 0x1fff) {
        say = `IPv4 ${from} → ${to} · ${PROTO[proto] ?? proto} · ${t('fragment', 'parça')}`;
        rest(h, e, `IPv4 · ${t('Fragment data', 'Parça verisi')}`, t('A later piece of a larger packet; the header of the next protocol is in the first piece.', 'Daha büyük bir paketin sonraki parçası; üst protokolün başlığı ilk parçadadır.'));
      } else l4(h, e, proto, frag & 0x2000 || !total || p + total > end || total < n ? -1 : proto === 1 ? 0 : sum16(b, p + 12, p + 20, proto + total - n), from, to);
      return trail(e, end);
    }
    if (v !== 6) return void add(p, end - p, 'dat', t('Not an IP header', 'IP başlığı değil'), by(end - p), t('The version in the first four bits is neither 4 nor 6.', 'İlk dört bitteki sürüm ne 4 ne de 6.'), 'warn');
    if (end - p < 40) return void cut(p, 'IPv6');
    const n = be16(b, p + 4);
    let proto = b[p + 6]!;
    add(p, 4, 'hdr', `IPv6 · ${t('Version, traffic class, flow label', 'Sürüm, trafik sınıfı, akış etiketi')}`, `6 · ${hx((be32(b, p) >>> 20) & 255)} · ${hx(be32(b, p) & 0xfffff)}`);
    add(p + 4, 2, 'len', `IPv6 · ${t('Payload length', 'Yük uzunluğu')}`, by(n), t('Everything behind this 40-byte header.', 'Bu 40 byte’lık başlığın arkasındaki her şey.'), x.whole && p + 40 + n > end ? 'warn' : undefined);
    add(p + 6, 1, 'hdr', `IPv6 · ${t('Next header', 'Sonraki başlık')}`, known(PROTO, proto));
    add(p + 7, 1, 'hdr', `IPv6 · ${t('Hop limit', 'Sekme sınırı')}`, b[p + 7]!, t('Every router takes one away; at 0 the packet is dropped.', 'Her yönlendirici bir eksiltir; 0 olunca paket atılır.'));
    const [from, to] = [ip6(b, p + 8), ip6(b, p + 24)];
    add(p + 8, 16, 'hdr', `IPv6 · ${t('Source address', 'Kaynak adres')}`, from);
    add(p + 24, 16, 'hdr', `IPv6 · ${t('Destination address', 'Hedef adres')}`, to);
    const e = n ? Math.min(end, p + 40 + n) : end;
    let sum = !n || p + 40 + n > end ? -1 : 0;
    let q = p + 40;
    for (let i = 0; i < 8 && [0, 43, 44, 51, 60].includes(proto) && q + 8 <= e; i++) {
      const len = proto === 44 ? 8 : proto === 51 ? (b[q + 1]! + 2) * 4 : (b[q + 1]! + 1) * 8;
      const piece = proto === 44 ? be16(b, q + 2) : 0;
      // behind a routing header the last address is not the one the checksum was made with
      if (proto === 43 || piece & 0xfff9) sum = -1;
      const next = b[q]!;
      add(q, Math.min(len, e - q), 'hdr', `IPv6 · ${PROTO[proto]}`, `${by(len)} · ${t('next', 'sonraki')} ${known(PROTO, next)}`, '', x.whole && q + len > e ? 'warn' : undefined);
      q = Math.min(e, q + len);
      proto = next;
      if (piece & 0xfff8) {
        say = `IPv6 ${from} → ${to} · ${t('fragment', 'parça')}`;
        rest(q, e, `IPv6 · ${t('Fragment data', 'Parça verisi')}`);
        return trail(e, end);
      }
    }
    l4(q, e, proto, sum < 0 ? -1 : sum16(b, p + 8, p + 40, proto + e - q), from, to);
    trail(e, end);
  }
  const trail = (p: number, end: number) => {
    if (p < end) rest(p, end, x.link === 1 && zero(b, p, end) ? t('Ethernet padding', 'Ethernet dolgusu') : t('Bytes after the IP packet', 'IP paketinden sonraki byte’lar'), t('An Ethernet frame has at least 60 bytes, so short packets are filled up. Some captures also keep the 4-byte frame check sequence here.', 'Bir Ethernet çerçevesi en az 60 byte’tır; kısa paketler bu yüzden doldurulur. Bazı yakalamalarda 4 byte’lık çerçeve sağlaması da burada kalır.'));
  };

  function arp(p: number, end: number) {
    if (end - p < 28 || b[p + 4] !== 6 || b[p + 5] !== 4) return void rest(p, end, 'ARP');
    const op = be16(b, p + 6);
    const [from, to] = [ip4(b, p + 14), ip4(b, p + 24)];
    say = op === 1 ? t(`ARP who has ${to}? Tell ${from}`, `ARP ${to} kimde? ${from} soruyor`) : op === 2 ? t(`ARP ${from} is at ${mac(b, p + 8)}`, `ARP ${from} adresi ${mac(b, p + 8)} kartında`) : `ARP ${op}`;
    add(p, 2, 'hdr', `ARP · ${t('Hardware type', 'Donanım türü')}`, be16(b, p) === 1 ? '1 · Ethernet' : be16(b, p));
    add(p + 2, 2, 'hdr', `ARP · ${t('Protocol type', 'Protokol türü')}`, h0(be16(b, p + 2), 4) + (be16(b, p + 2) === 0x800 ? ' · IPv4' : ''));
    add(p + 4, 1, 'len', `ARP · ${t('Hardware address length', 'Donanım adresi uzunluğu')}`, by(6));
    add(p + 5, 1, 'len', `ARP · ${t('Protocol address length', 'Protokol adresi uzunluğu')}`, by(4));
    add(p + 6, 2, 'hdr', `ARP · ${t('Operation', 'İşlem')}`, op === 1 ? t('1 · request', '1 · istek') : op === 2 ? t('2 · reply', '2 · yanıt') : op);
    add(p + 8, 6, 'hdr', `ARP · ${t('Sender MAC', 'Gönderenin MAC adresi')}`, mac(b, p + 8));
    add(p + 14, 4, 'hdr', `ARP · ${t('Sender IP', 'Gönderenin IP adresi')}`, from);
    add(p + 18, 6, 'hdr', `ARP · ${t('Target MAC', 'Hedefin MAC adresi')}`, mac(b, p + 18), op === 1 ? t('Unknown in a request, so usually zero.', 'İstekte bilinmez; bu yüzden çoğunlukla sıfırdır.') : '');
    add(p + 24, 4, 'hdr', `ARP · ${t('Target IP', 'Hedefin IP adresi')}`, to);
    trail(p + 28, end);
  }

  const end = z - (x.fcs < z - o ? x.fcs : 0);
  /** What an EtherType stands for. */
  const inside = (type: number, p: number) => {
    if (p >= end) return;
    if (type === 0x800 || type === 0x86dd) return ip(p, end);
    if (type === 0x806) return arp(p, end);
    say = `${ETHER[type] ?? `EtherType ${h0(type, 4)}`} · ${size(t, end - p)}`;
    rest(p, end, ETHER[type] ?? t('Payload', 'Yük'), t('This protocol is not split into fields here.', 'Bu protokol burada alanlarına ayrılmaz.'));
  };
  const typed = (p: number, name: string) => (add(p, 2, 'hdr', name, h0(be16(b, p), 4) + (ETHER[be16(b, p)] ? ` · ${ETHER[be16(b, p)]}` : ''), t('Which protocol comes next.', 'Arkasından hangi protokolün geldiği.')), be16(b, p));

  switch (x.link) {
    case 1: {
      if (end - o < 14) { cut(o, 'Ethernet'); break; }
      const lan = (p: number) => mac(b, p) + (mac(b, p) === 'ff:ff:ff:ff:ff:ff' ? t(' · broadcast', ' · yayın') : b[p]! & 1 ? t(' · multicast', ' · çoklu yayın') : b[p]! & 2 ? t(' · locally administered', ' · yerel olarak atanmış') : '');
      add(o, 6, 'hdr', `Ethernet · ${t('Destination MAC', 'Hedef MAC adresi')}`, lan(o), t('The network card the frame is for. Its first three bytes are given out per maker, unless the address was set locally.', 'Çerçevenin gideceği ağ kartı. Adres yerel olarak atanmadıysa ilk üç byte üreticiye verilir.'));
      add(o + 6, 6, 'hdr', `Ethernet · ${t('Source MAC', 'Kaynak MAC adresi')}`, lan(o + 6), t('The network card that sent the frame.', 'Çerçeveyi gönderen ağ kartı.'));
      say = `Ethernet ${mac(b, o + 6)} → ${mac(b, o)}`;
      let p = o + 14;
      let type = be16(b, o + 12);
      if (type < 0x600) {
        add(o + 12, 2, 'len', `Ethernet · ${t('Length', 'Uzunluk')}`, by(type), t('Below 1536 this field is a length (IEEE 802.3) and not a type.', '1536’dan küçükse bu alan tür değil, uzunluktur (IEEE 802.3).'));
        rest(p, end, t('LLC data', 'LLC verisi'));
        break;
      }
      typed(o + 12, 'Ethernet · EtherType');
      for (let i = 0; i < 4 && (type === 0x8100 || type === 0x88a8) && p + 4 <= end; i++, p += 4) {
        add(p, 2, 'hdr', 'VLAN · TCI', `VLAN ${be16(b, p) & 0xfff}`, '', undefined, [{ at: 13, w: 3, name: 'PCP', desc: t('Priority.', 'Öncelik.') }, { at: 12, name: 'DEI' }, { at: 0, w: 12, name: 'VLAN ID' }]);
        type = typed(p + 2, 'VLAN · EtherType');
      }
      inside(type, p);
      break;
    }
    case 0:
    case 108: {
      if (end - o < 4) { cut(o, 'Loopback'); break; }
      // NULL has the byte order of the capturing machine, which another tool may have changed around it
      const af = Math.min(be32(b, o), x.link ? Infinity : le32(b, o));
      const v6 = [10, 24, 28, 30].includes(af);
      add(o, 4, 'hdr', `Loopback · ${t('Protocol family', 'Protokol ailesi')}`, `${af}${af === 2 ? ' · IPv4' : v6 ? ' · IPv6' : ''}`, t('Stands where a network card would have its addresses. IPv4 is 2, IPv6 24, 28 or 30, depending on the system.', 'Ağ kartı adreslerinin yerinde durur. IPv4 2’dir; IPv6 sisteme göre 24, 28 ya da 30 olur.'));
      if (af === 2 || v6) { if (o + 4 < end) ip(o + 4, end); } else rest(o + 4, end, t('Payload', 'Yük'));
      break;
    }
    case 101:
    case 228:
    case 229:
      if (o < end) ip(o, end);
      break;
    case 113:
    case 276: {
      const v2 = x.link === 276;
      if (end - o < (v2 ? 20 : 16)) { cut(o, 'SLL'); break; }
      const way = (p: number, n: number) => {
        const v = n === 1 ? b[p]! : be16(b, p);
        add(p, n, 'hdr', `SLL · ${t('Packet type', 'Paket türü')}`, `${v} · ${[t('to this machine', 'bu makineye'), t('broadcast', 'yayın'), t('multicast', 'çoklu yayın'), t('between others', 'başkaları arasında'), t('sent by this machine', 'bu makinenin gönderdiği')][v] ?? '?'}`);
      };
      const addr = (p: number, n: number) => add(p, 8, 'hdr', `SLL · ${t('Sender address', 'Gönderen adresi')}`, n ? mac(b, p, Math.min(n, 8)) : t('none', 'yok'));
      const arphrd = (p: number) => add(p, 2, 'hdr', `SLL · ${t('Device type (ARPHRD)', 'Aygıt türü (ARPHRD)')}`, be16(b, p) === 1 ? '1 · Ethernet' : be16(b, p) === 772 ? '772 · loopback' : be16(b, p));
      let type: number;
      if (v2) {
        type = typed(o, `SLL · ${t('Protocol', 'Protokol')}`);
        add(o + 2, 2, 'hdr', `SLL · ${t('Reserved', 'Ayrılmış')}`, be16(b, o + 2));
        add(o + 4, 4, 'hdr', `SLL · ${t('Interface index', 'Arayüz numarası')}`, be32(b, o + 4));
        arphrd(o + 8);
        way(o + 10, 1);
        add(o + 11, 1, 'len', `SLL · ${t('Address length', 'Adres uzunluğu')}`, by(b[o + 11]!));
        addr(o + 12, b[o + 11]!);
      } else {
        way(o, 2);
        arphrd(o + 2);
        add(o + 4, 2, 'len', `SLL · ${t('Address length', 'Adres uzunluğu')}`, by(be16(b, o + 4)));
        addr(o + 6, be16(b, o + 4));
        type = typed(o + 14, `SLL · ${t('Protocol', 'Protokol')}`);
      }
      inside(type, o + (v2 ? 20 : 16));
      break;
    }
    default:
      rest(o, end, t('Packet data', 'Paket verisi'), t('Packets of this link type are not split into fields here.', 'Bu bağlantı türünün paketleri burada alanlarına ayrılmaz.'));
  }
  if (end < z) add(end, z - end, 'chk', t('Frame check sequence (FCS)', 'Çerçeve sağlaması (FCS)'), `0x${mac(b, end, z - end).replace(/:/g, '').toUpperCase()}`, t('The checksum the network card puts at the end of a frame; most captures do not keep it. Not checked here.', 'Ağ kartının çerçeve sonuna koyduğu sağlama; çoğu yakalama onu saklamaz. Burada denetlenmez.'));
  return { say: say || size(t, z - o), rows };
}

const emit = (B: Builder, rows: Row[]) => {
  for (const f of rows) {
    B.add(f.o, f.n, f.k, f.name, f.val, f.desc);
    if (f.bits) B.bits(f.bits, false);
    if (f.bad) B.bad(f.bad);
  }
};

const iso = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 19).replace('T', ' ');
const more = (t: T, what: string) => t(`Only the first ${MAX_ROWS.toLocaleString('en')} ${what} have a line of their own; the lengths of these are checked too.`, `Yalnızca ilk ${MAX_ROWS.toLocaleString('tr')} ${what} kendi satırına sahip; bunların da uzunlukları denetlenir.`);
const CAP = (t: T) => t('Bytes of the packet that are in the file.', 'Paketin dosyada bulunan byte’ları.');
const ORIG = (t: T) => t('Size of the packet on the network. Larger than the captured length when the capture kept only the start.', 'Paketin ağdaki boyutu. Yakalama yalnızca paketin başını sakladıysa yakalanan uzunluktan büyüktür.');
const kept = (t: T, orig: number, cap: number) => by(orig) + (orig > cap ? t(` · ${orig - cap} not captured`, ` · ${orig - cap} byte yakalanmadı`) : '');

export function pcap(b: Uint8Array, B: Builder) {
  if (isMagic(be32(b, 0)) || isMagic(le32(b, 0))) return classic(b, B);
  return blocks(b, B);
}

function classic(b: Uint8Array, B: Builder) {
  const { t } = B;
  const L = b.length;
  const le = isMagic(le32(b, 0));
  const r = reader(b, le);
  const nano = r.u32(0) === NANO;
  B.group(t('File header', 'Dosya başlığı'));
  B.add(0, 4, 'sig', t('Magic number', 'Sihirli sayı'), `${hx(r.u32(0))} · ${le ? 'little-endian' : 'big-endian'} · ${nano ? t('nanoseconds', 'nanosaniye') : t('microseconds', 'mikrosaniye')}`, t('A1 B2 C3 D4 as the writing machine stores a 32-bit number: D4 C3 B2 A1 on little-endian ones. A1 B2 3C 4D means that times are in nanoseconds.', 'Yazan makinenin 32 bitlik sayı düzeninde A1 B2 C3 D4: little-endian makinelerde D4 C3 B2 A1. A1 B2 3C 4D, zamanların nanosaniye olduğunu gösterir.'));
  B.step(0, 4, t('Read the magic number. Its byte order is the byte order of every number in the headers.', 'Sihirli sayıyı oku. Onun byte sırası, başlıklardaki her sayının byte sırasıdır.'));
  if (L < 24) {
    if (L > 4) B.add(4, L - 4, 'hdr', t('Cut file header', 'Yarım dosya başlığı'), by(L - 4), t('The file header has 24 bytes.', 'Dosya başlığı 24 byte’tır.'));
    return B.short(L);
  }
  const [major, minor, snap, info] = [r.u16(4), r.u16(6), r.u32(16), r.u32(20)];
  B.add(4, 2, 'hdr', t('Major version', 'Ana sürüm'), major, t('Always 2.', 'Her zaman 2.'));
  if (major !== 2) B.bad('error');
  B.add(6, 2, 'hdr', t('Minor version', 'Alt sürüm'), minor, t('4 since the 1990s. Files of versions 2.0 to 2.2 have the two lengths of a packet the other way round.', '1990’lardan beri 4. 2.0 ile 2.2 arasındaki sürümlerde paketin iki uzunluğu ters sıradadır.'));
  if (minor > 4) B.bad('error');
  B.add(8, 4, 'hdr', t('Reserved 1', 'Ayrılmış 1'), r.u32(8), t('Once the time zone correction (thiszone); 0 in nearly every file and ignored by readers.', 'Eskiden saat dilimi düzeltmesiydi (thiszone); hemen her dosyada 0’dır ve okuyucular yok sayar.'));
  B.add(12, 4, 'hdr', t('Reserved 2', 'Ayrılmış 2'), r.u32(12), t('Once the accuracy of the times (sigfigs); 0 in nearly every file and ignored by readers.', 'Eskiden zamanların doğruluğuydu (sigfigs); hemen her dosyada 0’dır ve okuyucular yok sayar.'));
  B.add(16, 4, 'len', 'SnapLen', by(snap), t('The most bytes kept of one packet.', 'Bir paketten en çok kaç byte saklandığı.'));
  if (!snap) B.bad('warn');
  const link = info & 0xffff;
  const fcs = info & 0x4000000 ? (info >>> 28) * 2 : 0;
  B.add(20, 4, 'hdr', t('Link type', 'Bağlantı türü'), linkName(t, link) + (fcs ? ` · FCS ${by(fcs)}` : ''), t('Which header each packet starts with. One pcap file has one link type for all its packets. The upper bits can say that a frame check sequence was kept.', 'Her paketin hangi başlıkla başladığı. Bir pcap dosyasında bütün paketlerin bağlantı türü aynıdır. Üst bitler çerçeve sağlamasının saklandığını söyleyebilir.'));
  B.bits([{ at: 28, w: 4, name: t('FCS length, in 2 bytes', 'FCS uzunluğu, 2 byte’lık birimle') }, { at: 26, name: 'P', desc: t('The FCS length is given.', 'FCS uzunluğu verilmiş.') }, { at: 0, w: 16, name: 'LinkType' }], le);
  if (info & 0xbff0000) B.bad('warn');
  B.step(20, 4, t(`Take the link type: every packet starts with a header of type ${LINKS[link] ?? link}.`, `Bağlantı türünü al: her paket ${LINKS[link] ?? link} türünde bir başlıkla başlar.`));

  let grouped: { o: number; n: number; odd: number } | null = null;
  const flush = (p: number) => {
    if (!grouped) return;
    B.group(t('More packets', 'Diğer paketler'));
    B.add(grouped.o, p - grouped.o, 'dat', t('More packets', 'Diğer paketler'), t(`${grouped.n} packets · ${by(p - grouped.o)}`, `${grouped.n} paket · ${by(p - grouped.o)}`) + (grouped.odd ? t(` · odd times or lengths in ${grouped.odd}`, ` · ${grouped.odd} pakette tuhaf zaman ya da uzunluk`) : ''), more(t, t('packets', 'paket')));
    if (grouped.odd) B.bad('warn');
    grouped = null;
  };
  const unit = nano ? 1e9 : 1e6;
  let p = 24;
  let i = 0;
  while (p < L) {
    if (p + 16 > L) {
      flush(p);
      B.group(t(`Packet ${i + 1} · cut`, `Paket ${i + 1} · yarım`));
      B.add(p, L - p, 'hdr', t('Cut packet header', 'Yarım paket başlığı'), by(L - p), t('A packet header has 16 bytes; the file ends inside this one.', 'Paket başlığı 16 byte’tır; dosya bunun içinde bitiyor.'));
      B.short(L);
      break;
    }
    const [sec, frac] = [r.u32(p), r.u32(p + 4)];
    let [cap, orig] = [r.u32(p + 8), r.u32(p + 12)];
    const swap = major === 2 && (minor < 3 || (minor === 3 && cap > orig));
    if (swap) [cap, orig] = [orig, cap];
    const q = p + 16;
    const z = Math.min(L, q + cap);
    const fits = q + cap <= L;
    const odd = frac >= unit || orig < cap || (!!snap && cap > snap);
    i++;
    if (i > MAX_ROWS && fits) {
      grouped ??= { o: p, n: 0, odd: 0 };
      grouped.n++;
      if (odd) grouped.odd++;
      p = z;
      continue;
    }
    flush(p);
    const full = i <= MAX_FULL || !fits;
    const d = dissect(b, q, z, { link, whole: fits && cap >= orig, fcs: cap >= orig ? fcs : 0, deep: full }, t);
    const when = `${iso(sec)}.${String(frac).padStart(nano ? 9 : 6, '0')}`;
    if (!full && !odd) {
      if (i === MAX_FULL + 1) B.group(t(`Packets from ${i} on`, `${i} numaralı paketten sonrası`));
      B.add(p, z - p, 'dat', t(`Packet ${i}`, `Paket ${i}`), `${by(z - p)} · ${when} · ${d.say}`, t(`Packet header and data. Only the first ${MAX_FULL} packets are split into fields.`, `Paket başlığı ve verisi. Yalnızca ilk ${MAX_FULL} paket alanlarına ayrılır.`));
      p = z;
      continue;
    }
    B.group(t(`Packet ${i} · `, `Paket ${i} · `) + d.say);
    B.add(p, 4, 'hdr', t('Seconds', 'Saniye'), `${sec} · ${iso(sec)} UTC`, t('When the packet was captured, in seconds since 1970.', 'Paketin yakalandığı an; 1970’ten beri geçen saniye.'));
    B.add(p + 4, 4, 'hdr', nano ? t('Nanoseconds', 'Nanosaniye') : t('Microseconds', 'Mikrosaniye'), frac, t('The part of the second.', 'Saniyenin kesri.'));
    if (frac >= unit) B.bad('warn');
    const caps = () => {
      B.add(p + (swap ? 12 : 8), 4, 'len', t('Captured length', 'Yakalanan uzunluk'), by(cap) + (snap && cap > snap ? t(' · more than SnapLen allows', ' · SnapLen sınırını aşıyor') : ''), CAP(t));
      if (!fits) B.bad(true);
      else if (snap && cap > snap) B.bad('warn');
    };
    const origs = () => {
      B.add(p + (swap ? 8 : 12), 4, 'len', t('Original length', 'Özgün uzunluk'), kept(t, orig, cap), ORIG(t));
      if (orig < cap) B.bad('warn');
    };
    if (swap) origs(), caps();
    else caps(), origs();
    emit(B, d.rows);
    if (i === 1) {
      B.step(p, 16, t(`Read the first packet header: ${size(t, cap)} follow it.`, `İlk paket başlığını oku: arkasından ${size(t, cap)} gelir.`));
      if (z > q) B.step(q, z - q, `${t('Read the packet', 'Paketi oku')}: ${d.say}.`);
      if (z < L) B.step(z, Math.min(16, L - z), t('The next packet header starts right there. Go on like this to the end of the file; nothing says how many packets there are.', 'Sonraki paket başlığı tam orada başlar. Dosyanın sonuna kadar böyle devam et; paket sayısı hiçbir yerde yazmaz.'));
    }
    if (!fits) {
      B.short(L);
      break;
    }
    p = z;
  }
  flush(Math.min(p, L));
}

interface Iface { link: number; snap: number; res: number; off: bigint; name: string }
type Opt = [name: string, kind: 'str' | 'ip4' | 'ip4m' | 'ip6' | 'ip6p' | 'mac' | 'eui' | 'u64' | 'u32' | 'u8' | 'res' | 's64' | 'time' | 'flags' | 'hash' | 'filter' | 'verdict' | 'pid' | 'pen'];
const LEN: Partial<Record<Opt[1], number>> = { ip4: 4, ip4m: 8, ip6: 16, ip6p: 17, mac: 6, eui: 8, u64: 8, u32: 4, u8: 1, res: 1, s64: 8, time: 8, flags: 4, pid: 8 };
const COMMON: Record<number, Opt> = { 1: ['opt_comment', 'str'], 2988: ['opt_custom', 'pen'], 2989: ['opt_custom', 'pen'], 19372: ['opt_custom', 'pen'], 19373: ['opt_custom', 'pen'] };
const OPTS: Record<number, Record<number, Opt>> = {
  [SHB]: { 2: ['shb_hardware', 'str'], 3: ['shb_os', 'str'], 4: ['shb_userappl', 'str'] },
  1: { 2: ['if_name', 'str'], 3: ['if_description', 'str'], 4: ['if_IPv4addr', 'ip4m'], 5: ['if_IPv6addr', 'ip6p'], 6: ['if_MACaddr', 'mac'], 7: ['if_EUIaddr', 'eui'], 8: ['if_speed', 'u64'], 9: ['if_tsresol', 'res'], 10: ['if_tzone', 'u32'], 11: ['if_filter', 'filter'], 12: ['if_os', 'str'], 13: ['if_fcslen', 'u8'], 14: ['if_tsoffset', 's64'], 15: ['if_hardware', 'str'], 16: ['if_txspeed', 'u64'], 17: ['if_rxspeed', 'u64'], 18: ['if_iana_tzname', 'str'] },
  2: { 2: ['pack_flags', 'flags'], 3: ['pack_hash', 'hash'] },
  4: { 2: ['ns_dnsname', 'str'], 3: ['ns_dnsIP4addr', 'ip4'], 4: ['ns_dnsIP6addr', 'ip6'] },
  5: { 2: ['isb_starttime', 'time'], 3: ['isb_endtime', 'time'], 4: ['isb_ifrecv', 'u64'], 5: ['isb_ifdrop', 'u64'], 6: ['isb_filteraccept', 'u64'], 7: ['isb_osdrop', 'u64'], 8: ['isb_usrdeliv', 'u64'] },
  6: { 2: ['epb_flags', 'flags'], 3: ['epb_hash', 'hash'], 4: ['epb_dropcount', 'u64'], 5: ['epb_packetid', 'u64'], 6: ['epb_queue', 'u32'], 7: ['epb_verdict', 'verdict'], 8: ['epb_processid_threadid', 'pid'] },
};
const HASH = ['2s complement', 'XOR', 'CRC32', 'MD-5', 'SHA-1', 'Toeplitz'];
const RECORD: Record<number, string> = { 0: 'nrb_record_end', 1: 'nrb_record_ipv4', 2: 'nrb_record_ipv6', 3: 'nrb_record_eui48', 4: 'nrb_record_eui64' };
/** Bytes of a block body in front of its variable part. */
const FIXED: Record<number, number> = { [SHB]: 16, 1: 8, 2: 20, 3: 4, 5: 12, 6: 20, 10: 8, 0xbad: 4, 0x40000bad: 4 };
const blockName = (t: T, x: number) =>
  ({
    [SHB]: t('Section Header Block', 'Bölüm başlığı bloğu (SHB)'), 1: t('Interface Description Block', 'Arayüz tanım bloğu (IDB)'), 2: t('Packet Block (obsolete)', 'Paket bloğu (eski)'), 3: t('Simple Packet Block', 'Basit paket bloğu (SPB)'),
    4: t('Name Resolution Block', 'Ad çözümleme bloğu (NRB)'), 5: t('Interface Statistics Block', 'Arayüz istatistik bloğu (ISB)'), 6: t('Enhanced Packet Block', 'Gelişmiş paket bloğu (EPB)'), 7: t('IRIG Timestamp Block', 'IRIG zaman damgası bloğu'), 9: t('systemd Journal Export Block', 'systemd günlük bloğu'),
    10: t('Decryption Secrets Block', 'Şifre çözme anahtarları bloğu (DSB)'), 0xbad: t('Custom Block', 'Özel blok'), 0x40000bad: t('Custom Block', 'Özel blok'),
  })[x] ?? (x >>> 31 ? t('Local block', 'Yerel blok') : t('Unknown block', 'Bilinmeyen blok'));

/** A count of time units since 1970 in words; the unit is a negative power of 10 or, with the top bit set, of 2. */
function clock(t: T, v: bigint, i?: Iface) {
  const res = i?.res ?? 6;
  const per = res & 0x80 ? 1n << BigInt(res & 0x7f) : 10n ** BigInt(res);
  const sec = Number(v / per + (i?.off ?? 0n));
  if (sec < -62135596800 || sec > 253402300799) return t('not a usable time', 'kullanılabilir bir zaman değil');
  const digits = res & 0x80 ? 9 : Math.min(9, res);
  const frac = ((v % per) * 10n ** BigInt(digits)) / per;
  return iso(sec) + (digits ? '.' + String(frac).padStart(digits, '0') : '');
}
const stamp = (r: Reader, o: number) => (BigInt(r.u32(o)) << 32n) | BigInt(r.u32(o + 4));

function blocks(b: Uint8Array, B: Builder) {
  const { t } = B;
  const L = b.length;
  const R = [reader(b, false), reader(b, true)] as const;
  let r: Reader = R[1];
  let ifs: Iface[] = [];
  let optLeft = MAX_OPTIONS;
  let packets = 0;

  /** The few things of an interface that other blocks need. */
  const iface = (p: number, end: number): Iface => {
    const x: Iface = { link: r.u16(p + 8), snap: r.u32(p + 12), res: 6, off: 0n, name: '' };
    for (let q = p + 16; q + 4 <= end; ) {
      const [code, n] = [r.u16(q), r.u16(q + 2)];
      if (!code || q + 4 + n > end) break;
      if (code === 2) x.name = text(r, q + 4, Math.min(n, 64));
      if (code === 9 && n === 1) x.res = b[q + 4]!;
      if (code === 14 && n === 8) x.off = BigInt.asIntN(64, r.big(q + 4));
      q += 4 + n + (-n & 3);
    }
    return x;
  };
  /** Where a packet block keeps its packet; null for other blocks and for one that is too small. */
  const packet = (type: number, p: number, end: number) => {
    if (![2, 3, 6].includes(type) || end - p - 8 < FIXED[type]!) return null;
    if (type === 3) {
      const [i, orig] = [ifs[0], r.u32(p + 8)];
      return { id: 0, i, o: p + 12, cap: i?.snap ? Math.min(i.snap, orig) : orig, orig };
    }
    const id = type === 2 ? r.u16(p + 8) : r.u32(p + 8);
    return { id, i: ifs[id], o: p + 28, cap: r.u32(p + 20), orig: r.u32(p + 24) };
  };

  function value(o: number, n: number, kind: Opt[1], i?: Iface): string {
    switch (kind) {
      case 'str': return text(r, o, n);
      case 'ip4': return ip4(b, o);
      case 'ip4m': return `${ip4(b, o)} · ${t('mask', 'maske')} ${ip4(b, o + 4)}`;
      case 'ip6': return ip6(b, o);
      case 'ip6p': return `${ip6(b, o)}/${b[o + 16]}`;
      case 'mac': case 'eui': return mac(b, o, n);
      case 'u64': return String(r.big(o));
      case 's64': return `${BigInt.asIntN(64, r.big(o))} s`;
      case 'u32': return String(r.u32(o));
      case 'u8': return String(b[o]);
      case 'res': return `${b[o]} · ${b[o]! & 0x80 ? '2' : '10'}^-${b[o]! & 0x7f} s`;
      case 'time': return clock(t, stamp(r, o), i) + ' UTC';
      case 'flags': return hx(r.u32(o)) + ['', t(' · inbound', ' · gelen'), t(' · outbound', ' · giden'), ''][r.u32(o) & 3];
      case 'hash': return n ? `${HASH[b[o]!] ?? b[o]} · ${mac(b, o + 1, Math.min(n - 1, 32)).replace(/:/g, '')}` : '';
      case 'filter': return n ? `${b[o]} · ${b[o] ? by(n - 1) : text(r, o + 1, n - 1)}` : '';
      case 'verdict': return n ? `${['Hardware', 'Linux_eBPF_TC', 'Linux_eBPF_XDP'][b[o]!] ?? b[o]}${n === 9 ? ` · ${r.big(o + 1)}` : ''}` : '';
      case 'pid': return t(`process ${r.u32(o)} · thread ${r.u32(o + 4)}`, `süreç ${r.u32(o)} · iş parçacığı ${r.u32(o + 4)}`);
      case 'pen': return n >= 4 ? `PEN ${r.u32(o)} · ${by(n - 4)}` : by(n);
    }
  }
  const pad = (o: number, z: number) => (z > o ? B.add(o, z - o, 'dat', t('Padding', 'Dolgu'), by(z - o), t('Fills up to a multiple of 4 bytes; not counted in the length.', '4 byte’ın katına tamamlar; uzunluğa sayılmaz.')) : o);

  /** A list of type, length, value: the options of a block, or the names of a Name Resolution Block. Returns where it ends. */
  function list(q: number, end: number, whole: boolean, table: Record<number, Opt> | null, i?: Iface): number {
    while (q + 4 <= end) {
      if (optLeft-- <= 0) {
        // the records in front of the options end with one of type 0 as well, so the rest of the block is not told apart
        B.add(q, end - q, 'dat', t('More options', 'Diğer seçenekler'), by(end - q), t(`Only the first ${MAX_OPTIONS.toLocaleString('en')} options and names of a file have fields of their own.`, `Yalnızca ilk ${MAX_OPTIONS.toLocaleString('tr')} seçenek ve adın kendi alanı var.`));
        return end;
      }
      const [code, n] = [r.u16(q), r.u16(q + 2)];
      const o = q + 4;
      const opt = table && (table[code] ?? COMMON[code]);
      const name = table ? (opt?.[0] ?? (code ? '?' : 'opt_endofopt')) : (RECORD[code] ?? '?');
      B.add(q, 2, 'hdr', table ? t('Option code', 'Seçenek kodu') : t('Record type', 'Kayıt türü'), `${code} · ${name}`);
      const over = o + n > end;
      const least = table ? 0 : ({ 1: 6, 2: 18, 3: 8, 4: 10 }[code] ?? 0);
      const need = opt ? LEN[opt[1]] : undefined;
      const wrong = (!code && n > 0) || n < least || (need !== undefined && n !== need);
      B.add(q + 2, 2, 'len', table ? t('Option length', 'Seçenek uzunluğu') : t('Record length', 'Kayıt uzunluğu'), by(n), t('Of the value alone, without the padding.', 'Yalnızca değerin uzunluğu, dolgu hariç.'));
      if (over) B.bad(whole ? 'error' : true);
      else if (wrong) B.bad('error');
      if (over) {
        if (o < end) B.add(o, end - o, 'dat', name, by(end - o));
        return end;
      }
      if (n) {
        if (table) B.add(o, n, opt?.[1] === 'str' || opt?.[1] === 'filter' ? 'str' : 'hdr', name, wrong || !opt ? by(n) : value(o, n, opt[1], i));
        else {
          const a = least ? least - 2 : 0;
          const say = wrong || !a ? '' : code === 1 ? ip4(b, o) : code === 2 ? ip6(b, o) : mac(b, o, a);
          B.add(o, n, 'str', name, say ? `${say} → ${clean(r.utf(o + a, Math.min(n - a, 300)).replace(/\0+$/, '').replace(/\0/g, ', '))}` : by(n), t('An address and its names, so that a reader needs no DNS query.', 'Bir adres ve adları; okuyan programın DNS sorgusu yapması gerekmez.'));
        }
        if (opt?.[1] === 'flags' && !wrong) B.bits(
          [{ at: 0, w: 2, name: t('Direction', 'Yön'), vals: { 1: t('inbound', 'gelen'), 2: t('outbound', 'giden') } }, { at: 2, w: 3, name: t('Reception', 'Alım'), vals: { 1: 'unicast', 2: 'multicast', 3: 'broadcast', 4: 'promiscuous' } }, { at: 5, w: 4, name: t('FCS length', 'FCS uzunluğu') }, { at: 9, name: t('Checksum not ready', 'Sağlama hazır değil') }, { at: 10, name: t('Checksum valid', 'Sağlama geçerli') }, { at: 11, name: t('TCP segmentation offloaded', 'TCP bölümleme ağ kartında') }, { at: 24, name: t('CRC error', 'CRC hatası') }], r === R[1]);
      }
      q = Math.min(end, pad(o + n, Math.min(end, o + n + (-n & 3))));
      if (!code) return q;
    }
    return q;
  }
  const options = (q: number, end: number, whole: boolean, type: number, i?: Iface) => {
    q = list(q, end, whole, OPTS[type] ?? {}, i);
    if (q < end) {
      B.add(q, end - q, 'dat', t('Bytes after the options', 'Seçeneklerden sonraki byte’lar'), by(end - q));
      if (whole) B.bad('warn');
    }
  };

  /** One block in fields; returns nothing, since its length already says where the next one is. */
  function show(p: number, z: number, len: number, type: number, whole: boolean, n: number) {
    const end = whole ? z - 4 : z;
    const k = packet(type, p, end);
    const i = k?.i ?? (type === 5 && end >= p + 12 ? ifs[r.u32(p + 8)] : undefined);
    const last = k ? Math.min(end, k.o + k.cap) : 0;
    // cut by the block or by the end of the file: the packet is then not whole
    const d = k && dissect(b, k.o, last, { link: i?.link ?? -1, whole: k.o + k.cap <= end && k.cap >= k.orig, fcs: 0, deep: true }, t);
    B.group(d ? t(`Packet ${packets} · `, `Paket ${packets} · `) + d.say : `#${n} ${blockName(t, type)}`);
    B.add(p, 4, type === SHB ? 'sig' : 'hdr', t('Block type', 'Blok türü'), `${h0(type, 8)} · ${blockName(t, type)}`, type === SHB ? t('0A 0D 0D 0A reads the same in both byte orders, and a transfer that changes line endings breaks it.', '0A 0D 0D 0A iki byte sırasında da aynı okunur; satır sonlarını değiştiren bir aktarım onu bozar.') : '');
    B.add(p + 4, 4, 'len', t('Block length', 'Blok uzunluğu'), by(len), t('Of the whole block, this field and its copy at the end included; always a multiple of 4. A reader can skip a block it does not know.', 'Bu alan ve sondaki kopyası dahil bütün bloğun uzunluğu; her zaman 4’ün katı. Okuyucu tanımadığı bloğu atlayabilir.'));
    if (!whole) B.bad(true), B.short(L);
    const o = p + 8;
    if (end - o < (FIXED[type] ?? 0)) {
      if (end > o) B.add(o, end - o, 'dat', t('Block body', 'Blok gövdesi'), by(end - o));
      if (whole) B.bad('error');
    } else if (type === SHB) {
      B.add(o, 4, 'sig', t('Byte-order magic', 'Byte sırası imzası'), `${hx(BOM)} · ${r === R[1] ? 'little-endian' : 'big-endian'}`, t('1A 2B 3C 4D as the writing machine stores it: 4D 3C 2B 1A means little-endian. It holds for the whole section.', 'Yazan makinenin sakladığı biçimiyle 1A 2B 3C 4D: 4D 3C 2B 1A little-endian demektir. Bütün bölüm için geçerlidir.'));
      B.add(o + 4, 2, 'hdr', t('Major version', 'Ana sürüm'), r.u16(o + 4));
      if (r.u16(o + 4) !== 1) B.bad('error');
      B.add(o + 6, 2, 'hdr', t('Minor version', 'Alt sürüm'), r.u16(o + 6), t('0; readers treat 2 like 0.', '0; okuyucular 2’yi de 0 gibi kabul eder.'));
      if (![0, 2].includes(r.u16(o + 6))) B.bad('warn');
      const sec = BigInt.asIntN(64, r.big(o + 8));
      const to = Number(BigInt(p + len) + sec);
      B.add(o + 8, 8, 'len', t('Section length', 'Bölüm uzunluğu'), sec === -1n ? t('-1 · not stated', '-1 · belirtilmemiş') : by(sec), t('Bytes of all blocks after this one up to the next section; -1 when the writer did not know it.', 'Bu bloktan sonra, sıradaki bölüme kadar olan blokların toplam byte’ı; yazan program bilmiyorsa -1.'));
      if (sec !== -1n && whole) {
        if (sec < 0n || sec % 4n) B.bad('warn');
        else if (to > L) B.bad(true);
        else if (to < L && (to + 4 > L || be32(b, to) !== SHB)) B.bad('warn');
      }
      options(o + 16, end, whole, type);
    } else if (type === 1) {
      const [link, snap] = [r.u16(o), r.u32(o + 4)];
      B.add(o, 2, 'hdr', t('Link type', 'Bağlantı türü'), linkName(t, link), t('Which header the packets of this interface start with.', 'Bu arayüzün paketlerinin hangi başlıkla başladığı.'));
      B.add(o + 2, 2, 'hdr', t('Reserved', 'Ayrılmış'), r.u16(o + 2));
      B.add(o + 4, 4, 'len', 'SnapLen', snap ? by(snap) : t('0 · no limit', '0 · sınır yok'), t('The most bytes kept of one packet.', 'Bir paketten en çok kaç byte saklandığı.'));
      options(o + 8, end, whole, type);
    } else if (k && d) {
      if (type !== 3) {
        const w = type === 2 ? 2 : 4;
        B.add(o, w, 'hdr', t('Interface', 'Arayüz'), `${k.id}${i ? (i.name ? ` · ${i.name}` : '') : t(' · not described in this section', ' · bu bölümde tanımlanmamış')}`, t('Which Interface Description Block it belongs to, counted from 0.', 'Hangi arayüz tanım bloğuna ait olduğu; sayım 0’dan başlar.'));
        if (!i) B.bad('error');
        if (w === 2) B.add(o + 2, 2, 'hdr', t('Dropped packets', 'Kaybolan paketler'), r.u16(o + 2) === 0xffff ? t('not known', 'bilinmiyor') : r.u16(o + 2));
        time(o + 4, i);
        B.add(o + 12, 4, 'len', t('Captured length', 'Yakalanan uzunluk'), by(k.cap), CAP(t));
        if (k.o + k.cap > end) B.bad(whole ? 'error' : true);
        else if (i?.snap && k.cap > i.snap) B.bad('warn');
      }
      B.add(type === 3 ? o : o + 16, 4, 'len', t('Original length', 'Özgün uzunluk'), kept(t, k.orig, k.cap), ORIG(t));
      if (type === 3 && !i) B.bad('error');
      else if (type === 3 && k.o + k.cap > end) B.bad(whole ? 'error' : true);
      else if (k.orig < k.cap) B.bad('warn');
      emit(B, d.rows);
      const q = pad(last, Math.min(end, last + (-k.cap & 3)));
      if (type !== 3) options(q, end, whole, type);
      else if (q < end) {
        B.add(q, end - q, 'dat', t('Bytes after the packet', 'Paketten sonraki byte’lar'), by(end - q));
        B.bad('warn');
      }
    } else if (type === 4) {
      options(list(o, end, whole, null), end, whole, type);
    } else if (type === 5) {
      const id = r.u32(o);
      B.add(o, 4, 'hdr', t('Interface', 'Arayüz'), `${id}${i ? (i.name ? ` · ${i.name}` : '') : t(' · not described in this section', ' · bu bölümde tanımlanmamış')}`);
      if (!i) B.bad('error');
      time(o + 4, i);
      options(o + 12, end, whole, type, i);
    } else if (type === 10) {
      const n = r.u32(o + 4);
      B.add(o, 4, 'hdr', t('Secrets type', 'Anahtar türü'), hx(r.u32(o)) + ({ 0x544c534b: ' · TLS Key Log', 0x57474b4c: ' · WireGuard Key Log' }[r.u32(o)] ?? ''));
      B.add(o + 4, 4, 'len', t('Secrets length', 'Anahtar uzunluğu'), by(n));
      if (o + 8 + n > end) B.bad(whole ? 'error' : true);
      const q = Math.min(end, o + 8 + n);
      if (q > o + 8) B.add(o + 8, q - o - 8, 'str', t('Secrets', 'Anahtarlar'), by(q - o - 8), t('Keys that decrypt traffic in this file. Remove this block before you give the file to others.', 'Bu dosyadaki trafiğin şifresini çözen anahtarlar. Dosyayı başkasına vermeden önce bu bloğu çıkarın.'));
      options(pad(q, Math.min(end, q + (-n & 3))), end, whole, type);
    } else if (type === 0xbad || type === 0x40000bad) {
      B.add(o, 4, 'hdr', t('Private Enterprise Number', 'Özel kuruluş numarası (PEN)'), r.u32(o), t('The IANA number of the organisation that defined the block.', 'Bloğu tanımlayan kuruluşun IANA numarası.'));
      if (end > o + 4) B.add(o + 4, end - o - 4, 'dat', t('Custom data and options', 'Özel veri ve seçenekler'), by(end - o - 4));
    } else if (end > o) B.add(o, end - o, 'dat', t('Block body', 'Blok gövdesi'), by(end - o), t('This block type is not split into fields here.', 'Bu blok türü burada alanlarına ayrılmaz.'));
    if (whole) {
      const again = r.u32(end);
      B.add(end, 4, 'len', t('Block length, repeated', 'Blok uzunluğu, yeniden'), by(again) + (again === len ? '' : t(' · differs from the first one', ' · ilkinden farklı')), t('The same number again, so that a reader can also walk the file backwards.', 'Aynı sayı yeniden; okuyucu dosyayı sondan başa doğru da gezebilir.'));
      if (again !== len) B.bad('error');
    }
    return d?.say;
  }
  const time = (o: number, i?: Iface) => {
    const v = stamp(r, o);
    const say = clock(t, v, i);
    B.add(o, 8, 'hdr', t('Timestamp', 'Zaman damgası'), `${v} · ${say}${/^\d/.test(say) ? ' UTC' : ''}`, t('One 64-bit count since 1970, stored as its upper and then its lower half. The unit is microseconds unless if_tsresol says otherwise.', '1970’ten beri geçen süre; 64 bitlik tek bir sayı, önce üst sonra alt yarısı saklanır. if_tsresol başka bir şey demiyorsa birim mikrosaniyedir.'));
    if (!/^\d/.test(say)) B.bad('warn');
  };

  let grouped: { o: number; n: number; packets: number; odd: number; hard: boolean } | null = null;
  const flush = (p: number) => {
    if (!grouped) return;
    B.group(t('More blocks', 'Diğer bloklar'));
    B.add(grouped.o, p - grouped.o, 'dat', t('More blocks', 'Diğer bloklar'), t(`${grouped.n} blocks, ${grouped.packets} packets · ${by(p - grouped.o)}`, `${grouped.n} blok, ${grouped.packets} paket · ${by(p - grouped.o)}`) + (grouped.odd ? t(` · ${grouped.odd} wrong`, ` · ${grouped.odd} tanesi hatalı`) : ''), more(t, t('blocks', 'blok')));
    if (grouped.odd) B.bad(grouped.hard ? 'error' : 'warn');
    grouped = null;
  };
  let p = 0;
  let n = 0;
  let toured = false;
  while (p < L) {
    let type = p + 4 <= L ? r.u32(p) : 0;
    const known = type !== SHB || p + 12 > L || be32(b, p + 8) === BOM || le32(b, p + 8) === BOM;
    if (type === SHB && p + 12 <= L) r = R[le32(b, p + 8) === BOM ? 1 : 0];
    if (p + 12 > L) {
      flush(p);
      B.group(t('Cut block', 'Yarım blok'));
      B.add(p, L - p, 'hdr', t('Cut block', 'Yarım blok'), by(L - p), t('A block has at least 12 bytes; the file ends inside this one.', 'Bir blok en az 12 byte’tır; dosya bunun içinde bitiyor.'));
      B.short(L);
      break;
    }
    const len = r.u32(p + 4);
    n++;
    if (!known || len < 12 || len % 4) {
      flush(p);
      B.group(t('Unreadable block', 'Okunamayan blok'));
      B.add(p, 4, type === SHB ? 'sig' : 'hdr', t('Block type', 'Blok türü'), `${h0(type, 8)} · ${blockName(t, type)}`);
      B.add(p + 4, 4, 'len', t('Block length', 'Blok uzunluğu'), by(len) + (len < 12 ? t(' · a block has at least 12', ' · blok en az 12 byte’tır') : len % 4 ? t(' · not a multiple of 4', ' · 4’ün katı değil') : ''));
      if (known) B.bad('error');
      B.add(p + 8, L - p - 8, 'dat', t('Rest of the file, not readable', 'Dosyanın okunamayan kalanı'), by(L - p - 8), t('Without a right length or byte order the next block cannot be found.', 'Doğru bir uzunluk ya da byte sırası olmadan sonraki blok bulunamaz.'));
      B.bad('error');
      break;
    }
    const whole = p + len <= L;
    const z = whole ? p + len : L;
    const end = whole ? z - 4 : z;
    if (type === SHB) ifs = [];
    if (type === 1 && end - p >= 16) ifs.push(iface(p, end));
    const k = packet(type, p, end);
    if (k) packets++;
    // readers accept such lengths, but they are not right
    const odd = !!k && (k.orig < k.cap || (!!k.i?.snap && k.cap > k.i.snap));
    const fine = whole && r.u32(end) === len && (!k || (!!k.i && k.o + k.cap <= end));
    if (n > MAX_ROWS && whole) {
      grouped ??= { o: p, n: 0, packets: 0, odd: 0, hard: false };
      grouped.n++;
      if (k) grouped.packets++;
      if (!fine || odd) grouped.odd++;
      if (!fine) grouped.hard = true;
    } else if (n > MAX_FULL && fine && !odd) {
      if (n === MAX_FULL + 1) B.group(t(`Blocks from ${n} on`, `${n} numaralı bloktan sonrası`));
      const say = k ? `${type === 3 ? '' : `${clock(t, stamp(r, p + 12), k.i)} · `}${dissect(b, k.o, k.o + k.cap, { link: k.i!.link, whole: k.cap >= k.orig, fcs: 0, deep: false }, t).say}` : blockName(t, type);
      B.add(p, len, 'dat', k ? t(`Packet ${packets}`, `Paket ${packets}`) : t(`Block ${n}`, `Blok ${n}`), `${by(len)} · ${say}`, t(`Only the first ${MAX_FULL} blocks are split into fields.`, `Yalnızca ilk ${MAX_FULL} blok alanlarına ayrılır.`));
    } else {
      const say = show(p, z, len, type, whole, n);
      if (n === 1) {
        B.step(0, 4, t('Read the block type 0A 0D 0D 0A: a section starts.', '0A 0D 0D 0A blok türünü oku: bir bölüm başlıyor.'));
        B.step(8, 4, t('The byte-order magic tells how to read every number of this section.', 'Byte sırası imzası, bu bölümdeki her sayının nasıl okunacağını söyler.'));
        if (z < L) B.step(z, 8, t(`The block length is ${len}: the next block starts that many bytes further.`, `Blok uzunluğu ${len}: sonraki blok bu kadar byte ötede başlar.`));
      }
      if (type === 1 && ifs.length === 1) B.step(p + 8, 2, t('Note the link type and the time unit of this interface.', 'Bu arayüzün bağlantı türünü ve zaman birimini aklında tut.'));
      if (say && !toured) {
        toured = true;
        B.step(k!.o, Math.max(1, Math.min(L, k!.o + k!.cap) - k!.o), `${t('Read the packet', 'Paketi oku')}: ${say}.`);
      }
    }
    p = z;
  }
  flush(Math.min(p, L));
}
