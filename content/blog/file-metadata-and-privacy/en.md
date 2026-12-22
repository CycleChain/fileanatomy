---
title: File metadata and privacy: what your files say about you
description: Names, dates, software, devices and deleted data hide next to a file's content: where they sit in JPEG, PNG, PDF, DOCX, ZIP, tar and gzip, with real bytes.
date: 2026-12-11
updated: 2026-12-22
tags: metadata, privacy, exif, xmp, document properties, forensics
formats: jpeg, heic, png, webp, wav, rf64, aiff, caf, pdf, docx, zip, gzip, tar, sevenzip, iso, gltf, sqlite, pe, macho
---

Almost every file format has fields that describe the file rather than hold its content: who made it, when, with which software, on which device, and sometimes where. When you send a file, you send those fields too. A photo can carry the camera model and GPS position in its Exif block, a Word document the author's name in `docProps/core.xml`, a tar archive the user name of whoever packed it, an executable the version of the compiler that built it. None of this shows up when you look at the picture or read the text. This article shows where these fields sit, byte by byte, in the sample files on this site, and how to check a file before you share it.

## Where metadata lives: a map

Each row is a field in a sample file on this site, with its offset and its value as stored.

| Format | Field | Offset in sample | Value in the sample |
|---|---|---|---|
| [JPEG](/jpeg/) | Exif `Make` (tag `0x010F`) | 0x50 | `File Anatomy` |
| JPEG | Exif `Software` (tag `0x0131`) | 0x48 | `PIL` |
| JPEG | comment segment (`FF FE`) | 0x62 | `File Anatomy sample` |
| [HEIC](/heic/) | Exif `Make`, GPS position | 0x70C, 0x7BA | `Example Phones`, 12° 34' 56" N 65° 43' 21" E (invented) |
| [PNG](/png/) | `tEXt` chunk, keyword `Comment` | 0x29 | `binary atlas sample` |
| [WebP](/webp/) | `XMP ` chunk | 0x7A | a 114-byte XMP packet |
| [WAV](/wav/) | `LIST`/`INFO`, `INAM` and `ISFT` | 0x38, 0x52 | `File Anatomy tone`, `mkwav.py` |
| [RF64](/rf64/) | `bext` originator, date, coding history | 0x138, 0x178, 0x292 | `File Anatomy`, `2026-12-22`, `A=PCM,F=8000,…` (invented) |
| [AIFF](/aiff/) | `NAME`, time of a `COMT` comment | 0x2E, 0x92 | `File Anatomy tone`, 2026-01-01 00:00:00 |
| [CAF](/caf/) | `info` strings `title` and `comments` | 0x62, 0x7D | `File Anatomy tone`, `440 Hz sine` |
| [gzip](/gzip/) | original file name, modification time | 0x14, 0x04 | `anatomy.txt`, 2025-12-10 00:00:00 UTC |
| [ZIP](/zip/) | DOS date and time per entry | 0x0A | 2026-12-10 12:00:00 |
| [tar](/tar/) | user name, group name, UID, GID | 0x109, 0x129, 0x6C, 0x74 | `anatomy`, `anatomy`, 1000, 1000 |
| [7-Zip](/sevenzip/) | modification times | 0xC0 | 2025-12-31 21:00:00 UTC |
| [ISO 9660](/iso/) | system identifier, recording time | 0x8008, 0x80AE | `APPLE INC., TYPE: 0002`, 2026-12-10 23:49:29 |
| [PDF](/pdf/) | document information dictionary | 0x212 | `/Title (Sample) /Producer (fileanatomy.com)` |
| [DOCX](/docx/) | `docProps/meta.xml` | in the ZIP | `CocoaOOXMLWriter/2685.3` |
| [glTF](/gltf/) | `asset.generator` | 0x15 | `Khronos glTF Blender I/O v5.2.40` |
| [PE](/pe/) | COFF `TimeDateStamp`, Rich header | 0xB8, 0x80 | 2023-11-14 22:13:20 UTC, Visual Studio 2019 16.11 tools |
| [Mach-O](/macho/) | `LC_UUID`, `LC_BUILD_VERSION` | 0x298, 0x2B0 | a build UUID, SDK 26.5, ld 1230.1.0 |

The samples were made for this site, so their values are harmless. The same fields in your own files hold your name, your machine and your clock.

## Photos: Exif, XMP and comments

JPEG photos from cameras and phones carry an Exif block in an APP1 segment. Exif is a small TIFF file inside the JPEG: a byte-order mark, the number 42, and an offset to the first image file directory (IFD), a list of 12-byte entries each with a tag, a type, a count and a value or an offset to it.

```
00000010: 0048 0000 ffe1 0048 4578 6966 0000 4d4d  .H.....HExif..MM
00000020: 002a 0000 0008 0003 010f 0002 0000 000d  .*..............
00000030: 0000 0032 0112 0003 0000 0001 0001 0000  ...2............
00000040: 0131 0002 0000 0004 5049 4c00 0000 0000  .1......PIL.....
00000050: 4669 6c65 2041 6e61 746f 6d79 0000 fffe  File Anatomy....
```

The [JPEG sample](/jpeg/) has `FF E1` at 0x14, 72 bytes long, then `Exif\0\0`, then `4D 4D 00 2A` (big-endian TIFF). IFD0 at 0x26 holds three entries. The first, tag `01 0F` (Make), type 2 (ASCII), count 13, points to offset 0x32 in the TIFF block, which is 0x50 in the file, where `File Anatomy` is stored. Tag `01 12` is Orientation, value 1. Tag `01 31` is Software, `PIL`, short enough to fit in the entry itself.

A [HEIC](/heic/) photo keeps the same TIFF block in an item of type `Exif`; the [HEIC article](/blog/inside-a-heic-photo/) finds the GPS position in it.

A real phone photo has many more entries. The ones that matter most for privacy:

| Tag | Name | What it reveals |
|---|---|---|
| `0x010F`, `0x0110` | Make, Model | the device |
| `0x0131` | Software | the app or firmware version |
| `0x9003` | DateTimeOriginal | when the photo was taken, in local time |
| `0xA431` | BodySerialNumber | the camera's serial number, when present |
| `0x8825` | GPSInfo | an offset to a GPS IFD with latitude, longitude, altitude and time |

Exif can also hold a thumbnail in a second IFD. Some editors crop or retouch the main image and leave the old thumbnail in place, so the thumbnail can show what was cropped away.

XMP is a second metadata system, an XML packet that Adobe introduced. JPEG stores it in another APP1 segment, PNG in an `iTXt` chunk, WebP in an `XMP ` chunk, HEIC in an item of type `mime`. The [WebP sample](/webp/) has one at 0x72, an empty RDF document. XMP often carries editing history: the software, the original file name and the edit steps.

PNG has its own text chunks: `tEXt` (Latin-1), `zTXt` (compressed) and `iTXt` (UTF-8). The sample's `tEXt` chunk at 0x21 holds the keyword `Comment` and the text `binary atlas sample`. Screenshot tools and image editors often write their name or the source window title here.

## Documents: Office properties and the PDF Info dictionary

A DOCX, XLSX or PPTX file is a ZIP archive, and its properties live in two XML parts:

- `docProps/core.xml`: `dc:creator` (the author), `cp:lastModifiedBy`, `dcterms:created`, `dcterms:modified`, `cp:revision`, plus title, subject and keywords.
- `docProps/app.xml`: the application and its version, the company name, the template, the total editing time, and counts of pages, words and characters.

In the [DOCX sample](/docx/), saved by macOS `textutil`, `core.xml` and `app.xml` are both empty elements, so the file names no author. It does carry a third part, `docProps/meta.xml`, with `<generator>CocoaOOXMLWriter/2685.3</generator>`: the writer still names itself and its build. Documents written by full office suites usually fill `core.xml` from the user's account name.

Office files also keep things that are not called metadata: tracked changes and comments with author names, hidden slides, speaker notes, embedded images at their original resolution and with their own Exif, and the original file names of embedded objects.

PDF has two places for document data. The document information dictionary is a plain object that the trailer points to with `/Info`. In the [PDF sample](/pdf/) it is object 7:

```
00000210: 6a0a 3c3c 202f 5469 746c 6520 2853 616d  j.<< /Title (Sam
00000220: 706c 6529 202f 5072 6f64 7563 6572 2028  ple) /Producer (
00000230: 6669 6c65 616e 6174 6f6d 792e 636f 6d29  fileanatomy.com)
```

In real files it also holds `/Author`, `/Creator` (the application that made the original document), `/Producer` (the library that wrote the PDF), `/CreationDate` and `/ModDate`. The second place is an XMP stream referenced from the catalog, which usually repeats the same data and can add more.

PDF also allows incremental updates: an editor appends changed objects, a new cross-reference table and a new trailer to the end of the file instead of rewriting it. The old objects stay in the file. Text you deleted, or a page you replaced, can still be in the bytes, just no longer referenced. Saving with a "save as" or "optimise" option usually rewrites the file without the old revisions.

## Archives: names, owners and clocks

Archive formats copy file system details into the archive.

**tar** stores, for every entry, the numeric user and group IDs, the user and group names, the permission bits and the modification time. In the [tar sample](/tar/), the first entry has UID and GID 1000 and the names `anatomy` and `anatomy`:

```
00000100: 0075 7374 6172 0030 3061 6e61 746f 6d79  .ustar.00anatomy
00000110: 0000 0000 0000 0000 0000 0000 0000 0000  ................
00000120: 0000 0000 0000 0000 0061 6e61 746f 6d79  .........anatomy
```

On a personal computer the user name is often the owner's first name. PAX extended headers, which modern tar tools add for long names and precise times, can also carry access times, change times and extended attributes.

**gzip** stores the original file name and the modification time, unless the tool is told not to. In the gzip sample the name `anatomy.txt` sits at 0x14 and the time at 0x04. Compressing `invoice-for-acme.pdf` keeps that name inside the `.gz`, even if you rename the `.gz` file.

**ZIP** stores a DOS date and time for each entry, in local time with no time zone, plus optional extra fields with Unix times and user IDs. The "version made by" field in the central directory records the host system: the ZIP sample says Unix.

**7-Zip** stores 64-bit Windows FILETIME values in UTC. The sample's three entries all say 2025-12-31 21:00:00 UTC, which is midnight in a UTC+3 time zone. That is likely the local midnight of the machine that set those times, and that is how a UTC timestamp can still hint at where someone was.

**ISO images** record a system identifier and creation times in the primary volume descriptor. The [ISO sample](/iso/) says `APPLE INC., TYPE: 0002` at 0x8008, which names the operating system that wrote it, and 2026-12-10 23:49:29 as the recording time.

## Programs and build artifacts

Compiled programs carry details about the build machine. The [PE, ELF and Mach-O comparison](/blog/pe-elf-macho-compared/) reads them in full; the ones with privacy impact are:

- **Debug paths.** A Windows program built with debug information has a CodeView record (`RSDS`) in its debug directory with the full path of the PDB file, often including the developer's user name, such as `C:\Users\name\source\repos\...`. The PE sample has no debug directory. ELF and Mach-O files built with debug information carry source paths in their DWARF sections.
- **Build timestamps.** The PE `TimeDateStamp` records the link time unless the build is set up to be reproducible. The sample's value, exactly 1,700,000,000 seconds after 1970, was likely set on purpose.
- **Toolchain versions.** The Rich header in PE files lists the compiler and linker builds. Mach-O's `LC_BUILD_VERSION` lists the SDK and linker, and the glTF sample's `asset.generator` names the exporter and its version.
- **Build IDs and UUIDs.** These identify one build exactly. They are useful for matching crash reports and equally useful for matching two copies of the same file.

## Deleted data that is still in the file

Some formats free space without erasing it. SQLite is the clearest example. When rows are deleted, their pages go on a freelist and are reused later, and unless the `secure_delete` pragma is on, the old bytes stay where they were.

The [SQLite sample](/sqlite/) has a freelist of four pages. The header field at 0x20 points to trunk page 6, and the field at 0x24 says 4 pages in total. Page 6 starts at 0xA00 and lists leaf pages 7, 8 and 5:

```
00000a00: 0000 0000 0000 0003 0000 0007 0000 0008  ................
00000a10: 0000 0005 3030 3030 3030 3030 3030 3030  ....000000000000
```

The 480 unused bytes of that page, from 0xA14 on, still hold `0x30` bytes: the character `0`, the same filler as the long note that the live `fruit` table keeps in its overflow chain. Pages 7 and 8 are the same. No query returns these bytes, but anyone with the file can read them. Running `VACUUM` rebuilds the database without free pages.

Other places where removed content can survive: PDF incremental updates, Office files with tracked changes, Exif thumbnails, the slack space at the end of a cluster in a disk image, and the unmapped regions between structures that this site shows in grey.

## How to check a file before you share it

1. **Open it in a tool that shows every field.** On this site, drop the file on any format page: the byte map lists every field with its value, it runs in your browser, and the file is not uploaded. The properties of an Office file are compressed inside the ZIP: press Open next to `docProps/core.xml` and `docProps/app.xml` in the Contents tab to read them.
2. **Search the text fields.** Look for your name, your user name, your computer name, `/Users/`, `C:\Users\`, e-mail addresses and company names.
3. **Check the dates.** Creation and modification times can contradict a story or reveal a time zone.
4. **Look for GPS data in photos.** An Exif `GPSInfo` tag means coordinates are present.
5. **Look past the end.** Data after the format's last structure is invisible in normal viewers. The [forensics article](/blog/file-forensics-overlays-polyglots-carving/) explains overlays.
6. **Strip, then check again.** Exporting a copy without metadata, the document inspector in office suites, or re-saving an image without Exif usually works, but some tools leave thumbnails, XMP or embedded files behind. Verify the result the same way.

## What stripping does not remove

Metadata removal clears fields. It does not change the content. A photo still shows what the camera saw, including reflections, street signs and screens. A document still has its writing style, its template and, in some cases, hidden tracking such as unique words or spacing per copy. The file system also keeps its own times and owner for the file, but those are not part of the file's bytes and are not sent with it, except when an archive copies them in, as tar, ZIP and 7-Zip do.

## Frequently asked questions

### Does a screenshot contain metadata?

Usually less than a camera photo, but often some: the PNG may carry text chunks with the software name, a creation time or a colour profile, and some tools add XMP. Check the `tEXt`, `iTXt` and `eXIf` chunks.

### Do social networks remove Exif data?

Many large platforms strip Exif from the copy they show to others, but policies differ and change, and the original upload may be kept. The safe approach is to remove location and device data yourself before uploading.

### Is metadata in a PDF removed when I print to PDF?

Printing to PDF creates a new file and drops the original's incremental updates, but the new file gets its own `/Producer`, `/Creator` and dates, and some writers fill `/Author` from your account name. Check the information dictionary of the result.

### Can a ZIP file reveal my user name?

The ZIP format itself stores file names, times and a host system. Extra fields written by some Unix tools add numeric user and group IDs. A tar archive inside it stores user and group names directly.

### How can I see all metadata in a file without uploading it?

Open the file on this site. Parsing happens in your browser, and the byte map shows every field, including text chunks, Exif tags, PDF properties and archive headers. The files inside an archive or an Office document open from the Contents tab.
