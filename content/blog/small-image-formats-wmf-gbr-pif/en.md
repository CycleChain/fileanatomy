---
title: WMF, GIMP brush and PIF: three small image files
description: A WMF is a list of GDI drawing records, a GIMP brush is a big-endian header and a greyscale mask, and a PIF is an embedded bitmap with RLE pixels.
date: 2026-12-11
tags: wmf, gbr, pif, windows metafile, gimp, embedded, rle, images
formats: wmf, gbr, pif
---

Three small image files, three narrow jobs. A Windows Metafile (`.wmf`) stores drawing commands, not pixels. A GIMP brush (`.gbr`) stores one stamp for a paint tool. A PIF stores a bitmap for a microcontroller screen. The [WMF sample](/wmf/) is 216 bytes, the [GIMP brush sample](/gbr/) 191 and the [PIF sample](/pif/) 57.

## WMF: a placeable header in front

Most `.wmf` files start with a 22-byte header that Aldus added to give the picture a size; MS-WMF documents it as META_PLACEABLE, outside the record stream. Its key is `0x9AC6CDD7`, stored little-endian as the [signature `D7 CD C6 9A`](/magic/d7-cd-c6-9a/):

```
00000000: d7cd c69a 0000 0000 0000 e803 e803 a005  ................
00000010: 0000 0000 b152 0100 0900 0003 6100 0000  .....R......a...
```

| Offset | Size | Field | Value in the sample |
|---|---|---|---|
| 0 | 4 | Key | `0x9AC6CDD7` |
| 6 | 8 | Bounding box | (0, 0) – (1000, 1000) |
| 14 | 2 | Units per inch | 1440 (twips) |
| 20 | 2 | Checksum | `0x52B1`, valid |

At 1,440 units per inch, the 1,000-unit box prints about 0.69 inches (17.6 mm) wide. The handle at offset 4 and the reserved field at 16 are zero. The [checksum](/glossary/checksum/) is the XOR of the ten 16-bit words before it; the two `0x03E8` words cancel, leaving `0xCDD7 ^ 0x9AC6 ^ 0x05A0` = `0x52B1`.

## The META_HEADER: sizes in 16-bit words

The real metafile starts at offset 22 with an 18-byte META_HEADER. Every number is [little-endian](/glossary/endianness/), and every size counts 16-bit words, not bytes.

| Offset | Size | Field | Value in the sample |
|---|---|---|---|
| 22 | 2 | Type | 1 (memory metafile) |
| 26 | 2 | Version | `0x0300` (Windows 3.0) |
| 28 | 4 | File size | 97 words (194 bytes) |
| 32 | 2 | Object count | 2 |
| 34 | 4 | Largest record | 12 words |

The header size at offset 24 is always 9 words. The file size leaves out the placeable header: 22 + 97 × 2 = 216. The object count tells the player how many object table slots it needs: one pen and one brush.

## Records: size, function, parameters

Each record is a 4-byte size in words, a 2-byte function number and parameters. The function's low byte numbers the GDI call; the high byte is roughly the parameter word count, so `0x041B` META_RECTANGLE takes four.

```
00000070: 0100 0700 0000 1b04 3c00 5a00 0a00 0a00  ........<.Z.....
```

At offset 114 the size is 7 words (14 bytes). MS-WMF stores most parameters last-first: bottom 60, right 90, top 10, left 10 make the rectangle (10, 10) – (90, 60).

The sample has 16 records. META_SETMAPMODE 8 (MM_ANISOTROPIC) and a 100 × 100 window stretch the drawing over the bounding box. A solid pen (`#C02020`, width 2) and a solid brush (`#2060C0`) take object slots 0 and 1 in creation order. A colour is a 4-byte ColorRef: red, green, blue, zero. The pen style is a [flags](/glossary/flags/) word for line style, end cap and join. Then come a rectangle, an ellipse, a line, the text, two META_DELETEOBJECT records and META_EOF.

META_TEXTOUT carries its own string:

```
000000b0: 0c00 4669 6c65 2041 6e61 746f 6d79 0400  ..File Anatomy..
```

The length field reads 12, then the characters [padded](/glossary/padding/) to an even length, then Y = 4 and X = 12. META_EOF at offset 210 is 3 words: the size and function `0x0000`.

## GIMP brush: big-endian and a name

A GIMP brush is one fixed header and raw pixels, with big-endian 32-bit numbers:

```
00000000: 0000 002f 0000 0002 0000 000c 0000 000c  .../............
00000010: 0000 0001 4749 4d50 0000 0019 4669 6c65  ....GIMP....File
00000020: 2041 6e61 746f 6d79 2072 6f75 6e64 0000   Anatomy round..
```

| Offset | Size | Field | Value in the sample |
|---|---|---|---|
| 0 | 4 | Header size | 47 bytes |
| 4 | 4 | Version | 2 |
| 8 | 4 | Width | 12 px |
| 12 | 4 | Height | 12 px |
| 16 | 4 | Bytes per pixel | 1 (greyscale) |
| 20 | 4 | Magic | `GIMP` |
| 24 | 4 | Spacing | 25 % |
| 28 | 19 | Brush name | `File Anatomy round` |

The [magic number](/glossary/magic-number/) is not at offset 0: the [`GIMP` signature](/magic/47-49-4d-50/) sits at offset 20, after five integers. Version 1 brushes have no magic and no spacing. The header size covers the name: 28 fixed bytes, 18 characters and a [null terminator](/glossary/null-terminator/) at offset 46 make 47. Spacing is the gap between stamps along a stroke, in percent of the brush size.

## The pixels are a mask

Pixel data starts at offset 47: 12 × 12 = 144 bytes, and 47 + 144 = 191 ends the file exactly:

```
00000030: 0000 0019 2929 1900 0000 0000 0019 486b  ....))........Hk
```

Each byte is how strongly the brush paints, 0 none and 255 full. The first row reads `00 00 00 00 19 29 29 19 00 00 00 00`, the faint top of the circle; the middle rows reach `FF`. GIMP paints a greyscale brush in the foreground colour. A 4-byte-per-pixel brush stores RGBA instead.

## PIF: a bitmap for small screens

PIF (Portable Image Format) is made for microcontrollers: a fixed little-endian header, RGB888, RGB565 or RGB332 colour, and simple run-length encoding:

```
00000000: 5049 4600 3900 0000 2800 0000 5249 0800  PIF.9...(...RI..
00000010: 0800 0400 1100 0000 0c00 de7d 0000 00ff  ...........}....
```

| Offset | Size | Field | Value in the sample |
|---|---|---|---|
| 0 | 4 | Signature | `PIF\0` |
| 4 | 4 | File size | 57 bytes |
| 8 | 4 | Pixel data offset | `0x28` (40) |
| 12 | 2 | Image type | `0x4952`, indexed with an RGB888 colour table |
| 14 | 2 | Bits per pixel | 8 |
| 16 | 2 | Width | 8 px |
| 18 | 2 | Height | 4 px |
| 20 | 4 | Image size | 17 bytes |
| 24 | 2 | Colour table size | 12 bytes (4 colours) |
| 26 | 2 | Compression | `0x7DDE` (RLE) |

The [`PIF\0` signature](/magic/50-49-46-00/) opens a 12-byte file header; a 16-byte information header follows. The image type is stored as `52 49`, "RI" in the ASCII column. The colour table at 28 (`0x1C`) holds four 3-byte entries, so pixels start at 28 + 12 = 40, matching the pixel data offset.

## RLE packets

The 17 bytes from offset 40 are packets, each led by a signed count byte:

```
00000020: 0000 00ff 0000 00ff 0801 f800 0102 0300  ................
00000030: 0102 0308 0204 0304 00                   .........
```

| Offset | Bytes | Meaning |
|---|---|---|
| 40 | `08 01` | colour 1, 8 times |
| 42 | `F8` + 8 bytes | 8 raw pixels: 0 1 2 3 0 1 2 3 |
| 51 | `08 02` | colour 2, 8 times |
| 53 | `04 03` | colour 3, 4 times |
| 55 | `04 00` | colour 0, 4 times |

A positive count repeats the next pixel; `F8` is −8, so eight raw pixels follow; zero is invalid. The packets paint 32 pixels, exactly 8 × 4, and the last one ends the file at byte 57.

## Frequently asked questions

### Why does a WMF file start with D7 CD C6 9A?

Those bytes are the Aldus placeable header key `0x9AC6CDD7` in little-endian order. The 22-byte header adds a bounding box and units per inch. A metafile without it starts directly with the META_HEADER, `01 00 09 00` or `02 00 09 00`.

### Where is the magic number in a GIMP brush?

At offset 20, not 0. A version 2 brush has five big-endian integers first, then `GIMP`. Version 1 brushes have no magic.

### Is a PIF image the same as a Windows .pif shortcut?

No. They share the extension only. The image format starts with `50 49 46 00`, "PIF" and a zero byte. The Windows program information file has a different layout.
