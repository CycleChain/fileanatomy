---
title: Inside an .xz file: streams, blocks and an index
description: We read a 200-byte .xz file by hand: the stream flags, the block header, one LZMA2 chunk, the CRC-64, the index and the footer that points back at it.
date: 2026-12-22
updated: 2026-12-24
tags: xz, lzma2, compression, tar.xz, crc-64
formats: xz, lzma, tar
---

Source archives and Linux packages often end in `.tar.xz`. The [XZ format](/xz/) around the data is small: a header, blocks, an index and a footer. All of its numbers can be read by hand, except for the compressed data itself.

The sample was made for this site. It is 200 bytes long and holds 148 bytes of text. This is its start:

```
00000000: fd37 7a58 5a00 0004 e6d6 b446 04c0 8701  .7zXZ......F....
00000010: 9401 2101 1600 0000 0000 0000 1132 b924  ..!..........2.$
00000020: e000 9300 7f5d 0023 1a49 8667 418a d2f0  .....].#.I.gA...
```

And this is its end:

```
000000a0: bbb8 753f 8000 0000 9fd7 80a0 ac76 6230  ..u?.........vb0
000000b0: 0001 a301 9401 0000 e982 5d52 b1c4 67fb  ..........]R..g.
000000c0: 0200 0000 0004 595a                      ......YZ
```

## The stream header: 12 bytes

[`FD 37 7A 58 5A 00`](/magic/fd-37-7a-58/) is the signature: the byte FD, the text `7zXZ` and a zero byte. The specification gives a reason for both ends. No file in the older .lzma format starts with FD, and text has no zero bytes, so a program that guesses file types takes the file for neither.

`00 04` are the stream flags. The first byte is reserved. The second names the check that follows every block:

| Value | Check | Size |
|---|---|---|
| 00 | none | 0 |
| 01 | CRC-32 | 4 bytes |
| 04 | CRC-64 | 8 bytes |
| 0A | SHA-256 | 32 bytes |

`E6 D6 B4 46` is the [CRC-32](/glossary/crc-32/) of those two bytes, stored [little-endian](/glossary/endianness/). A reader knows after 12 bytes whether the header arrived whole.

## The block header

The block header starts at 0x0C with its own size: `04` means (4 + 1) × 4 = 20 bytes. The flags byte `C0` has its two top bits set. They say that the packed and the unpacked size follow, and the low two bits say that there is one filter.

Both sizes are variable-length numbers. Each byte carries 7 bits, low ones first, and its top bit says that another byte follows. That is the same scheme as [LEB128](/glossary/leb128/):

- `87 01` is 7 + 1 × 128 = 135 bytes packed.
- `94 01` is 20 + 1 × 128 = 148 bytes unpacked.

Then comes the filter: `21` is LZMA2, `01` says that it has one byte of properties, and `16` is the dictionary size, 8 MiB. That is how much memory a reader needs for the data it has already written. Seven zero bytes fill the header up, and its CRC-32 ends it.

These two sizes are optional. `xz` writes them when it packs with several threads, since a finished block is then in memory before its header goes out. With one thread it writes the header first and leaves them out. The preset “One thread, CRC-32” on the [XZ page](/xz/) shows such a file.

## LZMA2 chunks

The data starts at 0x20. LZMA2 cuts it into chunks, and the first byte of each says what kind it is:

- `00` ends the chunks.
- `01` and `02` are stored data, up to 64 KiB that did not get smaller.
- `80` and above is LZMA data, up to 2 MiB once unpacked.

Here it is `E0`: LZMA data with a fresh dictionary and new properties. The next numbers are stored minus one, high byte first. `00 93` is 147 + 1 = 148 bytes unpacked, and `00 7F` is 127 + 1 = 128 bytes packed. `5D` packs the three LZMA settings lc 3, lp 0 and pb 2 into one byte.

The 128 bytes after it are the output of a range coder. They have no fields of their own: every bit depends on the ones before it. The [post about compression](/blog/compression-inside-files/) explains how LZMA gets there.

At 0xA6 a `00` ends the chunks. The header said 135 bytes, and 6 + 128 + 1 is 135. One more zero byte brings the block to a multiple of four.

## The check covers the unpacked data

The eight bytes at 0xA8 are a CRC-64 of the 148 bytes of text. The CRC-32 values in the headers can be compared without unpacking anything. This one needs the text, so a reader finds damaged data only at the end of the block.

The preset “Damaged data” has one bit changed at 0x40. All of its CRC-32 values still match, and only the CRC-64 fails.

## The index and the footer

A block header may leave out its sizes, but the index never does. It starts at 0xB0 with `00`, where the next block would have had its header size. `01` is the number of blocks, and each has two numbers:

- `A3 01` is 35 + 128 = 163: 20 bytes of header, 135 of data and 8 of check. The padding byte does not count.
- `94 01` is 148, the unpacked size again.

Two padding bytes and a CRC-32 end it.

The last 12 bytes are the footer. It starts with a CRC-32. `02 00 00 00` is the backward size: (2 + 1) × 4 = 12 bytes, the length of the index. The stream flags are repeated, and `59 5A`, “YZ”, closes the file.

This is what makes the format readable from the end. A reader takes the footer, steps back 12 bytes to the index, and knows where every block starts before it unpacks anything. `xz -l` lists the sizes that way. With several blocks, a reader can also unpack only the one that holds the bytes it needs, as each block starts with a fresh dictionary.

Two .xz files joined with `cat` are still a valid .xz file: they are two streams, and their contents come out one after the other. Zero bytes may stand between them, in multiples of four.

## Looking inside a .tar.xz

An .xz file holds a single file and no name. Folders and names come from the [tar archive](/tar/) inside. On the [XZ page](/xz/), the Contents tab unpacks up to 64 MB in your browser and lists the files of the tar, each with an Open button. A `data.tar.xz` inside a [Debian package](/blog/inside-a-deb-package/) opens the same way.

## The older .lzma file

Before .xz there was .lzma: 13 bytes of header and the data, nothing else. This is the start of the sample on the [LZMA page](/lzma/), 141 bytes that hold 138 bytes of text:

```
00000000: 5d00 0080 00ff ffff ffff ffff ff00 231a  ].............#.
00000010: 4986 6741 8ad2 f076 ff83 b787 779e 547e  I.gA...v....w.T~
```

- `5D` is the same settings byte as in the LZMA2 chunk above: lc 3, lp 0, pb 2.
- `00 00 80 00` is the dictionary size, 8 MiB.
- Eight FF bytes stand for an unpacked size that was not known when the header was written. An end marker then closes the data. A program that knows the size may write it here and leave the marker out.
- `00` at 0x0D is the first byte of the range coder, which is always zero. Everything after it is data.

There is no signature. A reader can only test whether the numbers make sense: `xz` wants a dictionary of 2^n or 2^n + 2^(n-1) bytes and a size below 256 GiB.

There is no checksum either. In the sample, changing any single bit from 0x0D on gives 1,024 different files, and `xz` reports an error for 1,020 of them, because the data soon stops making sense. The other four unpack without a word: the text then starts with “Dile”, “Bile”, “Nile” or “Gile” instead of “File”. An .xz file has its check for that case.

A `.tar.lzma` or `.tlz` is a tar packed this way. Its files are listed on the Contents tab too.

## Frequently asked questions

### How do I see how many blocks an .xz file has?

`xz -l file.xz` prints the number of streams and blocks, and `xz -lvv file.xz` lists every block with its offsets, sizes, check and filters. Neither unpacks the data.

### Why does xz say “Unexpected end of input”?

The file stops before its footer. Usually a download did not finish. The blocks that are complete can still be unpacked, and `xz -dc file.xz` writes them before it reports the error.

### Is .xz the same as .7z?

No. Both can use LZMA2, but a .7z file is an archive with names, folders and times. An .xz file is one compressed stream, usually around a tar.

### Which check should I use?

`xz` uses CRC-64 when nothing is said, and that finds accidental damage. The small decoder in the Linux kernel reads CRC-32, so files for it are packed with `--check=crc32`. No check protects against someone who changes the file on purpose, as they can compute it again.
