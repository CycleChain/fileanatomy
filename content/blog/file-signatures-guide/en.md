---
title: File signatures list: magic bytes by file type
description: File signature table with hex, ASCII and offset for PNG, PDF, ZIP (50 4B 03 04), EXE (4D 5A), JPEG, gzip and more, read from real files.
date: 2026-12-11
updated: 2026-12-28
tags: file signatures, magic bytes, file type detection, hex
formats: png, pdf, zip, elf, pe, macho, class, wasm, tar, iso
---

A file signature is a fixed run of bytes at a fixed offset that names a file format. Programs read those bytes instead of trusting the file name: `89 50 4E 47 0D 0A 1A 0A` at offset 0 means PNG, `7F 45 4C 46` means ELF, and `75 73 74 61 72` (`ustar`) at offset 257 means tar. Most signatures sit at the very start of the file, some sit deeper, and several only name a container, so a careful reader checks a second field before it decides. This guide walks through each case with bytes taken from the sample files on this site.

The shorter introduction is [Magic numbers: how a file says what it is](/blog/magic-numbers/). The full list of signatures, one page per byte sequence, is the [signature dictionary](/magic/).

## File signature table

Each row was read from a sample file with `xxd`. The hex links to the dictionary page, the format to its byte map.

| Format | Hex | ASCII | Offset |
|---|---|---|---|
| [PNG](/png/) | [`89 50 4E 47 0D 0A 1A 0A`](/magic/89-50-4e-47/) | `.PNG....` | 0 |
| [JPEG](/jpeg/) | [`FF D8 FF E0`](/magic/ff-d8-ff/) | | 0 |
| [GIF](/gif/) | [`47 49 46 38 39 61`](/magic/47-49-46-38/) | `GIF89a` | 0 |
| [PDF](/pdf/) | [`25 50 44 46 2D`](/magic/25-50-44-46/) | `%PDF-` | 0 |
| [ZIP](/zip/), [DOCX](/docx/), [XLSX](/xlsx/), [APK](/apk/), JAR | [`50 4B 03 04`](/magic/50-4b-03-04/) | `PK..` | 0 |
| [gzip](/gzip/) | [`1F 8B 08`](/magic/1f-8b/) | | 0 |
| [7-Zip](/sevenzip/) | [`37 7A BC AF 27 1C`](/magic/37-7a-bc-af/) | `7z..'.` | 0 |
| [RAR 5](/rar/) | [`52 61 72 21 1A 07 01 00`](/magic/52-61-72-21/) | `Rar!....` | 0 |
| [tar](/tar/) | [`75 73 74 61 72`](/magic/75-73-74-61/) | `ustar` | 257 |
| [ISO 9660](/iso/) | [`43 44 30 30 31`](/magic/43-44-30-30/) | `CD001` | 32769 |
| [UDF](/udf/) | [`42 45 41 30 31`](/magic/42-45-41-30/) | `BEA01` | 32769 |
| [ELF](/elf/) | [`7F 45 4C 46`](/magic/7f-45-4c-46/) | `.ELF` | 0 |
| [PE / EXE / DLL](/pe/) | [`4D 5A`](/magic/4d-5a/) | `MZ` | 0 |
| [Mach-O, 64-bit](/macho/) | [`CF FA ED FE`](/magic/cf-fa-ed-fe/) | | 0 |
| [Java class](/class/) | [`CA FE BA BE`](/magic/ca-fe-ba-be/) | | 0 |
| [WebAssembly](/wasm/) | [`00 61 73 6D`](/magic/00-61-73-6d/) | `.asm` | 0 |
| [SQLite](/sqlite/) | [`53 51 4C 69 74 65 20 66 6F 72 6D 61 74 20 33 00`](/magic/53-51-4c-69/) | `SQLite format 3.` | 0 |
| [Parquet](/parquet/) | [`50 41 52 31`](/magic/50-41-52-31/) | `PAR1` | 0, last 4 bytes |
| [GGUF](/gguf/) | [`47 47 55 46`](/magic/47-47-55-46/) | `GGUF` | 0 |
| [PCAP](/pcap/), little-endian | [`D4 C3 B2 A1`](/magic/d4-c3-b2-a1/) | | 0 |
| [WAV](/wav/), [AVI](/avi/), [WebP](/webp/) | [`52 49 46 46`](/magic/52-49-46-46/) | `RIFF` | 0 |
| [RF64](/rf64/), WAV over 4 GiB | [`52 46 36 34`](/magic/52-46-36-34/) | `RF64` | 0 |
| [AIFF](/aiff/) | [`46 4F 52 4D`](/magic/46-4f-52-4d/) | `FORM` | 0 |
| [CAF](/caf/) | [`63 61 66 66`](/magic/63-61-66-66/) | `caff` | 0 |
| [MP4](/mp4/), [MOV](/mov/), [AVIF](/avif/), [HEIC](/heic/) | [`66 74 79 70`](/magic/66-74-79-70/) | `ftyp` | 4 |
| [MP3](/mp3/) with an ID3 tag | [`49 44 33`](/magic/49-44-33/) | `ID3` | 0 |
| [FLAC](/flac/) | [`66 4C 61 43`](/magic/66-4c-61-43/) | `fLaC` | 0 |
| [Ogg](/ogg/) | [`4F 67 67 53`](/magic/4f-67-67-53/) | `OggS` | 0 |
| [Matroska](/mkv/) / WebM | [`1A 45 DF A3`](/magic/1a-45-df-a3/) | | 0 |
| [BMP](/bmp/) | [`42 4D`](/magic/42-4d/) | `BM` | 0 |
| [TIFF](/tiff/), little-endian | [`49 49 2A 00`](/magic/49-49-2a-00/) | `II*.` | 0 |
| [PSD](/psd/) | [`38 42 50 53`](/magic/38-42-50-53/) | `8BPS` | 0 |
| [MSI](/msi/), old Office files | [`D0 CF 11 E0 A1 B1 1A E1`](/magic/d0-cf-11-e0/) | | 0 |
| [Debian package](/deb/) | [`21 3C 61 72 63 68 3E 0A`](/magic/21-3c-61-72/) | `!<arch>.` | 0 |
| [DMG](/dmg/) | [`6B 6F 6C 79`](/magic/6b-6f-6c-79/) | `koly` | 512 bytes before the end |

## What a signature is, exactly

A signature has two parts: the bytes and the offset where they must appear. A reader checks them with a plain comparison. Nothing is decoded and no checksum is computed, so every file manager, browser and upload filter can afford it on every file.

Three properties make a good signature:

- **Length.** Eight bytes, like PNG's, almost never occur at offset 0 of an unrelated file by chance. Two bytes, like `MZ`, occur all the time.
- **A fixed offset.** Offset 0 is the cheapest place to look. A signature at offset 32769 needs a file at least that long and a seek.
- **Something checkable after it.** A version number, a header length or a second identifier lets the reader confirm the guess.

The [glossary](/glossary/) explains the terms used here.

## Try it on your own bytes

Type a few bytes in hex or pick a file. The check runs in your browser with the matchers this site uses for its byte maps, and the file is not uploaded.

<div class="demo">
  <div class="dr">
    <input type="text" value="7F 45 4C 46 02 01 01 00" aria-label="Bytes in hex" cw-on-input="magic#typed" cw-on-focusin="magic#typed">
    <input type="file" aria-label="Pick a file" cw-on-change="magic#file">
  </div>
  <output>Edit the bytes or pick a file to see which format they belong to.</output>
</div>

For byte runs that are not signatures, such as `DE AD BE EF` fill values or a UTF-8 byte order mark, the [pattern tool](/pattern/) identifies them from pasted hex.

## Signatures at offset 0

### Readable on purpose

Most of these spell something in ASCII: `%PDF-`, `PK` (the initials of Phil Katz, who designed ZIP), `fLaC`, `OggS`, `Rar!`. The PNG signature goes further: its first byte has the high bit set and the rest contains a Windows line ending, a Ctrl-Z and a Unix line ending, so a transfer that strips the eighth bit or rewrites line endings breaks the signature before any image data is read. The [PNG signature page](/magic/89-50-4e-47/) explains each byte.

### A version right after the signature

Many formats put a version number straight after the magic bytes, and a reader checks both:

```
PDF    00000000: 2550 4446 2d31 2e37 0a25 e2e3 cfd3 0a31  %PDF-1.7.%.....1
class  00000000: cafe babe 0000 003d 0042 0a00 0200 0307  .......=.B......
wasm   00000000: 0061 736d 0100 0000 010e 0360 027f 7f01  .asm.......`....
7z     00000000: 377a bcaf 271c 0004 ee25 7dc5 3200 0000  7z..'....%}.2...
```

- The PDF header says version 1.7. The second line, `%` followed by four bytes above `0x7F` (`E2 E3 CF D3` at offset 0x0A), tells transfer tools that the file is binary.
- The class file holds minor version 0 and major version `0x003D`, which is 61, the class file version of Java 17.
- The WebAssembly module carries version 1 as a 32-bit [little-endian](/glossary/endianness/) number at offset 4.
- The 7-Zip archive says format version 0.4 in the two bytes at offset 6, then a CRC-32 of the next 20 bytes.

## Signatures that are not at offset 0

Some formats were designed before anyone expected a signature at the start, or reserve the start for something else.

**tar.** A tar archive begins with a 100-byte file name. The magic `ustar` sits inside the first header at offset 257 (0x101). In the sample it is followed by `00` and the version `30 30`:

```
00000100: 0075 7374 6172 0030 3061 6e61 746f 6d79  .ustar.00anatomy
```

**ISO 9660.** The first 32,768 bytes of a disc image are a system area the standard leaves undefined. The primary volume descriptor starts at 0x8000 with type byte `01`, and `CD001` follows at offset 32769 (`BEA01` there means UDF):

```
00008000: 0143 4430 3031 0100 4150 504c 4520 494e  .CD001..APPLE IN
```

**MP4, MOV, AVIF and HEIC.** The first box of an ISO base media file is usually `ftyp`. Its four-byte size comes first, so the type `66 74 79 70` sits at offset 4. The sample MP4 opens with `00 00 00 20 66 74 79 70`.

**PE.** `MZ` at offset 0 only says "DOS executable header". The real signature `PE\0\0` sits wherever the 32-bit field at offset 0x3C points. In [hello.exe](/pe/) that field is `B0 00 00 00`, and the bytes at 0xB0 are `50 45 00 00`. The [PE, ELF and Mach-O comparison](/blog/pe-elf-macho-compared/) follows that pointer further.

## Signatures at the end of the file

Some formats are found from their last bytes. A tool that reports "no magic bytes found at end of file" looked for such a trailing structure and did not find it. The usual cause is a truncated file: a stopped download, a full disk or a carved file cut short.

**ZIP.** A reader finds the end of central directory record, `50 4B 05 06`, by scanning backwards, because a comment of up to 65,535 bytes may follow it. In sample.zip it starts 22 bytes before the end, at 0xED:

```
000000e3: 2f72 6561 646d 652e 6d64 504b 0506 0000  /readme.mdPK....
000000f3: 0000 0200 0200 7400 0000 7900 0000 0000  ......t...y.....
```

It counts 2 entries and a central directory of 116 bytes (0x74) at offset 121 (0x79). An empty archive is only this record, and `50 4B 05 06` has [its own pattern page](/pattern/zip-end-of-central-directory/).

**PDF.** A reader starts at the last lines: `startxref`, the offset of the cross-reference table, then `%%EOF`. In sample.pdf the offset is 587, where the bytes spell `xref`:

```
00000326: 7478 7265 660a 3538 370a 2525 454f 460a  txref.587.%%EOF.
```

**TGA and DMG.** A TGA 2.0 file ends with a 26-byte footer: two 4-byte offsets, `TRUEVISION-XFILE`, a dot and a zero byte. A TGA without it is still valid, because version 1 had none. A DMG keeps its `koly` trailer 512 bytes before the end.

Other formats close with a fixed structure: PNG with the IEND chunk (`49 45 4E 44 AE 42 60 82` in its last 8 bytes), JPEG with `FF D9`, gzip with a CRC-32 and the uncompressed size. A truncated file keeps its signature and loses these.

## The container first, then what is inside

A signature often names the box rather than the thing in it. A careful reader then checks a second field.

- **ZIP.** DOCX, XLSX, PPTX, APK, JAR and EPUB files all start with `50 4B 03 04`. The entry names inside tell them apart: `word/document.xml` for Word, `AndroidManifest.xml` for an Android app. The [ZIP article](/blog/why-zip-is-read-from-the-end/) explains why those names are read from the end of the file.
- **RIFF.** `RIFF` opens WAV, WebP and AVI files. The form type at offset 8 decides: `WAVE` in [tone.wav](/wav/), `WEBP` in [sample.webp](/webp/), `AVI ` (with a trailing space) in [sample.avi](/avi/).
- **EBML.** Matroska and WebM share `1A 45 DF A3`. The DocType element inside the header says which. In [sample.mkv](/mkv/) the string `matroska` sits at offset 0x18.
- **ISO base media.** The major brand after `ftyp` separates the family: `isom` in the MP4 sample, `qt  ` in QuickTime, `avif` in AVIF and `heic` in HEIC, each at offset 8.

The [container formats article](/blog/container-formats-chunks-boxes-atoms/) shows how these boxes and chunks nest.

## What 50 4B 03 04 14 00 means

`50 4B 03 04` starts a ZIP local file header, and `14 00` is the version needed to extract: 0x0014 = 20, ZIP 2.0, the minimum for Deflate and folders:

```
zip   00000000: 504b 0304 1400 0000 0000 0060 8a5d b31d  PK.........`.]..
docx  00000000: 504b 0304 1400 0000 0800 0000 215c 98d3  PK..........!\..
apk   00000000: 504b 0304 0000 0000 0800 0000 2100 12a0  PK..........!...
```

- **Offset 4, version needed.** `0A 00` (1.0) is common on stored entries, `2D 00` (4.5) marks ZIP64. The APK sample has `00 00`, so only the first four bytes are fixed.
- **Offset 6, flags.** `00 00` here. Bit 0 marks encryption, bit 3 a data descriptor after the data, bit 11 a UTF-8 name.
- **Offset 8, method.** `00 00` is stored (ZIP sample), `08 00` is Deflate (DOCX, APK).
- **Offset 30, file name.** `hello.txt`, `[Content_Types].xml` and `AndroidManifest.xml`, with their lengths at offset 26.

DOCX, XLSX, APK and JAR are ZIP archives with no magic bytes of their own; the [Office and APK article](/blog/office-files-and-apks-are-zip-packages/) shows how entry names decide.

## Collisions and short signatures

**`CA FE BA BE`.** Java class files and Mach-O universal ("fat") binaries both start with these bytes. The bytes that follow differ: a class file has its version there (at least 45), a fat binary has the number of architectures it contains, a small number such as 2. This site's class matcher checks that the 16-bit value at offset 6 is 45 or higher for exactly this reason. The [CAFEBABE pattern page](/pattern/cafebabe/) collects other places this value turns up.

**`4D 5A`.** Two bytes match in many places, including inside compressed data. When this site searches for embedded programs it only accepts an `MZ` whose pointer at offset 0x3C leads to a real `PE\0\0` header.

**`FF D8 FF`.** Three bytes are not enough inside other data. The same search only accepts a JPEG candidate when the fourth byte starts a plausible first segment: an APPn marker (`E0` to `EF`), a quantisation or Huffman table, a frame header or a comment.

Some formats have no usable signature at all. A BMP starts with `BM`, MP3 frames start with a sync pattern of 11 set bits, a TGA file has no magic number unless it carries the optional footer, and a Wavefront OBJ file is plain text. A binary [STL](/blog/inside-an-stl-file/) opens with 80 bytes of free text. For these, this site checks the header fields for plausible values and does not search for them inside other files, because in compressed data they would turn up by chance.

## Byte order inside signatures

A signature is a byte sequence, but some of them are numbers written in a particular [byte order](/glossary/endianness/). The 64-bit Mach-O magic is the number `0xFEEDFACF`. Written little-endian, as on x86-64 and ARM64, it appears as `CF FA ED FE`. A big-endian Mach-O file would start `FE ED FA CF`. The class file version `00 3D` is big-endian, because the JVM format uses network byte order throughout.

TIFF, and therefore the Exif block inside JPEG and HEIC photos, puts the byte order into the signature itself: `49 49` (`II`) for little-endian, `4D 4D` (`MM`) for big-endian, then the number 42. In the [JPEG sample](/jpeg/) the Exif block at offset 0x1E reads `4D 4D 00 2A`: big-endian, then 42 in big-endian.

## Text files and byte order marks

Plain text formats have no signature. CSV, JSON, Markdown and source code are recognised by what their characters look like, which is a guess. A text file may begin with a byte order mark:

| Bytes | Meaning |
|---|---|
| `EF BB BF` | UTF-8 byte order mark |
| `FF FE` | UTF-16, little-endian |
| `FE FF` | UTF-16, big-endian |

The UTF-8 mark carries no byte order information, because UTF-8 has none. It only says "this text is UTF-8". It is common in files written by Windows tools and it breaks naive checks: a JSON file that starts with `EF BB BF` does not start with `{`. This site's glTF matcher removes a leading mark before it looks for the opening brace. The [UTF-8 BOM page](/pattern/utf-8-bom/) has more.

Text-based formats with structure get structural checks instead. This site detects SVG when an `<svg` root element comes first, after nothing but an optional byte order mark, XML declaration, comments, a doctype and white space, and OBJ only when every non-empty line in the first 4 KiB starts with a known OBJ keyword and at least one line defines a vertex.

## How to check a signature yourself

On macOS and Linux, `xxd` prints the first bytes of a file:

```bash
xxd -l 16 photo.png
xxd -s 257 -l 8 archive.tar      # tar magic at offset 257
xxd -s 32769 -l 5 disc.iso       # CD001 at offset 32769
```

On Windows PowerShell, `Format-Hex` does the same:

```bash
Format-Hex -Path .\photo.png -Count 16
```

Compare the bytes with the table above, or open the file on this site: the byte map colours the signature field and names it.

## What a signature does not prove

A matching signature says the file claims to be a format. It does not prove the rest of the file is valid, and it does not prove the file is only that format. A PNG can carry a ZIP archive after its last chunk and still match the PNG signature. The [file forensics article](/blog/file-forensics-overlays-polyglots-carving/) builds such a file and shows how a parser notices it. A file can also match and be broken: [our measurement of the smallest valid files](/blog/smallest-valid-files/) shows how many bytes each format needs beyond its signature before a parser accepts it.

## Frequently asked questions

### Is a magic number the same as a file signature?

Yes. "Magic number", "magic bytes" and "file signature" all mean the fixed bytes at a fixed offset that name a format. Some people keep "magic number" for numeric values such as `0xFEEDFACF`, but specifications mix the terms.

### Why do DOCX and APK files have the same signature as ZIP?

Because they are ZIP archives. The format defines which entries the archive must contain, and readers look at those entry names to tell the types apart. The signature `50 4B 03 04` only says "ZIP local file header".

### Can a file have no signature?

Yes. Plain text formats such as CSV, JSON and Markdown have none, and BMP, TGA and MP3 have signatures too short or too optional to rely on. Tools then check that the header fields hold plausible values, or guess from the characters.

### Where is the tar signature?

At offset 257, inside the first 512-byte header: `75 73 74 61 72` (`ustar`), followed by `00 30 30` in POSIX archives or by two spaces and a NUL in older GNU archives.

### Is changing a file's extension enough to change its type?

No. The bytes stay the same, so any program that reads the signature still sees the original format.
