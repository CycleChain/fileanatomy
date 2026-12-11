---
title: Heaps PAK, Allegro DAT and Gran Turismo VOL, byte by byte
description: Three game archives tied to one engine or console: Heaps.io's PAK file tree, Allegro 4's datafile with property chunks, and Gran Turismo's GTFS volume.
date: 2026-12-11
tags: game archives, heaps, allegro, gran turismo, pak, dat, vol, gtfs
formats: heapspak, allegro, gtvol
---

An archive tied to one engine or console is shaped by its reader. A Heaps `.pak` is a file tree written for the Haxe engine's resource loader. An Allegro 4 `.dat` is a list of typed objects, each carrying name tags, written by the grabber tool. A Gran Turismo `.vol` is a volume cut into 2048-byte blocks, the data sector size of the PlayStation CD it shipped on.

The samples below were built for this site: a 119-byte [Heaps PAK](/heapspak/), a 115-byte [Allegro DAT](/allegro/) and an 8,192-byte [Gran Turismo VOL](/gtvol/).

## Heaps PAK: a header, a tree, then DATA

Heaps pak numbers are little-endian (see [endianness](/glossary/endianness/)). The [`PAK` signature](/magic/50-41-4b/) has three letters, not four; a Quake PAK starts with `PACK`.

```
00000000: 5041 4b00 4e00 0000 2900 0000 0001 0200  PAK.N...).......
```

Offset 3 is the version, 0. Offset 4 holds the header size, 78 (`0x4E`), and offset 8 the data size, 41 (`0x29`). The header size counts everything before the first data byte: these 12 bytes, the file tree and the 4-byte `DATA` marker. The file is 78 + 41 = 119 bytes.

## The file tree

The tree starts at offset 12 with the root entry. Every entry has a 1-byte name length, the name and a [flags](/glossary/flags/) byte. Bit 0 marks a directory, which is followed by a 4-byte child count. The root has an empty name, flags `0x01` and 2 children:

```
00000010: 0000 0474 6578 7401 0100 0000 0968 656c  ...text......hel
00000020: 6c6f 2e74 7874 0000 0000 0019 0000 008d  lo.txt..........
00000030: 0853 7309 7469 6c65 732e 6269 6e00 1900  .Ss.tiles.bin...
00000040: 0000 1000 0000 f907 382d 4441 5441 4865  ........8-DATAHe
```

The first child is `text` at offset 18, a directory with one child, `hello.txt`. A file entry with flags `0x00` stores a 4-byte data position, a 4-byte size and a 4-byte [Adler-32](/glossary/adler-32/) [checksum](/glossary/checksum/):

| Entry | Offset | Flags | Position | Size | Adler-32 |
|---|---|---|---|---|---|
| `text/hello.txt` | 28 | `0x00` file | 0 | 25 | `0x7353088D` |
| `tiles.bin` | 51 | `0x00` file | 25 | 16 | `0x2D3807F9` |

Both checksums match the files' bytes. Bit 1 of the flags would make the position a 64-bit double instead of a 32-bit integer, for paks too large for 32-bit positions.

## DATA, and positions counted from the header

`DATA` sits at offset 74, just before offset 78 that the header size names. Positions count from offset 78, not from the start of the file: `hello.txt` at position 0 starts at offset 78 with `Hello from File Anatomy!` and a newline, and `tiles.bin` at position 25 starts at offset 103:

```
00000060: 6174 6f6d 7921 0a00 1122 3344 5566 7788  atomy!..."3DUfw.
00000070: 99aa bbcc ddee ff                        .......
```

Nothing is compressed. With the builder's [alignment](/glossary/alignment/) option, zero [padding](/glossary/padding/) before `DATA` rounds the header size up, and padding follows each file.

## Allegro DAT: a packfile around a list of objects

Allegro 4 reads a datafile through its packfile layer, so the first 4 bytes say whether the rest is compressed. Every number is big-endian.

```
00000000: 736c 682e 414c 4c2e 0000 0002 7072 6f70  slh.ALL.....prop
00000010: 4e41 4d45 0000 0004 4e4f 5445 4441 5441  NAME....NOTEDATA
00000020: 0000 0019 0000 0019 4669 6c65 2041 6e61  ........File Ana
```

The [`slh.` signature](/magic/73-6c-68-2e/) means stored as is; `slh!` would mean the whole rest is one LZSS stream. `ALL.` starts the object list, and offset 8 holds the object count, 2.

## Properties come before the object

An object starts with zero or more property chunks. Each is the text `prop`, a 4-character type (a [FourCC](/glossary/fourcc/)), a 4-byte size and the value, with no terminating zero. The sample's first property, at offset 12, is `NAME` with the 4-byte value `NOTE`. The object follows at offset 28: type `DATA` (binary data), compressed size 25, uncompressed size 25, then 25 bytes of `File Anatomy sample data` and a newline from offset 40.

Equal sizes mean the object is stored. In a file that stays `slh.`, an object packed on its own stores its uncompressed size negated. The name lives in the property, not the object: the grabber also writes `ORIG` (source file) and `DATE` properties, and the header file it generates turns each `NAME` into an index constant.

## A bitmap object

The second object is named `TILE` and has type `BMP ` (with a trailing space):

```
00000040: 0a70 726f 704e 414d 4500 0000 0454 494c  .propNAME....TIL
00000050: 4542 4d50 2000 0000 1600 0000 1600 0800  EBMP ...........
00000060: 0400 040b 3055 7a9f c4e9 0e33 587d a2c7  ....0Uz....3X}..
00000070: ec11 36                                  ..6
```

Its 22 bytes start with three 16-bit values at offset 93: bit depth 8, width 4 and height 4. The 16 pixels from offset 99 are palette indexes into a separate `PAL` object. The file ends at 115 bytes with no index or trailer, so a reader walks the objects in order.

## Gran Turismo VOL: a volume in 2048-byte blocks

Gran Turismo 2 on the original PlayStation keeps its data in one big `.vol` volume, `GT2.VOL`, in a layout called GTFS (Gran Turismo File System); Gran Turismo 3 and later use other volume layouts. The layout comes from community documentation and tools, and it is little-endian:

```
00000000: 4754 4653 0000 0000 0500 0300 0000 0000  GTFS............
00000010: dc07 0000 a00f 0000 bd17 0000 c01f 0000  ................
00000020: 0020 0000 0000 0000 0000 0000 0000 0000  . ..............
```

The [`GTFS` signature](/magic/47-54-46-53/) is followed by four zero bytes. Offset 8 holds the offset count, 5, offset 10 the entry count, 3, and offsets 12-15 are a zero reserved word. The [offset table](/glossary/offset-table/) starts at offset 16.

## Offsets with the padding in the low bits

Each 32-bit offset packs two values. Bits 11-31 are the block address: clear the low 11 bits to get it. The low 11 bits are the padding after the data, up to the next [sector](/glossary/sector/)-sized block.

| # | Stored | Block address | Low 11 bits | Role |
|---|---|---|---|---|
| 0 | `0x07DC` | `0x0000` | 2,012 | header |
| 1 | `0x0FA0` | `0x0800` | 1,952 | directory |
| 2 | `0x17BD` | `0x1000` | 1,981 | `readme.txt` |
| 3 | `0x1FC0` | `0x1800` | 1,984 | `data.bin` |
| 4 | `0x2000` | `0x2000` | 0 | end of volume |

A size is the next block address minus the stored offset: `0x1800 − 0x17BD` = 67 bytes for `readme.txt`. The header itself is 2,048 − 2,012 = 36 bytes, 16 plus five 4-byte offsets. The last table entry, `0x2000`, equals the file size, 8,192.

## The directory and the file bodies

Table entry 1 points to the directory at `0x800`. Each entry is 32 bytes: a 4-byte timestamp, a 2-byte offset index, a flags byte and a 25-byte name padded with zeros.

```
00000800: 00ca 9a3b 0100 012e 0000 0000 0000 0000  ...;............
00000820: 00ca 9a3b 0200 0072 6561 646d 652e 7478  ...;...readme.tx
00000840: 10d8 9a3b 0300 8064 6174 612e 6269 6e00  ...;...data.bin.
```

Entry 0 is `.`, the root, with flags `0x01` (directory) and index 1: for a directory the index names the directory entry where its listing starts, here `readme.txt`. `readme.txt` has index 2 and flags `0x00`. `data.bin` has index 3 and flags `0x80`, the last entry; its timestamp is 1,000,003,600, one hour later. The community GT2 volume tools read it as a [Unix timestamp](/glossary/unix-timestamp/), so 1,000,000,000 is 2001-09-09 01:46:40 UTC.

The 67 bytes of `readme.txt` start at `0x1000` with `File Anatomy synthetic GT volume sample.`, and `data.bin` holds bytes `00` to `3F` at `0x1800`. Zero padding fills every block to 2,048 bytes, so a 67-byte file takes a whole block.

## Frequently asked questions

### Why does an Allegro object keep its name outside the object?

Names, source file names and dates are optional metadata, so Allegro stores them as `prop` chunks in front of the object. The object itself is only a type, two sizes and the data.

### What does "slh!" mean at the start of a .dat file?

It is the packfile magic for a compressed file: everything after it is one LZSS stream, so `ALL.` only appears after unpacking. `slh.` means the datafile is stored as is.

### Why are Gran Turismo VOL offsets not multiples of 2048?

The low 11 bits of each offset hold the padding after that block's data. Clear them (AND `0xFFFFF800`) to get the block address. The next block address minus the stored offset gives the file size.
