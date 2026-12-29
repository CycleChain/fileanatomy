---
title: Inside an FLV file: a header and a chain of tags
description: We read a small Flash Video file by hand: the 9-byte header, onMetaData, the H.264 and AAC setup tags, the frames, and how Enhanced RTMP adds codecs.
date: 2026-12-29
tags: flv, flash video, rtmp, h.264, aac
formats: flv, mp4
---

Flash Player is gone, but its video format is not. RTMP, the protocol that many live streams are sent with, carries the same audio and video bodies as an [FLV file](/flv/), so recorders still write it. The format is one of the simplest video containers: a short header, then tags, one after another.

The sample was made for this site. It is 3,174 bytes long: 0.6 seconds of a 64×48 test pattern in H.264 with a 440 Hz tone in AAC. This is its start:

```
00000000: 464c 5601 0500 0000 0900 0000 0012 0001  FLV.............
00000010: 0c00 0000 0000 0000 0200 0a6f 6e4d 6574  ...........onMet
00000020: 6144 6174 6108 0000 000c 0008 6475 7261  aData.......dura
00000030: 7469 6f6e 003f e666 6666 6666 6600 0577  tion.?.ffffff..w
```

## The header: 9 bytes

[`46 4C 56`](/magic/46-4c-56-01/) is “FLV” and `01` the version. The next byte holds two [flags](/glossary/flags/): bit 2 says that there are audio tags, bit 0 that there are video tags. `05` has both. `00 00 00 09` is the length of the header. All numbers in the format are big-endian.

Then come four zero bytes. Every tag is followed by its own size, so that a player can step backwards. Before the first tag there is nothing to step over, and the size is 0.

## A tag: 11 bytes and its data

The first tag starts at 0x0D:

- `12` is the type. 8 is audio, 9 is video, and 18, hex 12, is script data.
- `00 01 0C` is the size of the data, 268 bytes, as a 24-bit number.
- `00 00 00` is the time in milliseconds, and the `00` after it is its high byte. The format first had 24 bits for the time, which last for 4 hours and 39 minutes. The fourth byte was added behind them, so it comes last although it counts most.
- `00 00 00` is the stream ID, always 0 in a file.

The data follows, and then the size of the whole tag. Here that is `00 00 01 17`, 279, which is 11 + 268.

There is no index. To seek, a player has to walk the tags or guess a position. Some tools therefore add a list of key frames to the first tag.

## onMetaData

Script data is written in AMF0, a format from Flash with one type byte before each value. `02` is a string: length `00 0A`, text `onMetaData`. `08` is an array with names, here of about 12 entries, `00 00 00 0C`. Each entry is a name without a type byte and a value with one:

- `00 08` and `duration`, then `00`, a number: `3F E6 66 66 66 66 66 66` is 0.7 as a 64-bit float.
- `width` and `height` are 64 and 48, as floats too.
- `videocodecid` is 7 and `audiocodecid` is 10. These are the same numbers that stand in the headers of the video and audio tags.

An empty name and `09` end the list. These values are a convenience: a player can show the length before it has read a single frame. The frames themselves do not depend on them.

## The first video tag has no picture

```
00000120: 0000 0009 0000 0117 0900 0034 0000 0000  ...........4....
00000130: 0000 0017 0000 0000 0164 000a ffe1 0019  .........d......
00000140: 6764 000a ac58 4447 b011 0000 0300 0100  gd...XDG........
```

The tag at 0x128 is video, type `09`, with 52 bytes of data. The first one, `17`, is two numbers in one byte: frame type 1, a key frame, and codec 7, H.264. The next byte says what kind of packet it is. `00` is a sequence header, `01` a frame and `02` the end of the sequence. Three bytes of composition time follow, 0 here.

From 0x138 on comes the decoder configuration. `01` is its version, `64 00 0A` means profile 100 (High) at level 1.0, and after `E1` and the length `00 19` stand 25 bytes of sequence parameters, which give the picture size. An [MP4 file](/mp4/) has the same record in its `avcC` box. That is why a tool can move H.264 from one container to the other without encoding it again.

## The first audio tag has no sound

```
00000160: 12c8 b0fd f8f8 0000 0000 3f08 0000 0700  ..........?.....
00000170: 0000 0000 0000 af00 1208 56e5 0000 0000  ..........V.....
```

The tag at 0x16B is audio, type `08`, with 7 bytes of data. `AF` is four fields in one byte: format 10 for AAC, then 44 kHz, 16 bit, stereo. The sound of this sample is mono. The specification fixes these bits for AAC and tells players to ignore them.

The real values are in the two bytes `12 08` after the packet type `00`. Read as bits, they are 00010 0100 0001 000: object type 2 (AAC LC), rate number 4 (44,100 Hz) and 1 channel.

## Frames

```
00000180: 1209 0001 3c00 0000 0000 0000 1701 0000  ....<...........
00000190: 6400 0001 3365 8882 008f d23a 0bf3 efa5  d...3e.....:....
```

The tag at 0x181 is the first picture, 316 bytes at time 0. `17 01` says key frame, H.264, a frame this time. `00 00 64` is the composition time, 100 ms: the picture is decoded at 0 and shown at 100. H.264 may store frames in another order than they are shown, and this number puts them back.

`00 00 01 33` is the length of the unit that follows, 307 bytes, and `65` marks it as a slice of a key frame. The other video frames begin with `27`: frame type 2, which needs the frames before it. Audio tags follow, often several in a row, with single video tags between them. The last tag, number 37, is `17 02`: it holds no picture and tells the decoder that the H.264 sequence ends. FLV itself has no end mark, and a player does not need this one. A recording that breaks off is therefore playable up to its last whole tag.

## New codecs: Enhanced RTMP

The codec number has only four bits, and H.265, VP9 and AV1 never got one from Adobe. Enhanced RTMP, published by the Veovera group, uses the top bit of the first byte instead. The preset “VP9 (Enhanced RTMP)” on the [FLV page](/flv/) shows it:

```
000000b0: 0000 0000 0000 0900 0000 aa09 0000 1100  ................
000000c0: 0000 0000 0000 9076 7030 3901 0000 0001  .......vp09.....
```

`90` at 0xC6 is 1001 0000 in bits: the new layout, frame type 1, packet type 0. The codec follows as a [FourCC](/glossary/fourcc/), `76 70 30 39`, “vp09”. Audio does the same with sound format 9 and names such as “Opus”. A player that knows only the old list reads codec 0 here and gives up.

## Frequently asked questions

### Can I turn an FLV file into MP4 without losing quality?

Yes, if it holds H.264 and AAC: `ffmpeg -i in.flv -c copy out.mp4` copies the frames as they are. Older files hold Sorenson H.263 or VP6 video, which has to be encoded again.

### Why does my FLV file show no length, or a wrong one?

The length is only a value in onMetaData. A program that streams or records writes that tag first, when it cannot know the length yet, and not every program comes back to fill it in. Copying the file with `ffmpeg -c copy` into a new one writes it again.

### Is an F4V file an FLV file?

No. F4V is an MP4 with its own extension. It has `ftyp` at offset 4, where an FLV file has its flags.

### Can an FLV file hold a virus?

It holds data for decoders and no program code. A damaged or crafted file can only do harm through a bug in the player, so an up-to-date player is what counts. A [SWF file](/blog/inside-a-swf-file/) is different: it does contain code.
