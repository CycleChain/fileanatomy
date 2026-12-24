---
title: Inside a COFF object file, the .obj before the EXE
description: A Windows .obj holds machine code with empty addresses. We follow one of them through the relocation, the symbol table and the string table.
date: 2026-12-24
tags: COFF, object file, linker, relocation, symbol table
formats: coff
---

A compiler for Windows does not write a program. It writes one object file for each source file, and a linker joins them later. The object file has the extension `.obj`, and its format is COFF, the Common Object File Format. The same headers live on inside every [EXE and DLL](/pe/).

The extension has a second meaning: a [Wavefront OBJ](/obj/) file is a 3D model, written as readable text. This post is about the compiled kind, which is binary.

The bytes below are the sample on the [COFF object page](/coff/). It is 777 bytes long, and clang made it from this C code:

```
#pragma comment(lib, "user32")
extern int print_number(const char *label, int value);
const char label[] = "area";
int count;
int area(int width, int height) { count++; … }
int show_area_of_room(void) { return print_number(label, area(4, 5)); }
```

## No signature, only a machine type

Most formats start with bytes that name the format. An ordinary COFF object starts with the processor:

```
00000000: 6486 0600 0000 0000 7001 0000 1400 0000  d.......p.......
00000010: 0000 0000 2e74 6578 7400 0000 0000 0000  .....text.......
```

All numbers are little-endian. `64 86` is 0x8664, which means x64. 32-bit x86 would be `4C 01` and ARM64 `64 AA`. Then come 6 sections, the time 0, the symbol table at 0x170, and 0x14 = 20 symbol records. The last four bytes of the 20-byte header are the size of the optional header and the flags, both 0. A program has an optional header there; an object has none.

Two bytes are too few to recognise a file. This site therefore also checks that the section table and everything it points to fit the file.

## Six sections

The section table follows at once, 40 bytes for each section. The first one starts at 0x14 with the name `.text`:

```
00000020: 0000 0000 2700 0000 0401 0000 2b01 0000  ....'.......+...
00000030: 0000 0000 0400 0000 2000 5060 2e64 6174  ........ .P`.dat
```

The section has 0x27 = 39 bytes at 0x104. Its relocations are at 0x12B, and there are 4 of them. The flags `20 00 50 60` say: code, may be read and run, aligned to 16 bytes.

The sixth section has a name that does not fit in 8 bytes. Its field at 0xDC holds the text `/35`, and that is an offset into the string table, where `.llvm_addrsig` is stored.

## Code with holes

This is the whole `.text` section, together with the start of its relocations:

```
00000100: 0008 1000 ff05 0000 0000 89c8 0faf c2c3  ................
00000110: 0f1f 4000 ff05 0000 0000 488d 0d00 0000  ..@.......H.....
00000120: 00ba 1400 0000 e900 0000 0002 0000 000e  ................
00000130: 0000 0004 0012 0000 000e 0000 0004 0019  ................
```

The function `area` starts at 0x104. `FF 05` is the instruction that adds 1 to a number in memory, and the next four bytes should say where `count` is. They are zero, because the compiler does not know. The linker decides where each variable goes.

The second function starts at 0x114. It does not call `area` at all: the compiler has worked out that 4 × 5 is 20 and passes `14 00 00 00` itself. It ends with `E9`, a jump to `print_number`, and again the distance is zero.

## One relocation, one symbol

The list of holes starts at 0x12B. Each record has 10 bytes: `02 00 00 00`, `0E 00 00 00`, `04 00`. In words: at offset 2 of the section, put the address of symbol 14, in the form 4. For x64 that form is `REL32`, the distance from the end of the four bytes.

A symbol record has 18 bytes, so symbol 14 is at 0x170 + 14 × 18 = 0x26C:

```
00000260: 0000 0000 0000 0100 2000 0200 636f 756e  ........ ...coun
00000270: 7400 0000 0000 0000 0300 0000 0200 0000  t...............
```

The name is `count`, the value 0, the section number 3. Section 3 is `.bss`, which has a size of 4 bytes and no data in the file. The storage class 2 means external: other objects may use this variable too.

The last relocation leads to symbol 17, `print_number`. Its section number is 0, so it is not in this file. The linker has to find it by name in another object or library. When it finds none, it reports an unresolved external symbol.

## Records that belong to other records

The table says 20 symbols, but there are only 13 names. The other seven are auxiliary records. The one after `.text` repeats the size and the number of relocations, and adds a checksum:

```
00000170: 2e74 6578 7400 0000 0000 0000 0100 0000  .text...........
00000180: 0301 2700 0000 0400 0000 1daa fd76 0100  ..'..........v..
```

The checksum `1D AA FD 76` is a CRC-32 of the 39 bytes of code, with 0 as the start value and no inversion at the end. The page computes it again and shows when it differs. Such records also mark COMDAT sections, which C++ needs: an inline function may be in many objects, and the linker keeps one copy.

## The string table and a note for the linker

Names longer than 8 characters are in the string table, right after the last symbol at 0x2D8:

```
000002d0: 0000 0000 0000 0000 3100 0000 7072 696e  ........1...prin
000002e0: 745f 6e75 6d62 6572 0073 686f 775f 6172  t_number.show_ar
```

The size, 0x31 = 49 bytes, counts its own four bytes. The first name is therefore at offset 4.

One section is not for the program. `.drectve` at 0x158 holds the text `/DEFAULTLIB:user32.lib`, which comes from the `#pragma` line. The linker reads it like an option on its command line.

## Objects that start with 00 00 FF FF

Some objects do have a fixed start. [00 00 FF FF](/magic/#00-00-ff-ff) takes the place of the machine type and the number of sections. With version 0 it is an import record: 20 bytes and two names, which say that a function is in a DLL. Import libraries consist mostly of these. With `/bigobj` a longer header follows that counts sections in 32 bits.

A `.lib` file is a [box of such objects](/blog/inside-a-static-library/). Open it on the [ar archive page](/ar/), and each member opens as COFF.

## Frequently asked questions

### Is an .obj file a program?

No. It is one part of a program, with addresses still missing. A linker turns one or more objects into an EXE or a DLL.

### How do I tell a COFF .obj from a 3D model?

Look at the first bytes. A Wavefront model is text with lines such as `v 1.0 0.0 0.0`. A COFF object for x64 starts with `64 86`.

### Can I see the functions in an .obj file?

Yes. The symbol table names them. On the [COFF object page](/coff/) the Disassembly panel shows the x86 and ARM64 code, with the names of the functions it calls. Nothing is uploaded.

### Does an .obj file show who made it?

It can. Many objects hold the name of the source file, and debug information can hold full paths. Objects from Microsoft's compiler also have a symbol `@comp.id` with the product and build number of the tool.
