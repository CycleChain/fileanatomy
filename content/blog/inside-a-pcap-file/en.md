---
title: Inside a PCAP file, one captured packet byte by byte
description: What D4 C3 B2 A1 means, the 24-byte pcap header field by field, one DNS packet followed from Ethernet to its question, and how pcapng differs.
date: 2026-12-26
tags: PCAP, pcapng, Wireshark, tcpdump, network packets
formats: pcap
---

A PCAP file is a list of network packets. It starts with a 24-byte header. After that, each packet has a 16-byte header with its time and size, and then the bytes that were on the network. There is no index and no end marker.

tcpdump and its library libpcap defined the format, and [the description of it](https://datatracker.ietf.org/doc/draft-ietf-opsawg-pcap/) is now an IETF draft. The bytes below are the sample on the [PCAP page](/pcap/): 1,081 bytes, 12 packets. A computer asks DNS for `example.com`, finds the server with ARP and loads a small page over HTTP. All addresses in it are reserved for documentation.

## D4 C3 B2 A1 or A1 B2 C3 D4

Both are the same number, 0xA1B2C3D4. The first four bytes tell how the rest has to be read:

```
00000000: d4c3 b2a1 0200 0400 0000 0000 0000 0000  ................
00000010: 0000 0400 0100 0000 c061 5669 0000 0000  .........aVi....
```

A little-endian machine stores the lowest byte of a number first, so the magic number becomes `D4 C3 B2 A1`. A big-endian machine writes `A1 B2 C3 D4`. A reader compares the bytes and knows the [byte order](/glossary/endianness/) of every other number in the headers.

A second magic number, 0xA1B23C4D, means that the times are in nanoseconds instead of microseconds. So there are four possible starts:

| First bytes | Byte order | Time unit |
| :--- | :--- | :--- |
| D4 C3 B2 A1 | little-endian | microseconds |
| A1 B2 C3 D4 | big-endian | microseconds |
| 4D 3C B2 A1 | little-endian | nanoseconds |
| A1 B2 3C 4D | big-endian | nanoseconds |

## The 24-byte file header

The file header says how to read the packets, but not how many there are:

| Offset | Size | Field | In the sample |
| ---: | ---: | :--- | :--- |
| 0 | 4 | Magic number | [D4 C3 B2 A1](/magic/d4-c3-b2-a1/) |
| 4 | 2 | Major version | 2 |
| 6 | 2 | Minor version | 4 |
| 8 | 4 | Reserved, once the time zone | 0 |
| 12 | 4 | Reserved, once the accuracy of the times | 0 |
| 16 | 4 | SnapLen | 262,144 |
| 20 | 4 | Link type | 1, Ethernet |

SnapLen is the most that is kept of one packet. A capture with a small SnapLen has the headers but not all of the data.

The link type says which header each packet starts with. 1 is Ethernet, 105 is Wi-Fi, 113 and 276 are what Linux gives when it captures on all interfaces, and 101 means that the packet starts with IP.

## The packet header

At offset 0x18 the first packet begins, with 16 bytes that belong to the file and not to the network:

```
00000010: 0000 0400 0100 0000 c061 5669 0000 0000  .........aVi....
00000020: 4700 0000 4700 0000 0200 0000 0053 0200  G...G........S..
```

- `C0 61 56 69` is 1767268800, the seconds since 1970: 1 January 2026, 12:00:00 UTC.
- `00 00 00 00` is the part of the second, here 0 microseconds.
- `47 00 00 00` is the captured length, 71 bytes.
- `47 00 00 00` again is the original length. It would be larger if SnapLen had cut the packet.

The packet fills the next 71 bytes, from 0x28 to 0x6E. The header of packet 2 follows at 0x6F, without padding. This is how a reader gets through the file: read 16 bytes, jump by the captured length, read the next 16.

## One packet, layer by layer

The packet is a DNS query. Four headers stand one behind the other, and each one says what comes next:

```
00000020: 4700 0000 4700 0000 0200 0000 0053 0200  G...G........S..
00000030: 0000 0010 0800 4500 0039 1000 4000 4011  ......E..9..@.@.
00000040: a674 c000 020a c000 0235 cf08 0035 0025  .t.......5...5.%
00000050: c28d 1a2b 0100 0001 0000 0000 0000 0765  ...+...........e
00000060: 7861 6d70 6c65 0363 6f6d 0000 0100 01c0  xample.com......
```

The numbers of these protocols are big-endian inside the packet, whatever the file header says.

**Ethernet, 14 bytes at 0x28.** The destination `02 00 00 00 00 53` and the source `02 00 00 00 00 10` are MAC addresses. The bit 02 in the first byte marks an address that was set locally and not by a maker. `08 00` says that IPv4 follows.

**IPv4, 20 bytes at 0x36.** `45` is version 4 and a header of 5 × 4 bytes. `00 39` is the total length, 57 bytes. `40` is the TTL, 64 hops, and `11` is 17, which means UDP. `A6 74` is a checksum of this header. Then come the addresses: `C0 00 02 0A` is 192.0.2.10 and `C0 00 02 35` is 192.0.2.53.

**UDP, 8 bytes at 0x4A.** `CF 08` is the source port 53000 and `00 35` the destination port 53, where DNS servers listen. `00 25` is the length, 37 bytes with this header.

**DNS, 29 bytes at 0x52.** `1A 2B` is a number that the answer will repeat. `01 00` marks a query, and `00 01` says that there is one question. The name is written in pieces, each with its length in front: 07 `example`, 03 `com`, and a 0 at the end. `00 01 00 01` asks for an address record (A) of the Internet class.

The last byte in the dump, `C0`, already belongs to the time of packet 2.

## A wrong checksum is often no error

Many captures show wrong checksums on outgoing packets. The usual reason is checksum offloading: the system leaves the sum to the network card, and the capture sees the packet before the card does. The [PCAP page](/pcap/) checks the sums of IPv4, TCP, UDP and ICMP and recognises such unfinished values.

## pcap and pcapng

pcapng is the newer format, and Wireshark saves it by default. It is not an extension of pcap. It is a chain of blocks, [described in a draft of its own](https://datatracker.ietf.org/doc/draft-ietf-opsawg-pcapng/):

```
00000000: 0a0d 0d0a 4000 0000 4d3c 2b1a 0100 0000  ....@...M<+.....
```

`0A 0D 0D 0A` is the type of the first block. It reads the same in both directions, so the byte order comes later: `4D 3C 2B 1A` at offset 8 is 0x1A2B3C4D, little-endian. Every block has its length at both ends.

| | pcap | pcapng |
| :--- | :--- | :--- |
| Starts with | D4 C3 B2 A1 and three others | 0A 0D 0D 0A |
| Link types | one for the file | one per interface |
| Time | seconds and a fraction | one 64-bit count, unit per interface |
| Comments, host names, counters | no | yes |
| Decryption keys | no | possible |

## Frequently asked questions

### How do I see what is in a PCAP file?

Open it in Wireshark, or run `tcpdump -nn -r file.pcap`. The [PCAP page](/pcap/) shows which byte belongs to which field. It reads the file in your browser and uploads nothing.

### Can a PCAP file be repaired when it is cut short?

The packets before the break are whole. Only the last one is lost, so a program can save all others to a new file. If a length field in the middle is damaged, the packets behind it are hard to find, because nothing marks where a packet starts.

### Does a PCAP file contain personal data?

Nearly always. It has addresses, times and the names in DNS queries, and the full text of everything that was not encrypted. Do not publish a capture before you have checked it.
