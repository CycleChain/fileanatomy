---
title: Inside a static library, .a and .lib files byte by byte
description: A static library is an ar archive with a symbol table in front. We follow one function from the table to its object file on Linux, macOS and Windows.
date: 2026-12-22
tags: static library, ar archive, linker, symbol table
formats: ar, elf, macho
---

A static library is a box of object files. A linker opens it, finds the functions the program needs and copies those object files into the program. The box is a Unix `ar` archive, the same container that holds a [Debian package](/blog/inside-a-deb-package/). Its first member is an index of symbols, and each system writes that index in its own way.

The bytes below come from the samples on the [ar archive page](/ar/). All of them hold the same C code: `greet`, a variable named `greet_count`, `add` and `multiply`, in three object files.

## Signature and headers

A `.a` file and a `.lib` file start with the same eight bytes, [21 3C 61 72](/magic/21-3c-61-72/) and four more: `!<arch>` and a newline. Then come the members. Each one has a header of 60 text characters, its data, and one newline when the data has an odd size.

This is the header of `greet.o` in the Linux sample, at 0xD2:

```
000000d2: 6772 6565 742e 6f2f 2020 2020 2020 2020  greet.o/        
000000e2: 3020 2020 2020 2020 2020 2020 3020 2020  0           0   
000000f2: 2020 3020 2020 2020 3634 3420 2020 2020    0     644     
00000102: 3933 3620 2020 2020 2020 600a 7f45 4c46  936       `..ELF
```

The columns are name, time, owner, group, mode and size, all in ASCII and padded with spaces. `936` is the size in decimal, and `60 0A` ends the header. The time and the owner are 0 because many tools write zeros there, so that the same input gives the same file. After the header the object file starts at once: `7F 45 4C 46` is [ELF](/elf/).

## The symbol table on Linux

GNU `ar` puts a member with the name `/` first. Its data starts at 0x44, and every number in it is big-endian, also on a little-endian computer:

```
00000044: 0000 0004 0000 00d2 0000 00d2 0000 04b6  ................
00000054: 0000 06fa 6772 6565 7400 6772 6565 745f  ....greet.greet_
00000064: 636f 756e 7400 6164 6400 6d75 6c74 6970  count.add.multip
00000074: 6c79 0000                                ly..
```

`00 00 00 04` says there are four symbols. Four file offsets follow, then four names, each closed by a zero byte. The first offset belongs to the first name and so on:

| Symbol | Offset | Member there |
|---|---|---|
| `greet` | 0xD2 | `greet.o` |
| `greet_count` | 0xD2 | `greet.o` |
| `add` | 0x4B6 | `add.o` |
| `multiply` | 0x6FA | `a_member_with_a_long_name.o` |

The offset leads to the member header, not to the object file or the function in it. A linker that needs `add` jumps to 0x4B6, reads 60 bytes, and knows which object file to take and how long it is. The function itself is found through the symbol table inside `add.o`.

An offset of 32 bits ends at 4 GB. Larger libraries use a member named `/SYM64/`, with the same layout and 64-bit numbers.

## Names longer than 15 characters

The name field has 16 characters and GNU `ar` ends a name with a slash. Longer names go to a second special member, `//`:

```
000000b4: 615f 6d65 6d62 6572 5f77 6974 685f 615f  a_member_with_a_
000000c4: 6c6f 6e67 5f6e 616d 652e 6f2f 0a0a       long_name.o/..
```

The header of the third object file at 0x6FA holds `/0`: the name starts at offset 0 of that table and ends at the slash.

## The same library on macOS

Apple's `ar` follows the BSD layout. The macOS sample starts like this:

```
00000008: 2331 2f32 3020 2020 2020 2020 2020 2020  #1/20           
00000018: 3020 2020 2020 2020 2020 2020 3530 3120  0           501 
00000028: 2020 3230 2020 2020 3130 3036 3434 2020    20    100644  
00000038: 3130 3020 2020 2020 2020 600a 5f5f 2e53  100       `.__.S
00000048: 594d 4445 4620 534f 5254 4544 0000 0000  YMDEF SORTED....
```

There is no table of long names. `#1/20` means that the first 20 bytes of the data are the name, here `__.SYMDEF SORTED` and four zero bytes. The size, 100, counts those 20 bytes too, so 80 bytes of data are left:

```
00000058: 2000 0000 1400 0000 7804 0000 0000 0000   .......x.......
00000068: a800 0000 0700 0000 a800 0000 1900 0000  ................
00000078: c006 0000 2800 0000 5f67 7265 6574 005f  ....(..._greet._
00000088: 6772 6565 745f 636f 756e 7400 5f61 6464  greet_count._add
00000098: 005f 6d75 6c74 6970 6c79 0000 0000 0000  ._multiply......
```

These numbers are little-endian. `20 00 00 00` is the size of the entries in bytes, 32, so there are four entries of eight bytes. Each entry has two numbers: where the name starts in the text below, and the offset of the member header. The first one, 0x14 and 0x478, is `_add`. The table is in the order of the names, which is what `SORTED` promises, and a linker can search it by halves. The underscore in front of each name is a rule of C on macOS and not a part of `ar`.

## Two tables on Windows

A Windows `.lib` has the big-endian `/` table first, for old tools, and then a second member with the same name `/`. Microsoft calls them the first and the second linker member. The second one is little-endian:

```
000000e6: 0300 0000 ac01 0000 4403 0000 c804 0000  ........D.......
000000f6: 0500 0000 0300 0200 0300 0300 0100       ..............
```

Three members come first, with their offsets 0x1AC, 0x344 and 0x4C8. Then there are five symbols, and each has a 16-bit index into the list of members, counted from 1. The second symbol by name is `add`; its index is 2, so it is in the member at 0x344. The first symbol is not in the C code: it stands for the text "hello from greet.o", which the compiler put in a section of its own.

A `.lib` can also be an import library for a DLL. Then most members are records of a few dozen bytes that name a function and a DLL, and there is no code in the file at all. The page has a sample of that kind too.

## Thin archives

A build system may not want to copy thousands of object files into a library that is used once. A thin archive starts with other bytes:

```
00000000: 213c 7468 696e 3e0a                      !<thin>.
```

It has the symbol table and the headers, but no object files. The names in it are paths, such as `obj/greet.o`, and the linker reads the files from there. The sample is 418 bytes, and the complete library with the same objects is 2,390.

## Look inside your own library

On a terminal, `ar t libfoo.a` lists the members, `ar x libfoo.a` takes them out, and `nm --print-armap libfoo.a` prints the symbol table with GNU and LLVM tools.

You can also open the file on the [ar archive page](/ar/). It checks that every entry of a symbol table leads to a real member header. The Contents tab lists the object files, and Open shows one of them: [ELF](/elf/) and [Mach-O](/macho/) objects field by field, the COFF objects of a Windows library as raw bytes. A macOS library for more than one CPU opens as Mach-O, and its Contents tab has one library per CPU. Nothing is uploaded.

## Frequently asked questions

### Why does the linker say that the archive has no index?

The symbol table is missing. `ar` can be told not to write one, and a tool that does not know the object format cannot make one. Run `ranlib libfoo.a` with the tools of the platform the library is for.

### Can I link a macOS .a file on Linux?

No. The container is close enough to list the members, but the object files in it are Mach-O and a Linux linker needs ELF. Compile the source again for Linux.

### Is a Rust .rlib file a static library?

It is an ar archive with object files, and it opens in the same way. One member, `lib.rmeta`, holds metadata for the Rust compiler. Its layout changes with the compiler version, so an `.rlib` is not meant to be handed to other tools.

### Does the order of libraries on the command line matter?

With many Unix linkers it does. They take from a library only what is needed at that moment, so a library goes after the files that use it.
