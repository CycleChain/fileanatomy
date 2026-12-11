---
title: Inside DBF, MO and TSM files: three ways to look up
description: A DBF finds a record by arithmetic, a gettext MO file by binary search or a hash table, and an InfluxDB TSM file through an index found from its footer.
date: 2026-12-11
tags: dbf, dbase, mo, gettext, tsm, influxdb, databases, lookup
formats: dbf, mo, tsm
---

A database file has one job beyond storing data: finding it again. [SQLite](/sqlite/) does this with a [B-tree](/glossary/b-tree/): the file is cut into fixed-size [pages](/glossary/page/), and a lookup walks from a root page down to a leaf.

Three smaller files solve the same problem with far less machinery. A dBASE [DBF](/dbf/) table computes where a record is. A gettext [MO](/mo/) catalog sorts its strings and adds a hash table. An InfluxDB [TSM](/tsm/) file packs compressed time blocks and keeps the index at the end. The samples are 202, 342 and 185 bytes.

## DBF: a header, a field array, then fixed-width rows

A DBF file opens with a 32-byte header. All numbers are little-endian (see [endianness](/glossary/endianness/)).

```
00000000: 037e 0c0b 0300 0000 8100 1800 0000 0000  .~..............
```

| Offset | Size | Field | Value in the sample |
|---|---|---|---|
| 0 | 1 | Version | `0x03`, dBASE III, no memo |
| 1 | 3 | Last update | `7E 0C 0B`: 1900 + 126, month 12, day 11, so 2026-12-11 |
| 4 | 4 | Record count | 3 |
| 8 | 2 | Header length | 129 |
| 10 | 2 | Record length | 24 |

After the header comes an array of 32-byte field descriptors, one per column. Each has an 11-byte name padded with zeros, a 1-byte type at offset 11 and a 1-byte length at offset 16. The first one is `NAME`, type `C` (character), length 10:

```
00000020: 4e41 4d45 0000 0000 0000 0043 0000 0000  NAME.......C....
00000030: 0a00 0000 0000 0000 0000 0000 0000 0000  ................
```

The next two, at 64 and 96, are `COUNT` (`N`, numeric, 5) and `DATE` (`D`, date, 8). A `0D` byte at offset 128 ends the array. That makes 32 + 3 × 32 + 1 = 129, the header length.

## DBF lookup is a multiplication

Every record has the same width: a 1-byte deletion flag plus the column lengths, 1 + 10 + 5 + 8 = 24. Record *n* (counting from 1) therefore starts at 129 + (*n* − 1) × 24. No index is needed to reach row 3: 129 + 48 = 177.

```
00000080: 0d20 4279 7465 2020 2020 2020 2020 2034  . Byte         4
00000090: 3232 3032 3631 3231 312a 4e69 6262 6c65  220261211*Nibble
000000a0: 2020 2020 2020 2020 3732 3032 3630 3130          72026010
000000b0: 3120 576f 7264 2020 2020 2020 2020 3132  1 Word        12
000000c0: 3831 3938 3330 3630 371a                 819830607.
```

Every value is ASCII text: `NAME` padded on the right with spaces, `COUNT` on the left, `DATE` as `YYYYMMDD`. Record 1 at 129 reads `Byte`, 42, 2026-12-11; record 2 at 153, `Nibble`, is marked deleted; record 3 at 177 holds `Word`, 128, 1983-06-07.

Deleting a row only changes its first byte to `*` (`2A`). The bytes stay until a "pack" rewrites the file, so deleted rows are often recoverable. The file ends with `1A`, the old DOS end-of-file byte, at offset 201. Finding a row by value, not by number, needs a scan or a separate index file (`.ndx`, `.mdx`).

## MO: two sorted tables and a hash table

A gettext MO file maps original strings to translations. Its 28-byte header is seven 32-bit numbers:

```
00000000: de12 0495 0000 0000 0400 0000 1c00 0000  ................
00000010: 3c00 0000 0500 0000 5c00 0000 0000 0000  <.......\.......
```

| Offset | Field | Value |
|---|---|---|
| 0 | Magic | [`DE 12 04 95`](/magic/de-12-04-95/), read as `0x950412DE` |
| 4 | Revision | 0 |
| 8 | String count | 4 |
| 12 | Original table offset | `0x1C` (28) |
| 16 | Translation table offset | `0x3C` (60) |
| 20 | Hash table size | 5 slots |
| 24 | Hash table offset | `0x5C` (92) |

Each of the two tables holds a length and an offset for every string, 8 bytes per entry. The original strings are sorted by byte value, and entry *i* in the original table matches entry *i* in the translation table:

| Index | Original (offset) | Translation (offset) |
|---|---|---|
| 0 | `""` (`0x70`) | PO header, 170 bytes (`0x8B`) |
| 1 | `Hello` (`0x71`) | `Merhaba` (`0x136`) |
| 2 | `Open file` (`0x77`) | `Dosya aç` (`0x13E`) |
| 3 | `Thank you` (`0x81`) | `Teşekkürler` (`0x148`) |

The lengths do not count the [null terminator](/glossary/null-terminator/), but every string has one. `Teşekkürler` is 11 characters and 13 bytes, because `ş` and `ü` take two bytes each in UTF-8. The charset comes from the translation of the empty string: the PO header, which holds `Content-Type: text/plain; charset=UTF-8`.

## MO lookup: binary search or hash

Because the originals are sorted, a reader can binary search the original table. The hash table at offset 92 is faster. Its five slots hold 1, 3, 4, 2 and 0: a string index plus 1, or 0 for empty.

The hash function is the classic PJW hash. The start slot is the hash modulo 5 and the step is 1 + hash modulo 3. `Thank you` hashes to 139,273,861: start slot 1, step 2. Slot 1 holds `Open file`, slot 3 holds `Hello`, slot 0 holds `""`, so it lands in slot 2 after four probes. Every probe compares the strings.

## TSM: blocks first, index last

An InfluxDB TSM file stores time series. The header is only 5 bytes: [`16 D1 16 D1`](/magic/16-d1-16-d1/) and version 1. Numbers are big-endian.

```
00000000: 16d1 16d1 01f6 e256 5500 0b2a 1886 7251  .......VU..*..rQ
00000010: edfa 0000 0104 1040 2900 0000 0000 006e  .......@)......n
```

Each block starts with a [CRC-32](/glossary/crc-32/) of its data (`0xF6E25655` here), then a type byte (0 = float), a [varint](/glossary/varint/) length of the timestamps (11), the timestamps and the values. The timestamps are compressed with run-length encoding, because the points are evenly spaced:

| Offset | Field | Value |
|---|---|---|
| 11 | Encoding | `0x2A`: RLE, scale 10^10 ns |
| 12 | First timestamp | `0x18867251EDFA0000` ns, 2026-01-01T00:00:00Z |
| 20 | Interval | 1 × 10^10 ns = 10 s |
| 21 | Count | 4 |
| 22 | Value encoding | `0x10`: Gorilla XOR floats, then 23 bytes |

The second block, at offset 46, holds five integers 60 s apart with RLE values.

## The TSM index is found from the footer

The last 8 bytes are the footer: the offset of the index.

```
000000b0: 1c00 0000 0000 0000 4a                   ........J
```

`0x4A` is 74. From there, one index entry per series key, sorted by key:

| Field | `cpu,host=a#!~#usage` | `mem,host=a#!~#used` |
|---|---|---|
| Type | 0 (float) | 1 (integer) |
| Min time | 2026-01-01T00:00:00Z | 2026-01-01T00:00:00Z |
| Max time | 2026-01-01T00:00:30Z | 2026-01-01T00:04:00Z |
| Block offset | 5 | 46 |
| Block size | 41 | 28 |

The key is the series key (measurement and tags), then `#!~#` and the field. A query binary searches the keys, then reads only the blocks whose min and max times overlap its range.

## Three answers to one question

| | DBF | MO | TSM | SQLite |
|---|---|---|---|---|
| Lookup by | row number | string | key and time | key |
| Method | offset arithmetic | binary search or hash | sorted index, then block | B-tree pages |
| Index at | none (separate file) | start | end | spread over pages |

## Frequently asked questions

### Why does a DBF file have no magic number?

dBASE never defined one. The first byte is a version, such as `0x03` for dBASE III without memo, and the next three are a date.

### How does gettext know whether an MO file is big-endian?

From the magic number. Read as a little-endian number, `DE 12 04 95` is `0x950412DE`. A big-endian file stores `95 04 12 DE`, which a little-endian read turns into `0xDE120495`; gettext then swaps the byte order of every header and table value.

### Why is the TSM index at the end of the file?

The writer streams the compressed blocks first and only then knows their offsets. It writes the index after them and puts the index offset in the last 8 bytes. ZIP does the same with its [central directory](/glossary/central-directory/).
