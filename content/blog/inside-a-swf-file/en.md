---
title: Inside a SWF file: how a Flash movie is stored
description: We read a small SWF file by hand: FWS, CWS and ZWS, the bit-packed stage size, tags with a 10-bit code, frames, ActionScript and the files inside.
date: 2026-12-29
tags: swf, flash, actionscript, zlib, lzma
formats: swf, flv
---

Adobe ended Flash Player on [31 December 2020](https://www.adobe.com/products/flashplayer/end-of-life.html), and browsers no longer run SWF files. The files are still around: old games, course material, banners. Their format is documented, and most of it can be read without a player.

The sample was made for this site, byte by byte. It is 1,491 bytes long and has two frames with a shape, a JPEG, an MP3 sound, a sprite and one line of ActionScript. This is its start:

```
00000000: 4657 5308 d305 0000 6800 1900 0004 b000  FWS.....h.......
00000010: 000c 0200 4411 1000 0000 7f13 c600 0000  ....D...........
00000020: 3c72 6466 3a52 4446 2078 6d6c 6e73 3a72  <rdf:RDF xmlns:r
```

## Three signatures for one format

[`46 57 53`](/magic/46-57-53/) is “FWS”, an uncompressed movie. `08` is the version, and `D3 05 00 00` the length of the file: 0x5D3, 1,491, [little-endian](/glossary/endianness/).

These 8 bytes are never compressed. What follows them may be:

| Signature | Data from offset 8 on | Since version |
|---|---|---|
| FWS | plain | 1 |
| [CWS](/magic/#43-57-53) | zlib | 6 |
| [ZWS](/magic/#5a-57-53) | LZMA | 13 |

This is the same movie packed with zlib, the preset “zlib (CWS)” on the [SWF page](/swf/):

```
00000000: 4357 5308 d305 0000 78da 6554 0950 5357  CWS.....x.eT.PSW
```

The length still says 1,491, although this file has only 1,379 bytes. It is the length after unpacking. `78 DA` is the start of a [zlib](/glossary/zlib/) stream. Unpack it, put the first 8 bytes in front, change C to F, and the plain movie is back.

ZWS has 9 more bytes before its data:

```
00000000: 5a57 530e 1a01 0000 e700 0000 5d00 0001  ZWS.........]...
00000010: 0000 37ff fd88 1be6 801d bdf4 04b9 49c4  ..7...........I.
```

`E7 00 00 00` is the length of the packed data, 231 bytes. `5D 00 00 01 00` are the LZMA settings and a dictionary size of 65,536 bytes. A [.lzma file](/lzma/) starts with the same five bytes of settings, but has an 8-byte length after them. The SWF specification names LZMA and does not describe this layout.

## The stage size is packed in bits

At 0x08 the movie gives its size as a rectangle, and it does not use whole bytes for it. `68` is 01101 000 in bits. The first five bits are 13: each of the four numbers that follow has 13 bits. They are 0, 3200, 0 and 2400.

The unit is the twip, a twentieth of a pixel. 3200 / 20 is 160 and 2400 / 20 is 120, so the stage is 160 × 120 pixels. 5 + 4 × 13 is 57 bits, and the rest of the eighth byte stays empty.

`00 0C` at 0x10 is the frame rate, with the fraction in the first byte and the whole number in the second: 12.0 per second. `02 00` is the number of frames.

## Tags: 10 bits of code, 6 bits of length

After the header there are only tags. `44 11` at 0x14 is the number 0x1144. Its high 10 bits are 69, the code of FileAttributes, and its low 6 bits are 4, the length.

Six bits count to 63, and 63 itself means that the length did not fit. The next tag, `7F 13`, is code 77, Metadata, with 63 in the low bits. The real length follows as a 32-bit number: `C6 00 00 00`, 198 bytes of XML.

A reader that does not know a code can still skip the tag, because the length is always there. The four bytes of FileAttributes are bits, too. Bit 3 is the one to look at: when it is set, the movie runs ActionScript 3. Here only bit 4 is set, which announces the metadata.

```
000000e0: 3a52 4446 3e00 4302 f4f1 eac6 0a73 7461  :RDF>.C......sta
000000f0: 7274 009d 0001 0060 0025 8000 1900 0100  rt.....`.%......
```

`43 02` at 0xE6 is code 9 with 3 bytes, the background colour #F4F1EA. `C6 0A` is code 43, a frame label: “start”.

## Define, place, show

A movie works with a dictionary and a stage. Tags whose names start with Define put an object into the dictionary under a number: here a shape is 1, a JPEG 2, a sound 3 and a sprite 4. Nothing is visible yet.

PlaceObject tags put a number on the stage at a depth. ShowFrame draws what is there. The next frame starts from the same stage, and its tags say only what changes. This is the end of the sample:

```
000005a0: 7800 2503 8320 0068 7474 7073 3a2f 2f66  x.%.. .https://f
000005b0: 696c 6561 6e61 746f 6d79 2e63 6f6d 2f00  ileanatomy.com/.
000005c0: 5f62 6c61 6e6b 0007 0040 0002 0701 0040  _blank...@.....@
000005d0: 0000 00                                  ...
```

- `40 00` at 0x5C9 is code 1 with length 0: ShowFrame, the end of frame 1.
- `02 07` is code 28, RemoveObject2, and takes away what stands at depth 1.
- `40 00` ends frame 2, and `00 00`, the End tag, closes the movie.

## ActionScript

The tag `25 03` at 0x5A2 is code 12, DoAction, with 37 bytes of [bytecode](/glossary/bytecode/). `83` is the instruction GetURL. Instructions from 80 up have a 16-bit length, `20 00`, and 32 bytes of operands: the address and the window, two strings that end in a zero byte. `07` is Stop and needs no operands. `00` ends the list.

So the links of an old banner can be read from its bytes. In movies made with ActionScript 3 the code sits in DoABC tags, in the format of a newer virtual machine, and names and addresses are in its table of strings.

## The images and sounds inside

The JPEG in the sample is a whole JPEG file inside a tag. The sound is MP3 frames after 9 bytes of settings. The Contents tab on the [SWF page](/swf/) lists both, and each opens as a file of its own. For a CWS or ZWS file it first shows the unpacked movie. Open that one, and its images, sounds and embedded files are listed.

Two things have no file format of their own. Shapes are lists of edges, and DefineBitsLossless images are zlib-packed pixels without a PNG around them. The page maps their bytes and does not convert them. A decompiler such as JPEXS Free Flash Decompiler exports them.

## Frequently asked questions

### Can I still play a SWF file?

Yes, with an emulator. [Ruffle](https://ruffle.rs/) is open source and runs many movies in the browser or as a program. Support for ActionScript 3 is newer than for the older versions, so some movies do not work yet.

### Is it safe to open an unknown SWF file?

A SWF file contains a program, and old versions of Flash Player had many security holes. Do not install an old player for it. Reading the file, as this page does, does not run its code.

### How do I turn a SWF file into a video?

A movie that is one long timeline can be played in Ruffle and recorded. Games and menus react to clicks, so there is no single video in them. If the SWF only shows an [FLV file](/blog/inside-an-flv-file/), converting that one is easier.

### Why is the length in the header larger than my file?

In a CWS or ZWS file that is normal, as the length counts the unpacked movie. In an FWS file it means that the end is missing.
