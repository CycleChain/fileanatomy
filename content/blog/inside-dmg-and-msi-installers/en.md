---
title: Inside DMG and MSI installers, byte by byte
description: A DMG is read from a 512-byte koly trailer at its end; an MSI is a Compound File Binary with a 512-byte header, a FAT and a directory of streams.
date: 2026-12-11
tags: dmg, msi, installers, udif, compound file binary, ole2
formats: dmg, msi
---

The two common desktop installer files are read from opposite ends. A macOS `.dmg` is read from the end: its last 512 bytes are a trailer called `koly`. A Windows `.msi` is read from the start: its first 512 bytes are a Compound File Binary header for a small file system of sectors, a FAT and named streams.

The [DMG sample](/dmg/) below is 4,377 bytes and holds a 10 MB disk image. The [MSI sample](/msi/) is 3,584 bytes and holds one database table.

## DMG: the start of the file is not a header

A DMG (UDIF, Universal Disk Image Format) has no magic number at offset 0. The sample starts with compressed data:

```
00000000: 78da 6360 1805 4318 fcfb ff9f 1184 81cc  x.c`..C.........
00000010: 8800 d2b5 87ae 0200 9909 07a2 78da eddd  ............x...
```

`78 DA` is a [zlib](/glossary/zlib/) stream header, and a second one starts at offset 28. They are two compressed chunks of the disk image, and only the end of the file says so.

## The koly trailer: 512 bytes at the very end

The trailer starts at 4,377 − 512 = 3,865 (`0xF19`). It is aligned to the end of the file, not to a [sector](/glossary/sector/).

```
00000f19: 6b6f 6c79 0000 0004 0000 0200 0000 0001  koly............
00000f29: 0000 0000 0000 0000 0000 0000 0000 0000  ................
00000f39: 0000 0000 0000 014b 0000 0000 0000 0000  .......K........
00000f49: 0000 0000 0000 0000 0000 0001 0000 0001  ................
00000f59: 62ab 0202 aac8 412c a901 44a0 185e ffe3  b.....A,..D..^..
00000f69: 0000 0002 0000 0020 713e 5893 0000 0000  ....... q>X.....
```

Its numbers are big-endian (see [endianness](/glossary/endianness/)). The [`koly` signature](/magic/6b-6f-6c-79/) must sit exactly 512 bytes before the end, followed by version 4.

| Offset in trailer | Size | Field | Value in the sample |
|---|---|---|---|
| 0 | 4 | Signature | `koly` |
| 4 | 4 | Version | 4 |
| 32 | 8 | Data fork length | 331 (`0x14B`) |
| 64 | 16 | Segment ID | `62ab0202…185effe3`, a [UUID](/glossary/uuid/) |
| 88 | 128 | Data checksum | `0x713E5893` |
| 216 | 8 | XML offset | `0x14B` (331) |
| 224 | 8 | XML length | 3,534 |
| 360 | 128 | Master checksum | `0x8B4D18D5` |
| 492 | 8 | Sector count | 20,569 |

Both [checksums](/glossary/checksum/) are type 2, a [CRC-32](/glossary/crc-32/), in 128-byte fields. The data checksum covers the data fork, and the master checksum covers the partition checksums.

## Data fork, then XML, then trailer

So bytes 0–330 are the data fork, 331–3,864 the XML property list and 3,865–4,376 the trailer. Under `resource-fork` → `blkx`, the XML has one entry per partition with a base64 `Data` block starting `mish`. That block is the chunk table: a type, first sector, sector count, and offset and length of the compressed bytes. Decoded:

| Partition | Chunk type | Sectors | Compressed bytes |
|---|---|---|---|
| Master Boot Record (MBR : 0) | `0x80000005` zlib | 0 | 28 at offset 0 |
| (DOS_FAT_12 : 1) | `0x80000005` zlib | 1–57 | 303 at offset 28 |
| (DOS_FAT_12 : 1) | `0x00000002` ignored | 58–20,568 | 0 |

Each table ends with a `0xFFFFFFFF` entry. The 20,511 free sectors of the FAT12 volume take no bytes, so 10,531,328 bytes of disk (20,569 × 512) fit in 4,377. Other variants change only the chunk type: `0x80000006` bzip2, `0x80000007` LZFSE, `0x80000008` LZMA.

## MSI: a file system in a file

An MSI is a Compound File Binary (CFB) file, often called OLE2, the container of pre-2007 Office documents:

```
00000000: d0cf 11e0 a1b1 1ae1 0000 0000 0000 0000  ................
00000010: 0000 0000 0000 0000 3e00 0300 feff 0900  ........>.......
00000020: 0600 0000 0000 0000 0000 0000 0100 0000  ................
```

The [signature `D0 CF 11 E0`](/magic/d0-cf-11-e0/) is followed by little-endian fields; the byte order field at offset 28 reads `FE FF`.

| Offset | Size | Field | Value in the sample |
|---|---|---|---|
| 0 | 8 | Signature | `D0 CF 11 E0 A1 B1 1A E1` |
| 26 | 2 | Major version | 3 |
| 28 | 2 | Byte order | `FFFE`, little-endian |
| 30 | 2 | Sector shift | 9, so 512-byte sectors |
| 32 | 2 | Mini sector shift | 6, so 64-byte mini sectors |
| 48 | 4 | First directory sector | 1 |
| 56 | 4 | Mini stream cutoff | 4,096 |
| 60 | 4 | First mini FAT sector | 3 |
| 76 | 436 | DIFAT | 109 slots; the first is 0 |

Sector *n* starts at byte (*n* + 1) × 512, after the header.

## The FAT chains sectors together

Sector 0, at offset 512, is the FAT. Each 4-byte entry names the next sector of a chain:

```
00000200: fdff ffff 0200 0000 feff ffff feff ffff  ................
00000210: 0500 0000 feff ffff ffff ffff ffff ffff  ................
```

`FFFFFFFD` marks the FAT sector itself, `FFFFFFFE` ends a chain and `FFFFFFFF` is free. The directory runs from sector 1 to 2, sector 3 is the mini FAT and sectors 4–5 are the mini stream. Streams under 4,096 bytes live in the mini stream as 64-byte mini sectors, chained by the mini FAT; every stream here does.

## The directory and its encoded names

The directory starts at offset 1,024 with 128-byte entries: a 64-byte UTF-16 name, a type, red-black tree links, a CLSID, a start sector and a size. Entry 0, `Root Entry`, has CLSID `{000C1084-0000-0000-C000-000000000046}`, which marks a Windows Installer database. Entry 2's name does not look like text:

```
00000500: 4048 3f3f 7745 6c44 6a3e b244 2f48 0000  @H??wElDj>.D/H..
```

Windows Installer packs table names into UTF-16 units. `0x4840` stands for `!`, the table marker. A unit from `0x3800` to `0x47FF` holds two characters of a 64-symbol alphabet (`0-9`, `A-Z`, `a-z`, `.`, `_`). For `0x3F3F`, subtract `0x3800` to get `0x73F`: the low six bits, 63, are `_`, the next six, 28, are `S`. The name is `!_StringPool`.

| Entry | Decoded name | Size |
|---|---|---|
| 1 | `[5]SummaryInformation` | 296 |
| 2 | `!_StringPool` | 32 |
| 3 | `!_StringData` | 62 |
| 4 | `!_Tables` | 2 |
| 5 | `!Property` | 8 |

## Tables made of string IDs

`!_StringData` holds every string with no separators:

```
00000b80: 5072 6f70 6572 7479 5661 6c75 6550 726f  PropertyValuePro
00000b90: 6475 6374 4e61 6d65 4669 6c65 2041 6e61  ductNameFile Ana
```

It continues with `tomy`, `ProductVersion`, `1.0.0` and `_Tables`. `!_StringPool` says where to cut: a 4-byte code page, `0x04E4` (1252), then a 2-byte length and 2-byte reference count per string, 7 strings in all. String IDs start at 1. `!Property` stores its table column by column as 2-byte string IDs:

```
00000c00: 0300 0500 0400 0600                      ........
```

Column one reads IDs 3 and 5, column two 4 and 6, giving two rows: `ProductName = File Anatomy` and `ProductVersion = 1.0.0`. `!_Tables` holds ID 1, `Property`.

## Frequently asked questions

### Why does a DMG file have no magic number at the start?

UDIF keeps its header in the 512-byte `koly` trailer at the end. The data fork usually starts at offset 0, so the first bytes are compressed disk data. Check for `koly` 512 bytes before the end instead.

### What is the difference between UDZO, UDBZ and ULFO?

Only the chunk compression differs: zlib (`0x80000005`), bzip2 (`0x80000006`) and LZFSE (`0x80000007`). The trailer and XML layout are the same.

### Is an MSI file the same format as an old .doc file?

Both are Compound File Binary files starting `D0 CF 11 E0 A1 B1 1A E1`. An MSI holds database tables as streams and its root carries the Windows Installer CLSID. A `.doc` holds a Word document instead.

### Why do MSI stream names look like garbage in a hex editor?

Table names pack two characters per UTF-16 unit in `0x3800`–`0x47FF`, after a `0x4840` marker. A plain UTF-16 view shows rare CJK characters. Decoding the 6-bit pairs gives names like `!Property`.

