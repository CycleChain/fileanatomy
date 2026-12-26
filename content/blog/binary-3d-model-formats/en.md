---
title: How binary 3D model files store a scene: FBX, 3DS and GR2
description: FBX stores a scene as a tree of node records, 3DS as nested chunks with a 2-byte ID and 4-byte length, and Granny GR2 as sections fixed up by relocations.
date: 2026-12-11
updated: 2026-12-26
tags: 3d models, fbx, 3ds, granny 3d, gr2, mesh, game assets
formats: fbx, max3ds, gr2, obj, gltf
---

A 3D model file holds a tree: scene, objects, meshes, then vertex and face lists. FBX writes that tree as named node records that know where they end. 3DS writes it as numbered chunks that know how long they are. Granny 3D (`.gr2`) stores raw memory sections plus a table of pointers to fix.

The samples: a 15,180-byte FBX cube from Blender, a 473-byte 3DS cube and a 288-byte GR2 file.

## FBX: a 27-byte header, then node records

A binary [FBX file](/fbx/) starts with a fixed 27-byte header:

```
00000000: 4b61 7964 6172 6120 4642 5820 4269 6e61  Kaydara FBX Bina
00000010: 7279 2020 001a 00e8 1c00 00a2 0700 0000  ry  ............
```

The first 21 bytes are `Kaydara FBX Binary`, two spaces and a zero byte. The [magic number](/magic/4b-61-79-64/) keeps the name of Kaydara, which made the format before Autodesk. Then come the byte `1A`, a byte-order flag (`00` for little-endian, `01` for big-endian) and a 4-byte version: `E8 1C 00 00` is 7400, FBX 7.4. This sample, like most files, is little-endian.

At offset 27 the first node record begins. Below version 7500 its header is 13 bytes plus the name:

| Offset | Size | Field |
|---|---|---|
| 0 | 4 | End offset: absolute position where the node and its children end |
| 4 | 4 | Property count |
| 8 | 4 | Property list length in bytes |
| 12 | 1 | Name length |
| 13 | n | Name, not zero-terminated |

The first record has end offset `0x7A2` (1954), no properties and the name `FBXHeaderExtension`. Version 7500 and later widen the first three fields to 64 bits, so a parser must read the version first.

## Walking the FBX tree

One seek skips a whole subtree, because each node stores its absolute end. Jumping from end to end, the sample has eleven top-level nodes, from `FBXHeaderExtension` to `Takes`. The mesh lives in `Objects`, offsets 11290 to 14790.

At offset 15000 the reader finds 13 zero bytes. That null record ends the top-level list, and every list of child nodes ends the same way. A 167-byte footer at 15013 fills the file to its last byte.

## FBX properties and compressed arrays

Each property starts with a one-byte type code. Scalars are `Y` int16, `C` bool, `I` int32, `F` float, `D` double and `L` int64. `S` is a string and `R` raw bytes, both with a 4-byte length. Lowercase `f d l i b` are arrays. The sample uses `I S R D L d i C`.

The vertex positions sit in a `Vertices` node under `Objects` and `Geometry`:

```
00002caf: fa2c 0000 0100 0000 3600 0000 0856 6572  .,......6....Ver
00002cbf: 7469 6365 7364 1800 0000 0100 0000 2900  ticesd........).
00002ccf: 0000 7801 6360 0081 0ffb c114 61da 1e4d  ..x.c`......a..M
```

After the 13-byte record header and the name comes the property: type `d` (float64 array), 24 elements, encoding 1, compressed length 41. Encoding 1 means [zlib](/glossary/zlib/), and the data starts with the zlib header `78 01`. The 41 bytes inflate to 192: 24 doubles, three coordinates for each of 8 cube corners. The faces follow in `PolygonVertexIndex`, an `i` array of 24 int32 values.

## 3DS: chunks with a 2-byte ID and a 4-byte length

The [3DS format](/max3ds/) from 3D Studio is a [chunk](/glossary/chunk/) tree. Each chunk has a 2-byte ID and a 4-byte length that counts the 6-byte header, the data and all sub-chunks.

```
00000000: 4d4d d901 0000 0200 0a00 0000 0300 0000  MM..............
00000010: 3d3d c901 0000 3e3d 0a00 0000 0300 0000  ==....>=........
```

The main chunk has ID `0x4D4D`, so every 3DS file starts with the letters [`MM`](/magic/4d-4d/). Its length, `0x1D9`, is 473: the whole file.

| ID | Chunk | Length | Content |
|---|---|---|---|
| 4D4D | Main | 473 | everything |
| 0002 | Version | 10 | 3 |
| 3D3D | 3D editor | 457 | materials, objects |
| AFFF | Material | 34 | `Orange`, RGB 255, 79, 0 |
| 0100 | Master scale | 10 | 1.0 |
| 4000 | Object | 397 | `FileAnatomy` |
| 4100 | Triangle mesh | 379 | vertices, UVs, faces |

A reader skips an unknown ID by adding its length to the chunk start.

## The 3DS mesh: vertices and faces

The object chunk stores its zero-terminated name before its sub-chunks:

```
0000004c: 0040 8d01 0000 4669 6c65 416e 6174 6f6d  .@....FileAnatom
0000005c: 7900 0041 7b01 0000 1041 6800 0000 0800  y..A{....Ah.....
0000006c: 0000 80bf 0000 80bf 0000 80bf 0000 80bf  ................
```

The vertex list `0x4110` at offset 100 is 104 bytes long. It holds a 2-byte count of 8, then 8 vertices of three float32 values each. `00 00 80 BF` is −1.0, so vertex 0 is (−1, −1, −1). Chunk `0x4140` adds 8 texture coordinates.

The face list `0x4120` at offset 276 starts with a count of 12. Each face is three 2-byte vertex indexes and a 2-byte flags word:

```
00000114: 2041 8f00 0000 0c00 0000 0100 0300 0700   A..............
```

Face 0 is vertices 0, 1, 3 with flags `0x7`. The chunk is 143 bytes, 39 more than its 12 faces need. Those 39 bytes are a nested `0x4130` chunk that gives all 12 faces the material `Orange`. Indexes are 16 bits, so one 3DS mesh holds at most 65,535 vertices.

## Granny 3D: a signature that encodes byte order

A [Granny 3D file](/gr2/) starts with a 32-byte magic block. Its first 16 bytes are one of nine fixed values, and the value tells the byte order and pointer size of the file:

```
00000000: 29de 6cc0 baa4 532b 25f5 b7a5 f666 e2ee  ).l...S+%....f..
00000020: 0700 0000 2001 0000 9258 3b2f 4800 0000  .... ....X;/H...
```

This value means [little-endian](/glossary/endianness/) with 32-bit pointers. Bytes 16 to 19 hold the headers size: section data starts at 236. The file header starts at offset 32:

| Offset | Size | Field | Value |
|---|---|---|---|
| 32 | 4 | Version | 7 |
| 36 | 4 | File size | 288 |
| 40 | 4 | [CRC-32](/glossary/crc-32/) | `0x2F3B5892` |
| 44 | 4 | Sections offset | `0x48` from offset 32, so 104 |
| 48 | 4 | Section count | 3 |

The CRC covers everything after the file header, offset 104 to the end, and it matches the sample.

## GR2 sections and relocations

Each section header is 44 bytes. The first is at offset 104:

```
00000068: 0000 0000 ec00 0000 1800 0000 1800 0000  ................
00000078: 0400 0000 1800 0000 1800 0000 1401 0000  ................
```

It says: compression 0 (none), data at `0xEC`, 24 bytes on disk and 24 unpacked, alignment 4, two Oodle stop offsets, one [relocation](/glossary/relocation/) at `0x114`.

Section data is a memory image with pointers patched after loading:

```
000000ec: 0000 0000 0000 0000 4669 6c65 2041 6e61  ........File Ana
00000114: 0000 0000 0000 0000 0800 0000            ............
```

The relocation makes the pointer at offset 0 of section 0 point to section 0 + 8, the string `File Anatomy`. The loader adds the section address in memory.

## Text formats for contrast

[OBJ](/obj/) writes the same cube as text lines: `v -1 -1 -1` for a vertex, `f 1 2 4` for a face with 1-based indexes. It has no header and no lengths.

[STL](/stl/), the usual format for 3D printing, has a text and a binary form, and neither shares vertices: every triangle carries its own three corners and a normal. The binary form is an 80-byte header, a 32-bit count and 50 bytes for each triangle. The [STL post](/blog/inside-an-stl-file/) reads one byte by byte.

[glTF](/gltf/) keeps the scene in JSON and the vertex data in binary buffers. Its `.glb` form starts with [`glTF`](/magic/67-6c-54-46/), a version and a total length; in version 2 a JSON chunk and an optional binary chunk follow. The older glTF 1.0 container has a 20-byte header and no chunks. More on this pattern: [chunks, boxes and atoms](/blog/container-formats-chunks-boxes-atoms/).

## Frequently asked questions

### How can I tell a binary FBX from an ASCII FBX?

A binary FBX starts with `Kaydara FBX Binary`, two spaces and a zero byte. An ASCII FBX is text: it usually starts with a comment line such as `; FBX 7.4.0 project file`, then opens the block `FBXHeaderExtension: {`. Both hold the same tree. In a binary file, the version at offset 23 sets the width of the node record fields.

### Why does every 3DS file start with MM?

The outermost 3DS chunk has the ID `0x4D4D`. Written little-endian, those bytes are `4D 4D`, the letters `MM`.

### What is a .gr2 file?

A `.gr2` file is a Granny 3D file from RAD Game Tools, used by games for meshes, skeletons and animations. It stores memory sections with relocation tables, so a loader needs almost no parsing.
