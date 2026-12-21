---
title: Inside an AAC file, byte by byte
description: A raw .aac file is an ADTS stream of frames, each with a 7-byte header. We decode a 766-byte, five-frame file down to the bit.
date: 2026-12-11
tags: aac, adts, audio, mpeg-4, codec
formats: aac, mp3, mp4
---

A `.aac` file is a chain of ADTS frames with nothing in front of them and nothing after them. ADTS stands for Audio Data Transport Stream, and it is defined in ISO/IEC 13818-7 (MPEG-2 AAC) and ISO/IEC 14496-3 (MPEG-4 Audio). Each frame starts with a 7-byte header that repeats the full stream setup.

The examples below use the 766-byte sample from the [AAC page](/aac/), where every header bit has its own field. The file holds five frames of mono AAC LC audio at 22050 Hz.

## No file header, only frames

The file starts directly with the first frame header:

```
00000000: fff1 5c40 1a3f fc                        ..\@.?.
```

There is no global header and no frame count. The first 12 bits are all ones: the [sync word](/glossary/sync-word/) `0xFFF`. A reader that loses its place scans forward for those bits.

`FF F` is a weak signature, so the site's AAC matcher also wants layer `00`, a sampling frequency index of 12 or less, and the next frame (or the end of the file) exactly where this one ends.

## The 7-byte header, bit by bit

The header is 56 bits. The first 28 bits are the fixed header, the same in every frame. The last 28 bits are the variable header.

The first frame, `FF F1 5C 40 1A 3F FC`, splits like this:

| Bits | Field | Bits here | Value |
|---|---|---|---|
| 12 | syncword | `1111 1111 1111` | `0xFFF` |
| 1 | ID | `0` | MPEG-4 (1 means MPEG-2) |
| 2 | layer | `00` | always `00` |
| 1 | protection_absent | `1` | no CRC |
| 2 | profile | `01` | AAC LC (object type minus 1) |
| 4 | sampling_frequency_index | `0111` | 7, which is 22050 Hz |
| 1 | private_bit | `0` | ignored by decoders |
| 3 | channel_configuration | `001` | 1 channel (mono) |
| 1 | original_copy | `0` | |
| 1 | home | `0` | |
| 1 | copyright_identification_bit | `0` | |
| 1 | copyright_identification_start | `0` | |
| 13 | aac_frame_length | `0 0000 1101 0001` | 209 bytes |
| 11 | adts_buffer_fullness | `111 1111 1111` | `0x7FF`, variable bit rate |
| 2 | number_of_raw_data_blocks_in_frame | `00` | 1 block (value plus 1) |

The profile field holds the MPEG-4 audio object type minus 1. Its four values are AAC Main (0), AAC LC (1), AAC SSR (2) and AAC LTP (3, reserved in MPEG-2).

The sampling frequency index points into a fixed table of 13 rates: 96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000 and 7350 Hz. Index 7 in the sample gives 22050 Hz. Indexes 13 to 15 are not valid in ADTS.

The channel configuration has 3 bits, and they straddle a byte boundary. Its top bit is the last bit of the byte at offset 2 (`5C`), and its two low bits are the first two bits of the byte at offset 3 (`40`). Value 1 is mono, 2 is stereo, and 7 is 8 channels (7.1). Value 0 means the layout is described inside the audio data.

The frame length counts the whole frame, header included. With 13 bits the largest frame is 8191 bytes.

A buffer fullness of `0x7FF` marks a variable bit rate stream.

## Seven bytes or nine

When `protection_absent` is 0, a 16-bit CRC follows the header, so the header takes 9 bytes. The CRC covers the header and the protected bits of the audio data. A frame with several raw data blocks and a CRC also carries a table of block positions. The sample sets `protection_absent` to 1 in every frame, so every header is 7 bytes.

## How frames chain

Nothing in the file points from one frame to the next. The only link is `aac_frame_length`: the next header starts that many bytes after the current one. The second frame starts at offset 209 (`0xD1`):

```
000000d1: fff1 5c40 193f fc                        ..\@.?.
```

The byte at offset 4 is now `19` instead of `1A`, so the frame length is 201 bytes.

The five frames of the sample line up as follows:

| Frame | Offset | Length | Raw data block |
|---|---|---|---|
| 0 | 0 | 209 | 202 bytes |
| 1 | 209 | 201 | 194 bytes |
| 2 | 410 | 172 | 165 bytes |
| 3 | 582 | 172 | 165 bytes |
| 4 | 754 | 12 | 5 bytes |

The last frame ends at offset 766, which is the file size. That frame is very short:

```
000002f2: fff1 5c40 019f fc01 1881 b470            ..\@.......p
```

Its length bits give 12 bytes: 7 bytes of header and 5 bytes of audio.

Each raw data block decodes to 1024 samples per channel. Five frames hold 5120 samples, which is about 0.232 seconds at 22050 Hz. The duration is not stored anywhere: a player must walk every header or estimate it from the file size.

## The optional ID3 tag

ADTS has no field for a title or an artist. Some encoders put an [ID3](/glossary/id3/) version 2 tag in front of the first frame, as MP3 files do. The tag starts with the text `ID3` ([`49 44 33`](/magic/49-44-33/)), and its size is a 28-bit number with 7 bits per byte.

The AAC sample has no tag. The site's [MP3 sample](/mp3/) has one, and its 10-byte header looks like this:

```
00000000: 4944 3303 0000 0000 0027                 ID3......'
```

That is version 2.3.0 with no flags and a size of `0x27`, which is 39 bytes. The whole tag takes 49 bytes, header included. The AAC parser skips such a tag before looking for the first frame.

## AAC inside MP4 has no ADTS headers

An `.m4a` or `.mp4` file stores the same AAC audio in a different way. The [MP4](/mp4/) container starts with an `ftyp` [box](/glossary/box/) ([`66 74 79 70`](/magic/66-74-79-70/) at offset 4) and keeps the audio frames in an `mdat` box without any ADTS header.

The setup that ADTS repeats in every frame is written once, in an `esds` box inside the `mp4a` sample entry. There it is an AudioSpecificConfig: 5 bits of object type, 4 bits of sampling frequency index and 4 bits of channel configuration. For AAC LC, three flag bits follow, so the config fills 16 bits. For the stream in our sample (object type 2, index 7, 1 channel, flags 0) that gives the two bytes `13 88`. The frame sizes come from the `stsz` sample table, and their positions come from `stco`.

Converting between the two forms adds or removes the 7-byte headers. The audio itself does not change.

## Frequently asked questions

### What is the file signature of an AAC file?

A raw AAC file has no fixed signature. It starts with the 12-bit ADTS sync word `0xFFF`, so the first two bytes are usually `FF F1` (MPEG-4, no CRC) or `FF F9` (MPEG-2, no CRC). If an ID3v2 tag comes first, the file starts with `49 44 33` instead.

### How long is an ADTS header?

An ADTS header is 7 bytes, or 9 bytes when a CRC follows. The `protection_absent` bit decides which: 1 means no CRC and 7 bytes, 0 means a 16-bit CRC and 9 bytes. With a CRC, a frame of several raw data blocks also stores 2 bytes per block after the first.

### What is the difference between .aac and .m4a?

Both usually hold AAC audio. A `.aac` file is a bare ADTS stream with a 7-byte header on each frame. A `.m4a` file is an MP4 container that stores the audio once in `mdat` and describes it in boxes such as `esds` and `stsz`.

### How do I find the length of an AAC file?

ADTS stores no duration. Count the frames by following `aac_frame_length` from header to header, then multiply by 1024 samples per raw data block and divide by the sample rate. The 5 frames of the sample give 5120 samples, about 0.232 seconds at 22050 Hz.

### Why does an AAC frame repeat the stream settings?

ADTS was designed for broadcast and streaming, where a receiver can tune in at any moment. Repeating the profile, sample rate and channel count in every header lets a decoder start at any frame. MP4 does not need this, so it stores the settings once.
