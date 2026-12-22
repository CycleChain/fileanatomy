---
title: The smallest valid files, measured for 25 formats
description: We built minimal files for 25 formats by hand and ran this site's parsers on them: WebAssembly needs 8 bytes, ZIP 22, PNG 67, PDF 298 and tar 1,536.
date: 2026-12-11
updated: 2026-12-22
tags: original data, minimal files, file formats, parsers, measurement
formats: wasm, gzip, tga, zip, rar, gif, obj, macho, sevenzip, svg, flac, wav, gltf, class, bmp, elf, png, ico, mp3, dds, mp4, pdf, pe, sqlite, tar
---

The smallest valid file we measured is an 8-byte empty WebAssembly module, `00 61 73 6D 01 00 00 00`, followed by a 20-byte gzip file, a 21-byte TGA image and a 22-byte empty ZIP archive. A zero-byte file is smaller still, but it has no signature, so no tool can tell which format it is meant to be.

By kind, the smallest image is a 21-byte TGA (GIF 29, BMP 58, PNG 67), the smallest archive a 22-byte ZIP, the smallest audio file among them a 42-byte FLAC with no samples (WAV 44, one MP3 frame 96), and the smallest program laid out to run a 132-byte ELF. We wrote the smallest structurally complete file we could for 25 formats, byte by byte, and ran each one through the parsers this site uses for its byte maps. A one-page PDF needs 298 bytes, a Windows PE header with no sections 328, an SQLite database with one page 512, and a tar archive with one empty file 1,536, because tar works in 512-byte blocks. The table below lists all 26 files (ELF has two), how each was built, and whether the parser noticed when we removed the last byte.

## The results

Sorted by size. "Detected one byte short" says whether the parser reported a problem when the file's last byte was removed.

| Format | Bytes | What the file contains | Detected one byte short |
|---|---|---|---|
| [WebAssembly](/wasm/) | 8 | `\0asm` and version 1, no sections (an empty module) | no |
| [gzip](/gzip/) | 20 | 10-byte header, empty Deflate stream (`03 00`), CRC-32 and size | yes |
| [TGA](/tga/) | 21 | 18-byte header, one 24-bit pixel, no footer | yes |
| [ZIP](/zip/) | 22 | end of central directory record only (an empty archive) | yes |
| [RAR](/rar/) | 24 | RAR 5 signature, main archive header, end of archive header | yes |
| [GIF](/gif/) | 29 | `GIF89a`, 1×1 image, no colour table, three LZW codes, trailer | yes |
| [OBJ](/obj/) | 31 | three vertices and one triangle, no final newline | no |
| [Mach-O](/macho/) | 32 | 64-bit header for x86-64, MH_EXECUTE, zero load commands | yes |
| [7-Zip](/sevenzip/) | 32 | signature header with a zero-length next header (an empty archive) | no |
| [SVG](/svg/) | 41 | `<svg xmlns="http://www.w3.org/2000/svg"/>` | yes |
| [FLAC](/flac/) | 42 | `fLaC` and one STREAMINFO block, zero samples, no frames | yes |
| [WAV](/wav/) | 44 | RIFF/WAVE, 16-byte PCM `fmt ` chunk, empty `data` chunk | yes |
| [glTF (GLB)](/gltf/) | 48 | GLB header and one JSON chunk, `{"asset":{"version":"2.0"}}` | yes |
| [Java class](/class/) | 53 | class `A` extends `java/lang/Object`, four constant pool entries | yes |
| [BMP](/bmp/) | 58 | 1×1 24-bit pixel, BITMAPINFOHEADER, row padded to 4 bytes | yes |
| [ELF](/elf/) | 64 | ELF64 header only, ET_REL, no segments and no sections | yes |
| [PNG](/png/) | 67 | 1×1 greyscale pixel: signature, `IHDR`, one `IDAT`, `IEND` | yes |
| [ICO](/ico/) | 70 | one 1×1 32-bit image: directory, BITMAPINFOHEADER, pixel, AND mask | no |
| [MP3](/mp3/) | 96 | one MPEG-1 Layer III frame, 32 kbit/s, 48 kHz, mono, all-zero side information | yes |
| [ELF](/elf/), runnable layout | 132 | ELF64 header, one `PT_LOAD` program header, 12 bytes of x86-64 code for `exit(42)` | no |
| [DDS](/dds/) | 132 | `DDS ` and the 124-byte header, one 32-bit RGBA pixel | no |
| [MP4](/mp4/) | 132 | `ftyp` box and a `moov` box holding only `mvhd` (no tracks) | yes |
| [PDF](/pdf/) | 298 | one blank 1×1 point page: catalog, page tree, page, xref table, trailer | yes |
| [PE / EXE](/pe/) | 328 | DOS header, `PE\0\0`, COFF header, PE32+ optional header with 16 empty data directories, no sections | no |
| [SQLite](/sqlite/) | 512 | one 512-byte page: 100-byte header and an empty schema table | yes |
| [tar](/tar/) | 1,536 | one header for an empty file `a` and the two zero end blocks | yes |

AIFF and CAF joined the site later and are not in the table. An [AIFF](/aiff/) file with a `COMM` chunk and no sound takes 38 bytes, less than the FLAC. A [CAF](/caf/) file with an empty `data` chunk takes 68.

## The method

Each file was written by a script that assembles the bytes field by field: little-endian and big-endian integers, CRC-32 values computed over the right ranges, and for PNG a zlib stream produced by a standard Deflate library. No sample file was trimmed or edited. Then the script ran three checks on each file.

**1. The parser accepts it.** The file is passed to `parse()` from this site's `src/formats`, the same code that draws the byte maps. A file counts as valid when all of these hold:

```ts
const m = parse(bytes, 'en');
const format = FORMATS.find((f) => f.match(bytes));
const valid =
  format?.key === expectedKey &&                        // detected as the intended format
  m.err === '' &&                                       // the parser did not stop early
  m.short === undefined &&                              // no structure ends past the file
  !m.fields.some((f) => f.bad || f.cut !== undefined);  // no bad value, no clipped field
```

`bad` marks a checksum that does not match or an offset out of bounds, and `cut` marks a field the parser had to clip because the file ended inside it.

**2. One byte shorter.** The same check runs again on the file without its last byte. "Detected" in the table means the shorter file fails the check.

**3. A second opinion where one was available.** Six of the files were also opened with Python's standard library, which has its own independent readers for these formats:

| File | Python module | Result |
|---|---|---|
| gzip, 20 bytes | `gzip.decompress` | an empty byte string |
| ZIP, 22 bytes | `zipfile.ZipFile` | no entries, `testzip()` reports no error |
| tar, 1,536 bytes | `tarfile.open` | one member, `a` |
| WAV, 44 bytes | `wave.open` | 1 channel, 8,000 Hz, 8 bit, 0 frames |
| SQLite, 512 bytes | `sqlite3`, `PRAGMA integrity_check` | `ok`, 0 schema entries |
| PNG, 67 bytes | `zlib.decompress` on the `IDAT` data | `00 00`: one filter byte and one grey pixel |

All 26 files passed check 1, and all six passed check 3. The run used this site's code as of 2026-12-11.

## What "valid" means here, and what it does not

The files are built to follow each format's specification as we read it: required structures present, checksums right, sizes consistent. That is the claim, and it is narrower than it sounds.

- **Valid is not useful.** An empty ZIP holds no files, the FLAC file holds no audio, the MP4 has no tracks, and the PE file has no sections and no code. They are the smallest files the formats define, not the smallest files that do something.
- **The MP4 file has no track.** The ISO base media format asks for at least one `trak` box inside `moov`, so this is the smallest file this site's parser accepts, not a fully conforming MP4.
- **We did not run the programs.** The 132-byte ELF is laid out as a Linux x86-64 program that calls `exit(42)`, and the 328-byte PE has the headers Windows reads, but neither was executed. Windows in particular may refuse a PE image with no sections, and the PE's `SizeOfHeaders` field (512) is larger than the file.
- **Smaller files may exist.** These are the smallest we built, not proven minimums. Overlapping headers is a known trick for shrinking executables: a PE header can start inside the DOS header, and ELF fields can share bytes. We kept every structure separate so each field can be read on its own.
- **One parser, one opinion.** The main check is this site's parsers. Where a parser is lenient, a file it accepts may still be rejected by a stricter reader. The one-byte-shorter test shows where that leniency is.

## What the one-byte test showed

For 19 of the 26 files, removing the final byte made the parser report a problem: a field clipped at the end of the file, a structure that runs past it, or a checksum that no longer fits. For 7 it did not:

- **WebAssembly (7 bytes).** The version field is cut to 3 bytes, and the parser shows those 3 bytes as an unmapped region instead of an error.
- **7-Zip (31 bytes).** The cut start header is shown as unmapped data after the signature.
- **PE (327 bytes).** The last 8 bytes are the reserved sixteenth data directory. Cut to 7, they are shown as padding, and nothing the parser checks depends on them.
- **ICO, DDS and the runnable ELF.** The last field is pixel data or code, and the parser shows the shorter field without flagging it.
- **OBJ.** Without its last character the face line reads `f 1 2`, which the parser accepts as a face with two vertices.

None of these are claims about the formats. They show where this site's parsers stop checking, and we report them as found.

## Notes on individual formats

**WebAssembly, 8 bytes.** The binary format starts with the magic `00 61 73 6D` and a 32-bit version, and every section is optional. A module with no sections is valid and does nothing.

**gzip, 20 bytes.** The Deflate stream `03 00` is one final block with fixed Huffman codes containing only the end-of-block code: three header bits, seven bits of end code and six bits of padding. The [compression article](/blog/compression-inside-files/) explains the block types.

**ZIP, 22 bytes.** An archive with no entries is just its end of central directory record: `50 4B 05 06` and 18 zero bytes. The [ZIP article](/blog/why-zip-is-read-from-the-end/) explains why the record that comes last is the one a reader needs first.

**GIF, 29 bytes.** No global or local colour table is required. LZW with a minimum code size of 2 needs three 3-bit codes for one pixel (clear, the pixel, end of information), packed into the two bytes `44 01`.

**PNG, 67 bytes.** The signature (8), `IHDR` (25), an `IDAT` holding a 10-byte zlib stream (22) and `IEND` (12). The pixel data is two bytes before compression: filter type 0 and one grey value. The [container article](/blog/container-formats-chunks-boxes-atoms/) explains the chunk layout.

**PDF, 298 bytes.** Three objects (catalog, pages, one page with a 1×1 point media box), a cross-reference table with exact byte offsets, a trailer, `startxref` and `%%EOF` without a final newline. The cross-reference table takes 89 of those bytes, because every entry is exactly 20 bytes by definition.

**SQLite, 512 bytes.** 512 is the smallest page size SQLite allows, and the file needs one page: the 100-byte header followed by an empty table B-tree leaf for the schema. Python's `sqlite3` also opens a zero-byte file as an empty database, but an empty file has no header, so no tool can identify it as SQLite from its bytes.

**tar, 1,536 bytes.** One 512-byte header and two 512-byte zero blocks that mark the end of the archive. An archive with no entries at all is the two zero blocks, 1,024 bytes, and Python's `tarfile` opens it, but it carries no `ustar` magic, so it cannot be identified by signature either.

## Bytes needed beyond the signature

Comparing each file with its signature shows how much structure a format demands before it is a file at all.

| Format | Signature | Minimal file | Extra bytes required |
|---|---|---|---|
| WebAssembly | 4 | 8 | 4 |
| ZIP | 4 | 22 | 18 |
| GIF | 6 | 29 | 23 |
| FLAC | 4 | 42 | 38 |
| PNG | 8 | 67 | 59 |
| SQLite | 16 | 512 | 496 |
| tar | 5, at offset 257 | 1,536 | 1,531 |

Formats with fixed-size units (SQLite pages, tar blocks) pay for a whole unit even when it is empty. Chunk-based formats pay for each required chunk's header and checksum. The [file signatures guide](/blog/file-signatures-guide/) lists the signatures themselves.

## Formats we left out

We did not build files for formats whose smallest valid form needs encoded payload we could not check independently, or a large required structure: JPEG (Huffman-coded scan data), WebP (a VP8 or VP8L bitstream), Ogg and Opus, AAC, X.509 certificates (a signature that must verify), DOCX, XLSX, PPTX and APK (required parts and, for APK, a signing block), and the disc, installer and 3D formats with large fixed headers (ISO, DMG, MSI, AVI, Matroska, WebM, binary FBX, Blender, 3DS, Granny). A missing row means we did not measure it, not that it cannot be small.

## How to cite this

The numbers above are this site's measurement as of 2026-12-11, using the method described here. Cite them as: File Anatomy, "The smallest valid files, measured for 25 formats", fileanatomy.com, 2026. Each file can be rebuilt from its description in the table and checked by opening it on the matching format page of this site, which runs the same parser in your browser.

## Frequently asked questions

### What is the smallest valid file of any format here?

The empty WebAssembly module, 8 bytes: `00 61 73 6D 01 00 00 00`. Among formats that carry a checksum, the smallest is the 20-byte gzip file.

### Why is a minimal tar archive so much larger than a ZIP?

tar stores everything in 512-byte blocks: a header block per entry and two zero blocks at the end. ZIP has variable-length records, and an empty ZIP is only the 22-byte end record.

### Is an empty file a valid file?

For SQLite, in a sense: SQLite opens a zero-byte file as an empty database. But an empty file has no signature, so nothing can tell which format it is meant to be. For most other formats here, an empty file is invalid.

### Do these files work in real applications?

We checked six of them with Python's standard library readers, and all six opened. We did not open the others in other applications or run the two executables, so we make no claim about them beyond this site's parsers.
