---
title: Magic numbers: how a file says what it is
description: A magic number is the run of bytes that opens a file and names its format. A list of common ones in hex (PNG, PDF, ZIP, ELF, EXE) and what they catch.
date: 2026-12-11
updated: 2026-12-28
tags: magic numbers, file signatures, file type detection
formats: png, zip, tar, wav, elf
---

A magic number is a fixed run of bytes, usually at the very start of a file, that names its format: `89 50 4E 47` is PNG, `25 50 44 46` (`%PDF`) is PDF and `50 4B 03 04` (`PK`) is ZIP. Rename `photo.png` to `photo.txt` and an image viewer will still open it. The viewer does not trust the name. It reads the first bytes of the file and compares them with a short list of known signatures. The longer list, with the offset of each signature, is the [file signature table](/blog/file-signatures-guide/#file-signature-table).

## Try it

Type a few bytes in hex, or pick a file from your computer. The bytes are checked with the same matchers this site uses for its byte maps, and the file stays in your browser.

<div class="demo">
  <div class="dr">
    <input type="text" value="89 50 4E 47 0D 0A 1A 0A" aria-label="Bytes in hex" cw-on-input="magic#typed" cw-on-focusin="magic#typed">
    <input type="file" aria-label="Pick a file" cw-on-change="magic#file">
  </div>
  <output>Edit the bytes or pick a file to see which format they belong to.</output>
</div>

Some starting points: `25 50 44 46 2D` is a PDF, `7F 45 4C 46` is an ELF program, and `50 4B 03 04` is a ZIP archive.

## Common signatures

| Format | First bytes (hex) | As text |
|---|---|---|
| PNG | `89 50 4E 47 0D 0A 1A 0A` | `.PNG....` |
| JPEG | `FF D8 FF` | |
| GIF | `47 49 46 38 39 61` | `GIF89a` |
| PDF | `25 50 44 46 2D` | `%PDF-` |
| ZIP, DOCX, APK, JAR | `50 4B 03 04` | `PK..` |
| gzip | `1F 8B` | |
| ELF | `7F 45 4C 46` | `.ELF` |
| Windows PE (EXE, DLL) | `4D 5A` | `MZ` |
| WebAssembly | `00 61 73 6D` | `.asm` |
| SQLite | `53 51 4C 69 74 65 20 66 6F 72 6D 61 74 20 33 00` | `SQLite format 3.` |
| [PSD](/psd/) | `38 42 50 53` | `8BPS` |
| [GGUF](/gguf/) | `47 47 55 46` | `GGUF` |
| Debian package | `21 3C 61 72 63 68 3E 0A` | `!<arch>.` |

Most of these are readable as ASCII on purpose. Someone looking at a hex dump can tell what the file is without a lookup table. The [file signature table](/blog/file-signatures-guide/#file-signature-table) adds tar, ISO, MP4, RAR, 7-Zip and more, with offsets.

## The PNG signature catches broken transfers

The eight PNG bytes do more than name the format. Each one checks for a way files used to get damaged in transit:

- `89` has the high bit set. A channel that strips the eighth bit turns it into `09`, and the check fails.
- `0D 0A` is a Windows line ending. A tool that converts line endings changes it to `0A`.
- `1A` is Ctrl-Z, which stops the old DOS `type` command, so printing the file to a console does not dump the image data.
- The final `0A` catches conversion in the other direction, from `0A` to `0D 0A`.

A PNG decoder that sees anything else knows the file was altered before it reads a single chunk.

## When the first bytes are not enough

Several formats share one container, so the magic number names the container and not the content. A Word document, an Android app and a Java archive all start with `PK`, because they are ZIP files. To tell them apart a reader has to look inside: DOCX has a `word/document.xml` entry, an APK has `AndroidManifest.xml`. RIFF works the same way. `RIFF` opens WAV, AVI and WebP files, and the real type is the four bytes at offset 8: `WAVE`, `AVI ` or `WEBP`.

Some signatures are not at offset 0 at all. A tar archive keeps `ustar` at offset 257, inside its first header. An ISO 9660 disc image has `CD001` at offset 32769, after a 32 KB system area whose contents the standard does not define.

A magic number can also be a plain number. A [PCAP capture](/blog/inside-a-pcap-file/) starts with 0xA1B2C3D4, and the order of those four bytes tells the reader the byte order of all other numbers in the file header and the packet headers.

Not every well-known value is a magic number. `CDCDCDCD` and `BAADF00D` are [fill patterns that debugging tools write into memory](/blog/memory-fill-patterns/), and they name no format.

Plain text formats such as CSV, JSON and Markdown have no signature. Tools guess them from the characters they contain, which is why a `.csv` file sometimes opens with the wrong encoding.

## Where to read more

Every format page on this site starts with its signature field and explains it. The [PNG](/png/) and [ZIP](/zip/) pages are good first stops, and the Kaitai Struct and ImHex definitions under each map show the same checks as code.
