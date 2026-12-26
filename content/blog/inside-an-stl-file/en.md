---
title: Inside an STL file, binary and ASCII, byte by byte
description: A binary STL is an 80-byte header, a count and 50 bytes per triangle. We read one, compare it with ASCII, and see why units are missing.
date: 2026-12-26
tags: STL, 3D model, 3D printing, mesh, binary STL, ASCII STL
formats: stl
---

An STL file is a list of triangles and little else. The binary form has an 80-byte header, a 4-byte count and 50 bytes for each triangle. The ASCII form writes the same numbers as text. Neither form says whether a length is in millimetres or inches.

3D Systems made the format in the late 1980s for its stereolithography machines, and 3D printing still uses it. The rules quoted here follow the [format description at fabbers.com](http://www.fabbers.com/tech/STL_Format), which is based on the 1989 specification of 3D Systems.

The bytes below are the sample on the [STL page](/stl/). It is a wedge, 30 long, 20 deep and 15 high, made of 8 triangles. The file has 484 bytes.

## The header is free text

The first 80 bytes may hold anything. Programs often write their name there:

```
00000000: 5765 6467 6520 3330 2078 2032 3020 7820  Wedge 30 x 20 x 
00000010: 3135 2c20 6d61 6465 2066 6f72 2046 696c  15, made for Fil
00000020: 6520 416e 6174 6f6d 7900 0000 0000 0000  e Anatomy.......
```

There is no signature. Readers skip these bytes. The whole structure:

| Offset | Size | Field |
| :--- | :--- | :--- |
| 0 | 80 | Header, any text |
| 80 | 4 | Number of triangles, unsigned 32-bit |
| 84 | 12 | Triangle 1: normal (x, y, z) |
| 96 | 12 | Triangle 1: vertex 1 |
| 108 | 12 | Triangle 1: vertex 2 |
| 120 | 12 | Triangle 1: vertex 3 |
| 132 | 2 | Triangle 1: attribute byte count |
| 134 | 50 | Triangle 2, and so on |

Every coordinate is a 32-bit float. In practice all numbers are [little-endian](/glossary/endianness/).

## The count is the only check

The count stands at offset 80, which is 0x50:

```
00000050: 0800 0000 0000 0000 0000 0000 0000 80bf  ................
```

`08 00 00 00` is 8. From it follows the size the file must have: 84 + 50 × 8 = 484 bytes. The sample has that size, so it is whole.

This sum also does the work of the missing signature. In some other file, the four bytes at offset 80 will almost never predict the file size. The site recognises binary STL this way. When the size does not fit, because the file was cut or bytes were added, it looks at the first triangles instead: their normals must follow from their vertices.

## One triangle, 50 bytes

The seventh triangle is half of the sloping face. It starts at 84 + 6 × 50 = 384, which is 0x180:

```
00000180: 2ef9 e43e 0000 0000 2ef9 643f 0000 2042  ...>......d?.. B
00000190: 0000 2041 0000 2041 0000 2042 0000 f041  .. A.. A.. B...A
000001a0: 0000 2041 0000 2041 0000 f041 0000 c841  .. A.. A...A...A
000001b0: 0000 2ef9 e43e 0000 0000 2ef9 643f 0000  .....>......d?..
```

The first 12 bytes are the normal: `2E F9 E4 3E` is 0.447214, then 0, then `2E F9 64 3F`, 0.894427. Its length is 1, as the format asks.

Then come the corners: (40, 10, 10), (40, 30, 10) and (10, 30, 25). The value `00 00 20 42` is 40 and `00 00 C8 41` is 25. The last two bytes, `00 00` at 0x1B0, are the attribute byte count. At 0x1B2 the next triangle begins with the same normal, because it is the other half of the same face.

## Outside is said twice

The normal points out of the solid. The order of the corners says the same: seen from outside, they run counter-clockwise. The two should agree, but not always do.

Programs differ in which one they believe. Some use the stored normal, some compute it from the corners. Many exporters write 0, 0, 0 and leave the work to the reader. The [STL page](/stl/) compares both for every triangle and names those that disagree.

The specification has two more rules. Neighbouring triangles must share two corners, so no corner may lie in the middle of another triangle's edge. All coordinates must be positive. Today many programs write negative coordinates, and readers accept them.

## The same wedge as text

An ASCII STL starts with the word `solid` and a name:

```
00000000: 736f 6c69 6420 7765 6467 650a 2020 6661  solid wedge.  fa
00000010: 6365 7420 6e6f 726d 616c 2030 2030 202d  cet normal 0 0 -
```

One triangle takes seven lines:

```
facet normal 0 0 -1
  outer loop
    vertex 10 10 10
    vertex 10 30 10
    vertex 40 30 10
  endloop
endfacet
```

The file ends with `endsolid wedge`. There is no count, so a reader learns the number of triangles only at the end. This version has 1,060 bytes, more than twice the binary one, although its numbers are short.

## “solid” does not prove that a file is text

Some programs start the binary header with the word `solid` too. This is another sample from the page:

```
00000000: 736f 6c69 6420 7765 6467 6500 0000 0000  solid wedge.....
00000050: 0800 0000 0000 0000 0000 0000 0000 80bf  ................
```

A reader that trusts the first word finds no facets. The size test settles it: 484 bytes and a count of 8, so the file is binary.

## Two colour codes in two spare bytes

Standard STL has no colour, and the attribute byte count should be zero. Some programs use those two bytes for a colour with 5 bits each for red, green and blue. There are two conventions, and they contradict each other:

| | VisCAM, SolidView | Materialise Magics |
| :--- | :--- | :--- |
| Lowest 5 bits | blue | red |
| Middle 5 bits | green | green |
| Next 5 bits | red | blue |
| Bit 15 set | the colour is valid | use the colour of the whole object |
| Header | nothing special | `COLOR=` and four bytes |

The same orange is `00 FE` in one sample and `1F 02` in the other. Only `COLOR=` in the header tells the two apart.

## Why STL files are large

STL stores no list of shared corners. Each triangle carries its own copy of all three. The wedge has 6 corners, but the file holds 24. In a large closed mesh, a corner belongs to about six triangles on average, so it is written about six times.

STL knows only flat triangles, so a smooth surface needs many of them. One million triangles take 84 + 50,000,000 bytes, about 50 MB. A coarser export makes the file smaller.

## The unit is not stored

The wedge is 30 long, but the file does not say 30 of what. If a CAD program writes inches and a slicer reads millimetres, the part comes out 25.4 times too small. The bounding box helps here: compare it with the size you expect and scale the model.

## Frequently asked questions

### Can an STL file contain several parts?

An ASCII file can hold several `solid` … `endsolid` blocks, though not every program reads more than the first. A binary file has one list of triangles, without names.

### How do I find out how many triangles an STL file has?

In a binary file, take the size, subtract 84 and divide by 50. The number at offset 80 should be the same. The [STL page](/stl/) shows it for both forms, and nothing is uploaded.

### Should I use STL, OBJ or 3MF?

STL is enough for the shape of one part. [OBJ](/obj/) shares corners between faces and can name materials. 3MF also stores the unit and colours, which avoids the scaling problem.
