---
title: Inside TIFF, Exif and ICC profiles, byte by byte
description: Exif is a TIFF directory tree, and an ICC profile is a 128-byte header plus a tag table. We walk a 496-byte TIFF and a 584-byte profile by hand.
date: 2026-12-11
updated: 2026-12-26
tags: tiff, exif, icc, colour management, metadata
formats: tiff, icc
---

Besides pixels, a photo carries metadata (when, how and where it was taken) and a colour profile (what its numbers mean as colours). The metadata is almost always a TIFF directory, even inside a JPEG. The profile is an ICC profile, with the same layout in a JPEG, a PNG (zlib-compressed there), a TIFF or a `.icc` file. A [PSD file](/blog/inside-a-psd-file/) keeps both among its numbered resources: Exif in 1058 and the ICC profile in 1039.

The examples come from two samples made for this site: a 496-byte [TIFF](/tiff/) with Exif and GPS directories, and a 584-byte [ICC profile](/icc/) for an sRGB-style display.

## The 8-byte TIFF header

```
00000000: 4949 2a00 0800 0000 0f00 0001 0400 0100  II*.............
```

The first two bytes set the byte order: `II` (Intel) means little-endian, `MM` (Motorola) big-endian (see [endianness](/glossary/endianness/)). Then comes 42 in that order, `2A 00`. That is why the [signature](/magic/49-49-2a-00/) of a little-endian TIFF is `49 49 2A 00` and a big-endian one starts [`4D 4D`](/magic/4d-4d/) `00 2A`. The last four bytes are the offset of the first directory: `0x8`, right after the header.

## An IFD is a count, entries and a link

An [IFD](/glossary/ifd/) (image file directory) has three parts: a 2-byte entry count, 12-byte entries sorted by tag, and a 4-byte offset of the next IFD. Here the count at offset 8 is `0F 00`, 15 entries, so they fill bytes 10 to 189. The next-IFD offset at 190 is 0: the file has one page.

An entry is a 2-byte tag, a 2-byte type (1 BYTE, 2 ASCII, 3 SHORT, 4 LONG, 5 RATIONAL…), a 4-byte count and a 4-byte value or offset. The first, at offset 10, is `00 01 04 00 01 00 00 00 08 00 00 00`: tag `0x0100` ImageWidth, type 4 (LONG), count 1, value 8. A value that fits in four bytes is stored in the entry; otherwise the last field is an offset. The BitsPerSample entry at offset 34 has type 3 (SHORT) and count 3, which is six bytes, so it points to `0xC2`:

```
00000020: 0000 0201 0300 0300 0000 c200 0000 0301  ................
...
000000c0: 0000 0800 0800 0800 4669 6c65 2041 6e61  ........File Ana
```

At `0xC2` sit three SHORTs of 8: 8 bits each for red, green and blue. The other tags of IFD0 give an 8 × 4 px uncompressed RGB image (Compression 1, PhotometricInterpretation 2), the description `File Anatomy TIFF sample`, Software, DateTime `2026:01:01 00:00:00`, and StripOffsets and StripByteCounts. A value of odd length, like the 25-byte description, gets one [padding](/glossary/padding/) byte, because the next value should start at an even offset.

## Exif is a TIFF IFD

The last two tags of IFD0 point to more IFDs. Tag `0x8769` holds `0x104`, the Exif IFD:

```
00000100: 3a30 3000 0500 9a82 0500 0100 0000 4601  :00...........F.
```

The first four bytes end the DateTime string. Then `05 00` counts 5 entries, laid out like IFD0's. The first is tag `0x829A` ExposureTime, type 5 (RATIONAL), count 1, at offset `0x146`. A RATIONAL is two LONGs, numerator and denominator:

```
00000140: 0000 0000 0000 0100 0000 7d00 0000 0e00  ..........}.....
```

At `0x146`, `01 00 00 00 7D 00 00 00` is 1/125, an exposure of 0.008 s. The next pair, 14/5, is the FNumber, f/2.8. The other Exif entries are ISOSpeedRatings 100, DateTimeOriginal `2026:01:01 00:00:00` and ColorSpace 1, sRGB.

That is all [Exif](/glossary/exif/) is. In a [JPEG](/jpeg/), the APP1 segment holds `Exif`, two zero bytes, then this structure: TIFF header, IFD0, Exif IFD. Offsets count from that TIFF header, so a JPEG with Exif carries a small TIFF file. A [HEIC](/heic/) photo carries the same structure as an [item of type `Exif`](/blog/inside-a-heic-photo/).

## The GPS IFD

Tag `0x8825` points to `0x16A`, a third IFD with its own tag numbers. Its count is `02 00`, and the entries follow:

```
00000170: 0400 0000 0203 0000 1200 0200 0700 0000  ................
00000180: 8801 0000 0000 0000 5747 532d 3834 0000  ........WGS-84..
```

GPSVersionID holds four BYTEs, `2, 3, 0, 0`, in the entry. GPSMapDatum points to 7 ASCII bytes at `0x188`: `WGS-84`. The sample holds no coordinates; a phone adds GPSLatitude and GPSLongitude here, three RATIONALs each (see [metadata and privacy](/blog/file-metadata-and-privacy/)).

The pixels come last: StripOffsets 400 (`0x190`), StripByteCounts 96, which is 8 × 4 × 3 bytes. TIFF allows any order, because a reader only follows offsets.

## The ICC profile: a 128-byte header

An ICC profile is big-endian, whatever file holds it, and its header is always 128 bytes:

```
00000000: 0000 0248 0000 0000 0440 0000 6d6e 7472  ...H.....@..mntr
00000010: 5247 4220 5859 5a20 07ea 0001 0001 0000  RGB XYZ ........
00000020: 0000 0000 6163 7370 0000 0000 0000 0000  ....acsp........
```

| Offset | Size | Field | Value in the sample |
|---|---|---|---|
| 0 | 4 | Profile size | 584 (`0x248`) |
| 8 | 4 | Version | `04 40` = 4.4.0 |
| 12 | 4 | Device class | `mntr`, display |
| 16 | 4 | Colour space | `RGB ` |
| 20 | 4 | Profile connection space | `XYZ ` |
| 24 | 12 | Creation date | 2026-01-01 00:00:00 |
| 36 | 4 | Profile signature | `acsp` |
| 64 | 4 | Rendering intent | 0, perceptual |
| 68 | 12 | PCS illuminant | X 0.9642, Y 1.0000, Z 0.8249 |
| 84 | 16 | Profile ID | `0880E609…837FB58C` |

The magic number is not at offset 0: it is [`acsp`](/magic/61-63-73-70/) at offset 36. Class and colour space are [FourCC](/glossary/fourcc/) codes. The version byte `0x40` packs two numbers: minor 4 in the high half, bug-fix 0 in the low half. The illuminant is D50 in s15Fixed16 numbers: `00 00 F6 D6` is 63,190 / 65,536 = 0.9642. The profile ID is an MD5 of the whole profile with the flags, rendering intent and ID fields set to zero. The parser recomputes it: valid.

## The tag table

At offset 128 a 4-byte count, 10, starts the tag table. Each entry is 12 bytes: a signature, an offset from the start of the profile and a size.

```
00000080: 0000 000a 6465 7363 0000 00fc 0000 004c  ....desc.......L
...
000000e0: 0000 0020 6754 5243 0000 0228 0000 0020  ... gTRC...(... 
```

| Tag | Meaning | Offset | Size |
|---|---|---|---|
| `desc` | Profile description | `0xFC` | 76 |
| `cprt` | Copyright | `0x148` | 100 |
| `wtpt` | Media white point | `0x1AC` | 20 |
| `chad` | Chromatic adaptation | `0x1C0` | 44 |
| `rXYZ`, `gXYZ`, `bXYZ` | Red, green, blue colorants | `0x1EC`, `0x200`, `0x214` | 20 each |
| `rTRC`, `gTRC`, `bTRC` | Tone curves | `0x228` | 32 |

The three tone curves share the same 32 bytes. The table fills bytes 132 to 251, and the tag data runs from 252 (`0xFC`) to the last byte: 584 bytes in all.

## Inside the tag data

Each tag's data starts with a 4-byte type signature and 4 reserved bytes. `desc` is an `mluc` (multi-localized Unicode) record. Its one `enUS` string is UTF-16BE: `File Anatomy sRGB sample`. The colorants are `XYZ ` values; red is X 0.4361, Y 0.2225, Z 0.0139. The curve at `0x228` is a `para`, a parametric curve:

```
00000230: 0003 0000 0002 6666 0000 f2a7 0000 0d59  ......ff.......Y
00000240: 0000 13d0 0000 0a5b                      .......[
```

Function type 3 has a linear segment, then a power curve: g 2.4, a 0.9479, b 0.0521, c 0.0774, d 0.0405. These are the sRGB transfer function's numbers. A colour engine makes each channel linear with the curve, then reaches XYZ under D50 with the colorant matrix. A second profile maps that to a screen or printer.

## Frequently asked questions

### Is Exif a separate file format from TIFF?

No. Exif data is a TIFF header plus IFDs, with tags the Exif standard adds. In a JPEG it sits in the APP1 segment after `Exif` and two zero bytes, and in a HEIC photo in an item of type `Exif`. In a TIFF file the Exif IFD hangs off IFD0 through tag `0x8769`.

### Why do rTRC, gTRC and bTRC point to the same offset?

The tag table maps each signature to an offset and a size, and nothing stops two tags from sharing data. When all channels use one curve, one copy is enough.

### Where is the magic number of an ICC profile?

At offset 36: the four bytes `acsp`. Offset 0 holds the profile size, which differs per file.
