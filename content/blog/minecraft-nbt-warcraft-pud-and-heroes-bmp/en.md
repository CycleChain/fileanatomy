---
title: Game data: Minecraft NBT, Warcraft II PUD, Heroes BMP
description: Minecraft's named binary tags, a Warcraft II map built from tagged sections and a Heroes II image with a 6-byte header, compared with Windows BMP and RIFF.
date: 2026-12-11
updated: 2026-12-22
tags: nbt, minecraft, pud, warcraft ii, heroes of might and magic, bmp, riff, game files
formats: nbt, pud, homm2bmp, bmp, wav
---

Not every game file is an archive. Some small files have one job: a world, a map, a picture. They show three ways to say what the next bytes mean.

A Minecraft [NBT](/nbt/) file names every value and states its type. A Warcraft II [PUD](/pud/) map is a chain of sections, each with a 4-character name and a length. A Heroes of Might and Magic II [BMP](/homm2bmp/) image has a 6-byte header and nothing else. The samples are 310, 7,512 and 38 bytes, all written for this project.

## NBT: every value has a type and a name

An NBT tag is a type byte, a 16-bit name length, the name, then the payload. Java edition stores every number [big-endian](/glossary/endianness/), as in this sample; Bedrock edition stores the same tags little-endian. The file is one root tag, always a compound (type 10).

```
00000000: 0a00 000a 0004 4461 7461 0800 094c 6576  ......Data...Lev
00000010: 656c 4e61 6d65 000b 6865 6c6c 6f20 776f  elName..hello wo
00000020: 726c 6403 0007 7665 7273 696f 6e00 004a  rld...version..J
```

| Offset | Bytes | Meaning |
|---|---|---|
| 0 | `0A 00 00` | Root `TAG_Compound` with an empty name |
| 3 | `0A 00 04` | `TAG_Compound` named `Data` (4 bytes) |
| 10 | `08 00 09` | `TAG_String` named `LevelName` |
| 22 | `00 0B` | String length 11: `hello world` |
| 35 | `03 00 07` | `TAG_Int` named `version` |
| 45 | `00 00 4A BD` | 19133 |

The string has no [null terminator](/glossary/null-terminator/): its length comes first. The type byte decides the payload size, 1 byte for `TAG_Byte`, 2 for `TAG_Short`, 4 for `TAG_Int`, 8 for `TAG_Long`.

Of the 13 type ids, 0 is `TAG_End`, 1 to 6 are numbers, 7, 11 and 12 arrays, 8 a string, 9 a list and 10 a compound.

## Lists drop the names, End closes the compound

A list states one element type and a count, so its elements carry no type byte and no name. Here is the list `Pos` at offset 200:

```
000000c0: ffff ffff ffff fffb 0900 0350 6f73 0600  ...........Pos..
000000d0: 0000 033f e000 0000 0000 0040 5000 0000  ...?.......@P...
000000e0: 0000 00c0 2880 0000 0000 0009 0004 5461  ....(.........Ta
```

After the end of the `Seeds` array (−5) come `09` (list), `00 03`, `Pos`, element type `06` (`TAG_Double`) and a 32-bit count of 3. Then three doubles, 24 bytes: 0.5, 64 and −12.25.

A compound has no count. It holds tags until a `TAG_End`, a single zero byte. The sample nests three levels: one element of the `Inventory` list, `Data` and the root. So it ends with three zeros:

```
00000130: 6f6e 6500 0000                           one...
```

`one` closes the string `example:stone`. The zeros at offsets 307, 308 and 309 close the three compounds. Nothing states a compound's size, so skipping one means walking all its children. The `level.dat` of a Java edition world is [gzip](/gzip/) compressed and starts `1F 8B`, not `0A`; on this site it opens as gzip, and Open in the Contents tab shows the NBT. In Bedrock edition it is not compressed, but 8 bytes with a version and a length come before the `0A`. Chunks are NBT too: [inside a region file](/blog/inside-a-minecraft-region-file/).

## PUD: a chain of named sections

A Warcraft II map has no file header, only sections: a 4-character name, a 32-bit little-endian length, then that many bytes. The names work like a [FourCC](/glossary/fourcc/). Short names end with a space, as in `VER ` and `DIM `.

```
00000000: 5459 5045 1000 0000 5741 5232 204d 4150  TYPE....WAR2 MAP
00000010: 0000 0aff 2a3b 4c5d 5645 5220 0200 0000  ....*;L]VER ....
00000020: 1100 4445 5343 2000 0000 5379 6e74 6865  ..DESC ...Synthe
```

| Offset | Section | Length | Content |
|---|---|---|---|
| 0 | `TYPE` | 16 | `WAR2 MAP` padded to 10 bytes, `0A FF`, ID tag `0x5D4C3B2A` |
| 24 | `VER ` | 2 | 17, the original game; the expansion writes 19 |
| 34 | `DESC` | 32 | `Synthetic 32x32 test map` |
| 74 | `OWNR` | 16 | One controller byte per player slot |
| 98 | `ERA ` | 2 | 0, forest |
| 108 | `DIM ` | 4 | 32 × 32 tiles |

Unlike an NBT type, a section name says nothing about the layout inside: the reader must know that `DIM ` holds two 16-bit words.

## Sixteen slots, then the tile map

The per-player sections all have 16 entries: players 1 to 8, seven unused slots and the neutral player last. `OWNR` starts `05 04 03`: human, computer, nobody. `SIDE` at offset 120 holds the races:

```
00000080: 0001 0000 0000 0000 0000 0000 0000 0002  ................
00000090: 5347 4c44 2000 0000 d007 d007 0000 0000  SGLD ...........
```

Player 1 is human (0), player 2 orc (1), the last slot neutral (2). `SGLD` holds 16 words of starting gold: `D0 07` is 2000 for players 1 and 2, other slots hold 0. `SLBR` and `SOIL` give them 1000 lumber and 500 oil.

`MTXM` at offset 288 is the tile map: 2,048 bytes, one 16-bit tile number for each of the 32 × 32 tiles, row by row. `SQM `, `OILM` and `REGM` repeat the grid with movement flags, oil and regions. The last section places the units:

```
00001d40: 554e 4954 1000 0000 0400 0400 5e00 0000  UNIT........^...
00001d50: 1a00 1a00 5c0f 0400                      ....\...
```

Each unit is 8 bytes: X and Y, a type, an owner and a 16-bit value. `5E` at (4, 4) is a human start location for player 1. `5C` at (26, 26) is a gold mine owned by slot 15, the neutral player. Its value 4 means 4 × 2500 = 10000 gold. The file ends there, at 7,512 bytes; nothing else marks the end.

## Heroes II BMP: six bytes, then pixels

Heroes II images live in the game's [AGG archive](/agg/) under a `.bmp` extension, but they are not Windows bitmaps:

```
00000000: 2100 0800 0400 0202 0000 0000 0000 0201  !...............
00000010: 0200 0000 0000 0201 0102 0000 0000 0202  ................
00000020: 0202 0200 0000                           ......
```

Three little-endian words: the magic [`21 00`](/magic/21-00/), width 8 and height 4. Then 32 pixel bytes, top row first, drawing a small arrow. The images stored this way are the game's black-and-white cursors, and the [fheroes2](https://github.com/ihhub/fheroes2) engine reads each byte as a code: `01` white, `02` black, anything else transparent. The palette lives in a separate entry. The size must be exactly 6 + 8 × 4 = 38, the only real check.

## Against Windows BMP and RIFF

A Windows [BMP](/bmp/) needs far more header for a 5 × 3, 8-bit image:

```
00000000: 424d 5e00 0000 0000 0000 4600 0000 2800  BM^.......F...(.
00000010: 0000 0500 0000 0300 0000 0100 0800 0000  ................
```

[`BM`](/magic/42-4d/), the file size 94, the pixel offset 70, then a 40-byte info header with width 5, height 3, 1 plane and 8 bits. A 4-entry palette follows. Each 5-byte row is padded to 8 bytes, and a positive height puts the bottom row first.

PUD sections look most like [RIFF](/glossary/riff/) [chunks](/glossary/chunk/). A [WAV](/wav/) file opens like this:

```
00000000: 5249 4646 7c03 0000 5741 5645 666d 7420  RIFF|...WAVEfmt 
```

Same name and length layout, but RIFF adds an outer chunk: [`RIFF`](/magic/52-49-46-46/), the size of everything after it (892), and a form type, `WAVE`. It also pads odd-sized chunks to an even length. PUD has no wrapper: the first section is the signature, and the end of the file ends the chain.

| | NBT | PUD | Heroes II BMP | Windows BMP | RIFF |
|---|---|---|---|---|---|
| Byte order | big-endian (Java), little-endian (Bedrock) | little-endian | little-endian | little-endian | little-endian |
| Structure | tree of named tags | flat chain of sections | 6-byte header, pixels | fixed headers, palette, pixels | nested chunks |
| Size of a part | implied by type, or walk | length field | width × height | header fields | length field |

## Frequently asked questions

### Why are there three zero bytes at the end of the NBT sample?

The last tag sits inside three compounds: an `Inventory` element, `Data` and the root. Each closes with a `TAG_End` byte, `00`.

### Is a PUD file a RIFF file?

No. The sections share the RIFF chunk layout, but there is no `RIFF` header, total size or form type. The file starts with `TYPE` and the text `WAR2 MAP`.

### How does a reader skip an unknown PUD section?

It reads the 4-byte length after the name and jumps ahead. So a reader that only knows `ERA ` can still step over `ERAX`, the optional tileset section that game version 1.33 reads instead of `ERA `.
