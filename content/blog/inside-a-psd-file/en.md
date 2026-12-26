---
title: Inside a PSD file, layers first and the picture last
description: A PSD starts with 38 42 50 53 and has five sections. We follow the layers, PackBits rows and PSB lengths, and see why some viewers show no layers.
date: 2026-12-26
tags: PSD, PSB, Photoshop, layers, PackBits
formats: psd
---

A PSD file is the working file of Adobe Photoshop. It has five parts in a fixed order: a header, a colour table, image resources, the layers, and one merged image. The three in the middle have their length in front, so a program can jump over what it does not need. That is why some viewers show the picture but know nothing about layers.

The bytes below come from the sample on the [PSD page](/psd/). It is 24 × 16 pixels large, has five layer records and takes 2,120 bytes. The layout follows Adobe's [Photoshop File Formats Specification](https://www.adobe.com/devnet-apps/photoshop/fileformatashtml/).

## The header: 26 bytes

Every PSD starts with [38 42 50 53](/magic/38-42-50-53/), the text `8BPS`. The header behind it has a fixed size and says how large the image is:

```
00000000: 3842 5053 0001 0000 0000 0000 0003 0000  8BPS............
00000010: 0010 0000 0018 0008 0003 0000 0000 0000  ................
```

| Offset | Size | Field | In the sample |
| :--- | :--- | :--- | :--- |
| 0 | 4 | Signature | `38 42 50 53`, “8BPS” |
| 4 | 2 | Version | 1 = PSD, 2 = PSB |
| 6 | 6 | Reserved | zeros |
| 12 | 2 | Channels | 3 |
| 14 | 4 | Height | 0x10 = 16 pixels |
| 18 | 4 | Width | 0x18 = 24 pixels |
| 22 | 2 | Bits per channel | 8 |
| 24 | 2 | Colour mode | 3 = RGB |

All numbers are [big-endian](/glossary/endianness/): the largest byte comes first. Height stands before width, which is easy to mix up.

The next four bytes, at offset 26, are the length of the colour mode data. It is 0 here. Only two modes use this section: an indexed image keeps its table of 256 colours there, always 768 bytes, and a duotone keeps the settings of its inks.

## Image resources: everything that is not a pixel

The third section holds small numbered blocks. Its length, 0x150 = 336 bytes, stands at 0x1E:

```
00000020: 0150 3842 494d 03ed 0000 0000 0010 0048  .P8BIM.........H
```

Each block starts with `8BIM`. Then come a number, a name that is nearly always empty, and the size of the data. This one is 0x03ED = 1005, the resolution, with 16 bytes. The first value is `00 48 00 00`, which means 72 pixels per inch: the upper half is the whole number, the lower half the fraction.

Other numbers hold the thumbnail (1036), the ICC profile (1039), Exif (1058) and XMP (1060). The same blocks turn up in [JPEG](/jpeg/) and [TIFF](/tiff/) files that Photoshop saved, so `8BIM` alone does not make a file a PSD.

## Layer records: names and places, but no pixels

The layer section starts at 0x172. It gives its own length, then the length of the layer info, then the number of layers:

```
00000170: 0100 0000 05a4 0000 059c 0005 0000 0000  ................
00000180: 0000 0000 0000 0010 0000 0018 0003 0000  ................
00000190: 0000 0042 0001 0000 0042 0002 0000 0042  ...B.....B.....B
000001a0: 3842 494d 6e6f 726d ff00 0800 0000 006c  8BIMnorm.......l
```

The section is 0x5A4 = 1,444 bytes long and has 5 layers. The first record begins at 0x17C with the edges of the layer: top 0, left 0, bottom 16, right 24. Then come 3 channels. Each has a number (0 red, 1 green, 2 blue) and the length of its data, 0x42 = 66 bytes. After that stands the blend mode, `norm` for normal, and `FF`, full opacity.

The order is from the bottom layer to the top one, the reverse of the layers panel.

The last layer is hidden and half transparent. Its settings are at 0x44E:

```
00000440: 0000 001a fffe 0000 001a 3842 494d 6d75  ..........8BIMmu
00000450: 6c20 8000 0a00 0000 0074 0000 0014 0000  l .......t......
```

The blend mode is `mul `, multiply. `80` is an opacity of 128 out of 255. The flags are `0A`, and the bit with the value 2 is set. The specification calls this bit “visible”, but in practice it is set when the layer is hidden. The channel number `FF FE` is -2, the layer mask.

## Names and groups

A layer has two names. The old one is a length byte and at most 255 bytes of text without Unicode. The block `luni` holds the real name in UTF-16. The hidden layer of the sample is called “Note ☀”, and its old name can only say `Note ?`.

A group is not a structure of its own. It is a pair of extra layers without pixels, marked by a block `lsct`. The type 3 is the hidden bottom of the group, 1 an open folder and 2 a closed one:

```
000002d0: 494d 6c73 6374 0000 0004 0000 0003 0000  IMlsct..........
```

The members stand between the two. So the sample shows four entries in a layers panel, one of them a group, and still has five records.

## Pixels, one channel at a time

After the last record come the pixels of all layers, in the same order. Each channel starts with two bytes for the compression: 0 is raw, 1 is PackBits, 2 and 3 are ZIP. PackBits data starts with the compressed size of every row, so a reader can jump to any of them.

The merged image at the end works the same way. These are the first red rows:

```
00000770: 0002 0002 0002 0002 0002 0002 e928 e92e  .............(..
00000780: f034 01ff fffc 34f2 3afb fffe 3af2 40fb  .4....4.:...:.@.
```

In PackBits a byte above 128 repeats the next one, 257 minus its value times. `E9 28` is therefore 24 times the value 0x28: one row of sky in two bytes. A byte below 128 copies: `01 FF FF` takes the next two bytes as they are, and they belong to the yellow sun.

With 16 or 32 bits per channel, Photoshop puts the layers into a block `Lr16` or `Lr32` at the end of the layer section instead.

## Why some viewers show only the merged image

Because it is much less work. A viewer reads the 26 bytes, adds up three lengths and lands on the merged image. In the sample, 0x176 + 1,444 leads to 0x71A. It needs no blend modes, masks or effects.

The price is that this image can be missing. Photoshop fills it only when “Maximize Compatibility” is on. Otherwise a byte in resource 1057 says that there is no real merged image, and simple viewers show an empty or placeholder picture. The preset “No real merged image” on the [PSD page](/psd/) is such a file.

## PSB: the same format with longer lengths

A PSB is for images above 30,000 pixels wide or high, or above 2 GB. Its version is 2, the limit is 300,000 pixels, and some lengths grow from 4 to 8 bytes. This is the start of the layer section of the same picture as a PSB:

```
00000170: 0100 0000 0000 0000 0698 0000 0000 0000  ................
00000180: 068c 0005 0000 0000 0000 0000 0000 0010  ................
```

The lengths of the channels also take 8 bytes, and the sizes of the compressed rows 4 instead of 2. A program that ignores the version reads nonsense from here on.

## Frequently asked questions

### Can I see the layers of a PSD without Photoshop?

Yes. The [PSD page](/psd/) lists each layer with its name, place, blend mode, mask and channels. Nothing is uploaded. To edit the layers, use a program such as GIMP or Krita.

### Is renaming .psd to .psb enough to convert it?

No. The version and the size of several length fields differ. Open the file in Photoshop and save it as Large Document Format.

### Are hidden layers saved in the file?

Yes, with all their pixels. Anyone who gets the PSD can show them again. Delete them, or export a PNG, before you share the picture.

### Why does the layer count not match the layers panel?

Each group counts twice, once for the folder and once for its hidden bottom. The count can also be negative. Then the first alpha channel of the merged image is its transparency, and the number without the sign is the count.
