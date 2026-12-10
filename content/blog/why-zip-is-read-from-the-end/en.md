---
title: Why a ZIP file is read from the end
description: The table of contents of a ZIP archive sits at the very end of the file. That choice explains self-extracting archives, appended data and why a truncated ZIP often cannot be opened.
date: 2026-12-11
tags: zip, archives, central directory, docx, apk
formats: zip
---

Most file formats put their header first. ZIP puts the part that matters most, its table of contents, at the end. An unzip tool opens the file by seeking to the last bytes and reading backwards.

## The end of central directory record

The last structure in a ZIP file is the end of central directory record, 22 bytes plus an optional comment. Here it is in the 259-byte sample from the [ZIP page](/zip/):

```
000000ed: 504b 0506 0000 0000 0200 0200 7400 0000  PK..........t...
000000fd: 7900 0000 0000                           y.....
```

Read as little-endian numbers:

| Bytes | Field | Value |
|---|---|---|
| `50 4B 05 06` | Signature | `PK\x05\x06` |
| `00 00` | This disk number | 0 |
| `00 00` | Disk where the directory starts | 0 |
| `02 00` | Entries on this disk | 2 |
| `02 00` | Entries in total | 2 |
| `74 00 00 00` | Directory size | 116 bytes |
| `79 00 00 00` | Directory offset | 121 |
| `00 00` | Comment length | 0 |

The record says where the central directory starts (offset 121) and how long it is. The reader jumps there and finds one entry per file: name, sizes, CRC-32, compression method and the offset of that file's local header.

## Finding the record

If the comment is empty, the record is exactly the last 22 bytes. The comment can be up to 65,535 bytes long, though, and nothing at the start of the file points to the record. A reader therefore searches backwards from the end for `50 4B 05 06`, looking at most 65,557 bytes (22 plus the longest comment).

Sometimes those four bytes show up by accident inside compressed data or the comment itself. Careful readers check that the directory offset and size from a candidate record actually land on a `50 4B 01 02` central directory header before they trust it.

## Why the directory went to the end

ZIP was designed in 1989, when archives were often written to floppy disks and tapes that could not seek back. A writer could stream each file out with a small local header, and only when every file was written did it know all the offsets. It then wrote the central directory in one pass at the end. Spanned archives use the disk number fields for the same reason: the directory lands on the last floppy.

Streaming has one more wrinkle. When a writer does not know a file's compressed size before it compresses it, it sets bit 3 of the general purpose flags and writes the sizes and CRC-32 in a data descriptor after the file data. The local header then holds zeros, so only the central directory has the true sizes.

## What follows from it

Data in front of a ZIP does not bother most readers. A self-extracting archive is a Windows program with a ZIP appended to it: Windows runs the program from the start of the file, and unzip tools find the archive from the end. Some readers adjust the offsets when the whole archive has been shifted, which is how SFX files built by plain concatenation still open.

Appending works the other way round as well. A new file can be added by writing its data over the old directory and writing a new directory after it, without rewriting the rest of the archive.

A truncated download, on the other hand, loses the directory first. A reader that only trusts the directory sees nothing, although most of the files may still be complete. Recovery tools scan from the front for `50 4B 03 04` local headers instead.

## Office files, APKs and JARs

DOCX, XLSX, PPTX, APK, JAR and EPUB files are all ZIP archives with agreed entry names inside. An EPUB has one extra rule: its first entry must be an uncompressed file named `mimetype`, so the bytes at offset 38, right after its 30-byte local header and the name, spell out `application/epub+zip`, and a tool can identify the book from the start of the file without reading the directory.

The [ZIP page](/zip/) maps the local headers, the central directory and this end record field by field, and its Contents tab lists the entries read from the directory.
