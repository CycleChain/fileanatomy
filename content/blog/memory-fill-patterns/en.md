---
title: What CDCDCDCD, FDFDFDFD and BAADF00D mean in memory
description: CDCDCDCD is heap memory never written to, FDFDFDFD a guard, DDDDDDDD freed memory. Which tool writes each fill value, and what bug it points to.
date: 2026-12-28
tags: memory fill patterns, debugging, CDCDCDCD, BAADF00D, uninitialised memory
formats: pe
---

`CDCDCDCD` is heap memory that a Microsoft debug build has allocated and your program has not written yet. `CCCCCCCC` is the same thing on the stack. `FDFDFDFD` is a guard next to a heap block, `DDDDDDDD` and `FEEEFEEE` are freed memory, and `BAADF00D` is uninitialised memory from the Windows heap. None of them is data. A debugging tool put them there so that a bug shows up early and looks the same every time.

## Lookup table

| Value | Written by | What it means | First suspect |
|---|---|---|---|
| [`CDCDCDCD`](/pattern/#cdcdcdcd) | Microsoft C runtime, debug heap | allocated with `malloc` or `new`, not written yet | a field that was never set |
| [`CCCCCCCC`](/pattern/int3-padding/) | Microsoft compiler, `/RTCs` | local variable, not written yet | a local that was never set |
| [`FDFDFDFD`](/pattern/#fdfdfdfd) | Microsoft C runtime, debug heap | guard, 4 bytes before and 4 after each block | a read just outside a buffer |
| [`DDDDDDDD`](/pattern/#dddddddd) | Microsoft C runtime, debug heap | block freed with `free` or `delete` | use after free |
| [`FEEEFEEE`](/pattern/#feeefeee) | Windows heap, debug mode | block freed with `HeapFree` | use after free |
| [`ABABABAB`](/pattern/#abababab) | Windows heap, debug mode | guard after the block | a read past the end |
| [`BAADF00D`](/pattern/#baadf00d) | Windows heap, debug mode | allocated with `HeapAlloc`, not written yet | a field that was never set |
| [`DEADBEEF`](/pattern/#deadbeef) | no single tool; the Solaris kernel allocator is one | in Solaris, a freed buffer; elsewhere, whatever its author chose | search the source code for it |
| `BADDCAFE` | Solaris kernel allocator | allocated, not written yet | a field that was never set |
| `EDEDEDED` | Microsoft C runtime, `_aligned_malloc` in debug builds | guard before an aligned block; older runtimes used `BD` | a write before the start |
| `C0C0C0C0`, `E0E0E0E0` | Windows page heap (Application Verifier), full and light | allocated, not written yet | a field that was never set |
| `F0F0F0F0` | Windows page heap | freed block | use after free |
| `BEBEBEBE` | AddressSanitizer | allocated, not written yet; by default only the first 4,096 bytes | a field that was never set |
| `AAAAAAAA` | Clang `-ftrivial-auto-var-init=pattern` on 64-bit targets; macOS `MallocScribble` or, in older versions, `MallocPreScribble` | integer or pointer local (Clang) or heap block (macOS), not written yet | a value that was never set |
| `55555555` | macOS `MallocScribble` | freed block; small blocks may show zeros instead | use after free |
| `6B6B6B6B` | Linux kernel slab allocator with poisoning on | freed object, or a new one not written yet; its last byte is `A5` | use after free, or a field that was never set |

The Microsoft runtime values are in its [debug heap documentation](https://learn.microsoft.com/en-us/cpp/c-runtime-library/crt-debug-heap-details). The page heap values are in the [Application Verifier guide](https://learn.microsoft.com/en-us/windows-hardware/drivers/devtest/application-verifier-debugging-application-verifier-stops), and the Solaris debugger guide explains [`DEADBEEF`](https://docs.oracle.com/cd/E19683-01/806-6545/casestudy-25/index.html) and [`BADDCAFE`](https://docs.oracle.com/en/operating-systems/solaris/oracle-solaris/11.4/mdb-guide/uninitialized-data-0xbaddcafe.html). We found no Microsoft page that lists the Windows heap values. A [book chapter on heap debugging](https://www.informit.com/articles/article.aspx?p=1081496&seqNum=2) shows `BAADF00D` and `FEEEFEEE`.

glibc on Linux has no fixed value. If you set the tunable `glibc.malloc.perturb` to a number from 1 to 255, `free` fills with that byte and `malloc` fills with its complement. glibc does not promise that a freed block keeps the value.

## The life of one heap block

A debug build passes through these states. The bytes below are **constructed for illustration** from the documented rules. They are not taken from a real dump. The program calls `malloc(10)`:

```
after malloc(10)    FD FD FD FD | CD CD CD CD CD CD CD CD CD CD | FD FD FD FD
after strcpy "Hi"   FD FD FD FD | 48 69 00 CD CD CD CD CD CD CD | FD FD FD FD
after free          DD DD DD DD | DD DD DD DD DD DD DD DD DD DD | DD DD DD DD
```

The runtime checks the guards when the block is freed. If one of them is no longer `FD`, it reports heap corruption. The report comes at `free`, so the write that did the damage happened earlier.

The C runtime sits on top of the Windows heap, and the Windows heap has values of its own. When its debug mode is on, a block from `HeapAlloc` starts as `BAADF00D`. The runtime then writes `CD` over the part it hands to you. That is why `malloc` in a debug build shows `CDCDCDCD`, while a direct `HeapAlloc` shows `BAADF00D`. After `free`, the runtime writes `DD` and gives the block back, and the Windows heap can write `FEEEFEEE` over it. Both values mean the same thing: the block is gone.

`calloc` and `HeapAlloc` with `HEAP_ZERO_MEMORY` return zeros, so they show none of the "not written yet" values.

## The stack: CCCCCCCC

The compiler option `/RTCs`, part of `/RTC1`, fills the stack frame with `CC` when a function starts. A local variable that prints as -858993460 was never set. The same option puts `CC` bytes around local arrays and checks them when the function returns.

`CC` has a second meaning. It is the x86 breakpoint instruction INT3, and compilers and linkers use it as [padding](/glossary/padding/) between functions. This is a **real dump**, from one of this site's sample files, a small 32-bit Windows program:

```
00000420: a100 3040 008d 4801 890d 0030 4000 83c0  ..0@..H....0@...
00000430: 05c3 cccc cccc cccc cccc cccc cccc cccc  ................
00000440: cccc cccc cccc cccc cccc cccc cccc cccc  ................
```

`C3` at offset 0x431 is the return instruction. The `CC` run after it is padding and not a bug. In a code [section](/glossary/section/), `CC` is normal. In a variable, it is an uninitialised local.

## When the value is in an access violation

A crash at address `0xCDCDCDCD` means the program used a fill value as a pointer. The pointer itself was read from memory that nobody had set. So the bug is not on the line that crashed. It is where the pointer should have been written.

1. **Find the nearest fill value.** The address is often a little higher, because the code read a member of a structure. `0xCDCDCDD5` is `0xCDCDCDCD` + 8: the member at offset 8 of an object whose pointer was never set. `0xDDDDDDE1` is `0xDDDDDDDD` + 4.
2. **Read the state from the value.** `CD`, `CC` and `BAADF00D` say "never set". `DD` and `FEEEFEEE` say "already freed".
3. **Look for the matching code.** For "never set", check the constructor, or the function that should have filled the structure, and whether it failed. For "already freed", look for a second owner of the object that kept its pointer.
4. **For `FDFDFDFD` and `ABABABAB`, check the index.** The program read a pointer or a number just outside a block. A loop with `<=` in place of `<` is the classic case.

In a 32-bit program the address space normally ends at 2 GB, and all the Windows values in the table lie above that. So the access fails at once. A 32-bit program linked with `/LARGEADDRESSAWARE` can use up to 4 GB on 64-bit Windows. There, such an address can belong to real memory, and the program may continue with wrong data.

In a 64-bit program the pointer is `0xCDCDCDCDCDCDCDCD`. That is not a legal x64 address, and the processor does not report which address it was. Windows then usually shows the address as `0xFFFFFFFFFFFFFFFF`. Look at the registers to find the fill value.

## The same bytes as numbers

A fill value does not always look like hex. In a watch window or a log it can be a strange number. We computed these with a script; the double uses the pattern twice, for 8 bytes.

| Value | Signed 32-bit | Unsigned 32-bit | Float | Double |
|---|---|---|---|---|
| `CDCDCDCD` | -842150451 | 3452816845 | -431602080 | -6.2774385622041925e+66 |
| `CCCCCCCC` | -858993460 | 3435973836 | -107374176 | -9.255963134931783e+61 |
| `FDFDFDFD` | -33686019 | 4261281277 | -4.2201683e+37 | -7.845911676394542e+298 |
| `DDDDDDDD` | -572662307 | 3722304989 | -1.9983972e+18 | -1.4568159901474629e+144 |
| `FEEEFEEE` | -17891602 | 4277075694 | -1.5883997e+38 | -2.6569842580370804e+303 |
| `ABABABAB` | -1414812757 | 2880154539 | -1.2197928e-12 | -2.5301706769843864e-98 |
| `BAADF00D` | -1163005939 | 3131961357 | -0.0013270393 | -4.8366978272229995e-26 |
| `DEADBEEF` | -559038737 | 3735928559 | -6.2598534e+18 | -1.1885959257070704e+148 |

All of them are negative as signed integers, because the top bit is set. A filled `short` is -12851 for `CDCD` and -13108 for `CCCC`.

They can also look like text. Read as UTF-16, `CD CD` is the Korean syllable 췍. A string of these is a [heap buffer that nobody filled](https://devblogs.microsoft.com/oldnewthing/20191007-00/?p=102968). In the Chinese encoding GBK, `CC CC` is 烫 and `CD CD` is 屯.

## Byte order: 0D F0 AD BA

A pattern of equal bytes looks the same in any order. `BAADF00D`, `FEEEFEEE` and `DEADBEEF` do not. x86 and x64 store the low byte first, so a hex dump shows `0D F0 AD BA`, `EE FE EE FE` and `EF BE AD DE`. When you search a dump or a file, search for both orders. The [endianness entry](/glossary/endianness/) explains why.

## Why a release build does not show them

The fills cost time, so they are switched off.

- **`CD`, `DD` and `FD`** come from the debug version of the C runtime. A release build links the other version, whose `malloc` does not fill.
- **`CC`** on the stack comes from `/RTC`, which cannot be combined with optimisation.
- **`BAADF00D`, `FEEEFEEE` and `ABABABAB`** do not depend on the build. They depend on how the process started. Windows uses the debug heap for a process that [a debugger creates](https://learn.microsoft.com/en-us/windows-hardware/drivers/debugger/debugging-a-user-mode-process-using-cdb). So a release build can show them when you start it in WinDbg, and not when you attach later. The environment variable `_NO_DEBUG_HEAP=1` turns them off. Visual Studio has [turned them off by default since version 2015](https://devblogs.microsoft.com/cppblog/c-debugging-improvements-in-visual-studio-14/).

The bug is still in the release build. The variable then holds whatever was in that memory before: often zero, sometimes an old pointer. This is one reason why a program can work in one build and fail in the other.

## When the bytes are in a saved file

If you find a run of `CD` or a `0D F0 AD BA` in a file, the program that wrote the file probably saved memory that it had never set. A common cause is writing a whole structure at once. This example is **constructed**. The structure is a local variable with a 1-byte tag and a 4-byte size, and the compiler puts 3 bytes of [alignment](/glossary/alignment/) padding between them:

```
debug build     41 CC CC CC 05 00 00 00
                tag |padding| size = 5
```

The file still loads, because the reader skips the padding. The risk is in the release build. There the 3 bytes are not `CC` but whatever was in that memory before. That can be part of a path, a key or another document. That is an information leak. Its cause is listed as [CWE-908, use of uninitialised resource](https://cwe.mitre.org/data/definitions/908.html). It has happened in well-known tools. In 2018 Microsoft fixed [CVE-2018-1037](https://www.cve.org/CVERecord?id=CVE-2018-1037): Visual Studio wrote small parts of uninitialised memory into PDB files.

So treat the fill value as a useful warning. It marks the exact bytes that would leak. The fix is to clear the buffer first with `memset` or `calloc`, or to write each field on its own.

Before you report a bug, rule out chance:

- **Length.** Four bytes can occur by accident in compressed data. A long run, or a run that starts and ends at field borders, is better evidence.
- **Place.** `CC` in code is padding. In an uncompressed image, a run of `CD` can be a grey area.
- **Purpose.** Some programs write `DEADBEEF` on purpose, as a marker or a test value.

To see which field the bytes sit in, open the file on this site; it stays in your browser. The [pattern list](/pattern/) covers other common values, and the [guide to magic numbers](/blog/magic-numbers/) covers the values that do name a format.

## Frequently asked questions

### What does 0xCDCDCDCD mean?

It is heap memory that was allocated in a Microsoft debug build and never written. If it appears as a pointer or a number, some code used a value before setting it.

### What does 0xFDFDFDFD mean?

It is a guard that the Microsoft debug heap places directly before and after each block. If your program reads it, it has read outside the block. If your program overwrites it, the runtime reports heap corruption when the block is freed.

### What is the difference between BAADF00D and CDCDCDCD?

Both mean "allocated but not written". `CDCDCDCD` comes from the debug C runtime, through `malloc` and `new`. `BAADF00D` comes from the Windows heap below it, through `HeapAlloc`, when the heap runs in debug mode.

### Is DEADBEEF a sign of malware?

No. It is a readable hex number that many programmers have picked as a marker. It names no file format and no single tool, so its meaning depends on the program that wrote it.
