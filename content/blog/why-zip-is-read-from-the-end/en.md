---
title: Why a ZIP file is read from the end
description: A ZIP archive keeps its table of contents at the very end. That explains self-extracting archives, appended data and why a truncated ZIP often cannot be opened.
date: 2026-12-11
updated: 2026-12-26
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

## The whole read, step by step

Here is every move a reader makes through the same 259-byte file. The order is not the order of the bytes: it starts at 0xED, goes back to 0x79, and only then reaches offset 0.

| Step | Offset | Bytes | What the reader does |
|---|---|---|---|
| 1 | 0xED | 22 | Finds `50 4B 05 06` and reads the end record: 2 entries, directory at 0x79 |
| 2 | 0x79 | 55 | Reads directory entry 1: `hello.txt`, stored, 17 bytes, local header at 0x0 |
| 3 | 0xB0 | 61 | Reads directory entry 2: `notes/readme.md`, Deflate, 20 bytes packed, 121 unpacked, local header at 0x38 |
| 4 | 0x0 | 39 | Jumps to the local header of `hello.txt` to learn where its data starts |
| 5 | 0x27 | 17 | Reads the data as it is and checks it against the CRC-32 `0x69871DB3` |
| 6 | 0x38 | 45 | Jumps to the local header of `notes/readme.md` |
| 7 | 0x65 | 20 | Inflates 20 bytes to 121 and checks them against the CRC-32 `0x1B52E780` |

Listing the archive needs only steps 1 to 3. To extract one file, the reader then does one jump and one read, however many files come before it.

The directory entry from step 2 looks like this:

```
00000079: 504b 0102 1403 1400 0000 0000 0060 8a5d  PK...........`.]
00000089: b31d 8769 1100 0000 1100 0000 0900 0000  ...i............
00000099: 0000 0000 0000 0000 8001 0000 0000 6865  ..............he
000000a9: 6c6c 6f2e 7478 74                        llo.txt
```

It starts with `50 4B 01 02`. The CRC-32 is at offset 16 of the entry (`B3 1D 87 69`), the two sizes at 20 and 24 (`11 00 00 00`, 17 bytes each), the name length at 28 (`09 00`) and the local header offset at 42 (`00 00 00 00`).

Why read the local header at all, when the directory already has the sizes? Because the local header has its own name length and extra field length, at offsets 26 and 28, and its extra field may be longer or shorter than the one in the directory. The data starts at 30 plus those two lengths: for `hello.txt` that is 0 + 30 + 9 + 0 = 39, or 0x27.

To watch these moves in the hex view, open the Read order tab on the [ZIP page](/zip/). It also works on a ZIP of your own, which is read in the browser and not uploaded.

## Finding the record

If the comment is empty, the record is exactly the last 22 bytes. The comment can be up to 65,535 bytes long, though, and nothing at the start of the file points to the record. A reader therefore searches backwards from the end for `50 4B 05 06`. It never needs to look back more than 65,557 bytes (22 plus the longest comment).

Sometimes those four bytes show up by accident inside compressed data or the comment itself. Careful readers check that the directory offset and size from a candidate record actually land on a `50 4B 01 02` central directory header before they trust it.

## Why the directory went to the end

ZIP was published in 1989, and its documentation from February of that year says the format was designed to span multiple disks, floppies at the time. Going back to fill in a table at the front would mean asking for the first disk again. With the table at the end, a writer can stream each file out with a small local header. Once every file is written it knows all the offsets, and it writes the central directory in one pass. The disk number fields serve the same design: the end record is on the last floppy, and they say on which disk the directory starts.

Parquet tables are built the same way for the same reason: the [footer of a Parquet file](/blog/inside-a-parquet-file/) is written last and read first.

Streaming has one more wrinkle. When a writer cannot go back to fill in a file's compressed size after compressing it, it sets bit 3 of the general purpose flags and writes the sizes and CRC-32 in a data descriptor after the file data. The local header then holds zeros, and a reader takes the true sizes from the central directory.

## Archives over 4 GiB

The end record has 16 bits for the entry count and 32 bits for the directory offset and size. An archive with more than 65,535 entries, or with a directory offset or size that does not fit, uses ZIP64. The fields that are too small are then filled with `FF`, and a 20-byte locator (`50 4B 06 07`) sits right before the end record. The locator gives the offset of a ZIP64 end record (`50 4B 06 06`) with 64-bit fields. The reading direction stays the same, with one more jump.

## What follows from it

Data in front of a ZIP does not bother most readers. A self-extracting ZIP for Windows is a program with the archive appended to it: Windows runs the program from the start of the file, and unzip tools find the archive from the end. Some readers adjust the offsets when the whole archive has been shifted, which is how SFX files built by plain concatenation still open. The directory ends where the end record starts, so its real start is the position of the end record minus the directory size. The difference between that and the offset in the record is the shift for every other offset.

The bytes in front do not have to be a Windows program. A Python zipapp starts with a `#!` line, and an executable JAR can start with a shell script. The [ZIP page](/zip/) opens such files too: the leading bytes become one field, "Data before the archive". A Windows, Linux or macOS program that ends in a ZIP is shown as a program, and its Contents tab lists the files in the ZIP. That also works for a signed Windows program, where the signature comes after the ZIP.

Appending works the other way round as well. A new file can be added by writing its data over the old directory and writing a new directory after it, without rewriting the rest of the archive.

A truncated download, on the other hand, loses the directory first. A reader that only trusts the directory sees nothing, although most of the files may still be complete. Recovery tools scan from the front for `50 4B 03 04` local headers instead.

## Office files, APKs and JARs

DOCX, XLSX, PPTX, APK, JAR and EPUB files are all ZIP archives with agreed entry names inside. An EPUB also has a rule for its first entry: it must be an uncompressed file named `mimetype`, with no extra field. The bytes at offset 38, right after its 30-byte local header and the name, spell out `application/epub+zip`, and a tool can identify the book from the start of the file without reading the directory.

The [ZIP page](/zip/) maps the local headers, the central directory and this end record field by field, and its Contents tab lists the entries read from the directory. The Open button next to an entry unpacks that one file in the browser, checks its CRC-32 and shows its bytes, up to 64 MB; encrypted entries do not open.

## Frequently asked questions

### Can a ZIP file be read from the start?

Yes, but not reliably. A streaming reader can walk the local headers (`50 4B 03 04`) from offset 0, and recovery tools do this when the directory is missing. It can list files that were deleted from the directory. When bit 3 of the flags is set and the local sizes are 0, it also has to work out where each file ends.

### What does "End-of-central-directory signature not found" mean?

The unzip tool searched the end of the file and did not find `50 4B 05 06`. Usually the download stopped early, so the end of the file is missing, or the file is not a ZIP at all, for example an HTML error page saved with a .zip name. Check that the first bytes are `50 4B`.

### Can a truncated ZIP be repaired?

Often in part. Every file whose local header and data are complete can usually still be extracted by scanning for `50 4B 03 04`, and a new directory can be written from those headers. Info-ZIP has `zip -FF` for this. The file that was cut in the middle is lost or incomplete.

### Why does a ZIP store the name and sizes twice?

Once in the local header before the data and once in the central directory. The directory makes listing and random access fast, and the local copy lets a tool recover files when the directory is gone. When the two disagree, tools behave differently. If the names differ, Info-ZIP `unzip` prints a warning and uses the name in the directory, while Python's `zipfile` refuses to read the entry.
