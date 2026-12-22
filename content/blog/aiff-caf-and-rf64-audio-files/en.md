---
title: AIFF, CAF and RF64: WAV's relatives, byte by byte
description: AIFF is big-endian, CAF has 64-bit sizes and RF64 stretches WAV past 4 GiB. We read the bytes of three small sample files and compare them with WAV.
date: 2026-12-22
tags: aiff, caf, rf64, bw64, wav, audio, byte order
formats: aiff, caf, rf64
---

A [WAV](/wav/) file has two fixed properties. Its numbers are [little-endian](/glossary/endianness/), and its sizes are 32-bit, so it ends at 4 GiB. At 48 kHz, stereo and 24 bits, that is about 4 hours and 8 minutes. AIFF, CAF and RF64 each answer these two points in their own way:

| Format | Starts with | Header numbers | PCM samples | Chunk size |
|---|---|---|---|---|
| WAV | `RIFF` | little-endian | little-endian | 32 bits |
| [AIFF](/aiff/) | `FORM` | big-endian | big-endian, or little-endian with `sowt` | 32 bits |
| [CAF](/caf/) | `caff` | big-endian | either, a flag says which | 64 bits |
| [RF64 / BW64](/rf64/) | `RF64` or `BW64` | little-endian | little-endian | 32 bits, with 64-bit values in `ds64` |

All four are chains of [chunks](/glossary/chunk/): a four-letter ID, a size and the data. The three samples below were made for this site. Each holds 50 ms of a 440 Hz tone: 8,000 Hz, mono, 16 bits, 400 frames, 800 bytes of sound.

## AIFF: big-endian, and an 80-bit sample rate

The AIFF sample is 988 bytes long and opens like this:

```
00000000: 464f 524d 0000 03d4 4149 4646 434f 4d4d  FORM....AIFFCOMM
00000010: 0000 0012 0001 0000 0190 0010 400b fa00  ............@...
00000020: 0000 0000 0000 4e41 4d45 0000 0011 4669  ......NAME....Fi
```

[`46 4F 52 4D`](/magic/46-4f-52-4d/) is `FORM`. The size `00 00 03 D4` is 980, the file size minus 8. In WAV the same number would be stored as `D4 03 00 00`. The form type at offset 8 is `AIFF`.

The `COMM` chunk at 0x0C has 18 bytes of data. `00 01` is one channel, `00 00 01 90` is 400 frames and `00 10` is 16 bits. The next ten bytes, `40 0B FA 00 00 00 00 00 00 00`, are the sample rate as an 80-bit floating-point number:

- The first two bytes hold the sign and the exponent: 0x400B = 16,395. Minus the bias of 16,383, that is 12.
- The other eight bytes are the mantissa: `FA 00 …` is 1.953125.
- 1.953125 × 2^12 = 8,000 Hz.

`NAME` follows with 17 bytes, `File Anatomy tone`. The length is odd, so a [pad byte](/glossary/padding/) of zero stands at 0x3F and the next chunk starts at 0x40. After markers, an instrument and a comment, the sound comes last:

```
000000a0: 3020 487a 2c20 3530 206d 732e 5353 4e44  0 Hz, 50 ms.SSND
000000b0: 0000 0328 0000 0000 0000 0000 0000 15ae  ...(............
```

`SSND` has 808 bytes of data: an offset, a block size (both zero here) and 800 bytes of samples from 0xBC. The second sample is `15 AE`, which is 5,550.

**Byte order.** Plain AIFF is always big-endian. AIFF-C, with the form type `AIFC`, adds a compression type to `COMM`. The type `sowt` compresses nothing: it is "twos" spelled backwards and means that the samples are little-endian. The headers stay big-endian.

**4 GiB.** AIFF has no answer here. Its chunk size is 32 bits wide, and the AIFF 1.3 specification even declares it as a signed number, which ends at 2,147,483,647 bytes. Whether a file over 2 GiB opens depends on the program.

## CAF: 64-bit sizes from the start

The CAF sample holds the same samples in 953 bytes:

```
00000000: 6361 6666 0001 0000 6465 7363 0000 0000  caff....desc....
00000010: 0000 0020 40bf 4000 0000 0000 6c70 636d  ... @.@.....lpcm
00000020: 0000 0000 0000 0002 0000 0001 0000 0001  ................
00000030: 0000 0010 6368 616e 0000 0000 0000 000c  ....chan........
```

The header takes eight bytes: [`63 61 66 66`](/magic/63-61-66-66/) (`caff`), version 1 and 16 empty flag bits. It has no file size, so nothing there needs to be updated when the file grows.

The `desc` chunk must come first. Its size takes eight bytes, `00 00 00 00 00 00 00 20`, which is 32. The sample rate at 0x14 is an ordinary 64-bit float: `40 BF 40 00 00 00 00 00` is 8,000. Then come the format ID `lpcm`, the flags, 2 bytes per packet, 1 frame per packet, 1 channel and 16 bits.

The audio is in the `data` chunk at 0x89:

```
00000080: 2048 7a20 7369 6e65 0064 6174 6100 0000   Hz sine.data...
00000090: 0000 0003 2400 0000 0000 0015 ae28 cb37  ....$........(.7
```

The size `00 00 00 00 00 00 03 24` is 804: a 4-byte edit count and 800 bytes of sound. The chunk starts at an odd offset, because CAF has no pad bytes. The samples begin at 0x99 with `00 00 15 AE`, the same as in the AIFF file.

**Byte order.** The headers are always big-endian. For PCM, bit 1 of the format flags gives the order of the samples. The flags at 0x20 are `00 00 00 00` here, so the samples are big-endian.

**4 GiB.** A signed 64-bit size removes the limit. The size of `data` may also be -1, eight `FF` bytes, when it is the last chunk: the audio then runs to the end of the file. A recording that stops without a final header update can still be read.

CAF can also hold compressed audio. When packets differ in size, a `pakt` chunk lists them as [variable-length integers](/glossary/varint/). In the AAC preset on the [CAF page](/caf/), `81 2B` is a packet of 171 bytes: 1 × 128 + 43.

## RF64: a WAV file with a second set of sizes

RF64 changes as little of WAV as it can. The sample has 1,534 bytes:

```
00000000: 5246 3634 ffff ffff 5741 5645 6473 3634  RF64....WAVEds64
00000010: 1c00 0000 f605 0000 0000 0000 2003 0000  ............ ...
00000020: 0000 0000 9001 0000 0000 0000 0000 0000  ................
```

[`52 46 36 34`](/magic/52-46-36-34/) stands in the place of `RIFF`. The 32-bit size is `FF FF FF FF`, which means "look in `ds64`". That chunk must come first, and its 28 bytes hold four little-endian numbers:

| Offset | Bytes | Value |
|---|---|---|
| 0x14 | `F6 05 00 00 00 00 00 00` | 1,526, the file size minus 8 |
| 0x1C | `20 03 00 00 00 00 00 00` | 800, the size of the audio |
| 0x24 | `90 01 00 00 00 00 00 00` | 400, the sample count |
| 0x2C | `00 00 00 00` | 0 entries in the table for other large chunks |

A `bext` chunk follows with broadcast details, then an ordinary `fmt ` and the audio:

```
000002c0: 7420 1000 0000 0100 0100 401f 0000 803e  t ........@....>
000002d0: 0000 0200 1000 6461 7461 ffff ffff 0000  ......data......
```

The sample rate is `40 1F 00 00`, 8,000 as a little-endian integer. The size of `data` at 0x2DA is `FF FF FF FF` again, so a reader takes the 800 from `ds64`.

**Byte order.** It is the same as in WAV.

**4 GiB.** The design lets a recorder decide late. It starts a normal `RIFF` file with a `JUNK` chunk of at least 28 bytes in front. If the recording passes 4 GiB, it writes the 64-bit sizes over `JUNK`, renames it to `ds64` and changes `RIFF` to `RF64`. The audio does not move. The broadcast preset on the [WAV page](/wav/) has such a `JUNK` chunk at 0x0C.

[`42 57 36 34`](/magic/#42-57-36-34) (`BW64`) is the version in ITU-R BS.2088. It uses the same `ds64` idea and defines `chna` and `axml`, which describe what each track contains.

## Frequently asked questions

### Which of these formats can be larger than 4 GiB?

CAF and RF64 / BW64. WAV and AIFF have 32-bit sizes. On this site you can open files up to 512 MB, because the browser reads the whole file.

### Does AIFF sound better than WAV?

No. With the same sample rate, sample size and channels, both hold the same PCM values. Only the byte order and the headers differ.

### Why does my WAV file start with RF64?

The program that wrote it used the 64-bit variant, usually because the recording was longer than 4 GiB allows. Some programs can write it at any size. The extension often stays `.wav`.

### Can I rename an AIFF or CAF file to .wav?

You can, but the bytes stay the same. The file still starts with `FORM` or `caff`, and the headers are still big-endian. A converter has to write new headers and, where the order differs, swap the bytes of every sample.
