---
title: Doom WAD, Quake PAK and other early game archives
description: Four 1990s game archives and how each finds its files: a WAD directory at the end, a Quake PACK directory, a Dune II name list, a Heroes II hash table.
date: 2026-12-11
tags: wad, pak, agg, doom, quake, dune ii, heroes of might and magic, game archives
formats: wad, quakepak, dune2pak, agg
---

A 1990s game shipped its data as a few large archives, and each archive answers one question: given a name, where are the bytes? Doom's WAD and Quake's PAK point from a 12-byte header to a directory after the data. Dune II's PAK has no header and starts with its list of offsets and names. Heroes of Might and Magic II's AGG keeps a hash per file at the start and the names at the very end.

Every sample below was written byte by byte for this site, and none of the four formats compresses anything.

## Doom WAD: a header that points to the end

A [Doom WAD](/wad/) starts with four ASCII letters, then a lump count and a directory offset, both 32-bit [little-endian](/glossary/endianness/):

```
00000000: 5057 4144 0600 0000 fa00 0000 4000 4000  PWAD........@.@.
```

The sample holds 6 lumps and its directory starts at `0xFA` (250). The [signature `PWAD`](/magic/50-57-41-44/) marks a patch WAD, an add-on such as a user-made map. The game's own data file says `IWAD`; the engine loads it first, and a PWAD lump replaces the IWAD lump of the same name.

The lumps start at offset 12 with no headers of their own, and the directory follows the last lump. Each entry is 16 bytes: a 4-byte offset, a 4-byte size and an 8-byte name padded with zero bytes:

```
000000f0: 3031 0000 a000 0000 0000 0c00 0000 0000  01..............
00000100: 0000 4d41 5030 3100 0000 0c00 0000 1400  ..MAP01.........
00000110: 0000 5448 494e 4753 0000 2000 0000 3800  ..THINGS.. ...8.
00000120: 0000 4c49 4e45 4445 4653 5800 0000 7800  ..LINEDEFSX...x.
```

The six entries fill 250 to 345, the end of the 346-byte file:

| Lump | Offset | Size |
|---|---|---|
| `MAP01` | `0xC` | 0 |
| `THINGS` | `0xC` | 20 |
| `LINEDEFS` | `0x20` | 56 |
| `SIDEDEFS` | `0x58` | 120 |
| `VERTEXES` | `0xD0` | 16 |
| `SECTORS` | `0xE0` | 26 |

`MAP01` has size 0. It is a marker: a name with no data, and the lumps after it belong to that map. `LINEDEFS` fills all 8 name bytes, so a reader must stop at 8 bytes, not at a [null terminator](/glossary/null-terminator/).

Each lump is an array of fixed-size records. `THINGS` holds two 10-byte things: player 1 start at (64, 64), and type 2014, a health bonus, at (192, 192) with flags `0xC`, skill 4-5 and ambush. Four 4-byte vertices draw a 256 by 256 square, joined by four 14-byte linedefs; the 26-byte sector has a floor at 0 and a ceiling at 128. A playable map also needs `SEGS`, `SSECTORS`, `NODES`, `REJECT` and `BLOCKMAP`, which a node builder computes.

## Quake PAK: the same plan with paths

Quake (1996) kept the plan and made the names longer. A [Quake PAK](/quakepak/) header is also 12 bytes:

```
00000000: 5041 434b 8500 0000 c000 0000 5361 6d70  PACK........Samp
```

After the magic [`PACK`](/magic/50-41-43-4b/) come the directory offset, `0x85` (133), and the directory length, 192 bytes. There is no file count: 192 / 64 = 3 entries. Each entry is a 56-byte path, then a 4-byte offset and a 4-byte size:

```
00000080: 5041 4b22 0a70 726f 6773 2f72 6561 646d  PAK".progs/readm
00000090: 652e 7478 7400 0000 0000 0000 0000 0000  e.txt...........
```

Entry 0 starts at 133 with `progs/readme.txt`, zero-padded to 56 bytes; its offset at 189 is `0x0C` and its size at 193 is 47. Entries 1 and 2 are `maps/test.ent` and `scripts/hello.cfg`. The three files fill 12 to 132, back to back, and the directory fills 133 to 324. The game asks for files by these paths, so a mod's PAK can replace a file of the base game by storing the same path.

## Dune II PAK: the list is the file's start

Westwood's Dune II (1992) uses a simpler [PAK](/dune2pak/): no magic number, no count, no header. The file starts with a table of entries, each a 4-byte offset and a zero-ended DOS 8.3 name:

```
00000000: 3000 0000 5445 5354 2e56 4f43 0061 0000  0...TEST.VOC.a..
00000010: 0052 4541 444d 452e 5458 5400 8800 0000  .README.TXT.....
00000020: 5041 4c45 5454 452e 5041 4c00 0000 0000  PALETTE.PAL.....
```

| Offset | Field | Value in the sample |
|---|---|---|
| 0 | File 1 offset | `0x30` (48) |
| 4 | File 1 name | `TEST.VOC` |
| 13 | File 2 offset | `0x61` (97) |
| 17 | File 2 name | `README.TXT` |
| 28 | File 3 offset | `0x88` (136) |
| 32 | File 3 name | `PALETTE.PAL` |
| 44 | End of table | 0 |

Names differ in length, so entries do too: 13, 15 and 16 bytes. An offset of 0 ends the table; some writers put the archive size there instead. No sizes are stored: a file runs to the next offset, the last one to the end. `TEST.VOC` is 97 − 48 = 49 bytes, `README.TXT` 39 and `PALETTE.PAL` 184 − 136 = 48.

With no magic number, the parser recognizes the format by its layout: the first offset, 48, is also the table length, the offsets rise and every name is a valid 8.3 name. The files keep their own formats: `TEST.VOC` starts with `Creative Voice File`, and `PALETTE.PAL` holds 16 three-byte colors, each value 63 or less, as VGA palettes use.

## Heroes II AGG: hashes first, names last

Heroes of Might and Magic II keeps its data in an [AGG](/agg/) archive: a 2-byte file count, then a 12-byte entry per file with a name hash, an offset and a size.

```
00000000: 0300 58b9 6692 2600 0000 1900 0000 3d56  ..X.f.&.......=V
00000010: 1f4a 3f00 0000 1000 0000 12a4 2b4a 4f00  .J?.........+JO.
00000020: 0000 0c00 0000 4669 6c65 2041 6e61 746f  ......File Anato
```

| Entry | Name hash | Offset | Size |
|---|---|---|---|
| 1 | `0x9266B958` | `0x26` | 25 |
| 2 | `0x4A1F563D` | `0x3F` | 16 |
| 3 | `0x4A2BA412` | `0x4F` | 12 |

The table ends at 2 + 3 × 12 = 38 (`0x26`), where the first file starts, and the files fill 38 to 90. The names come last, 15 bytes each, in table order:

```
00000050: 1428 3c50 6478 8ca0 b4c8 dc52 4541 444d  .(<Pdx.....READM
00000060: 452e 5458 5400 0000 0000 4752 4944 2e42  E.TXT.....GRID.B
00000070: 494e 0000 0000 0000 0052 414d 502e 4249  IN.......RAMP.BI
00000080: 4e00 0000 0000 0000                      N.......
```

The name block starts at 136 − 3 × 15 = 91 (`0x5B`). Each slot is a 13-byte zero-ended name and 2 bytes that readers skip, 0 in the sample.

The hash is the file's ID in the table; the fheroes2 engine recomputes it from each name and rejects the archive when one does not match. The function reads the name from its last character to its first, upper-casing each one. At each step it rotates the 32-bit hash left by 5, then adds a running sum of the characters and the character itself. `README.TXT` gives `0x9266B958`, the first value in the table, and `readme.txt` gives the same hash.

## Four ways to find a file

WAD and Quake PAK work like a ZIP [central directory](/glossary/central-directory/): the index is written last, so files can be added and the index rewritten (see [why ZIP is read from the end](/blog/why-zip-is-read-from-the-end/)). Dune II and AGG put the [offset table](/glossary/offset-table/) first and carry no magic number, so a reader checks the whole layout before it accepts a file.

## Frequently asked questions

### Why does a WAD file keep its directory at the end?

The header holds the directory offset, so the directory can be anywhere. Writing it last lets a tool append lumps without moving existing data.

### What is the difference between an IWAD and a PWAD?

The layout is the same; only the four-byte magic differs. `IWAD` marks the game's complete data file. `PWAD` marks an add-on whose lumps replace lumps of the same name.

### How do you tell a Dune II PAK from a Quake PAK?

A Quake PAK starts with `PACK`. A Dune II PAK starts with a 32-bit offset equal to its table length, then an 8.3 name such as `TEST.VOC`.

### Why does an AGG archive store name hashes?

The hash is the file's ID: a 32-bit number is quicker to compare than a name, and the fheroes2 engine checks every hash against its name before it trusts the archive. The names, stored at the end, let tools list the files.
