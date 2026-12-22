---
title: Inside a HEIC photo, byte by byte
description: A HEIC photo is a list of items: tiles, a grid, a thumbnail and Exif. We walk a 2,080-byte file from the ftyp box to the GPS position.
date: 2026-12-22
tags: heic, heif, hevc, exif, photo
formats: heic
---

A HEIC file is a small index followed by one or more coded images. The index says what each image is and how to put them together. The photo you see may be a grid of tiles, with a thumbnail and camera data stored next to it.

The examples use the 2,080-byte sample from the [HEIC page](/heic/), a 120 × 100 picture drawn for this site. It has three top-level [boxes](/glossary/box/):

| Box | Offset | Size | Holds |
|---|---|---|---|
| `ftyp` | 0x0 | 32 bytes | the brands |
| `meta` | 0x20 | 881 bytes | the index |
| `mdat` | 0x391 | 1,167 bytes | coded images and Exif |

Each box starts with a 4-byte big-endian size and a 4-byte type.

## ftyp: which kind of file

```
00000000: 0000 0020 6674 7970 6865 6963 0000 0000  ... ftypheic....
00000010: 6d69 6631 6d69 6166 4d69 4842 6865 6963  mif1miafMiHBheic
```

The first four bytes give the box size, 0x20 = 32. The type [`66 74 79 70`](/magic/66-74-79-70/) follows at offset 4, and the major brand `heic` at offset 8. After a 4-byte minor version come the compatible brands: `mif1`, `miaf`, `MiHB` and `heic`.

`mif1` marks a HEIF image file and names no codec. `heic` says that the image is coded with HEVC, also called H.265.

## pitm and iinf: seven items

HEIF calls every piece of content an item. In the `meta` box, `pitm` names the primary item, the one a viewer shows:

```
00000070: 0100 0000 0e70 6974 6d00 0000 0000 0500  .....pitm.......
```

The item ID is the two bytes at 0x7D: `00 05`. Item 5 is the photo.

The `iinf` box at 0x7F lists all seven items, each in an `infe` box with an ID and a type:

```
000000e0: 0000 0000 1569 6e66 6502 0000 0000 0500  .....infe.......
000000f0: 0067 7269 6400 0000 0015 696e 6665 0200  .grid.....infe..
```

Here item 5 has the type `grid` at 0xF1. The full list is:

| Item | Type | Role |
|---|---|---|
| 1 to 4 | `hvc1` | tiles, 64 × 64 pixels each |
| 5 | `grid` | the photo, built from the tiles |
| 6 | `hvc1` | thumbnail, 60 × 50 pixels |
| 7 | `Exif` | camera data |

All items except 5 have the hidden flag set, the 1 at the end of the `infe` flags. A viewer does not show them as pictures of their own.

## iref: how the items belong together

The `iref` box at 0x120 links items by ID:

```
00000120: 0000 003c 6972 6566 0000 0000 0000 0014  ...<iref........
00000130: 6469 6d67 0005 0004 0001 0002 0003 0004  dimg............
00000140: 0000 000e 7468 6d62 0006 0001 0005 0000  ....thmb........
00000150: 000e 6364 7363 0007 0001 0005 0000 01a5  ..cdsc..........
```

- `dimg`: item 5 is derived from 4 items: 1, 2, 3 and 4.
- `thmb`: item 6 is a thumbnail of item 5.
- `cdsc`: item 7 describes item 5.

## ipco and ipma: properties, stored once

Width, colour and decoder setup are properties. The `ipco` box stores eight of them, and `ipma` says which item uses which.

| No. | Box | Offset | Value |
|---|---|---|---|
| 1 | `hvcC` | 0x16C | HEVC setup for the tiles |
| 2 | `ispe` | 0x1E5 | 64 × 64 |
| 3 | `colr` | 0x1F9 | colour codes 1, 13, 6, full range |
| 4 | `pixi` | 0x20C | 3 channels of 8 bits |
| 5 | `ispe` | 0x21C | 120 × 100 |
| 6 | `irot` | 0x230 | rotation, here 0° |
| 7 | `hvcC` | 0x239 | HEVC setup for the thumbnail |
| 8 | `ispe` | 0x2B3 | 60 × 50 |

The four tiles share properties 1 to 4, so the file stores the HEVC setup once for all of them. That setup holds three parameter sets, called VPS, SPS and PPS, which a decoder needs before any picture data.

Item 5 has its entry in `ipma` at 0x2F3: `00 05 04 05 03 04 86`. That is item 5 with 4 properties: 5, 3, 4 and 6. The last byte is `86` and not `06` because its top bit marks the property as essential. A reader that does not know `irot` must not show the item.

## The grid: four tiles make one photo

The grid item is only 8 bytes, and they sit in the small `idat` box inside `meta`:

```
00000300: 0400 0000 1069 6461 7400 0001 0100 7800  .....idat.....x.
00000310: 6400 0000 8069 6c6f 6301 0000 0044 0000  d....iloc....D..
```

The description starts at 0x309 with version 0 and flags 0. Then `01 01` gives rows and columns, each stored minus 1, so the grid is 2 × 2. `00 78` and `00 64` are the output size, 120 × 100.

Four 64 × 64 tiles cover 128 × 128 pixels. The reader places them row by row and cuts 8 pixels off the right and 28 off the bottom.

Tiles let a program decode parts of a photo in parallel, or only the part on screen. In its [2017 talk on HEIF](https://developer.apple.com/videos/play/wwdc2017/513/), Apple gave 512 × 512 pixels as its tile size.

## iloc: where the bytes are

The `iloc` box at 0x311 gives the place of every item:

| Item | Offset | Length |
|---|---|---|
| 1 | 0x399 | 114 |
| 2 | 0x40B | 255 |
| 3 | 0x50A | 51 |
| 4 | 0x53D | 106 |
| 5 | 0x0 in `idat` | 8 |
| 6 | 0x5A7 | 261 |
| 7 | 0x6AC | 372 |

Item 5 uses construction method 1, so its offset counts from the start of the `idat` data. The others use method 0 and count from the start of the file.

## mdat: the coded tiles

The media data box starts at 0x391, and item 1 starts right after its 8-byte header:

```
00000390: 7400 0004 8f6d 6461 7400 0000 6e28 01af  t....mdat...n(..
000003a0: 58e7 2dcc bbe9 b99d 4d56 2f39 e560 6125  X.-.....MV/9.`a%
```

At 0x399 the four bytes `00 00 00 6E` say that 110 bytes follow. They are one NAL unit, the packet that HEVC data is made of. Its header is `28 01`; the type is in bits 6 to 1 of the first byte, which gives 20. That is an IDR picture, one that needs no other picture. The other 108 bytes, from 0x39F on, are compressed data.

## The Exif item and the location

Item 7 starts at 0x6AC:

```
000006a0: b394 b88c 9f76 83c2 1d58 60d0 0000 0006  .....v...X`.....
000006b0: 4578 6966 0000 4d4d 002a 0000 0008 0006  Exif..MM.*......
```

The first four bytes, `00 00 00 06`, say how many bytes to skip before the TIFF header. Those six bytes are `Exif` and two zeros, as in a [JPEG](/jpeg/). The TIFF header `4D 4D 00 2A` is at 0x6B6, and all [Exif](/glossary/exif/) offsets count from there. The rest is the same tree of [IFDs](/glossary/ifd/) as in any [TIFF file](/blog/inside-tiff-exif-and-icc-profiles/).

The values in the sample are invented: maker `Example Phones`, model `Sample Phone 1`, taken on 2026:01:02 03:04:05. The GPS directory at 0x7BA gives 12° 34′ 56″ N, 65° 43′ 21″ E. A real phone photo can carry your position in the same place. The [metadata article](/blog/file-metadata-and-privacy/) explains what to check before you share a photo.

## Frequently asked questions

### Is HEIC the same as HEIF?

Not quite. HEIF is the container format and allows any codec. HEIC is a HEIF file whose images are coded with HEVC, and its `ftyp` box lists a brand such as `heic` or `heix`.

### How is HEIC different from AVIF?

The boxes are the same family; the codec differs. HEIC items have the type `hvc1` and their setup in `hvcC`. [AVIF](/avif/) items have the type `av01` and their setup in `av1C`.

### Can I turn a HEIC file into a JPEG by renaming it?

No. The name changes, but the bytes still start with a size and `ftyp`, while a JPEG starts with `FF D8 FF`. A converter has to decode the HEVC tiles, join them and code the result again as JPEG.

### Does a HEIC file always contain tiles?

No. The primary item can be a single `hvc1` image. The 661-byte preset on the [HEIC page](/heic/) holds one 64 × 48 image and has no `iref` box and no grid.
