---
title: PE, ELF and Mach-O compared, byte by byte
description: Windows, Linux and macOS executables side by side: headers, sections, segments, load commands, entry points, imports and signatures, from three real samples.
date: 2026-12-11
tags: pe, elf, mach-o, executables, loaders, reverse engineering
formats: pe, elf, macho
---

PE, ELF and Mach-O solve the same problem: they tell an operating system's loader which bytes of a file to map into memory, with which permissions, and where to start running. PE (Windows) wraps a COFF header in a DOS stub and describes the program as a list of sections. ELF (Linux and most Unix systems) keeps two separate tables, program headers for the loader and section headers for tools. Mach-O (macOS and iOS) puts everything into a list of load commands right after a short header. The rest of this article reads the three formats side by side, with offsets and bytes from the samples on this site.

## PE vs ELF vs Mach-O at a glance

| | PE | ELF | Mach-O |
|---|---|---|---|
| Used on | Windows, UEFI firmware | Linux, Android, the BSDs, most Unix systems | macOS, iOS and Apple's other systems |
| Typical files | `.exe`, `.dll`, `.sys` | no extension, `.so`, `.o` | no extension, `.dylib`, `.bundle` |
| Magic | `MZ`, then `PE\0\0` at `e_lfanew` | `7F 45 4C 46` (`\x7FELF`) | `CF FA ED FE` (64-bit), `CE FA ED FE` (32-bit) |
| Byte order | always little-endian | set in `e_ident[5]`: 1 little, 2 big | given by the magic |
| Header size | 64-byte DOS header, 4-byte signature, 20-byte COFF header, optional header of usually 224 (PE32) or 240 bytes (PE32+) | 52 bytes (32-bit) or 64 bytes (64-bit) | 28 bytes (32-bit) or 32 bytes (64-bit) |
| Loader reads | section table and data directories | program headers (segments) | load commands |
| Tool view | same section table | section headers | sections inside segment commands |
| Address unit | RVA from `ImageBase` | virtual address | virtual address, `entryoff` from `__TEXT` |
| Dynamic linking | import directory: each DLL and the functions taken from it | `PT_INTERP` names the dynamic linker, `DT_NEEDED` entries in `PT_DYNAMIC` name the libraries | `LC_LOAD_DYLINKER`, one `LC_LOAD_DYLIB` per library |
| Signature | Authenticode, certificate table | none in the format | `LC_CODE_SIGNATURE` |

### PE vs ELF in one paragraph

PE is the executable format of Windows, and ELF is the executable format of Linux and most other Unix systems. A PE file starts with a 64-byte MS-DOS header (`MZ`), whose field at 0x3C points to the real `PE\0\0` header. An ELF file starts directly with its 16-byte identification block: `7F 45 4C 46`, which is `0x7F` and the ASCII letters `ELF`, then word size, byte order and version. PE describes the program once, as a table of sections that the loader maps one by one. ELF describes it twice: program headers (segments) for the loader and section headers for linkers and debuggers. A PE import names a DLL and a function in it. ELF lists only the needed libraries, and the dynamic linker searches all loaded objects for each symbol. Neither loader accepts the other's files, so Linux runs a Windows program only through a compatibility layer such as Wine.

## The three samples

All three were built for this site and are small enough to read completely.

| | [hello.exe](/pe/) | [exit42.elf](/elf/) | [hello.macho](/macho/) |
|---|---|---|---|
| Size | 2,064 bytes | 344 bytes | 16,872 bytes |
| CPU | x86-64 | x86-64 | ARM64 |
| What it does | calls `ExitProcess(42)` | calls `exit` (syscall 60) with 42 | 20 bytes of code, a "Hello from File Anatomy" string |
| Linking | imports from KERNEL32.dll | static, no imports | links /usr/lib/libSystem.B.dylib |
| Signature | none | none | ad-hoc code signature |

The size differences already tell a story. The ELF file has no padding at all. The PE file aligns its sections to 512 bytes in the file. The Mach-O file pads its `__TEXT` segment to a full 16 KiB page.

## How each file announces itself

Every loader starts by reading a magic number. The formats differ in how much they read before they know where the real header is.

```
PE     00000000: 4d5a 9000 0300 0000 0400 0000 ffff 0000  MZ..............
       00000030: 0000 0000 0000 0000 0000 0000 b000 0000  ................
       000000b0: 5045 0000 6486 0300 00f1 5365 0000 0000  PE..d.....Se....
ELF    00000000: 7f45 4c46 0201 0100 0000 0000 0000 0000  .ELF............
Mach-O 00000000: cffa edfe 0c00 0001 0000 0000 0200 0000  ................
```

**PE** begins with a 64-byte DOS header. Its first two bytes are `MZ`, and its last field, `e_lfanew` at offset 0x3C, is a pointer: `B0 00 00 00`, so the PE signature `50 45 00 00` sits at 0xB0. Between the two lies a DOS program (at 0x40, printing "This program needs Windows." when run under DOS) and a Rich header, more on that below. The [file signatures guide](/blog/file-signatures-guide/) explains why `MZ` alone is too short to identify a PE file.

**ELF** puts everything that matters for decoding into its first 16 bytes, `e_ident`: the magic `7F 45 4C 46`, then `02` for 64-bit, `01` for little-endian, `01` for ELF version 1 and `00` for the System V ABI. A reader knows the word size and [byte order](/glossary/endianness/) before it reads a single multi-byte field.

**Mach-O** uses the magic number itself to carry word size and byte order. `CF FA ED FE` is `0xFEEDFACF` written little-endian, the 64-bit magic. The next four bytes are the CPU type, `0x0100000C`, which is ARM64 (the `0x01000000` bit marks a 64-bit CPU).

## The headers side by side

Once past the magic, each format has a fixed header with the same core facts.

| Fact | PE (COFF + optional header) | ELF header | Mach-O header |
|---|---|---|---|
| CPU | `Machine` = `0x8664` (x64) at 0xB4 | `e_machine` = 62 (x86-64) at 0x12 | `cputype` = ARM64 at 0x04 |
| Kind of file | `Characteristics` = `0x22`, EXECUTABLE_IMAGE, LARGE_ADDRESS_AWARE | `e_type` = 2, EXEC | `filetype` = 2, EXECUTE |
| Entry point | `AddressOfEntryPoint` = `0x1000` (an RVA) | `e_entry` = `0x400078` (a virtual address) | `LC_MAIN` load command, `entryoff` = `0x378` |
| Number of parts | `NumberOfSections` = 3 | `e_phnum` = 1, `e_shnum` = 3 | `ncmds` = 16, `sizeofcmds` = 824 |
| Header size | `SizeOfOptionalHeader` = 240 | `e_ehsize` = 64 | 32 bytes, fixed |

The PE optional header is optional only in name: every image has one. In hello.exe it is the 240-byte PE32+ variant (magic `0B 02` at 0xC8), and it holds the fields a loader needs most: `ImageBase` = `0x140000000`, `SectionAlignment` = `0x1000`, `FileAlignment` = `0x200`, the subsystem (3, a console program) and 16 data directories.

## Sections, segments and load commands

This is where the formats differ most.

### PE: one table of sections

The PE section table follows the optional header. Each entry is 40 bytes and gives a name, a virtual size and address, a size and offset in the file, and permission flags. hello.exe has three:

| Section | VirtualAddress | File offset | Size in file | Flags |
|---|---|---|---|---|
| `.text` | `0x1000` | `0x400` | 512 bytes | CODE, EXECUTE, READ |
| `.rdata` | `0x2000` | `0x600` | 512 bytes | INITIALIZED_DATA, READ |
| `.bss` | `0x3000` | none | 0 bytes | UNINITIALIZED_DATA, READ, WRITE |

Two alignments are at work. In the file, every section starts at a multiple of `FileAlignment` (512 bytes), so the 16 bytes of code in `.text` occupy a full 512-byte block. In memory, every section starts at a multiple of `SectionAlignment` (4,096 bytes). Addresses inside the image are relative virtual addresses (RVAs), offsets from `ImageBase`. The loader maps each section on its own, and the section table is the only description it uses.

### ELF: two views of the same bytes

ELF describes the file twice. Program headers say what to map, and the loader reads only these. Section headers name the pieces for linkers and debuggers, and the loader does not need them.

exit42.elf has one program header at 0x40:

```
00000040: 0100 0000 0500 0000 0000 0000 0000 0000  ................
00000050: 0000 4000 0000 0000 0000 4000 0000 0000  ..@.......@.....
00000060: 8400 0000 0000 0000 8400 0000 0000 0000  ................
00000070: 0010 0000 0000 0000                      ........
```

Type 1 (`PT_LOAD`), flags 5 (read and execute), file offset 0, virtual address `0x400000`, 132 bytes in the file and in memory, alignment `0x1000`. That single segment maps the ELF header, the program header and the code in one piece. The three section headers at 0x98 then name the parts: a null section, `.text` (12 bytes at 0x78) and `.shstrtab`, the string table that holds the section names. Delete the section headers and the program still runs. Delete the program header and it does not.

### Mach-O: a list of load commands

Mach-O has no separate tables. After the 32-byte header comes a sequence of load commands, each starting with a command type and its own size, so a reader can skip commands it does not know. hello.macho has 16 of them, 824 bytes in total:

| # | Offset | Command | What it says |
|---|---|---|---|
| 0 | `0x20` | `LC_SEGMENT_64 __PAGEZERO` | 4 GiB of unmapped, inaccessible memory at address 0 |
| 1 | `0x68` | `LC_SEGMENT_64 __TEXT` | file bytes 0 to 16,384, read and execute, with three sections |
| 2 | `0x1A0` | `LC_SEGMENT_64 __LINKEDIT` | 488 bytes of linker data at file offset `0x4000` |
| 3, 4 | `0x1E8` | `LC_DYLD_CHAINED_FIXUPS`, `LC_DYLD_EXPORTS_TRIE` | where the dynamic linker finds fixups and exports |
| 5, 6 | `0x208` | `LC_SYMTAB`, `LC_DYSYMTAB` | 3 symbols and how they are grouped |
| 7 | `0x270` | `LC_LOAD_DYLINKER` | `/usr/lib/dyld` |
| 8 | `0x290` | `LC_UUID` | a 128-bit build identifier |
| 9 | `0x2A8` | `LC_BUILD_VERSION` | macOS, minimum 16.0, SDK 26.5, ld 1230.1.0 |
| 11 | `0x2D8` | `LC_MAIN` | entry point offset `0x378` |
| 12 | `0x2F0` | `LC_LOAD_DYLIB` | `/usr/lib/libSystem.B.dylib` |
| 15 | `0x348` | `LC_CODE_SIGNATURE` | 280 bytes at `0x40D0` |

Sections live inside segment commands: the `__TEXT` command at 0x68 is followed by three 80-byte section headers, `__text` (20 bytes at 0x378), `__cstring` (24 bytes at 0x38C) and `__unwind_info` (88 bytes at 0x3A4). The `__PAGEZERO` segment maps nothing from the file. It exists so that a null pointer, and any 32-bit value used as a pointer, faults.

## Finding the first instruction

All three samples start with a short instruction sequence. Following the entry point to it shows how each format turns an address into a file offset.

**PE.** `AddressOfEntryPoint` is RVA `0x1000`. The `.text` section starts at RVA `0x1000` and file offset `0x400`, so the code is at 0x400:

```
00000400: 4883 ec28 b92a 0000 00ff 15f1 0f00 00cc  H..(.*..........
```

`48 83 EC 28` reserves stack space, `B9 2A 00 00 00` puts 42 in ECX (the first argument in the Windows x64 calling convention), and `FF 15 F1 0F 00 00` calls through a pointer at RIP + `0xFF1`. The next instruction is at RVA `0x100F`, so the pointer is at RVA `0x2000`: the first entry of the import address table, which the loader fills with the address of `ExitProcess`.

**ELF.** `e_entry` is `0x400078`. The only segment maps file offset 0 to address `0x400000`, so the code is at file offset 0x78:

```
00000078: b83c 0000 00bf 2a00 0000 0f05            .<....*.....
```

`B8 3C 00 00 00` puts 60, the Linux x86-64 system call number for `exit`, in EAX. `BF 2A 00 00 00` puts 42 in EDI, the first argument. `0F 05` is `syscall`. Twelve bytes, no library.

**Mach-O.** `LC_MAIN` gives `entryoff` = `0x378`, an offset from the start of the `__TEXT` segment, which begins at file offset 0. The 20 bytes of ARM64 code at 0x378 end with `C0 03 5F D6`, the `ret` instruction: `main` returns to its caller, and its return value becomes the exit status of the process.

## Imports and dynamic linking

**PE** lists imports in the import directory, which data directory 1 points to (RVA `0x2010`, 40 bytes). In hello.exe there is one descriptor for `KERNEL32.dll` with one function, `ExitProcess`, hint 359. Two parallel tables hold the same entry: the lookup table at file offset 0x638 keeps the name reference, and the address table at 0x600 is overwritten by the loader with the real address.

**ELF** dynamic programs carry a `PT_INTERP` program header naming the dynamic linker and a `PT_DYNAMIC` segment listing needed libraries. exit42.elf has neither. It is a static program that talks to the kernel directly, which is why it is so small.

**Mach-O** names the dynamic linker in `LC_LOAD_DYLINKER` and each library in an `LC_LOAD_DYLIB` command. Newer linkers describe the pointers to fix up as chains inside the data itself (`LC_DYLD_CHAINED_FIXUPS`) instead of the older separate tables.

## Build metadata and signatures

Executables record how they were built, often more precisely than their authors expect. The [file metadata article](/blog/file-metadata-and-privacy/) covers what that means for privacy.

**PE.** The COFF header has a 32-bit `TimeDateStamp`. In hello.exe it is `0x6553F100`, 2023-11-14 22:13:20 UTC, which is exactly 1,700,000,000 seconds after 1970: a round value like that was likely set on purpose rather than taken from a clock. Between the DOS stub and the PE header sits the Rich header, a block the Microsoft linker writes and masks with an XOR key (`0x537FDB94` here). Decoded, it lists the tools that produced the object files: here the C compiler and the linker from Visual Studio 2019 16.11, build 30159. The optional header's `CheckSum` field (`0x9292`) matches the file, and the certificate table directory, where an Authenticode signature would be referenced by file offset, is empty.

**ELF.** Linkers can add a `.note.gnu.build-id` section with a hash identifying the build. exit42.elf has no notes and no symbol table, so this site reports it as stripped.

**Mach-O.** `LC_UUID` holds `DAF495B8-EAF2-3787-8B82-7A9328CAA2D0`, which debuggers use to match the binary with its debug symbols. `LC_BUILD_VERSION` records the platform, the minimum macOS version, the SDK and the linker version. `LC_CODE_SIGNATURE` points to an embedded signature: a SuperBlob (`FA DE 0C C0`) at 0x40D0 holding one CodeDirectory with five SHA-256 page hashes covering the first 16,592 bytes. The linker added it ("linker-signed", ad-hoc, no certificate), because macOS on ARM64 refuses to run code without at least such a signature.

## Padding and what follows the last byte

Each format defines where it ends differently, which matters for anything appended.

- **PE** ends after the last section's raw data. In hello.exe `.rdata` ends at 0x800, but the file is 2,064 bytes: 16 more bytes, `FILEANATOMY-OVL` and a NUL, follow at 0x800. No header points to them. This is an overlay, the place where installers and self-extracting archives keep their payload. The [forensics article](/blog/file-forensics-overlays-polyglots-carving/) looks at overlays in detail, and the [overlay glossary entry](/glossary/overlay/) defines the term.
- **ELF** ends after the furthest structure: in exit42.elf the last section header ends exactly at byte 344.
- **Mach-O** ends with `__LINKEDIT`, and the code signature sits at its end. Data appended after the signature would invalidate it, because the CodeDirectory hashes the file up to its `codeLimit`.

## Frequently asked questions

### What is the difference between a section and a segment?

In ELF, a segment (program header) is a range the loader maps with one set of permissions, and a section is a named piece for linkers and debuggers. One segment usually contains several sections. Mach-O uses both words the same way and nests section headers inside segment commands. PE has only sections, and the loader maps each one.

### Why does a PE file start with MZ?

For compatibility with MS-DOS. The first 64 bytes are a valid DOS executable header, and a small DOS program follows that prints a message when the file is run under DOS. The Windows loader reads `e_lfanew` at offset 0x3C to find the actual PE header.

### Can one file be both a PE and an ELF?

Not for the loaders that run them: each expects its own magic at offset 0, `MZ` or `7F 45 4C 46`. Formats that need to run on several CPUs use other mechanisms, such as Mach-O universal binaries, which start with `CA FE BA BE` and hold one Mach-O image per architecture.

### Why is the Mach-O sample so much larger than the other two?

Its `__TEXT` segment is padded to 16 KiB, the page size macOS uses on ARM64, and the code signature with its page hashes sits after that. The ELF sample has no padding at all, and the PE sample pads sections to 512 bytes.

### Where is the entry point stored in each format?

PE: `AddressOfEntryPoint` in the optional header, as an RVA. ELF: `e_entry` in the ELF header, as a virtual address. Mach-O: the `LC_MAIN` load command, as an offset from the start of the `__TEXT` segment (older files use `LC_UNIXTHREAD` with a full register state).
