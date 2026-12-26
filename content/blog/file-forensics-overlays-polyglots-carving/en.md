---
title: File forensics: overlays, polyglots and carving
description: Data after a format's end, files that are two formats at once, and files carved from raw bytes: how each works and how to detect it, with a 396-byte PNG+ZIP.
date: 2026-12-11
updated: 2026-12-26
tags: forensics, overlay, polyglot, file carving, appended data, entropy
formats: pe, png, zip, sqlite, jpeg, gif, pdf
---

Three techniques sit at the heart of file forensics, and all three come from one fact: a parser reads only the bytes its structure points to. An **overlay** is data appended after the last structure of a format; the program or image still works, and the extra bytes ride along unseen. A **polyglot** is a file that is valid as two formats at once, because each format looks for its structure in a different place, typically one at the start and one at the end. **Carving** recovers files from raw bytes, such as a disk image, a memory dump or another file's unused regions, by searching for signatures and then using each format's own rules to find where the file ends. This article shows each technique on sample files from this site, with offsets you can check yourself.

## Where a format ends

Detecting anything appended requires knowing where the format itself stops. Formats answer that question in three ways.

**An end marker.** The format writes a fixed structure as its last element.

| Format | End marker | Bytes |
|---|---|---|
| PNG | `IEND` chunk | `00 00 00 00 49 45 4E 44 AE 42 60 82` |
| JPEG | EOI marker | `FF D9` |
| GIF | trailer | `3B` |
| ZIP | end of central directory record | `50 4B 05 06` + 18 bytes + comment |
| PDF | `%%EOF` after `startxref` | `25 25 45 4F 46` |

The samples end exactly so. [sample.png](/png/) ends with `49 45 4E 44 AE 42 60 82` at 0x81, [sample.jpg](/jpeg/) with `FF D9`, [sample.gif](/gif/) with `3B`, and [sample.zip](/zip/) with its 22-byte end record.

**The furthest structure.** Executables have no end marker. The end of a PE file is the end of the last section's raw data, or of the certificate table if there is one. An ELF file ends where its furthest program segment, section or header table ends.

**A declared length.** RIFF, GLB and ISO media files state the total size or end their last box at the end of the file, so anything after it is extra.

PDF needs care: its incremental update mechanism means a file can contain several `%%EOF` markers, one per saved revision. Only the last one ends the file.

## Overlays: data after the end

An overlay is any data after the format's end. Nothing in the format points to it, so normal tools ignore it, the program runs and the image displays. Legitimate uses are common:

- **Installers and self-extracting archives** append their payload to a small program that reads its own file and unpacks the tail.
- **Authenticode signatures** on Windows programs sit at the end of the file. The PE certificate table data directory points to them with a file offset, not an address, because they are never loaded into memory.
- **Game and application resources** are sometimes appended to the executable that reads them.

The PE sample on this site has a deliberate overlay. Its last section, `.rdata`, starts at file offset 0x600 and is 512 bytes long, so the PE format ends at 0x800. The file is 2,064 bytes:

```
000007f0: 0000 0000 0000 0000 0000 0000 0000 0000  ................
00000800: 4649 4c45 414e 4154 4f4d 592d 4f56 4c00  FILEANATOMY-OVL.
```

Sixteen bytes, `FILEANATOMY-OVL` and a NUL, sit at 0x800, and no header refers to them. Open [hello.exe](/pe/) and the byte map marks them as appended data, with a note: 16 bytes, entropy 3.63 bits per byte. A section table that ends at 0x800 and a file size of 2,064 is the whole proof. Nothing has to be guessed.

What the overlay contains is a separate question. This site reports the [entropy](/glossary/entropy/) of the appended bytes and words its conclusion as "likely": near 8 bits per byte is likely compressed or encrypted data, below 4 is likely text, tables or padding, all zeros is likely padding. Entropy is a hint about the bytes, not a finding about their purpose. If the overlay starts with a known signature, the carving described below names it.

Overlays matter beyond curiosity. Data appended to a signed Windows program changes the file hash, and a signature check may or may not cover it depending on where the data sits. Appended data in a Mach-O file breaks its code signature, as the [executable comparison](/blog/pe-elf-macho-compared/) explains.

## Polyglots: one file, two formats

A polyglot satisfies two parsers at once. The usual recipe combines a format that is read from the start with one that is read from the end. ZIP is the classic second half, because its central directory and end record sit at the end of the file and readers search backwards for them. The [ZIP article](/blog/why-zip-is-read-from-the-end/) explains why.

To see it, we built one: the 137-byte PNG sample followed by the 259-byte ZIP sample, 396 bytes in total. Where they meet:

```
00000078: c159 a80b 3a00 0000 0049 454e 44ae 4260  .Y..:....IEND.B`
00000088: 8250 4b03 0414 0000 0000 0000 608a 5db3  .PK.........`.].
```

The PNG ends with `AE 42 60 82` at 0x88, and the ZIP's first local header `50 4B 03 04` begins at 0x89. What different readers see:

- **This site** identifies a PNG (the signature at offset 0 decides) and reports two findings: "Appended data (overlay)", 259 bytes from 0x89, and an embedded ZIP at 0x89, confirmed because the ZIP reader accepts those bytes.
- **Python's `zipfile` module**, run on the same file, listed both entries (`hello.txt` and `notes/readme.md`) and read `hello.txt` correctly. The ZIP's end record still says the central directory is at offset 121, which was true before the PNG was put in front; the real position is now 258. The module found the end record by searching from the back and corrected for the 137-byte shift.
- **The PNG structure** ends at `IEND`, and nothing in it points past that chunk.

Reversing the order also works for this site: a ZIP followed by a PNG is identified as a ZIP with an overlay and an embedded PNG at offset 259. Here the ZIP's own offsets are still correct, but a reader that expects the end record in the last 22 bytes plus comment must search further.

Polyglots are used for good and bad reasons. Legitimate ones include self-extracting archives (a program plus a ZIP) and test files for parsers. Abuse includes smuggling an archive past a filter that only checks the first bytes, or serving a file that an image check accepts and a different parser later executes. The defence is the same as the detection: parse the whole structure, find where the first format ends, and treat everything after it as untrusted data.

## Carving: finding files by their signatures

Carving recovers files when no directory or file system tells you where they are: deleted files in unallocated disk space, files inside a memory dump, attachments inside a mail store, or files embedded in another file's unused regions. A carver does three things:

1. **Find candidates** by searching for signatures. The [file signatures guide](/blog/file-signatures-guide/) lists them and notes which sit at offset 0 and which deeper, such as tar's `ustar` at 257 bytes into its header.
2. **Reject chance matches.** Short signatures appear by accident, especially inside compressed data, so each candidate needs a plausibility check.
3. **Find the end.** The candidate's own structure says how long it is.

This site runs a small carver on every file it opens, but only over the regions its parser did not map, so it never "finds" a file that is really part of the outer format. Its signature table covers 41 formats. The checks against chance matches are specific:

| Candidate | Accepted only if |
|---|---|
| `MZ` | the 32-bit pointer at offset 0x3C leads to `PE\0\0` |
| `FF D8 FF` | the next byte starts a plausible segment: APPn (`E0` to `EF`), DQT, DHT, SOF0 to SOF3 or a comment |
| `7F 45 4C 46` | the class and data bytes are 1 or 2, and the version byte is 1 |
| `89 50 4E 47 ...` | the first chunk is `IHDR` with length 13 |
| `47 49 46 38` | `37 61` or `39 61` follows, so that it reads `GIF87a` or `GIF89a` |
| `FORM` | `AIFF` or `AIFC` stands at offset 8 |
| WebAssembly | a known section ID with a non-zero size follows the header |

Formats with short or no signatures, such as BMP, MP3 frames, TGA, OBJ and gzip, are left out of the search entirely, because in compressed data they would turn up by chance. After a candidate passes, the format's full parser must also accept the bytes before the site reports a finding, and the range it reports is the range that parser mapped.

### Finding the end is the hard part

The start of a carved file is a signature. The end is not. A good carver uses the format's rules:

- **Length-based formats** (RIFF, MP4 boxes, GLB, PE section table, SQLite page count × page size) state their size.
- **Marker-based formats** (JPEG `FF D9`, PNG `IEND`, GIF `3B`) end at the marker, but the marker can also appear inside a JPEG's embedded thumbnail, so a JPEG carver must skip nested images.
- **Directory-based formats** (ZIP) need the end record, which sits at the end, so a carver that starts at `PK\x03\x04` must search forward for `PK\x05\x06` and check that its offsets fit.

Carving assumes a file is stored in one contiguous run. On a fragmented disk the second half of a file may sit elsewhere, and a carver that cuts at a fixed size or at the next signature returns a damaged file. That is a limit of the technique, not of any tool.

## Deleted data inside a file

Carving also works inside single files that keep freed space. SQLite is the standard case: deleted rows leave their pages on a freelist, and their old bytes stay until the page is reused or the database is vacuumed.

In the [SQLite sample](/sqlite/), the header at 0x20 points to freelist trunk page 6, and 0x24 says there are 4 free pages. Page 6, at 0xA00, lists leaf pages 7, 8 and 5, and the 480 bytes after that list, from 0xA14, still hold `0x30` bytes left from earlier content:

```
00000a00: 0000 0000 0000 0003 0000 0007 0000 0008  ................
00000a10: 0000 0005 3030 3030 3030 3030 3030 3030  ....000000000000
```

No SQL query returns those bytes. A byte-level reader shows them, and a record carver that understands SQLite's cell format could try to rebuild rows from them. The [metadata article](/blog/file-metadata-and-privacy/) covers what this means for privacy.

## Truncation tells a story too

A file that ends too early is evidence as well: an interrupted download, a copy from failing media, or a file cut out of a disk image at the wrong length. Formats with end structures make truncation visible. A ZIP that loses its last bytes loses its end record and central directory, and a reader that relies on them finds nothing, although the local headers near the start may still be intact.

How quickly a parser notices depends on the format and on the parser. For our [smallest valid files measurement](/blog/smallest-valid-files/), we removed the last byte of each of 26 minimal files and parsed them again. For 19, this site's parsers reported the damage. For 7 they did not, which shows where a missing byte goes unnoticed because nothing in the format, or nothing the parser checks, depends on it.

## A checklist for a suspicious file

1. **Identify the format** from the signature, then confirm it with the second field (version, form type, brand, `e_lfanew`).
2. **Parse the whole structure** and note where it ends.
3. **Compare with the file size.** Any difference is an overlay or, if the file is shorter, truncation.
4. **Look at unmapped regions** inside the structure as well as after it: gaps between sections, slack after a chunk, free pages.
5. **Check appended or unmapped bytes for signatures.** A known signature that a real parser accepts is an embedded file. A match that a parser rejects is probably chance.
6. **Use entropy only as a hint.** It tells you whether bytes look like text, structure, or compressed or encrypted data, never what they are.
7. **Write down offsets.** Every finding should point to a byte range someone else can check.

This site does steps 1 to 6 in your browser when you open a file, and every finding points to its byte range.

## Frequently asked questions

### What is an overlay in a PE file?

Data after the end of the last section's raw data that no header points to. Installers, self-extracting archives and some packers keep their payload there. Authenticode signatures also sit at the end of the file, but they are referenced by the certificate table directory, so a parser can tell them apart from an unreferenced overlay.

### Is a polyglot file malicious?

Not by itself. Self-extracting archives are polyglots, and so are many parser test files. A polyglot becomes a problem when one system checks the file as one format and another system later processes it as a different format.

### What is the difference between file carving and file recovery?

File recovery usually means reading a file system's records to restore deleted entries. Carving ignores the file system and finds files by their content: signatures and internal structure. Carving works when the file system metadata is gone, but it cannot restore names, dates or fragmented files reliably.

### Why do carvers find so many false JPEGs or EXEs?

Their signatures are short. `FF D8 FF` and `MZ` appear by chance in compressed data and random bytes. A careful carver checks the next fields, such as a valid JPEG segment marker or a PE header at the offset `MZ` points to, and then parses the candidate before accepting it.

### Can entropy prove that data is encrypted?

No. Compressed and encrypted data both score close to 8 bits per byte. Entropy narrows the possibilities, and structure decides: a compression header, an encryption header or a known format signature.
