---
title: Inside Fallout, FTL and Saints Row 2 game archives
description: Fallout 1 DAT is a big-endian tree at the start, Fallout 2 DAT is read from an 8-byte footer, FTL has an index with empty slots, VPP_PC aligns to 2048.
date: 2026-12-11
tags: game archives, fallout, ftl, saints row 2, vpp, dat
formats: fallout1dat, fallout2dat, ftldat, vpp
---

Fallout's two `.dat` versions put the directory at opposite ends, FTL's `.dat` keeps an index of offsets, and Saints Row 2's `.vpp_pc` aligns every block to 2048 bytes. The three `.dat` formats have no [magic number](/glossary/magic-number/), so a reader can only check that the structure holds together.

The samples, written byte by byte for this site, are [Fallout 1 DAT](/fallout1dat/) (194 bytes), [Fallout 2 DAT](/fallout2dat/) (254), [FTL DAT](/ftldat/) (332) and [VPP_PC](/vpp/) (10,240).

## Fallout 1: a big-endian directory tree at the start

Fallout (1997) stores every number big-endian (see [endianness](/glossary/endianness/)). A 16-byte header leads straight into the directory names:

```
00000000: 0000 0002 0000 000a 0000 0000 6955 b900  ............iU..
00000010: 012e 0454 4558 5400 0000 0100 0000 0a00  ...TEXT.........
```

| Offset | Size | Field | Value in the sample |
|---|---|---|---|
| 0 | 4 | Directory count | 2 |
| 4 | 4 | Unknown 1 | `0xA` |
| 8 | 4 | Unknown 2 | 0 |
| 12 | 4 | Timestamp | `0x6955B900`, 2026-01-01 00:00:00 UTC |

Each name is a length byte and the text: `01 2E` is ".", the archive root, and `04 54 45 58 54` is `TEXT`. The game ignores the [Unix timestamp](/glossary/unix-timestamp/).

One block per directory follows, in the order of the names. Each block has a 16-byte header: file count, `0xA`, `0x10` and the timestamp again. `0x10` is the size of the four 32-bit numbers in each file entry. The root block starts at 0x17 and lists one file:

```
00000020: 0000 1069 55b9 000a 5245 4144 4d45 2e54  ...iU...README.T
00000030: 5854 0000 0020 0000 0086 0000 001d 0000  XT... ..........
```

After the length byte `0A` and the name `README.TXT`, the entry starts at 0x32:

| Offset | Field | Value |
|---|---|---|
| 0x32 | Attributes | `0x20`, plain |
| 0x36 | Offset | `0x86` |
| 0x3A | Original size | 29 bytes |
| 0x3E | Packed size | 0 |

Bits 4–7 of the attributes give the storage mode: `0x20` plain bytes, `0x40` LZSS blocks, and `0x10` or a zero word one LZSS stream. The `TEXT` block at 0x42 lists `HELLO.TXT` (12 bytes at `0xA3`) and `NOTES.TXT` (19 bytes at `0xAF`). The tree ends at 0x86, where the three files' data begins. A reader walks the tree from byte 0 and joins the directory and file names, so the second file is `TEXT\HELLO.TXT`.

## Fallout 2: data first, footer last

Fallout 2 (1998) turned the layout around and switched to little-endian. File data starts at byte 0, and the only fixed place is the end. The last 8 bytes are a footer:

```
000000f0: 0000 8600 0000 6000 0000 fe00 0000       ......`.......
```

At 0xF6 the tree size reads `60 00 00 00`, 96 bytes. At 0xFA the archive size reads `FE 00 00 00`, 254 bytes, and it must equal the file length. The tree starts 96 bytes before the footer: 254 − 8 − 96 = 150, or 0x96. Like [a ZIP](/blog/why-zip-is-read-from-the-end/), the archive is read from the end.

```
00000090: 0a0b 0c0d 0e0f 0300 0000 0f00 0000 5445  ..............TE
000000a0: 5854 5c52 4541 444d 452e 5458 5400 4f00  XT\README.TXT.O.
```

The tree is a flat list. A file count of 3 sits at 0x96. Each entry is a 32-bit name length, the full backslash path, a 1-byte compressed flag and three 32-bit values:

| Path | Flag | Unpacked | Packed | Data offset |
|---|---|---|---|---|
| `TEXT\README.TXT` | 0, stored | 79 | 79 | `0x0` |
| `DATA\NOTES.TXT` | 1, zlib | 270 | 55 | `0x4F` |
| `ART\TINY.BIN` | 0, stored | 16 | 16 | `0x86` |

The compressed file is a whole [zlib](/glossary/zlib/) stream: `78 DA` at 0x4F (deflate, 32 KiB window, level 3), 49 bytes of [deflate](/glossary/deflate/) data, then an [Adler-32](/glossary/adler-32/) of `0x81C060EB` at 0x82.

## FTL: an index of offsets with empty slots

FTL: Faster Than Light (2012) used a simpler little-endian archive for `data.dat` and `resource.dat` up to version 1.5: a slot count, an index of 32-bit offsets, then the entries.

```
00000000: 0400 0000 1400 0000 af00 0000 0000 0000  ................
00000010: f700 0000 8400 0000 0f00 0000 6461 7461  ............data
```

| Offset | Field | Value |
|---|---|---|
| 0 | Index size | 4 slots |
| 4 | Slot 0 | `0x14`, `data/sample.xml` |
| 8 | Slot 1 | `0xAF`, `data/notes.txt` |
| 12 | Slot 2 | 0, empty |
| 16 | Slot 3 | `0xF7`, `data/config.xml` |

A slot of 0 is empty. Spare slots let a tool add a file without moving the data after the index. Each entry is a data size, a path length, the forward-slash path with no [null terminator](/glossary/null-terminator/), then the raw bytes. At 0x14 the data size is `84 00 00 00`, 132 bytes, and the path length `0F 00 00 00`, 15 bytes. The XML starts at 0x2B, and 0x2B + 132 = 0xAF, the next entry.

Nothing is compressed. FTL 1.6.1 replaced this layout with a package format that starts with `PKG`.

## Saints Row 2: a 2048-byte aligned VPP package

Saints Row 2 on PC uses Volition's packfile version 4, and it does have a magic number: [`CE 0A 89 51`](/magic/ce-0a-89-51/), the value `0x51890ACE` stored little-endian, then version 4.

```
00000000: ce0a 8951 0400 0000 7361 6d70 6c65 2e76  ...Q....sample.v
```

The name `sample.vpp_pc` fills a 65-byte field, an empty 256-byte path field follows at 0x49, and 3 bytes of [padding](/glossary/padding/) put the numbers at 0x14C:

```
00000150: 0000 0000 0200 0000 0028 0000 3800 0000  .........(..8...
00000160: 1000 0000 0900 0000 4d00 0000 ffff ffff  ........M.......
```

| Offset | Field | Value |
|---|---|---|
| 0x14C | Flags | 0, stored |
| 0x154 | File count | 2 |
| 0x158 | Package size | 10,240 bytes |
| 0x15C | Directory size | 56 bytes |
| 0x160 | File names size | 16 bytes |
| 0x164 | Extensions size | 9 bytes |
| 0x168 | Uncompressed data size | 77 bytes |
| 0x16C | Compressed data size | `0xFFFFFFFF`, not compressed |

The header ends at 0x17C, and 1,668 zero bytes pad it to 2048. Every block starts on a 2048-byte boundary, one DVD [sector](/glossary/sector/) (see [alignment](/glossary/alignment/)), so the blocks sit at 0x800, 0x1000, 0x1800 and 0x2000. The directory at 0x800 holds 28-byte entries; the second starts at 0x81C:

```
00000810: 1d00 0000 ffff ffff 0000 0000 0700 0000  ................
00000820: 0400 0000 0000 0000 2000 0000 2d00 0000  ........ ...-...
```

Name offset 7, extension offset 4, data offset `0x20`, size 45 bytes, and a compressed size of `0xFFFFFFFF` for a stored file. Names and extensions sit in two pools of NUL-terminated strings:

```
00001000: 7265 6164 6d65 0073 6574 7469 6e67 7300  readme.settings.
00001800: 7478 7400 7874 626c 0000 0000 0000 0000  txt.xtbl........
```

Offset 7 in the first pool is `settings` and offset 4 in the second is `xtbl`: the file is `settings.xtbl`. In the data block at 0x2000, `readme.txt` takes 29 bytes, 3 bytes of padding follow, and `settings.xtbl` starts at 0x20. The 77-byte data size counts that padding. When bits 0 and 1 of the flags are both set, the data block is one zlib stream instead, and the directory offsets point into the unpacked bytes.

## Frequently asked questions

### How can a .dat file be identified without a magic number?

By checking that its structure is consistent. A Fallout 2 DAT ends with its own file length. A Fallout 1 DAT starts with a small directory count and printable names. In an FTL DAT, every non-zero slot points past the index to an entry with a readable path.

### Why does Fallout 2 put its directory at the end?

The packer can write all file data in one pass, then append the directory once every offset and size is known. A reader needs only the last 8 bytes to find it.

### Why is a two-file VPP_PC package 10 KB?

Its five blocks, header, directory, names, extensions and data, each start on a 2048-byte boundary and are padded with zeros. So 77 bytes of file data take 10,240 bytes.
