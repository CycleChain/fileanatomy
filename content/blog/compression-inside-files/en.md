---
title: Compression inside files: Deflate, zlib, gzip and more
description: Where compressed bytes sit in PNG, PDF, ZIP, DOCX, gzip and 7z files, how to spot Deflate, zlib, gzip, LZMA2 and zstd by header, and what entropy tells you.
date: 2026-12-11
updated: 2026-12-26
tags: compression, deflate, zlib, gzip, lzma, zstd, entropy
formats: zip, gzip, png, pdf, docx, sevenzip, xz, lzma, blend
---

Most file formats do not compress the whole file. They compress one part, such as the pixels of a PNG, the page content of a PDF or each entry of a ZIP archive, and keep the structure around it readable. The algorithm under PNG, PDF, ZIP, DOCX and gzip is the same one, [Deflate](/glossary/deflate/), wrapped three different ways: raw inside ZIP, with a two-byte zlib header inside PNG and PDF, and with a ten-byte gzip header in `.gz` files. Newer formats use LZMA2 (7-Zip, xz) or Zstandard. Each wrapper starts with recognisable bytes, and compressed data has a measurable signature of its own: its entropy is close to 8 bits per byte. This article shows each case with bytes from the samples on this site.

## gzip vs Deflate vs zlib

Deflate is the compressed data itself, zlib is Deflate plus a 2-byte header and an Adler-32 checksum, and gzip is Deflate plus a 10-byte header and an 8-byte trailer with a CRC-32 and the length. The same Deflate stream fits all three wrappers. Converting between them means rewriting the header and the trailer, not compressing again.

| | Deflate | zlib | gzip |
|---|---|---|---|
| Specification | RFC 1951 | RFC 1950 | RFC 1952 |
| Header | none | 2 bytes, usually `78 01`, `78 5E`, `78 9C` or `78 DA` | 10 bytes: `1F 8B 08`, flags, 4-byte time, XFL, OS |
| Checksum | none | Adler-32 of the uncompressed data, 4 bytes, big-endian | CRC-32 of the uncompressed data, 4 bytes, little-endian |
| Length | none | none | uncompressed size modulo 2^32, 4 bytes, little-endian |
| Minimum overhead | 0 bytes | 6 bytes | 18 bytes |
| Found in | ZIP entries, inside zlib and gzip | PNG, PDF, HTTP `deflate` | `.gz` and `.tgz` files, HTTP `gzip` |

The sections below show each wrapper in a real file.

## One algorithm, three wrappings

Deflate, defined in RFC 1951, combines LZ77 (replace a repeated run of bytes with a back-reference to an earlier copy) with Huffman coding (give frequent symbols shorter codes). A Deflate stream is a sequence of blocks. Each block starts with three bits: one that says whether it is the final block, and two that give its type: stored (uncompressed), compressed with the fixed Huffman tables from the specification, or compressed with tables sent in the block itself.

Deflate has no header, no checksum and no length. The wrappers add them.

### Raw Deflate in ZIP

A ZIP entry with compression method 8 holds a raw Deflate stream right after its local header. The ZIP headers carry what Deflate lacks: the compressed size, the uncompressed size and a [CRC-32](/glossary/crc-32/) of the uncompressed data. In the [ZIP sample](/zip/), the second entry, `notes/readme.md`, says method 8, compressed size 20, uncompressed size 121:

```
00000040: 0800 0060 8a5d 80e7 521b 1400 0000 7900  ...`.]..R.....y.
00000050: 0000 0f00 0000 6e6f 7465 732f 7265 6164  ......notes/read
00000060: 6d65 2e6d 6453 56f0 cb2f 492d e62a 49cd  me.mdSV../I-.*I.
00000070: 2e4a 2c52 a01b c505 0050 4b01 0214 0314  .J,R.....PK.....
```

The 20 bytes from `53 56 F0` at 0x65 to `00` at 0x78 expand to 121 bytes: a heading line and the Turkish word "tekrar" ("again") repeated 16 times. LZ77 stores the first "tekrar " once and every later repetition as a short back-reference, so the data shrinks to a sixth of its size. The first entry, `hello.txt`, is only 17 bytes and is stored with method 0: compressing it would not have saved anything.

### zlib in PNG and PDF

zlib (RFC 1950) adds a two-byte header and a four-byte Adler-32 checksum of the uncompressed data. The first byte, CMF, is almost always `78`: method 8 (Deflate) and a 32 KiB window. The second byte, FLG, is chosen so that the 16-bit value `CMF × 256 + FLG` is divisible by 31, and its top two bits record how hard the compressor worked. That gives a short list of common starts:

| Bytes | Compression level hint |
|---|---|
| `78 01` | fastest |
| `78 5E` | fast |
| `78 9C` | default |
| `78 DA` | maximum |

Both samples on this site show it. The [PNG sample's](/png/) `IDAT` chunk at 0x48 starts its data with `78 DA`, maximum compression:

```
00000048: 0000 0029 4944 4154 78da 0dc7 3101 0000  ...)IDATx...1...
00000058: 0cc2 3084 210c 6115 5159 5bbe 24b1 7191  ..0.!.a.QY[.$.q.
00000068: 98d4 d655 fa99 9d9b ec83 c521 7817 f217  ...U.......!x...
00000078: c159 a80b                                .Y..
```

The 41 bytes expand to 52: four rows of a 4×4 RGB image, each row one filter-type byte plus 12 bytes of colour. The last four bytes of the zlib stream, `17 F2 17 C1` at 0x75, are the Adler-32 of those 52 bytes, and the PNG chunk's own CRC-32 `59 A8 0B 3A` follows. Note that the PNG CRC covers the compressed bytes, while Adler-32 covers the decompressed ones.

The [PDF sample's](/pdf/) object 6 is a stream with `/Filter /FlateDecode`, and its data starts with `78 9C`, the default level:

```
000001b0: 656e 6774 6820 3332 202f 4669 6c74 6572  ength 32 /Filter
000001c0: 202f 466c 6174 6544 6563 6f64 6520 3e3e   /FlateDecode >>
000001d0: 0a73 7472 6561 6d0a 789c 3350 3050 3054  .stream.x.3P0P0T
```

The 32 compressed bytes expand to 27: `0 0 1 rg 40 40 120 30 re f`, a drawing command that fills a rectangle. Compression made this stream five bytes larger. The 6 bytes of zlib overhead and the cost of describing a short text with Huffman codes outweigh what LZ77 can find in 27 bytes with almost no repetition. Writers that compress every stream regardless of size pay this cost.

### gzip

gzip (RFC 1952) has a ten-byte header, optional fields, the Deflate stream, and an eight-byte trailer with a CRC-32 and the uncompressed size modulo 2^32. The [gzip sample](/gzip/) uses every optional field:

```
00000000: 1f8b 081e 00b8 3869 0203 0800 4641 0400  ......8i....FA..
00000010: 6465 6d6f 616e 6174 6f6d 792e 7478 7400  demoanatomy.txt.
00000020: 6d61 6465 2066 6f72 2066 696c 6561 6e61  made for fileana
00000030: 746f 6d79 2e63 6f6d 004e fc73 cbcc 4955  tomy.com.N.s..IU
```

`1F 8B` is the signature, `08` means Deflate, and the flags byte `1E` sets four options: a header CRC, an extra field, an original file name and a comment. The modification time `00 B8 38 69` is 2025-12-10 00:00:00 UTC. Then come the extra field (8 bytes), the name `anatomy.txt`, the comment `made for fileanatomy.com`, and a 16-bit header CRC at 0x39. The Deflate stream starts at 0x3B and runs 58 bytes. The trailer at 0x75 holds CRC-32 `0x2D37E57B` and size `E4 00 00 00`, 228 bytes. The [metadata article](/blog/file-metadata-and-privacy/) explains why that file name and timestamp matter.

Two header bytes are easy to miss: `02` at offset 8 is XFL, "maximum compression", and `03` at offset 9 is the operating system, Unix. The last line of the file holds the end of the Deflate stream and the trailer:

```
00000070: b7a1 a311 007b e537 2de4 0000 00         .....{.7-....
```

`7B E5 37 2D` is the CRC-32 written little-endian, and `E4 00 00 00` is the size.

## gzip and deflate in HTTP

`Content-Encoding: gzip` means the response body is a complete gzip file, with the `1F 8B` header and the CRC-32 trailer. `Content-Encoding: deflate` means a zlib stream that starts with `78`, not raw Deflate, despite its name. Some early servers sent raw Deflate under that label, so major browsers accept both forms and decide by the first two bytes. That ambiguity is why servers almost always choose `gzip`, or Brotli (`br`) when the client lists it in `Accept-Encoding`. Both encodings carry the same Deflate data, so they differ in size by only the 12 extra bytes of gzip framing.

Library names add to the confusion. This is which call writes which wrapper:

| Wrapper | Python `zlib` (`wbits`) | Node.js `zlib` | PHP |
|---|---|---|---|
| raw Deflate | `-15` | `deflateRawSync` | `gzdeflate` |
| zlib | `15` (the default) | `deflateSync` | `gzcompress` |
| gzip | `31` | `gzipSync` | `gzencode` |

PHP's `gzcompress` writes zlib, not gzip. In Python, `zlib.decompress(data, 47)` reads both zlib and gzip, because `wbits` = 32 + 15 asks for automatic header detection.

## Where the compressed bytes sit

| Format | What is compressed | Method | Wrapper | Starts with |
|---|---|---|---|---|
| PNG | all `IDAT` data, concatenated | Deflate | zlib | `78 xx` in the first `IDAT` |
| PDF | each stream with `/FlateDecode` | Deflate | zlib | `78 xx` after `stream` |
| ZIP, DOCX, XLSX, PPTX, APK, JAR | each entry, separately | usually Deflate (method 8), or stored (0) | none (raw) | no marker; read the method field |
| gzip (`.gz`, `.tgz`) | the whole input | Deflate | gzip | `1F 8B 08` |
| 7-Zip | packed streams, often several files together | LZMA2, LZMA, others | 7z headers | coder ID in the header |
| [XZ](/xz/) (`.xz`, `.txz`) | the whole input | LZMA2 | xz | `FD 37 7A 58 5A 00` |
| [LZMA](/lzma/) (`.lzma`, `.tlz`) | the whole input | LZMA | a 13-byte header | none; often `5D 00 00` |
| Zstandard (`.zst`, compressed `.blend`) | the whole input | zstd | zstd frame | `28 B5 2F FD` |
| bzip2 | the whole input | Burrows-Wheeler | bzip2 | `42 5A 68` (`BZh`) |

Three patterns stand out. Office files and APKs compress per entry, so one entry can be read without decompressing the others. gzip and xz compress a single stream, which is why a tar archive becomes `.tar.gz`: tar bundles, gzip compresses. 7-Zip compresses several files as one "solid" stream by default, which finds repetition across files but means reading the last file requires decompressing the ones before it.

In the [7-Zip sample](/sevenzip/), the packed stream at 0x20 is 50 bytes, and the header describes a single folder with coder `21`, LZMA2 with a 4 KB dictionary, that unpacks to 46 bytes and holds two files of 21 and 25 bytes. Here the "compressed" data is larger than the input, again because the input is tiny.

## Stored entries: when not to compress

Compression has a fixed cost: headers, Huffman tables, and for tiny inputs a stream that is bigger than the original. Formats handle this in three ways:

- **Per-entry choice.** ZIP lets each entry be stored (method 0). The `hello.txt` entry in the ZIP sample is stored, 17 bytes in, 17 bytes out.
- **Stored blocks.** A Deflate encoder can emit a stored block when compression does not help, costing 5 bytes of block header instead of expanding the data.
- **Rules that require storing.** EPUB requires its first entry, `mimetype`, to be stored, so the media type sits uncompressed at offset 38 and a tool can read it without a decompressor. The [ZIP article](/blog/why-zip-is-read-from-the-end/) has the details.

Already compressed data, such as JPEG photos or MP4 video inside a DOCX or an APK, gains nothing from Deflate, and good writers store it.

## Recognising compressed data by its entropy

Shannon entropy measures how evenly the 256 byte values are used, in bits per byte. Text uses a small set of values unevenly and scores low. Good compression removes predictability, so its output looks close to random and scores close to 8.

The [DOCX sample](/docx/) makes this measurable. Its entry `word/theme/theme1.xml` is 4,391 bytes of XML that Deflate shrinks to 991 bytes, 22.6% of the original. This site's entropy function gives:

| Bytes | Size | Entropy |
|---|---|---|
| theme1.xml, decompressed | 4,391 bytes | 4.95 bits per byte |
| theme1.xml, compressed in the DOCX | 991 bytes | 7.76 bits per byte |
| the whole [PPTX sample](/pptx/) | 28,201 bytes | 7.78 bits per byte |

The PPTX file is almost entirely Deflate output, so the whole file scores like compressed data. Three cautions apply:

- **Short inputs cannot score 8.** With n bytes, entropy cannot exceed log2(n). A 32-byte stream tops out at 5 bits per byte, however random.
- **Encrypted data scores the same.** High [entropy](/glossary/entropy/) says "compressed or encrypted", not which.
- **Low entropy does not mean uncompressed.** Stored ZIP entries and BMP pixels are uncompressed and can score anything.

This site uses entropy as a hint when it reports appended data: above 7.5 bits per byte it says "likely compressed or encrypted", below 4 "likely text, tables or padding", and it says "likely" because entropy alone proves neither.

## Checksums before and after compression

Compressed formats need to know two things: that the compressed bytes arrived intact, and that decompression produced the original. Formats choose differently:

- **ZIP:** CRC-32 of the uncompressed data, in the local header and the central directory.
- **gzip:** CRC-32 of the uncompressed data plus its length modulo 2^32, in the trailer.
- **zlib:** Adler-32 of the uncompressed data, faster to compute than CRC-32 but weaker on short inputs.
- **PNG:** CRC-32 of each chunk's compressed bytes, plus the zlib Adler-32 inside.
- **7-Zip:** CRC-32 of each unpacked file, plus CRCs of the headers.

A mismatch after decompression usually means a corrupt file, a wrong password for an encrypted entry, or a bug in the reader. This site marks each checksum as valid or not next to the field.

## Zstandard, LZMA2 and the rest

Deflate dates from the early 1990s and is limited to a 32 KiB window. Newer methods trade memory for ratio or speed:

- **LZMA and LZMA2** (7-Zip, xz) use large dictionaries and range coding, and usually compress much better than Deflate at the cost of slower compression.
- **Zstandard** (`28 B5 2F FD`) offers Deflate-like ratios at much higher speed, or better ratios at higher levels. Blender 3.0 and later write zstd-compressed `.blend` files when the Compress option is on. When you open one here, this site decompresses it first and shows the inner Blender file, with every offset referring to the decompressed bytes.
- **Brotli**, used in WOFF2 fonts and HTTP, has no magic number of its own in raw form, which is why WOFF2 wraps it in a header that starts with `wOF2`.

Quantization is a different thing. The weights of AI models hardly shrink under these methods, so [GGUF files](/blog/inside-gguf-and-safetensors-files/) store each number with fewer bits instead. That loses precision, and no reader can restore it.

## Decompression bombs and limits

A small compressed stream can expand enormously: Deflate's longest back-reference copies 258 bytes using a few bits, so long runs of identical bytes compress at ratios over a thousand to one. A file built for this exhausts memory in a reader that trusts it. Careful readers cap the output size. This site's decompression stops at 64 MiB and reports a cut-short stream as such. A file inside an archive that unpacks to more does not open from the Contents tab.

Other limits worth knowing: gzip's size field wraps at 4 GiB, so it is only a check, not the real size of large files. A `.gz` file can hold several members back to back, and some readers stop after the first. And a PNG's `IDAT` data may be split over many chunks, which a decoder has to join before decompressing.

## Frequently asked questions

### What is the difference between Deflate, zlib and gzip?

Deflate is the compression algorithm. zlib wraps a Deflate stream in a 2-byte header and an Adler-32 checksum. gzip wraps it in a 10-byte header with a timestamp and optional name and comment, plus a CRC-32 and size trailer. ZIP entries use raw Deflate with the sizes and CRC in the ZIP headers.

### How can I tell compressed data from encrypted data?

Not from entropy alone: both score close to 8 bits per byte. Look for structure instead. A zlib header (`78 9C`, `78 DA`), a gzip signature, a ZIP method field or a 7-Zip coder ID says compressed. An encryption flag, an AES coder ID or a format's encryption header says encrypted.

### Why is a compressed file sometimes bigger than the original?

Every compressed stream has fixed overhead, and short or random input has little repetition to remove. In the PDF sample, a 27-byte drawing command became 32 bytes after FlateDecode. Formats that allow it store such data instead.

### What does 78 9C mean at the start of data?

It is a zlib header: Deflate with a 32 KiB window, default compression level. `78 01` and `78 DA` are the same header with the fastest and the maximum level hints.
