---
title: How UDF disk images work: from sector 256 to a file
description: UDF is the file system of DVD and Blu-ray. We read a 132,096-byte sample from BEA01 to the anchor, the partition, the root directory and a text file.
date: 2026-12-22
tags: udf, iso, disk image, dvd, blu-ray, file system, ecma-167
formats: udf, iso
---

An `.iso` file does not always hold ISO 9660. Images of DVDs and Blu-ray discs hold [UDF](/udf/), the Universal Disk Format, alone or next to [ISO 9660](/iso/). UDF is a set of rules on top of the standard ECMA-167. A reader reaches a file through a chain of descriptors, and each one gives the next address.

The sample was written for this site: UDF 2.01, 258 [sectors](/glossary/sector/) of 512 bytes, 132,096 bytes in all. DVDs use sectors of 2,048 bytes, but the chain is the same.

## Step 1: what is on the disc

The first 32,768 bytes belong to the system. Then comes the volume recognition sequence:

```
00008000: 0042 4541 3031 0100 0000 0000 0000 0000  .BEA01..........
00008800: 004e 5352 3033 0100 0000 0000 0000 0000  .NSR03..........
00009000: 0054 4541 3031 0100 0000 0000 0000 0000  .TEA01..........
```

[`BEA01`](/magic/42-45-41-30/) opens the area and `TEA01` closes it. `NSR03` is the message: a file system after the third edition of ECMA-167, which means UDF 2.00 or later. UDF 1.02 and 1.50 write `NSR02`.

An ISO 9660 image has other bytes at the same place. The ISO sample starts its first descriptor like this:

```
00008000: 0143 4430 3031 0100 4150 504c 4520 494e  .CD001..APPLE IN
```

[`CD001`](/magic/43-44-30-30/) is ISO 9660. A disc can have both: `CD001` first, then `BEA01`, `NSR02` and `TEA01` in later sectors. That is a UDF bridge disc.

## Step 2: the anchor in sector 256

That sequence holds no address, but the next place is fixed: sector 256. The size of a sector is not known yet, so a reader tries. With 2,048 bytes the offset would be 0x80000, which is past the end of this file. With 512 bytes it is 0x20000:

```
00020000: 0200 0300 bf00 0100 a91e f001 0001 0000  ................
00020010: 0020 0000 5000 0000 0020 0000 6000 0000  . ..P.... ..`...
```

The first 16 bytes are a tag. Every UDF descriptor begins with one:

| Offset | Bytes | Meaning |
|---|---|---|
| 0 | `02 00` | tag 2: anchor volume descriptor pointer |
| 2 | `03 00` | descriptor version 3 |
| 4 | `BF` | [checksum](/glossary/checksum/): the sum of the other 15 bytes |
| 6 | `01 00` | serial number |
| 8 | `A9 1E` | CRC-16 of the bytes after the tag |
| 10 | `F0 01` | length covered by the CRC: 496 |
| 12 | `00 01 00 00` | the sector this tag is in: 256 |

The numbers are [little-endian](/glossary/endianness/). The tag names its own sector, which confirms the size of 512.

After the tag come two pairs of length and position. The main sequence of descriptors has 8,192 bytes from sector `50 00 00 00` = 80, which is 0xA000. The reserve has the same length from sector 96. It is a second copy, for a disc with a scratch in the first.

UDF wants the anchor itself at least twice, in two of these three places: sector 256, the last sector N, and N - 256. The sample has it in 256 and 257, its last sector.

## Step 3: the volume and its partition

At 0xA000 the primary volume descriptor gives the name of the volume:

```
0000a010: 0100 0000 0000 0000 0846 494c 4520 414e  .........FILE AN
0000a020: 4154 4f4d 5900 0000 0000 0000 0000 0000  ATOMY...........
```

The `08` before `FILE ANATOMY` is part of every UDF text. It means 8 bits per character. `10` in hex, 16 bits, is used when the name needs it, as for `güneş.txt` in this sample.

The partition descriptor at 0xA400 says where the files live:

```
0000a4b0: 0000 0000 0000 0000 0400 0000 8000 0000  ................
0000a4c0: 8000 0000 002a 4669 6c65 2041 6e61 746f  .....*File Anato
```

`04 00 00 00` is the access type, overwritable. The partition starts at sector `80 00 00 00` = 128 and is 128 sectors long. 128 × 512 = 0x10000. From here on, positions are block numbers inside the partition: block 0 is at 0x10000.

The logical volume descriptor at 0xA600 connects the two and gives the next address:

```
0000a6f0: 0102 0000 0000 0000 0004 0000 0100 0000  ................
```

`01 02` is the UDF revision, 2.01. The last eight bytes are a length of 1,024 and block 1. The file set descriptor is there, at 0x10200.

## Step 4: the root directory

The file set descriptor has one important address, at 0x10390:

```
00010390: 0002 0000 0300 0000 0000 0000 0000 0000  ................
```

512 bytes in block 3, which is 0x10600. This is the file entry of the root directory. A file entry is close to an inode on Unix: it has the size, the times, the owner, the permissions and the place of the data, but not the name. This one says 132 bytes in block 4, at 0x10800.

A directory is a list of file identifiers. The third one here is:

```
00010850: 6f63 7300 0101 0300 ec00 0100 ccf6 2000  ocs........... .
00010860: 0400 0000 0100 000a 0002 0000 0b00 0000  ................
00010870: 0000 0000 1300 0000 0000 0868 656c 6c6f  ...........hello
00010880: 2e74 7874 0000 0000 0000 0000 0000 0000  .txt............
```

It starts at 0x10854 with tag `01 01`, 257. The byte `0A` at 0x10867 is the length of the name with its `08`, ten bytes. `0B 00 00 00` is block 11, the file entry of `hello.txt`. 0x10000 + 11 × 512 = 0x11600.

The byte before the length, `00` at 0x10866, holds the characteristics. Bit 1 marks a directory and bit 2 a deleted file. The UDF 1.02 preset on the [UDF page](/udf/) still has the deleted name `old.txt` in its directory.

## Step 5: the file

The file entry at 0x11600 has tag 266, an extended file entry. Its data has 25 bytes. For a small file UDF can keep the data in the entry itself, after the fixed fields:

```
000116d0: 0000 0000 1900 0000 4865 6c6c 6f20 6672  ........Hello fr
000116e0: 6f6d 2061 2055 4446 2076 6f6c 756d 652e  om a UDF volume.
```

`19 00 00 00` is 25, and the text starts at 0x116D8. Larger files have a list of extents instead, pairs of length and block. `docs/notes.md` has one: 994 bytes at 0x11000.

The whole way: sector 256, 0xA000, 0x10200, 0x10600, 0x10800, 0x11600. The Contents tab of the [UDF page](/udf/) follows it for every file, and its Open button shows the file.

## Where the simple picture ends

Three kinds of partition put a table between the block number and the sector:

- **Virtual**, UDF 1.50, for discs that are written once. A changed file entry goes to a new place, and a virtual allocation table at the end of the disc says which copy is current.
- **Sparable**, for rewritable discs that wear out. A sparing table moves bad packets of blocks to spare ones.
- **Metadata**, UDF 2.50. File entries and directories are kept together in one file, with an optional mirror copy.

The UDF page has a preset for each of them.

## Frequently asked questions

### Why does my .iso file have no CD001?

It is probably UDF without ISO 9660. Look for `BEA01` at offset 32769. If neither is there, the file may be cut, compressed, or an image of another kind.

### Which UDF revision does a DVD-Video disc need?

1.02. The UDF specification says that DVD players expect this revision and need to support only UDF, not ISO 9660. The films are in the directory `VIDEO_TS`.

### Can data be recovered when sector 256 is damaged?

Often. A second anchor is in the last sector or 256 sectors before it, and it leads to the same descriptors. The main descriptors have a reserve copy as well. The file entries normally have none, except in a metadata partition with a mirror.
