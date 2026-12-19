---
title: PCX, DCX, TIM and XWD: four retro raster formats
description: Four bitmap formats from DOS, fax software, the PlayStation and X11. How each stores width, depth, palette and pixels, read from small samples.
date: 2026-12-11
tags: pcx, dcx, tim, xwd, raster images, palette, run-length encoding, playstation, x11
formats: pcx, dcx, tim, xwd
---

Four pre-PNG bitmap formats still turn up in game rips, fax archives and old Unix screenshots: PCX from PC Paintbrush on DOS, DCX that stacks PCX pages, TIM from the PlayStation, and XWD from X11. Each answers how wide, how deep, which colours and where the pixels are in its own way.

The samples are a 993-byte [PCX](/pcx/), a 4,386-byte [DCX](/dcx/), a 128-byte [TIM](/tim/) and a 193-byte [XWD](/xwd/); the values below come from this site's parsers.

## PCX: a one-byte mark and a 128-byte header

A PCX file starts with `0A`, the ZSoft mark. One byte is weak proof, so a reader must check the rest of the header too. That is why PCX has no [magic number](/glossary/magic-number/) dictionary entry.

```
00000000: 0a05 0108 0000 0000 0f00 0700 6400 6400  ............d.d.
00000040: 0001 1000 0100 1000 0800 0000 0000 0000  ................
```

All numbers are little-endian (see [byte order](/glossary/endianness/)).

| Offset | Size | Field | Value here |
|---|---|---|---|
| 0 | 1 | Manufacturer | `0x0A` (ZSoft) |
| 1 | 1 | Version | 5 (PC Paintbrush 3.0 and later) |
| 2 | 1 | Encoding | 1 (RLE) |
| 3 | 1 | Bits per pixel | 8 |
| 4 | 8 | Xmin, Ymin, Xmax, Ymax | 0, 0, 15, 7 |
| 16 | 48 | EGA palette | 16 × RGB, not used at 8 bits |
| 65 | 1 | Colour planes | 1 |
| 66 | 2 | Bytes per line | 16 |

The size is a window: width is Xmax − Xmin + 1 = 16, height Ymax − Ymin + 1 = 8. Depth is bits per pixel times planes, 8 × 1 here; 24-bit PCX uses 8 bits and 3 planes. 54 filler bytes from offset 74 pad the header to 128.

## PCX run-length encoding

Pixels start at offset 128. A byte with the top two bits set (`C0` and above) holds a count in its low 6 bits, and the next byte repeats that many times. Any other byte is one pixel.

```
00000080: c400 c401 c402 c403 c400 c401 c402 c403  ................
000000a0: 0405 0001 0203 0405 0001 0203 0405 0001  ................
```

Scan line 1 is `C4 00 C4 01 C4 02 C4 03`: four runs of four, 8 bytes for a 16-byte line. Lines 5 to 8 change on every pixel, so they are 16 literal bytes each. A pixel value of `C0` or above would read as a count, so the encoder writes it as a run of one, `C1 xx`.

## PCX: the palette is at the end

The header palette holds 16 colours. Version 5 added a 256-colour palette in the last 769 bytes: the byte `0C`, then 768 bytes of RGB.

```
000000e0: 0c00 0000 ff00 0000 a000 0000 ffff ffff  ................
```

The marker sits at offset 224 (993 − 769); the colours read black, red `FF 00 00`, green `00 A0 00`, blue `00 00 FF`, white and `FF C8 00`. So the first pixel's colour is at the end of the file.

## DCX: a page table in front of PCX files

Fax software used DCX to keep several pages in one file: a table of offsets, then complete PCX images.

```
00000000: b168 de3a 0410 0000 9010 0000 0000 0000  .h.:............
```

The [signature](/magic/b1-68-de-3a/) is `0x3ADE68B1` stored little-endian. 32-bit page offsets follow, ended by a zero: page 1 at `0x1004` (4,100), page 2 at `0x1090` (4,240), and the end marker at 12. The table has 1,024 slots and this writer reserved all of them: 1,021 unused 4-byte slots fill offsets 16 to 4,099, an [offset table](/glossary/offset-table/) larger than both images.

```
00001000: 0000 0000 0a05 0108 0000 0000 0300 0100  ................
00001080: 0000 0000 c4ff c400 c400 c4ff c400 c400  ................
```

At 4,100 a PCX header begins with `0A 05 01 08`. Page 1 is 4 × 2 pixels with 3 planes of 4 bytes, so 24-bit colour. A line holds the red plane, then green, then blue: `C4 FF`, `C4 00`, `C4 00` is one red row. Page 2 at 4,240 is 3 × 3 pixels. Each page has its own header, size and depth.

## TIM: pixels with a place in video memory

A PlayStation TIM is a texture ready for the console's 1,024 × 512 frame buffer:

```
00000000: 1000 0000 0800 0000 2c00 0000 0000 e001  ........,.......
00000030: bd0b ff03 4c00 0000 8002 0000 0400 0800  ....L...........
00000040: 1032 5476 98ba dcfe 2143 6587 a9cb ed0f  .2Tv....!Ce.....
```

The [ID](/magic/10-00-00-00/) is `0x10`, then flags `0x8`: pixel mode 0 (4-bit indexed) in bits 0-2 and the CLUT bit (bit 3). Two blocks follow, each with a 12-byte header: length, VRAM X, Y, width, height. The image block is 76 bytes.

| Offset | Field | Value here |
|---|---|---|
| 8 | CLUT block length | 44 bytes |
| 12 | CLUT VRAM X, Y | 0, 480 |
| 16 | Colours per CLUT, CLUT count | 16, 1 |
| 56 | Image VRAM X, Y | 640, 0 |
| 60 | Image width | 4 units of 16 bits (16 px) |
| 62 | Image height | 8 px |

Width counts 16-bit VRAM units: one unit holds 4 pixels at 4 bits, 2 at 8 bits, two thirds of one at 24 bits. Colours are 16-bit too: red in bits 0-4, green 5-9, blue 10-14, plus a semi-transparency bit. Entry 0 is `0x0000`, drawn transparent; entry 15 is `0x03FF`, full red and green, so yellow. The left pixel is the low nibble, so the first row `10 32 54 76` reads 0, 1, 2, 3, 4, 5, 6, 7.

## XWD: a window dump that describes the screen

`xwd` dumps an X11 window. Its header, 25 big-endian 32-bit values, describes the display as much as the image.

```
00000000: 0000 0071 0000 0007 0000 0002 0000 0008  ...q............
00000010: 0000 0008 0000 0004 0000 0000 0000 0001  ................
00000030: 0000 0008 0000 0003 0000 0000 0000 0000  ................
00000060: 0000 0000 4669 6c65 2041 6e61 746f 6d79  ....File Anatomy
```

There is no magic: header size 113 comes first, then file version 7, the closest thing to a [signature](/magic/00-00-00-07/). Then pixmap format 2 (ZPixmap, whole pixels per row), depth 8, width 8, height 4. Bits per pixel (offset 44) and bytes per line (offset 48) are both 8, already a multiple of the 32-bit bitmap pad. Visual class 3 (PseudoColor) sends pixel values through a colour map, so the colour masks are 0.

The header size is 113, not 100, because it counts the window name: `File Anatomy` and a [null terminator](/glossary/null-terminator/), 13 bytes. So pixel data has no fixed offset.

Four 12-byte colour entries follow: a 32-bit pixel value, red, green and blue as 16-bit intensities, a flags byte (`0x7`, all three channels) and one [padding](/glossary/padding/) byte. Colour 0 is `FFFF 0000 0000`, red. Four 8-byte scan lines run from 161 to the end at 193.

## What the headers reveal

PCX and DCX describe a picture for a DOS paint program: a window, planes, a palette at the end. TIM describes a texture for one console, down to its place in video memory. XWD describes the screen it came from: byte order, bitmap unit, visual class, window position. Drop a file on its format page and every field gets a row, read in the browser with nothing uploaded; the [image formats](/images/) category lists the rest.

## Frequently asked questions

### Why does PCX have no magic number?

Every PCX file starts with the ZSoft mark, `0A` at offset 0, but one byte is weak proof. A reader checks the header too: known version, encoding 0 or 1, usual depth and planes, bytes per line that fit the width.

### Where is the 256-colour palette in a PCX file?

In the last 769 bytes of a version 5, 8-bit, one-plane file: the byte `0C`, then 256 RGB triplets.

### Why is the TIM width in the sample 4 and not 16?

Width is in 16-bit VRAM units, and a 4-bit pixel is a quarter of one, so 16 pixels take 4. At 8 bits it would be 8.

### What byte order does XWD use?

The header and colour map are big-endian. The byte order field at offset 28 covers pixel data only; here it is 1 (MSBFirst).
