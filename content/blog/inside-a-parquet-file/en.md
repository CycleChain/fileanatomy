---
title: Inside a Parquet file: footer, row groups and pages
description: A Parquet file is read from its last 8 bytes. We follow a 1,667-byte sample from the Thrift footer to row groups, column chunks, pages and values.
date: 2026-12-26
tags: Parquet, columnar format, Thrift, row group, CSV
formats: parquet
---

A Parquet file is a table stored column by column. The data comes first and the description of the data comes last, in a footer. A reader therefore starts at the end of the file, learns where each column is, and then reads only the columns it needs.

The bytes below are the sample on the [Parquet page](/parquet/). It has 1,667 bytes, eight orders and four columns: `order_id`, `city`, `amount` and `day`. Apache Arrow wrote it.

## Why is a Parquet file read from the end?

Because the last 8 bytes say where the footer is. They are a 4-byte length and the letters `PAR1`:

```
00000670: 001c 0000 1c00 001c 0000 007e 0300 0050  ...........~...P
00000680: 4152 31                                  AR1
```

The length starts at 0x67B: `7E 03 00 00`, little-endian, is 894. The footer is the 894 bytes in front of it, so it starts at 0x2FD. The file also starts with `PAR1`, but only to identify the format.

| Offset | Size | Field |
| :--- | :--- | :--- |
| 0 | 4 | [`PAR1`](/magic/50-41-52-31/) |
| 4 | varies | Pages of all column chunks, then optional indexes |
| file size − 8 − length | length | Footer, a Thrift structure |
| file size − 8 | 4 | Footer length, little-endian |
| file size − 4 | 4 | `PAR1` |

This order lets a program write the file in one pass. Sizes and offsets are known only after the data, so they come last. [ZIP does the same](/blog/why-zip-is-read-from-the-end/) with its central directory. The price is the same too: a file cut short has lost its table of contents.

## Row groups, column chunks and pages

A table is cut twice: into row groups, which are slices of rows, and each row group into column chunks, one per column. A column chunk consists of pages. A page is the smallest piece that is compressed and read as a whole.

The sample has two row groups of four rows, so eight column chunks. They follow each other from offset 4: the four columns of rows 1-4, then the same columns of rows 5-8. Real files have far more rows in each group. The specification recommends row groups of 512 MB to 1 GB and pages of 8 KB.

## The footer, byte by byte

The footer is a structure called `FileMetaData`, written in the compact protocol of Apache Thrift. It holds no field names. Each field starts with one byte: the high half is the distance from the previous field number, the low half is the type. The names come from the file `parquet.thrift` in the specification.

```
000002f0: 0000 191c 16a2 0615 5216 0000 0015 0419  ........R.......
00000300: 5c35 0018 0673 6368 656d 6115 0800 1504  \5...schema.....
00000310: 2500 1808 6f72 6465 725f 6964 0015 0c25  %...order_id...%
```

From 0x2FD on, it reads like this:

- `15 04`: one field further, so field 1. Type 5 is a 32-bit integer. Its value is 2, the version. Integers are zigzag coded, so 2 is stored as 4.
- `19 5C`: field 2, type 9, a list. `5C` says 5 elements of type 12, which is a structure. This is the schema.
- `35 00`: field 3 of the first schema element, `repetition_type`, with the value REQUIRED.
- `18 06` and six letters: field 4, a text of 6 bytes, `schema`. This is the name of the root.
- `15 08`: field 5, the number of children, 4. Then `00` ends the element.

The next element, at 0x30E, starts with `15 04`, type 2 or INT64. Its name is `order_id`. The tree of columns is stored as a flat list; the numbers of children tell how to rebuild it.

After the schema come the row groups. Each lists its column chunks with codec, sizes, offsets and statistics. For `order_id`:

```
00000360: 6572 5f69 6415 0016 0816 6e16 6e26 083c  er_id.....n.n&.<
00000370: 1808 ec03 0000 0000 0000 1808 e903 0000  ................
```

`15 00` is the codec, UNCOMPRESSED. `16 08` means 4 values, `16 6E` twice means 55 bytes before and after compression, and `26 08` is the offset of the first data page: 4. The statistics follow. The largest value is `EC 03`, 1004, and the smallest `E9 03`, 1001. A query for order 1007 can skip this row group without reading it.

## A page with four numbers

At offset 4 stands the page, again behind a Thrift structure:

```
00000000: 5041 5231 1500 1540 1540 1599 8394 9e0c  PAR1...@.@......
00000010: 1c15 0815 0015 0615 0600 00e9 0300 0000  ................
00000020: 0000 00ea 0300 0000 0000 00eb 0300 0000  ................
```

| Offset | Bytes | Field |
| :--- | :--- | :--- |
| 0x04 | `15 00` | Type, data page |
| 0x06 | `15 40` | Uncompressed size, 32 |
| 0x08 | `15 40` | Compressed size, 32 |
| 0x0A | `15 99 83 94 9E 0C` | CRC-32 of the page data |
| 0x10 | `1C` | Data page header, a structure |
| 0x11 | `15 08` | Number of values, 4 |
| 0x13 | `15 00` | Encoding, PLAIN |
| 0x15 | `15 06` | Encoding of the definition levels, RLE |
| 0x17 | `15 06` | Encoding of the repetition levels, RLE |
| 0x19 | `00 00` | Ends of both structures |

At 0x1B the values start: `E9 03 00 00 00 00 00 00` is 1001, then 1002, 1003 and 1004, 8 bytes each. The checksum is optional. Arrow writes and checks it only when asked.

## Dictionaries and nulls

Repeated text is stored once. The chunk for `city` starts with a dictionary page that holds Ankara, Izmir and Bursa. The data page after it needs only 4 bytes:

```
00000080: 0000 0203 8400 1500 153c 153c 15b0 9f82  .........<.<....
```

At 0x82, `02` is the width of an index, 2 bits. `03` says that eight packed values follow, and `84 00` holds them: 0, 1, 0, 2, then padding. So: Ankara, Izmir, Ankara, Bursa.

Nulls take no space among the values. The third amount is missing, so its page has a list of definition levels, 1, 1, 0, 1, and only three numbers.

## Parquet vs CSV

Parquet pays off with many rows. For the eight orders a CSV file needs 256 bytes and Parquet 1,667, because most of the file is metadata. We then wrote 200,000 random orders with the same columns, using Arrow with its default Snappy compression:

| File | Bytes |
| :--- | :--- |
| CSV | 6,518,974 |
| Parquet | 1,620,590 |
| Only the `amount` column in the Parquet file | 468,788 |

A sum over `amount` has to read the whole CSV file, but only 7% as many bytes from the Parquet file. Parquet also stores types, so 1001 is a number and 2026-12-01 is a date. CSV opens in any editor, and you can append a line; a Parquet file has to be written again.

## Frequently asked questions

### Which bytes does a Parquet file start with?

`50 41 52 31`, the letters `PAR1`. The same 4 bytes end the file. `PARE` in both places means that the footer is encrypted.

### What does "Parquet magic bytes not found in footer" mean?

The last 4 bytes are not `PAR1`. Usually a download or the writing program stopped early. Get the file again: without the footer, readers do not know the columns.

### Is the whole file compressed?

No. Each page is compressed on its own, with a codec chosen per column. The footer and the page headers are never compressed. More on this is in [compression inside files](/blog/compression-inside-files/).

### Can I see the schema without Python?

Yes. Open the file on the [Parquet page](/parquet/). The footer is decoded in the browser, and nothing is uploaded.
