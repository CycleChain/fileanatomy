---
title: Inside a .deb package, byte by byte
description: A Debian package is an ar archive holding three files. We walk through a 766-byte package and read every header by hand.
date: 2026-12-11
updated: 2026-12-22
tags: deb, debian, ar archive, packaging
formats: deb, tar, gzip
---

Every `apt install` downloads `.deb` files. The format is older and simpler than most people expect: a `.deb` is a Unix `ar` archive, the same container that holds static libraries (`.a` files), with three members in a fixed order.

The examples below use the 766-byte sample package from the [Debian package page](/deb/), where you can click through every field.

## The archive signature

The file starts with eight bytes of text:

```
00000000: 213c 6172 6368 3e0a  !<arch>.
```

That is `!<arch>` followed by a newline. Nothing else in the file is global: there is no member count and no index. A reader walks the members one after another until the file ends.

## A member header is 60 bytes of text

Right after the signature comes the header of the first member:

```
00000008: 6465 6269 616e 2d62 696e 6172 7920 2020  debian-binary
00000018: 3137 3637 3232 3536 3030 2020 3020 2020  1767225600  0
00000028: 2020 3020 2020 2020 3130 3036 3434 2020    0     100644
00000038: 3420 2020 2020 2020 2020 600a            4         `.
```

Every number is written in ASCII and padded with spaces, so the header splits into fixed-width columns:

| Offset | Size | Field | Value here |
|---|---|---|---|
| 0 | 16 | Name | `debian-binary` |
| 16 | 12 | Modification time | `1767225600`, which is 2026-01-01 00:00 UTC |
| 28 | 6 | Owner ID | `0` (root) |
| 34 | 6 | Group ID | `0` |
| 40 | 8 | Mode, in octal | `100644`, a regular file readable by everyone |
| 48 | 10 | Size, in decimal | `4` |
| 58 | 2 | End marker | `` ` `` and a newline |

The end marker is there for sanity checking. If a reader lands on a header and does not find `60 0A` at byte 58, its offsets are wrong.

## Three members in a fixed order

The first member, `debian-binary`, holds four bytes: `2.0` and a newline. That is the package format version, and dpkg refuses packages with a major version it does not know.

The second member, `control.tar.gz`, starts at offset 72. It is a tar archive with the `control` file inside: package name, version, architecture, dependencies and description. Real packages also put maintainer scripts such as `postinst` and an `md5sums` list in it. In the sample its data starts with `1F 8B 08`, the gzip signature and the DEFLATE method.

The third member, `data.tar.gz`, starts at offset 442 and holds the files to install, with paths relative to the root directory. The sample has one file, `./usr/share/doc/fileanatomy-sample/README`.

Debian allows other compressors for both tars. Recent packages usually ship `data.tar.xz` or `data.tar.zst`, and the member name says which one was used. The byte map names the compression from the magic number of the member data, so a misnamed member still shows up correctly.

## Padding to even offsets

`ar` keeps every header on an even offset. When a member has an odd size, one newline byte follows it, and the size field does not count that byte. The three members in the sample have even sizes (4, 310 and 264 bytes), so it has no padding. A package whose control archive is 311 bytes long would have a single `0A` before the next header.

## GNU and BSD names

The name field holds 16 characters, which is enough for the three Debian members. Other `ar` files need longer names and solved that in two incompatible ways. GNU `ar` ends names with a slash and keeps long names in a table member called `//`. BSD `ar` writes `#1/` and a length, and stores the name at the start of the member data. The byte map on this site reads both.

## Reading one yourself

Any Unix system can list a package with `ar`:

```bash
ar t package.deb
ar x package.deb control.tar.gz
tar -xzf control.tar.gz ./control
```

Or drop a `.deb` on the [Debian package page](/deb/): the headers, the version member and both tars get a field each, and nothing is uploaded. To see the files, go to the Contents tab and press Open next to `control.tar.gz` or `data.tar.gz`; `.tar.xz` members open the same way. The page unpacks the tar, up to 64 MB, and its own Contents tab lists the files, each with an Open button. Members that end in `.tar.zst` are not unpacked. What an XZ member looks like inside is in [Inside an .xz file](/blog/inside-an-xz-file/).
