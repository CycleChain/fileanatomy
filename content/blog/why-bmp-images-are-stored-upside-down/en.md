---
title: Why BMP images are stored upside down
description: A BMP file stores its bottom row first. See it in the bytes of a 5 × 3 image, with the offset formula, row padding, BGR order and negative heights.
date: 2026-12-17
tags: bmp, bitmap, pixels, row padding, bgr
formats: bmp, ico, tga
---

A BMP file stores its rows from the bottom up: the first pixel in the file is the bottom-left one on screen. This is the default whenever the height in the header is positive. A negative height means the rows are stored from the top down.

## The rows of a 5 × 3 image

The sample on the [BMP page](/bmp/) is 94 bytes long and holds an image 5 pixels wide and 3 high, with 8 bits per pixel. This is everything before its pixels:

```
00000000: 424d 5e00 0000 0000 0000 4600 0000 2800  BM^.......F...(.
00000010: 0000 0500 0000 0300 0000 0100 0800 0000  ................
00000020: 0000 1800 0000 130b 0000 130b 0000 0400  ................
00000030: 0000 0000 0000 0000 0000 ffff ff00 3040  ..............0@
00000040: e000 f080 2000                           .... .
```

The fields that place the pixels:

| Offset | Bytes | Field | Value |
|---|---|---|---|
| 0x0A | `46 00 00 00` | Pixel data offset (`bfOffBits`) | 70 (0x46) |
| 0x12 | `05 00 00 00` | Width | 5 |
| 0x16 | `03 00 00 00` | Height | 3, positive, so bottom-up |
| 0x1C | `08 00` | Bits per pixel | 8 |
| 0x1E | `00 00 00 00` | Compression | 0 (`BI_RGB`, none) |

The pixels start at 0x46. Here they are with one stored row per line:

```
00000046: 0001 0203 0000 0000  ........
0000004e: 0102 0300 0100 0000  ........
00000056: 0203 0001 0200 0000  ........
```

Each row is 8 bytes: 5 palette indexes and 3 bytes of padding. The first line, at 0x46, is the bottom row of the picture. The last line, at 0x56, is the top row:

| Row on screen | Offset | Indexes | Padding |
|---|---|---|---|
| y = 0 (top) | 0x56 | `02 03 00 01 02` | `00 00 00` |
| y = 1 | 0x4E | `01 02 03 00 01` | `00 00 00` |
| y = 2 (bottom) | 0x46 | `00 01 02 03 00` | `00 00 00` |

The indexes point into the four-entry colour table at 0x36, where each entry is blue, green, red and one reserved byte. Index 2 is `30 40 E0 00`, which is the red `#E04030`. So the top-left pixel is red, and its byte is at 0x56, 16 bytes after the first pixel byte.

## The offset of any pixel

Two formulas are enough for an uncompressed, bottom-up BMP with 8 or more bits per pixel:

```
stride = floor((width × bits per pixel + 31) / 32) × 4
offset = bfOffBits + (height − 1 − y) × stride + x × (bits per pixel / 8)
```

For pixel x = 1, y = 0 of the sample, the stride is floor((5 × 8 + 31) / 32) × 4 = 8. The offset is 70 + (3 − 1 − 0) × 8 + 1 = 87, or 0x57. The byte there is `03`, and entry 3 of the colour table is the blue `#2080F0`.

The stride is always a multiple of 4. In a 24-bit image the padding is the width modulo 4: a 5-pixel row is 15 bytes plus 1 byte of padding, and an 8-pixel row needs none.

## Where the order comes from

Bitmaps with this layout come from the late 1980s, when Microsoft and IBM developed OS/2 together and Windows and OS/2 shared almost the same bitmap format. Raymond Chen of Microsoft [explains the order](https://devblogs.microsoft.com/oldnewthing/20210525-00/?p=105250) as compatibility with OS/2. The OS/2 Presentation Manager put the origin of the screen in the lower-left corner with y growing upwards, as in a mathematical graph. In that system the first row in memory is the row with the smallest y, and that is the bottom one.

Windows itself counts y from the top by default, but it kept the bottom-up order. Microsoft's documentation still describes both kinds: a bottom-up DIB has its origin in the lower-left corner, and a top-down DIB in the upper-left.

## Negative height: top-down BMP

Height is a signed 32-bit field in `BITMAPINFOHEADER` and the later Windows headers. When it is negative, the first stored row is the top one and the real height is the absolute value. A top-down version of the sample would have −3 at offset 0x16, written `FD FF FF FF`.

Two limits apply:

- A top-down bitmap cannot be compressed, so RLE images are always bottom-up.
- The old 12-byte `BITMAPCOREHEADER` has unsigned 16-bit sizes, so it cannot describe a top-down image.

A reader that treats the height as unsigned sees 4,294,967,293 rows instead of 3, and will probably reject the file or fail to load it.

## Three bugs and what they look like

| What you see | What the code got wrong |
|---|---|
| The picture is upside down | It read the first stored row as the top one |
| The picture is slanted; in 24-bit images the colours often change from row to row too | It did not skip the row padding |
| Blue skies turn orange, and faces turn bluish | It read blue, green, red as red, green, blue |

The first two can hide in testing. A test image whose top and bottom halves mirror each other hides the flip. At 8 or more bits per pixel, a width that is a multiple of 4 needs no padding and hides the second bug. The 5 × 3 sample shows both.

## Other formats

An image in an [ICO or CUR](/ico/) file is either a PNG or the same kind of bitmap without the 14-byte file header, also bottom-up. The bitmap's height field holds twice the real height, because a second bitmap follows the colours: the AND mask, with 1 bit per pixel, where a 1 normally marks a transparent pixel. It is bottom-up as well.

[TGA](/tga/) lets the file choose. Bit 5 of the image descriptor, the byte at offset 0x11, is 1 when the first stored row is the top one and 0 when it is the bottom one. [PNG](/png/) and [GIF](/gif/) always start at the top.

The Pixels tab on the [BMP page](/bmp/) draws the image from the file's bytes. Point at a pixel to see its offset and bytes, or at a byte in the hex view to see its pixel.

## Frequently asked questions

### Is every BMP file stored upside down?

No. A positive height means bottom-up, which is what most programs write. A negative height means top-down. Check the sign of the 32-bit height field at offset 0x16.

### How do I flip a BMP image without re-encoding it?

If the file has a Windows header of 40 bytes or more and is not compressed, change the sign of the height at offset 0x16. The pixel bytes stay as they are, and readers that support top-down bitmaps show the picture flipped vertically. To keep the picture the same and only change how it is stored, reverse the order of the rows too.

### Why are there extra zero bytes at the end of each BMP row?

Every row is padded to a multiple of 4 bytes, so each row starts on a 32-bit boundary. The padding is usually zero and readers ignore it. It is why a 5 × 3 image with 1 byte per pixel takes 24 bytes and not 15.

### Why are BMP colours in BGR order?

The order matches little-endian storage, which BMP uses for all its numbers. A colour written as the 32-bit number 0x00RRGGBB is stored with its lowest byte first, so the file holds blue, green, red and then the unused byte. 24-bit pixels keep the same order without the fourth byte.
