---
title: DICOM and NITF, byte by byte: imagery behind headers
description: A DICOM file wraps pixels in a 128-byte preamble, DICM and tagged data elements; a NITF file uses a fixed-width ASCII header and a table of segment lengths.
date: 2026-12-11
tags: dicom, nitf, medical imaging, satellite imagery, tag-length-value, fixed-width fields
formats: dicom, nitf
---

A CT slice travels as [DICOM](/dicom/); a satellite image often travels as [NITF](/nitf/). Both formats put a long, field-by-field description in front of the pixels, but they build it in opposite ways. DICOM is a list of tagged elements, and each one states its own name, type and length. NITF is a form of fixed-width ASCII boxes, where the position of a field is its name.

Both samples hold an image of the same shape: an 8 × 8 greyscale gradient, 8 bits per pixel, 64 bytes of pixels. The DICOM file is 764 bytes, the NITF file 907. Both were made for this project and hold no real data.

## DICOM: 128 bytes of nothing, then DICM

A DICOM Part 10 file starts with a 128-byte preamble. The application decides its content; unused, it is all zeros:

```
00000070: 0000 0000 0000 0000 0000 0000 0000 0000  ................
00000080: 4449 434d 0200 0000 554c 0400 c400 0000  DICM....UL......
```

The [magic number](/glossary/magic-number/) is at offset 128, not 0: the four ASCII bytes [`DICM`](/magic/44-49-43-4d/). The preamble lets a file be two things at once; an application may put a [TIFF](/tiff/) header there.

## Data elements: tag, VR, length, value

After `DICM` comes a sequence of data elements, a [tag-length-value](/glossary/tlv/) design. In the sample's encoding each element has four parts:

| Part | Size | First element in the sample |
|---|---|---|
| Tag | 4 | `02 00 00 00`: group `0002`, element `0000` |
| VR | 2 | `UL`, unsigned 32-bit |
| Length | 2 | 4 |
| Value | 4 | `C4 00 00 00` = 196 |

The tag is two little-endian 16-bit numbers ([endianness](/glossary/endianness/)), written `(0002,0000)`. This one is File Meta Information Group Length: 196 bytes of group `0002` follow, from offset 144 to offset 340.

The VR, value representation, is the type in two ASCII letters. A few VRs, like `OB` (other byte), `OW`, `SQ` and `UN`, add 2 reserved bytes and a 4-byte length so they can hold large values:

```
00000090: 0200 0100 4f42 0000 0200 0000 0001 0200  ....OB..........
000000a0: 0200 5549 1a00 312e 322e 3834 302e 3130  ..UI..1.2.840.10
000000b0: 3030 382e 352e 312e 342e 312e 312e 3700  008.5.1.4.1.1.7.
```

`(0002,0001)` File Meta Information Version is `OB`, reserved `00 00`, length 2, value `00 01`. Then `(0002,0002)` Media Storage SOP Class UID, VR `UI`, length 26 (`0x1A`): `1.2.840.10008.5.1.4.1.1.7`, Secondary Capture Image Storage. The final `00` is [padding](/glossary/padding/): every value has an even length, UIDs are padded with a zero byte and text with a space.

## The meta group says how to read the rest

Group `0002` is always explicit VR little endian. Its `(0002,0010)` Transfer Syntax UID says how the rest is encoded; here it is `1.2.840.10008.1.2.1`, Explicit VR Little Endian, so nothing changes. Implicit VR Little Endian (`1.2.840.10008.1.2`) drops the VR from every element, and a reader looks each tag up in the data dictionary instead. JPEG and JPEG 2000 transfer syntaxes compress only the pixel data.

The meta group ends with `(0002,0013)` Implementation Version Name, `FILE_ANATOMY`. UIDs starting with `2.25.` are a [UUID](/glossary/uuid/) written as one decimal number.

## Patient, image, pixels

Group `0008` describes the instance: Image Type `DERIVED\SECONDARY` (a backslash separates values), Modality `OT` (other), Conversion Type `WSD` (workstation). Group `0010` is the patient:

```
000001d0: 4353 0400 5753 4420 1000 1000 504e 0a00  CS..WSD ....PN..
000001e0: 414e 4f4e 594d 4f55 5320 1000 2000 4c4f  ANONYMOUS .. .LO
```

`(0010,0010)` Patient's Name has VR `PN`, length 10: `ANONYMOUS` and a space of padding. In real files this group must be removed or replaced before sharing. Elements come in ascending tag order, so after the study and series UIDs of group `0020` comes group `0028`, the image description. From offset 598 it holds Samples per Pixel 1, Photometric Interpretation `MONOCHROME2` (0 is black), Rows 8, Columns 8, Bits Allocated 8, Bits Stored 8, High Bit 7 and Pixel Representation 0 (unsigned). Those numbers are binary `US` values, not text.

The last element is the image:

```
000002b0: e07f 1000 4f42 0000 4000 0000 0004 080c  ....OB..@.......
```

`(7FE0,0010)` Pixel Data, VR `OB`, length 64, starts at offset 688; the pixels fill offsets 700 to 763. So 700 of the 764 bytes describe 64 bytes of image.

## NITF: a form with fixed boxes

A NITF 2.1 file starts with its profile name and version in ASCII:

```
00000000: 4e49 5446 3032 2e31 3030 3342 4630 3146  NITF02.1003BF01F
00000010: 414e 4154 4f4d 5920 2032 3032 3630 3130  ANATOMY  2026010
00000020: 3130 3030 3030 3046 696c 6520 416e 6174  1000000File Anat
```

Nothing marks where one field ends: the specification fixes each width, and a reader counts.

| Offset | Size | Field | Value in the sample |
|---|---|---|---|
| 0 | 4 | File profile name | [`NITF`](/magic/4e-49-54-46/) |
| 4 | 5 | File version | `02.10` |
| 9 | 2 | Complexity level | `03`, up to 2048 × 2048 px, under 50 MB |
| 11 | 4 | Standard type | `BF01` |
| 15 | 10 | Originating station | `FANATOMY` |
| 25 | 14 | File date and time | `20260101000000` |
| 39 | 80 | File title | `File Anatomy NITF sample` |
| 119 | 1 | Security classification | `U`, unclassified |

Unused text is padded with spaces (`0x20`). The security block runs from offset 119 to 285, 167 bytes of classification, codewords, release and declassification fields. It is never left out. NATO's NSIF 1.0 uses the same layout with `NSIF01.00`.

## One binary field and the segment table

After copy number `00000`, number of copies `00000` and encryption `0`, offset 297 holds `00 00 00`: the background colour, three binary bytes in an otherwise ASCII header. The originator name `File Anatomy` follows. At offset 342 the header switches from description to layout:

```
00000150: 2020 2020 2020 3030 3030 3030 3030 3039        0000000009
00000160: 3037 3030 3034 3034 3030 3130 3030 3433  0700040400100043
00000170: 3930 3030 3030 3030 3036 3430 3030 3030  9000000006400000
```

| Offset | Size | Field | Value |
|---|---|---|---|
| 342 | 12 | File length | `000000000907` |
| 354 | 6 | Header length | `000404` |
| 360 | 3 | Image segments | `001` |
| 363 | 6 | Image subheader length | `000439` |
| 369 | 10 | Image length | `0000000064` |
| 379–393 | 3 each | Graphic, reserved, text, DES, reserved extension segments | `000` |

These are ASCII decimal digits, and none of them is an offset. A [segment](/glossary/segment/) is found by adding lengths: the image subheader starts at the header length, 404, and its data at 404 + 439 = 843. The file length, 907, is 843 + 64.

## The image subheader

At offset 404, `IM` opens the image subheader, with image identifier `SAMPLE001`. It repeats the 167-byte security block for this one image, then gives what a decoder needs:

```
000002f0: 3849 4e54 4d4f 4e4f 2020 2020 5649 5320  8INTMONO    VIS 
00000300: 2020 2020 3038 5220 304e 4331 4d20 2020      08R 0NC1M   
```

Rows and columns are `00000008` (offsets 737 and 745). Then pixel value type `INT`, representation `MONO`, category `VIS` (visible), 8 bits per pixel, justification `R`, compression `NC` (not compressed; `C3` is JPEG, `C8` JPEG 2000) and 1 band. The pixels run from offset 843 to the end.

## Frequently asked questions

### Why does a DICOM file start with 128 zero bytes?

The preamble is for application use and is zeros when unused. A reader skips it and checks for `DICM` at offset 128.

### What is a VR in DICOM?

The value representation: two ASCII letters giving the type of an element, such as `UI` for UIDs, `US` for unsigned 16-bit numbers, `PN` for person names and `OB` for raw bytes.

### How do I find the image in a NITF file?

Add the lengths in the file header: the image subheader starts at the header length (404) and the pixels 439 bytes later, at 843.

### Is a NITF file text or binary?

The headers are fixed-width ASCII fields padded with spaces or zeros. In the file header only the 3-byte background colour is binary; image subheaders add binary lookup tables when they have any. The image data after each subheader is binary, raw or compressed.
