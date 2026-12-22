---
title: Chunks, boxes and atoms: how container formats work
description: PNG and RIFF chunks, MP4 boxes, Matroska elements, Ogg pages, FLAC blocks and GLB chunks: one type-length-value idea in nine byte layouts, with real hex.
date: 2026-12-11
updated: 2026-12-22
tags: container formats, chunks, boxes, atoms, riff, ebml, mp4
formats: png, wav, rf64, aiff, caf, webp, avi, mp4, mov, avif, heic, mkv, webm, ogg, flac, gltf
---

A container format is a file format that holds other data, such as audio and video streams, images or metadata, in self-describing blocks that each start with a type and a length. Most media and binary formats work this way. A reader looks at the type, decides whether it cares, and uses the length to jump to the next block. PNG calls these blocks chunks, RIFF (WAV, WebP, AVI) calls them chunks too, MP4 calls them boxes, QuickTime called them atoms, Matroska calls them elements, Ogg groups data into pages and FLAC into metadata blocks. The idea is the same, and the byte layouts differ in a few decisions: which comes first, how wide the length is, whether the length counts the header, which [byte order](/glossary/endianness/) is used and whether there is a checksum. This article reads each layout from the sample files on this site.

## Container vs codec

A container decides where data sits in the file, and a codec decides how that data is encoded. The [MP4 sample](/mp4/) is an ISO BMFF container holding H.264 video, described by its `avc1` entry. The same H.264 stream can be moved into a Matroska (`.mkv`) file without re-encoding, which is what remuxing means. A WAV file is a RIFF container that usually holds uncompressed PCM, and WebP is a RIFF container around a VP8 or VP8L bitstream. The file extension names the container, not the codec, which is why a player can open a file and still fail to play it.

## The pattern: type, length, value

Type-length-value, or TLV, is the oldest trick for formats that must grow. A reader that meets an unknown type does not have to understand it: the length tells it how far to skip. That is why an old PNG decoder can open a PNG written today that carries ancillary chunks it has never heard of, and why an MP4 player ignores boxes added by a newer encoder.

Three questions separate the variants:

1. **Order.** Length first (PNG, MP4, GLB) or type first (RIFF, Matroska)?
2. **Width.** A fixed 32-bit length (PNG, RIFF, GLB), 64 bits (CAF), 32 bits with a 64-bit escape (MP4), 24 bits (FLAC), or a variable-length integer (Matroska)?
3. **What the length counts.** Only the payload (PNG, RIFF, FLAC, GLB) or the whole block including its header (MP4)?

## PNG chunks: length, type, data, CRC

After the eight-byte signature, a PNG file is a list of chunks. Each one is a 4-byte big-endian length, a 4-byte type, the data and a 4-byte CRC-32 computed over the type and the data. The length counts the data only.

```
00000000: 8950 4e47 0d0a 1a0a 0000 000d 4948 4452  .PNG........IHDR
00000010: 0000 0004 0000 0004 0802 0000 0026 9309  .............&..
00000020: 2900 0000 1b74 4558 7443 6f6d 6d65 6e74  )....tEXtComment
```

At offset 8, `00 00 00 0D` says the data is 13 bytes, `49 48 44 52` is the type `IHDR`, the 13 bytes give width 4, height 4, bit depth 8 and colour type 2 (RGB), and `26 93 09 29` at 0x1D is the [CRC-32](/glossary/crc-32/). The next chunk starts at 0x21: 27 bytes of `tEXt`. Then comes `IDAT` at 0x48 with 41 bytes of compressed pixels, and `IEND` at 0x7D with no data at all, just a length of zero, the type and the fixed CRC `AE 42 60 82`.

### The type name is a set of flags

PNG chunk types are four ASCII letters, and the case of each letter is a flag (bit 5 of the byte):

- **First letter:** uppercase means critical, lowercase means ancillary. A decoder that meets an unknown critical chunk must stop. An unknown ancillary chunk can be skipped.
- **Second letter:** uppercase is a public, registered type, lowercase a private one.
- **Third letter:** reserved, always uppercase.
- **Fourth letter:** lowercase means safe to copy. An editor that changes the image data may keep the chunk unchanged.

So `tEXt` is ancillary, public and safe to copy, and `IHDR` is critical. That is how a format can let others extend it without a registry lookup.

## RIFF chunks: type first, little-endian, even padding

RIFF is the container under WAV, AVI and WebP. A chunk is a four-character code, a 4-byte little-endian size and the data. The size counts the data only, and if it is odd, one pad byte follows that the size does not include.

The whole file is one `RIFF` chunk whose data starts with a form type. In [tone.wav](/wav/):

```
00000000: 5249 4646 7c03 0000 5741 5645 666d 7420  RIFF|...WAVEfmt 
00000010: 1000 0000 0100 0100 401f 0000 803e 0000  ........@....>..
```

`7C 03 00 00` is 892, the file size (900) minus the 8 bytes of the `RIFF` header. `WAVE` is the form type. The first chunk inside is `fmt ` at 0x0C with 16 bytes: PCM, 1 channel, 8,000 Hz. The [WebP sample](/webp/) has the same outer shape: its size field says 228, which is its 236 bytes minus 8, followed by `WEBP`.

The form type at offset 8 is what tells the three RIFF formats apart:

```
WAV  00000000: 5249 4646 7c03 0000 5741 5645 666d 7420  RIFF|...WAVEfmt 
AVI  00000000: 5249 4646 c649 0000 4156 4920 4c49 5354  RIFF.I..AVI LIST
WebP 00000000: 5249 4646 e400 0000 5745 4250 5650 3858  RIFF....WEBPVP8X
```

The [AVI sample's](/avi/) size `C6 49 00 00` is 18,886, its 18,894 bytes minus 8. Its form type `AVI ` ends in a space, because every RIFF code is exactly four bytes. The first chunk inside the WebP sample is `VP8X`, the extended header.

The padding rule shows up in the same WAV file. A `LIST` chunk at 0x24 holds two text sub-chunks. The second, `ISFT`, says 9 bytes (`mkwav.py` and a NUL):

```
00000050: 0000 6d6b 7761 762e 7079 0000 6461 7461  ..mkwav.py..data
```

The 9 bytes end at 0x5A, so the byte at 0x5B is a pad byte that `ISFT` does not count. The enclosing `LIST` does count it: its size is 48 = 4 (`INFO`) + 26 (`INAM`) + 17 (`ISFT`) + 1. The `data` chunk then starts at the even offset 0x5C. A reader that forgets the pad byte reads `data` one byte off and sees garbage.

RIFF nests with `LIST` chunks, which carry a list type and then more chunks. An AVI file is mostly nested lists: `hdrl` for headers, `movi` for the frames, and an `idx1` index at the end.

The 32-bit size caps a RIFF file at 4 GiB. Long AVI recordings get around it with OpenDML: after the first `RIFF` chunk with form type `AVI `, the file continues with more `RIFF` chunks of type `AVIX`. Large WAV files use [RF64](/rf64/) instead, which replaces `RIFF` with `RF64` or `BW64`, sets the size to `FF FF FF FF` and keeps 64-bit sizes in a `ds64` chunk. RIFX is the rare big-endian variant of RIFF.

RIFF follows an older design, IFF from 1985, which is big-endian and puts its chunks in a `FORM`. [AIFF](/aiff/) audio still uses it. [CAF](/caf/) keeps the chunks and widens the size to 64 bits. The [article on AIFF, CAF and RF64](/blog/aiff-caf-and-rf64-audio-files/) compares their bytes.

## ISO BMFF boxes: MP4, MOV, AVIF, HEIC

The ISO base media file format, the structure behind MP4, MOV, 3GP, AVIF and HEIC, calls its blocks boxes. QuickTime, where the design came from, called them atoms. Each box is a 4-byte big-endian size, a 4-byte type and the payload, and here the size counts the whole box, header included.

The [MP4 sample](/mp4/) has three top-level boxes plus a small one:

```
00000000: 0000 0020 6674 7970 6973 6f6d 0000 0200  ... ftypisom....
00000020: 0000 0304 6d6f 6f76 0000 006c 6d76 6864  ....moov...lmvhd
00000320: 696c 7374 0000 0008 6672 6565 0000 027f  ilst....free....
00000330: 6d64 6174 0000 0253 0605 ffff 4fdc 45e9  mdat...S....O.E.
```

`ftyp` is 32 bytes (0x20), so `moov` starts at 0x20 and is 772 bytes (0x304). `0x20 + 0x304` is 0x324, where an 8-byte `free` box sits, and `mdat` starts at 0x32C with 639 bytes of media data, ending exactly at the end of the 1,451-byte file.

Boxes nest. Inside `moov` the path to the codec description runs `moov › trak › mdia › minf › stbl › stsd › avc1 › avcC`, eight levels deep, and each level is the same size-type header. A reader walks the tree by reading a header, recursing into containers it knows and skipping the rest.

Two special sizes exist:

- **Size 1:** the real size follows the type as a 64-bit number, for boxes over 4 GiB, which is common for `mdat` in long videos.
- **Size 0:** the box extends to the end of the file, so a recorder can start writing `mdat` before it knows how long it will be.

Brands in `ftyp` tell readers which rules apply. The MP4 sample says `isom` with compatible brands `isom iso2 avc1 mp41`. The [QuickTime sample](/mov/) says `qt  `, the [AVIF sample](/avif/) says `avif` with `mif1 miaf MA1B`, and the [HEIC sample](/heic/) says `heic` with `mif1 miaf MiHB`. Same box syntax, different vocabularies. The [HEIC article](/blog/inside-a-heic-photo/) walks through the image boxes.

## Matroska and WebM: EBML elements

Matroska and WebM use EBML, a binary cousin of XML. Each element is an ID and a size, both written as variable-length integers, followed by the data. The number of leading zero bits in the first byte gives the length of the integer: `1xxxxxxx` is one byte, `01xxxxxx xxxxxxxx` is two, and so on.

```
00000000: 1a45 dfa3 a342 8681 0142 f781 0142 f281  .E...B...B...B..
00000010: 0442 f381 0842 8288 6d61 7472 6f73 6b61  .B...B..matroska
00000020: 4287 8104 4285 8102 1853 8067 0100 0000  B...B....S.g....
00000030: 0000 04a5 114d 9b74 c0bf 841a 165c 924d  .....M.t.....\.M
```

`1A 45 DF A3` is the EBML header ID, a 4-byte ID. Its size is `A3`: the top bit is set, so it is a one-byte integer, and the remaining seven bits give 35. Inside, `42 86` (EBMLVersion) has size `81`, one byte, value 1. `42 82` is the DocType, size `88` (8 bytes), and the 8 bytes spell `matroska`. A WebM file has `webm` here, which is how readers tell the two apart.

At 0x28 the Segment element `18 53 80 67` has the size `01 00 00 00 00 00 04 A5`: the first byte `01` has seven leading zeros, so the size takes 8 bytes and its value is 0x4A5, 1,189 bytes. Writers that do not know the final size, such as live recorders, set every value bit to 1, which EBML defines as "unknown size". The IDs keep their length marker bits as part of the ID, which is why the Segment ID is written `18 53 80 67` and not a smaller number.

Variable-length integers save space in a format made of thousands of tiny elements. WebAssembly makes the same trade with [LEB128](/glossary/leb128/), which marks continuation with the high bit of every byte instead of a length prefix.

## Ogg pages: framing for streams

Ogg is built for streaming rather than random access. Data is cut into pages, each with a header that a reader can find again after a gap: the capture pattern `OggS`, a version, a header type, a 64-bit granule position (a codec-defined timestamp), a stream serial number, a page sequence number, a CRC-32 and a lacing table.

```
00000000: 4f67 6753 0002 0000 0000 0000 0000 0000  OggS............
00000010: 0000 0000 0000 0228 b572 0113 4f70 7573  .......(.r..Opus
00000020: 4865 6164 0101 3801 80bb 0000 0000 004f  Head..8........O
```

In the [Opus sample](/ogg/) the header type at offset 5 is `02`, "beginning of stream". The CRC at 0x16 is `02 28 B5 72`. Byte 0x1A says there is one segment, and the lacing value at 0x1B is `13`, 19 bytes: exactly the size of the `OpusHead` packet that follows. The next page starts right after it, at 0x2F. A lacing value of 255 means the packet continues in the next segment, so packets of any size are described with one byte per 255 bytes.

Because every page carries its own capture pattern and CRC, a player can join a stream in the middle, scan for `OggS`, check the CRC and continue.

## FLAC metadata blocks: one byte, two meanings

FLAC starts with `fLaC` and a chain of metadata blocks. Each block header is 4 bytes: one bit that says whether this is the last block, seven bits of type and a 24-bit big-endian length.

```
00000000: 664c 6143 0000 0022 0200 0200 0000 5300  fLaC..."......S.
```

At offset 4, `00` means "not the last block, type 0 (STREAMINFO)", and `00 00 22` is 34 bytes. The next header at 0x2A is `03 00 00 12`: type 3, a seek table of 18 bytes. The audio frames follow the block whose first bit is set. Packing the "last" flag into the type byte saves a terminator and lets a reader stop scanning as soon as it sees the flag.

## GLB chunks: a JSON chunk and a binary chunk

Binary glTF 2.0 wraps a 3D scene into one file: a 12-byte header (`glTF`, version 2, total length) and then chunks of 4-byte little-endian length, 4-byte type and data. Chunks are 4-byte aligned: JSON is padded with spaces, binary data with zeros.

```
00000000: 676c 5446 0200 0000 9807 0000 3404 0000  glTF........4...
00000010: 4a53 4f4e 7b22 6173 7365 7422 3a7b 2267  JSON{"asset":{"g
00000440: 3430 7d5d 7d20 2020 4803 0000 4249 4e00  40}]}   H...BIN.
```

In the [glTF sample](/gltf/) the header says 1,944 bytes (`98 07 00 00`). The JSON chunk is 1,076 bytes (`34 04 00 00`) and ends with three padding spaces. The binary chunk starts at 0x448 with length 840 (`48 03 00 00`) and type `BIN\0`, and ends exactly at the end of the file. The JSON describes meshes and points into the binary chunk by byte offset and length.

## The variants side by side

| Format | Block | Layout | Length width | Length counts | Byte order | Check |
|---|---|---|---|---|---|---|
| PNG | chunk | length, type, data, CRC | 32 bit | data only | big | CRC-32 per chunk |
| RIFF (WAV, WebP, AVI) | chunk | type, length, data, pad | 32 bit | data only, pad excluded | little | none |
| AIFF | chunk | type, length, data, pad | 32 bit | data only, pad excluded | big | none |
| CAF | chunk | type, length, data | 64 bit | data only | big | none |
| ISO BMFF (MP4, MOV, AVIF, HEIC) | box / atom | size, type, payload | 32 bit, 64-bit escape | whole box | big | none |
| Matroska / WebM | element | ID, size, data | variable (1 to 8 bytes) | data only | big | optional CRC-32 element |
| Ogg | page | header, lacing table, segments | lacing bytes | per segment | little | CRC-32 per page |
| FLAC | metadata block | last flag + type, length, data | 24 bit | data only | big | frames have CRC-8 and CRC-16 |
| GLB | chunk | length, type, data | 32 bit | data only | little | none |

## Where containers go wrong

The length field is the weak point, and every reader has to distrust it.

- **A length past the end of the file.** A truncated download leaves the last block's length pointing beyond the data. This site's parsers clip the field at the end of the file and mark it, rather than reading past the buffer.
- **A length that does not fit the parent.** A box inside `moov` that claims to be larger than `moov` itself is corrupt or crafted. Readers should bound children by their parent.
- **Zero-length loops.** A block whose length makes the reader land where it started would loop forever. A reader must always move forward.
- **Deep nesting.** Recursive formats need a depth limit, or a crafted file exhausts the stack.
- **Data no block points to.** Bytes after the last block, or between blocks, are invisible to a normal reader. The [forensics article](/blog/file-forensics-overlays-polyglots-carving/) shows what can hide there.

Compression usually sits inside a single block: PNG keeps its zlib stream in `IDAT` chunks, MP4 keeps coded video in `mdat`. The [compression article](/blog/compression-inside-files/) looks at those payloads, and the [file signatures guide](/blog/file-signatures-guide/) shows how readers recognise the outer container from its first bytes.

## Frequently asked questions

### What is the difference between a chunk, a box and an atom?

Only the name. PNG and RIFF say chunk, the ISO base media format says box, and QuickTime, which the ISO format grew out of, says atom. All three are a type and a length followed by data. The layouts differ in byte order, field order and whether the length includes the header.

### Why does a RIFF chunk sometimes have an extra byte?

RIFF aligns chunks to even offsets. When a chunk's data has an odd length, one pad byte follows it. The chunk's own size field does not count the pad, but the size of the parent chunk does.

### How does an MP4 file store boxes larger than 4 GB?

It sets the 32-bit size to 1 and writes the real size as a 64-bit number right after the box type. A size of 0 means the box runs to the end of the file.

### Can a reader skip chunks it does not understand?

Yes, that is the point of the design. The length says how far to jump. PNG adds a rule on top: an unknown chunk whose type starts with an uppercase letter is critical, and the decoder must stop instead of skipping it.
