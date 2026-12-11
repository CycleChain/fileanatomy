---
title: Inside Quake MDL, MD2 and RenderWare models, byte by byte
description: Quake MDL packs each vertex into 4 bytes behind one header, MD2 finds its tables through lump offsets, and RenderWare nests 12-byte chunk headers.
date: 2026-12-11
tags: 3d models, game assets, quake, mdl, md2, renderware, dff, chunks
formats: mdl, md2, rws
---

Quake's `.mdl` (1996) has no offsets: each table follows the last, and header counts give their lengths. Quake II's `.md2` (1997) gives each table an offset. RenderWare, the engine of the PlayStation 2 Grand Theft Auto games, writes a `.dff` model as a tree of chunks that carry their own type and size.

The samples: a 308-byte [MDL](/mdl/) tetrahedron, a 332-byte [MD2](/md2/) tetrahedron and a 464-byte RenderWare [DFF](/rws/) with one triangle. All three are [little-endian](/glossary/endianness/). For FBX, 3DS and Granny files from the [3D models](/models/) category, see [how binary 3D model files store a scene](/blog/binary-3d-model-formats/).

## Quake MDL: an 84-byte header, then everything in order

An MDL starts with the [magic number](/magic/49-44-50-4f/) `IDPO`, "id polygon", and version 6:

```
00000000: 4944 504f 0600 0000 0000 003e 0000 003e  IDPO.......>...>
00000030: 0100 0000 0800 0000 0800 0000 0400 0000  ................
```

| Offset | Size | Field | Value in the sample |
|---|---|---|---|
| 8 | 12 | Scale | (0.125, 0.125, 0.125) |
| 32 | 4 | Bounding radius | 31.875 |
| 36 | 12 | Eye position | (0, 0, 24) |
| 48 | 4 | Skin count | 1 |
| 52 | 8 | Skin width, height | 8, 8 px |
| 60 | 4 | Vertex count | 4 |
| 64 | 4 | Triangle count | 4 |
| 68 | 4 | Frame count | 1 |

Sync type, flags and an average triangle size fill the header up to offset 84.

### The skin is raw palette indexes

At offset 84 comes skin type 0 (one image), then 8 × 8 = 64 bytes of pixels, one byte each. They are indexes into the 256-colour Quake palette, which the game loads from `gfx/palette.lmp`, not from the model.

### Texture coordinates and triangles

From offset 152, each vertex gets three 4-byte integers: an on-seam flag, then `s` and `t` in skin pixels. From offset 200, each triangle is a faces-front flag plus three vertex indexes:

```
000000c0: 0700 0000 0700 0000 0100 0000 0000 0000  ................
000000d0: 0200 0000 0100 0000 0100 0000 0000 0000  ................
```

Triangle 0 starts at `0xC8`: faces front 1, vertices 0, 2, 1.

### Vertices compressed to 4 bytes

The frame starts at offset 264 with type 0 (one pose). Its bounding box and its vertices share one 4-byte vertex format: x, y, z as bytes 0-255, plus a normal index.

```
00000110: ffff ff00 7465 7472 6131 0000 0000 0000  ....tetra1......
00000120: 0000 0000 0000 0000 ff00 0001 00ff 0002  ................
```

The bounding box max is `FF FF FF 00`, then a 16-byte name, `tetra1`. Vertex 1, at offset 296, is `FF 00 00 01`: x 255, normal 1. Position = byte × scale + origin (0 here), so x = 255 × 0.125 = 31.875, the bounding radius. The normal index picks one of 162 fixed directions in the engine.

## Quake II MD2: a header full of lump offsets

The 68-byte MD2 header starts with [`IDP2`](/magic/49-44-50-32/) and version 8, then holds counts and offsets:

```
00000000: 4944 5032 0800 0000 4000 0000 4000 0000  IDP2....@...@...
00000010: 3800 0000 0100 0000 0400 0000 0400 0000  8...............
00000020: 0400 0000 1400 0000 0100 0000 4400 0000  ............D...
00000030: 8400 0000 9400 0000 c400 0000 fc00 0000  ................
00000040: 4c01 0000 6d6f 6465 6c73 2f74 6574 7261  L...models/tetra
```

| Offset | Field | Value |
|---|---|---|
| 8, 12 | Skin width, height | 64, 64 px |
| 16 | Frame size | 56 bytes |
| 20–32 | Skins, vertices, texture coordinates, triangles | 1, 4, 4, 4 |
| 36 | GL command count | 20 words |
| 40 | Frame count | 1 |
| 44–60 | Offsets of skins, texture coordinates, triangles, frames, GL commands | `0x44`, `0x84`, `0x94`, `0xC4`, `0xFC` |
| 64 | End offset | `0x14C` (332), the file size |

The skin is no longer inside the file: at `0x44` is a 64-byte path, `models/tetra/skin.pcx`, naming a separate [PCX](/pcx/) image.

Texture coordinates at `0x84` are 16-bit pairs: (0, 0), (63, 0), (0, 63), (63, 63); divided by 64 pixels, 63 becomes 0.984. Each 12-byte triangle at `0x94` holds three vertex indexes and three texture coordinate indexes, so one vertex can have different `s, t` on two triangles. MDL uses its on-seam flag for that case.

### The frame

The frame at `0xC4` is 56 bytes: 12 for scale, 12 for translate, 16 for the name and 4 per vertex.

```
000000c0: 0300 0200 8180 003c 8180 003c 8180 003c  .......<...<...<
000000d0: 0000 80bf 0000 80bf 0000 80bf 7465 7472  ............tetr
000000e0: 6130 3100 0000 0000 0000 0000 ffff ff03  a01.............
```

Scale `81 80 00 3C` is 2/255, about 0.0078; translate `00 00 80 BF` is −1. Unlike MDL, every frame has its own scale. Vertex 0 of `tetra01`, `FF FF FF 03`, decodes to 255 × 2/255 − 1 = 1 on each axis, with normal 3.

### GL commands: triangles ready for the GPU

The last lump lists triangle strips and fans that the OpenGL renderer sends as they are:

```
000000f0: ff00 000f 00ff 002f 0000 ff80 0600 0000  ......./........
00000100: 0000 0000 0000 0000 0000 0000 0000 803f  ...............?
```

At `0xFC` the count 6 is positive, so a 6-vertex strip follows; a negative count means a fan. Each vertex is 12 bytes: float `s`, float `t`, vertex index. The indexes are 0, 1, 2, 3, 0, 1, and a 0 count ends the list: 1 + 6 × 3 + 1 = 20 words, as the header said.

## RenderWare DFF: chunks inside chunks

A RenderWare binary stream has no file header. Every [chunk](/glossary/chunk/) starts with 12 bytes: type, body size and a library ID that stamps the version.

```
00000000: 1000 0000 c401 0000 ffff 0318 0100 0000  ................
00000010: 0c00 0000 ffff 0318 0100 0000 0000 0000  ................
```

Type `0x10` is a Clump, the model. Its size, `0x1C4` (452), plus 12 is the file size. The library ID `0x1803FFFF` packs version 3.6.0.3 and build `0xFFFF`. A Struct chunk (type 1, 12 bytes) follows with three counts: 1 atomic, 0 lights, 0 cameras.

| Offset | Chunk | Body size |
|---|---|---|
| 36 | Frame List `0x0E` | 84 |
| 132 | Geometry List `0x1A` | 256 |
| 160 | Geometry `0x0F` | 228 |
| 292 | Material List `0x08` | 84 |
| 324 | Material `0x07` | 52 |
| 400 | Atomic `0x14` | 40 |
| 452 | Extension `0x03` | 0 |

Containers start with a Struct chunk for their own fields; many end with an empty Extension chunk for plugin data. Unknown types are skipped by size.

The Geometry Struct at offset 172 holds format `0x10006`: positions (bit 1), textured (bit 2) and one texture coordinate set (bits 16-23). Then 1 triangle, 3 vertices, 1 morph target.

```
000000e0: 0100 0000 0000 0200 4ca6 aa3e 4ca6 aa3e  ........L..>L..>
000000f0: 0000 0000 0000 403f 0100 0000 0000 0000  ......@?........
```

The triangle at offset 224 is four 16-bit values in an odd order: vertex 2, vertex 1, material, vertex 3. `01 00 00 00 00 00 02 00` gives vertices 0, 1, 2 and material 0. A bounding sphere follows: centre (0.3333, 0.3333, 0), radius 0.75. Positions are plain 32-bit floats, 36 bytes for 3 vertices. The Atomic links frame 0 to geometry 0 with flags `0x5`: collision test and render.

## Frequently asked questions

### Why do Quake models store vertices as bytes?

Memory was scarce in 1996. One byte per axis, scaled per model (MDL) or per frame (MD2), cuts each vertex to 4 bytes, normal included. The cost is 256 steps per axis.

### How do I tell an MDL from an MD2 file?

`IDPO` with version 6 is Quake MDL, `IDP2` with version 8 is Quake II MD2. `IDP3` is Quake III's MD3.

### What is inside a RenderWare DFF file?

A Clump chunk holding a Frame List, a Geometry List with materials, and Atomics linking a frame to a geometry. TXD texture dictionaries use the same chunks.

### What does the RenderWare library ID mean?

It packs version and build: `0x1803FFFF` is 3.6.0.3, build `0xFFFF`. Files older than 3.1 store a shorter stamp.
