---
title: Office files and APKs are ZIP packages, byte by byte
description: XLSX, PPTX and APK files all start with PK 03 04; the entry names inside the ZIP decide whether it is a workbook, a slide deck or an Android app.
date: 2026-12-11
updated: 2026-12-22
tags: zip, xlsx, pptx, apk, office open xml, android, signing
formats: xlsx, pptx, apk, docx, zip
---

An Excel workbook, a PowerPoint deck and an Android app share the same first four bytes: `50 4B 03 04`, the [ZIP local file header signature](/magic/50-4b-03-04/). None of the three formats has a magic number of its own. A reader tells them apart by the names of the files stored inside the archive.

Below are three samples from this site: a 4,889-byte [XLSX workbook](/xlsx/), a 28,201-byte [PPTX presentation](/pptx/) and an 8,580-byte [APK](/apk/).

## The same first 30 bytes

The PowerPoint sample begins:

```
00000000: 504b 0304 1400 0000 0800 0000 215c c6af  PK..........!\..
00000010: c467 b401 0000 ba0c 0000 1300 0000 5b43  .g............[C
00000020: 6f6e 7465 6e74 5f54 7970 6573 5d2e 786d  ontent_Types].xm
00000030: 6ccd 97c9 4ec3 3010 86ef 3c45 944b 0ea8  l...N.0...<E.K..
```

That is a plain [local file header](/glossary/local-file-header/), the record that precedes every entry in a [ZIP archive](/zip/). All numbers are little-endian:

| Offset | Size | Field | Value here |
|---|---|---|---|
| 0 | 4 | Signature | `PK 03 04` |
| 4 | 2 | Version needed | `14 00`, version 2.0 |
| 6 | 2 | Flags | `0` |
| 8 | 2 | Compression method | `8`, [DEFLATE](/glossary/deflate/) |
| 10 | 2 | Time (DOS) | `00:00:00` |
| 12 | 2 | Date (DOS) | `21 5C`, 2026-01-01 |
| 14 | 4 | CRC-32 | `0x67C4AFC6` |
| 18 | 4 | Compressed size | 436 bytes |
| 22 | 4 | Uncompressed size | 3,258 bytes |
| 26 | 2 | Name length | 19 bytes |
| 28 | 2 | Extra field length | 0 |
| 30 | 19 | Name | `[Content_Types].xml` |

The XLSX sample matches it byte for byte up to offset 14.

## [Content_Types].xml marks an Office package

Office Open XML (ECMA-376, ISO/IEC 29500) builds on the Open Packaging Conventions. Every package must hold a stream named `[Content_Types].xml` at the root of the archive. It is not a part itself; it maps each part to a MIME type, either by extension (`Default`) or by exact part name (`Override`).

The PPTX sample stores `[Content_Types].xml` first, at offset 0. The XLSX sample stores it last of its nine entries, at offset 3,963 (`0xF7B` in the central directory). Both are valid, so a reader cannot rely on entry order.

This site therefore reads the [central directory](/glossary/central-directory/) and checks two things: `[Content_Types].xml` is present, and some entry starts with a known folder. The folder decides the format:

| Folder | Format | Main part |
|---|---|---|
| `word/` | [DOCX](/docx/) | `word/document.xml` |
| `xl/` | XLSX | `xl/workbook.xml` |
| `ppt/` | PPTX | `ppt/presentation.xml` |

`_rels/.rels` then names the main part through a relationship of type `officeDocument`.

## Inside the workbook

The workbook part of the XLSX sample starts at offset 3,385:

```
00000d39: 504b 0304 1400 0000 0800 0000 215c 1aba  PK..........!\..
00000d49: 1bab 3001 0000 2302 0000 0f00 0000 786c  ..0...#.......xl
00000d59: 2f77 6f72 6b62 6f6f 6b2e 786d 6c8d 51d1  /workbook.xml.Q.
```

The part compresses from 547 bytes (`0x223`) to 304 (`0x130`). Decompressed, it holds a `<sheets>` list with one sheet, `Sheet1`, linked through `r:id="rId1"`. The relationship file `xl/_rels/workbook.xml.rels` turns `rId1` into the path `/xl/worksheets/sheet1.xml`.

The [end of central directory record](/pattern/zip-end-of-central-directory/) at offset 4,867 counts 9 entries and points to the directory at `0x10C5`. [Why ZIP is read from the end](/blog/why-zip-is-read-from-the-end/) explains why readers start there.

## Inside the slide deck

The PPTX sample has 38 entries, mostly template: a slide master, eleven slide layouts and a theme. The presentation part starts at offset 1,742:

```
000006ce: 504b 0304 1400 0000 0800 0000 215c 0577  PK..........!\.w
000006de: 9c0f 3b02 0000 b40c 0000 1400 0000 7070  ..;...........pp
000006ee: 742f 7072 6573 656e 7461 7469 6f6e 2e78  t/presentation.x
```

`ppt/presentation.xml` is 3,252 bytes (`0xCB4`) and compresses to 571 (`0x23B`). Inside, `<p:sldIdLst>` lists one slide with ID 256, and `<p:sldSz>` sets the slide size to 9,144,000 by 6,858,000 EMU. At 914,400 EMU per inch, that is 10 by 7.5 inches, the 4:3 screen size.

## AndroidManifest.xml and classes.dex mark an APK

An APK has no `[Content_Types].xml`. This site calls a ZIP an APK when it holds `AndroidManifest.xml` together with `classes.dex`, `resources.arsc` or a native library under `lib/`, or when that manifest is binary XML. The sample stores the manifest first:

```
00000000: 504b 0304 0000 0000 0800 0000 2100 12a0  PK..........!...
00000010: c52b de01 0000 d404 0000 1300 0000 416e  .+............An
00000020: 6472 6f69 644d 616e 6966 6573 742e 786d  droidManifest.xm
```

Version needed is `00 00`, and the date `21 00` decodes to 1980-01-01, the earliest DOS date. The manifest is binary, not text: decompressed, its 1,236 bytes start with `03 00 08 00`, the Android binary XML header. The decompressed `classes.dex` starts with `dex\n037\0`, the Dalvik executable magic and version 037.

## A stored entry aligned to 4 bytes

`resources.arsc` is stored without compression (method `0`), and its header carries a 9-byte extra field:

```
0000022d: 7265 736f 7572 6365 732e 6172 7363 35d9  resources.arsc5.
0000023d: 0500 0400 0000 0002 000c 0028 0000 0000  ...........(....
```

The extra field has ID `0xD935`, 5 bytes of data, the value 4 and three zero bytes. Its job is [alignment](/glossary/alignment/): the 40-byte resource table starts at offset 580, a multiple of 4. Android can then map the table straight from the file without copying it.

## The APK Signing Block before the central directory

The last local entry, `META-INF/MANIFEST.MF`, ends at offset 2,238. The next 1,858 bytes are zeros. At offset 4,096 (`0x1000`) begins something no plain ZIP has.

This is the APK Signing Block, defined by APK Signature Scheme v2 and later. It sits between the entry data and the central directory, so ZIP readers never see it. Its layout:

| Offset | Size | Field | Value here |
|---|---|---|---|
| 4096 | 8 | Block size | 4,088 bytes |
| 4104 | 8 | Pair length | 617 bytes |
| 4112 | 4 | Pair ID | `0x7109871A`, v2 signature |
| 4729 | 8 | Pair length | 617 bytes |
| 4737 | 4 | Pair ID | `0xF05368C0`, v3 signature |
| 5354 | 8 | Pair length | 2,806 bytes |
| 5362 | 4 | Pair ID | `0x42726577`, verity padding |
| 8168 | 8 | Block size, again | 4,088 bytes |
| 8176 | 16 | Magic | `APK Sig Block 42` |

The block ends where the central directory begins:

```
00001fe0: 0000 0000 0000 0000 f80f 0000 0000 0000  ................
00001ff0: 4150 4b20 5369 6720 426c 6f63 6b20 3432  APK Sig Block 42
00002000: 504b 0102 0000 0000 0000 0800 0000 2100  PK............!.
```

A verifier finds the block from the end. It reads the central directory offset in the end record, `0x2000`, and checks the 16 bytes before it for the magic. The size just before the magic gives the start. The padding pair makes the whole block 4,096 bytes, so the central directory lands on offset 8,192, a 4,096-byte boundary.

The sample also keeps the older v1 JAR signature in `META-INF/`, where `MANIFEST.MF` lists a SHA-256 digest for each of the three app entries. Its `S.SF` carries the line `X-Android-APK-Signed: 2, 3`, which tells a verifier that v2 and v3 signatures must also be present.

## Frequently asked questions

### Why does my XLSX or APK file open as a ZIP archive?

Because it is one. XLSX, PPTX, DOCX and APK files are ZIP archives with fixed entry names. Renaming the file to `.zip` lets any archive tool list and extract its parts. On this site you need no renaming: the Contents tab lists the parts, and Open shows one of them.

### How can a program tell an XLSX from a PPTX if both start with PK?

It reads the entry names from the central directory. An Office package must contain `[Content_Types].xml`, and its main part lives under `xl/` for a workbook, `ppt/` for a presentation or `word/` for a document.

### Does [Content_Types].xml have to be the first entry?

No. The Open Packaging Conventions do not fix the entry order. The PPTX sample here stores it first, and the XLSX sample stores it ninth and last.

### What is the APK Signing Block?

It is a block of ID-value pairs inserted between the last entry's data and the central directory. It holds the v2 and v3 signatures, which cover the whole file except the block itself. It ends with a size field and the 16-byte magic `APK Sig Block 42`.
