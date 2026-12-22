---
title: Inside a Minecraft region file: how .mca stores chunks
description: A .mca file is two 4 KiB tables and up to 1,024 compressed chunks in 4,096-byte sectors. We follow the bytes of a small sample from table to NBT.
date: 2026-12-22
tags: minecraft, mca, anvil, region file, nbt, zlib, chunk
formats: mca, nbt
---

Minecraft Java edition cuts its world into chunks, columns of 16 × 16 blocks. A [region file](/mca/) holds up to 1,024 of them, a square of 32 × 32 chunks. It has no header and no [magic number](/glossary/magic-number/). It starts directly with a table of positions.

The sample was written for this site. It has two chunks and 20,480 bytes, which is five [sectors](/glossary/sector/) of 4,096 bytes:

| Sector | Offset | Content |
|---|---|---|
| 0 | 0x0000 | location table |
| 1 | 0x1000 | timestamp table |
| 2 | 0x2000 | chunk 1, 0 |
| 3 | 0x3000 | free |
| 4 | 0x4000 | chunk 3, 2 |

## From a chunk to its file

The game looks for chunk x = 33, z = -32. It divides both by 32 and rounds down: 1 and -1. The file is `r.1.-1.mca`. The remainders are 1 and 0, so inside the file the chunk is number 1 + 32 × 0 = 1.

Rounding down matters for negative numbers. Chunk -1 belongs to region -1, not to region 0, and its place there is 31.

## The location table

Each of the 1,024 entries has four bytes, so entry 1 is at offset 4:

```
00000000: 0000 0000 0000 0201 0000 0000 0000 0000  ................
```

The first three bytes, `00 00 02`, are the sector where the chunk starts, as a [big-endian](/glossary/endianness/) number. 2 × 4,096 = 8,192, which is 0x2000. The fourth byte, `01`, is the number of sectors reserved for it.

Entry 0 is all zeros: chunk 0, 0 is not in the file. The world has never generated it, or a tool has removed it.

The second chunk is at x = 3, z = 2. Its index is 3 + 32 × 2 = 67, and 67 × 4 = 0x10C:

```
00000100: 0000 0000 0000 0000 0000 0000 0000 0401  ................
```

`00 00 04 01` means sector 4, one sector long.

The count is a single byte, so a chunk can take at most 255 sectors, or 1,020 KiB. This [offset table](/glossary/offset-table/) also has to be read with care. An entry can point past the end of the file, or two entries can claim the same sector. The preset with damage on the [region page](/mca/) has an entry for sector 99 in a file of six sectors.

## The timestamps

The second sector has the same order and the same four-byte entries. The time of a chunk is always 4,096 bytes after its location:

```
00001000: 0000 0000 6955 b900 0000 0000 0000 0000  ....iU..........
```

`69 55 B9 00` is 1,767,225,600, a [Unix timestamp](/glossary/unix-timestamp/) in seconds: 2026-01-01 00:00:00 UTC. It tells when the chunk was last written. The entry of chunk 3, 2 at 0x110C is `69 55 C7 10`, one hour later.

## The chunk: length, compression, data

At 0x2000 the chunk itself starts:

```
00002000: 0000 00b3 0278 da35 8d51 0ec1 6010 84a7  .....x.5.Q..`...
```

| Offset | Bytes | Meaning |
|---|---|---|
| 0x2000 | `00 00 00 B3` | length: 179 bytes |
| 0x2004 | `02` | compression: zlib |
| 0x2005 | `78 DA` | zlib header |
| 0x2007 | `35 8D 51 …` | 172 bytes of DEFLATE data |
| 0x20B3 | `3D 19 42 95` | Adler-32 checksum |

The length counts the compression byte, so 178 bytes of data follow it. The byte has these values:

- 1 is gzip, which is not used in practice.
- 2 is [zlib](/glossary/zlib/), the default.
- 3 is uncompressed.
- 4 is LZ4, added in snapshot 24w04a. A server can choose it in `server.properties`.
- 127 is a custom algorithm. Its name comes before the data.

The data ends with the [Adler-32](/glossary/adler-32/) of the uncompressed bytes. A reader that inflates the chunk can check it. The region file has no other checksum: its tables are not protected.

```
000020b0: e5b2 0f3d 1942 9500 0000 0000 0000 0000  ...=.B..........
```

The chunk ends at 0x20B7. The other 3,913 bytes of the sector are [padding](/glossary/padding/).

## What comes out: NBT

The 178 bytes inflate to 221 bytes of [NBT](/nbt/), the tree of named tags that Minecraft uses for its saved data. They start like this:

- `0A 00 00` opens the root compound, with an empty name.
- `03 00 0B`, `DataVersion`, `00 00 0F 73` is an integer: 3,955, the version of the data layout.
- `03 00 04`, `xPos`, `00 00 00 21` is 33.
- `03 00 04`, `zPos`, `FF FF FF E0` is -32.

To see all tags of a chunk, open the [region page](/mca/), go to the Contents tab and press Open next to it. The chunk opens as an NBT file.

The two positions confirm the table. 33 mod 32 is 1 and -32 mod 32 is 0, the place where we found the chunk.

The blocks are in the list `sections`. Each section is a cube of 16 × 16 × 16 blocks. It has a palette of block names, and an array of 64-bit numbers holds the palette index of every block. The post on [NBT, PUD and Heroes BMP](/blog/minecraft-nbt-warcraft-pud-and-heroes-bmp/) reads an NBT file tag by tag.

## The free sector

No entry points to sector 3. A region file gets such gaps when a chunk grows: it no longer fits its place, the game writes it elsewhere, and the old sectors become free. The next chunk that fits can use them.

The bytes in a free sector are not always zero. In the damaged preset, sector 3 still has a complete old chunk, although no entry leads to it. A recovery tool can look for such chunks: a length that fits, a known compression byte and a valid zlib header at the start of a sector.

## Chunks that are too large

A chunk of more than 1,020 KiB does not fit the one-byte count. The game writes its data to a file of its own, `c.33.-32.mcc` for our first chunk. The region file keeps a length of 1 and the compression byte with 128 added. `0x82`, or 130, means zlib data in a `.mcc` file. A backup that copies only the `.mca` files loses these chunks.

## .mcr and .mca

The layout is older than Anvil. It came with Beta 1.3 as McRegion, `.mcr`. In Java edition 1.2.1, Anvil changed the NBT inside the chunks and the extension, but not the tables and sectors. The same code reads both.

Bedrock edition does not use region files. It stores chunks in a LevelDB database, and its NBT is little-endian.

## Frequently asked questions

### Can I delete a region file to reset part of the world?

The game generates chunks that it does not find, so the area of the deleted file, 512 × 512 blocks, is new when a player comes back. Everything built there is lost. Close the world and make a copy first.

### Why is my .mca file larger than its chunks?

Every chunk takes whole sectors of 4,096 bytes, and freed sectors stay in the file. The two chunks of the sample have 362 bytes with their length fields, but the file has 20,480.

### What does a file size that is not a multiple of 4,096 mean?

The last chunk is normally padded to a full sector. If the size is not a multiple of 4,096, the end is missing or the file was not written completely.

### Why is there no signature at the start?

The format was made for one program that knows which files it opens. Other programs have to check the tables. The first four bytes are the position of chunk 0, 0, and they are zero when that chunk does not exist.
