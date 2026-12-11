# File Anatomy format reference

What each parser maps, the specification it follows, and its known limits. Every limit also appears in the code as a `shortcut:` comment.

## Images

### PNG

[PNG specification (W3C, 3rd edition)](https://www.w3.org/TR/png-3/)

- 8-byte signature
- Every chunk: length, type (with the meaning of each letter's case), data, CRC-32 recomputed and compared
- IHDR: width, height, bit depth, colour type, compression, filter, interlace
- tEXt: keyword, separator, Latin-1 text
- Other chunks: data as one field, with a description for the common types

Limits:
- Compressed IDAT data is not inflated.
- zTXt and iTXt are shown as one data field.

### JPEG

[ITU-T T.81](https://www.w3.org/Graphics/JPEG/itu-t81.pdf), [JFIF 1.02](https://www.w3.org/Graphics/JPEG/jfif3.pdf), [Exif 2.32 (CIPA DC-008)](https://www.cipa.jp/std/documents/e/DC-008-Translation-2019-E.pdf)

- Markers and fill bytes; segment length
- APP0 JFIF: version, density units and values, RGB thumbnail
- APP1 Exif: byte order, TIFF magic, IFD0/IFD1 and Exif/GPS/Interop IFDs (tag, type, count, inline value or offset, out-of-line value), JPEG thumbnail
- Other APPn: null-terminated identifier and data
- COM text, DQT tables (8- and 16-bit), DHT class/id, code counts and symbols
- SOFn: precision, size, components with sampling factors and table ids
- SOS: components with DC/AC tables, spectral range, successive approximation
- DRI restart interval
- Entropy-coded scan data (one field, RST count), EOI, data after EOI

Limits:
- Exif bytes no IFD entry points at (padding, MakerNote internals) stay as gaps.
- Stray non-0xFF bytes between segments end the walk; the rest stays unmapped.
- At most 100 000 segments and 16 IFDs; DQT/DHT at most 64 tables per segment.

### GIF

[GIF89a specification (W3C copy)](https://www.w3.org/Graphics/GIF/spec-gif89a.txt)

- Header: signature and version
- Logical screen descriptor: canvas size, packed flags, background index, aspect ratio
- Global and local colour tables
- Graphic control extension: disposal, transparency flag, delay, transparent index
- Application extension: identifier, authentication code, NETSCAPE2.0/ANIMEXTS1.0 loop count, other data
- Comment and plain text extensions, unknown extensions as sub-blocks
- Image descriptor: position, size, flags; LZW minimum code size; LZW sub-blocks as one field; block terminators
- Trailer and data after it

Limits:
- A comment's value shows only its first sub-block's text.
- LZW data is not decompressed.
- At most 100 000 blocks.

### WebP

Spec: [WebP Container Specification](https://developers.google.com/speed/webp/docs/riff_container) (RFC 9649)

Maps:
- RIFF header: `RIFF`, size (compared with the file), `WEBP` form type
- Chunks: ID, size, data, pad byte for odd sizes; trailing bytes after the RIFF size
- VP8X: feature flags (ICC, alpha, Exif, XMP, animation), canvas width/height (minus one)
- VP8: frame tag (key frame, version, first partition size), start code 9D 01 2A (checked), 14-bit width/height with scale
- VP8L: 0x2F signature (checked), packed width/height/alpha/version
- ALPH: compression (none, lossless, invalid), filter, preprocessing bits
- ANIM: background colour, loop count; ANMF: position, size, duration, blend/dispose flags, nested image chunks
- ICCP, EXIF as data, XMP as text

Limits:
- VP8 partitions and VP8L transforms are one field each.
- At most 10,000 chunks (MAX_CHUNKS); ANMF nesting depth capped at 2.

### BMP

Spec: [Microsoft BITMAPINFOHEADER / BITMAPV5HEADER](https://learn.microsoft.com/en-us/windows/win32/gdi/bitmap-structures)

Maps:
- BITMAPFILEHEADER: `BM` signature, file size (compared with the real size), reserved words, pixel data offset
- DIB header by size: BITMAPCOREHEADER (12), BITMAPINFOHEADER (40), V2/V3 (52/56), V4 (108: masks, colour space, endpoints, gamma), V5 (124: rendering intent, profile offset/size)
- Signed height (bottom-up vs top-down), compression names (BI_RGB, RLE, BITFIELDS, JPEG, PNG, ALPHABITFIELDS, CMYK)
- BI_BITFIELDS / BI_ALPHABITFIELDS masks after a 40-byte header
- Colour table: one field per entry (as #RRGGBB) up to 256 entries, one field beyond that; never past the pixel data offset; none for bpp 0 (JPEG/PNG)
- Embedded (MBED) ICC profile or linked (LINK) profile file name for V5
- Pixel array as one field with row stride; trailing bytes after it

Limits:
- Header bytes past the known fields (OS/2 2.x, future versions) are one field.
- Compressed pixel data (RLE, JPEG, PNG) is not decoded.

### ICO / CUR

Spec: [Microsoft Icons (ICONDIR / ICONDIRENTRY)](https://learn.microsoft.com/en-us/previous-versions/ms997538(v=msdn.10))

Maps:
- ICONDIR: reserved, type (1 icon, 2 cursor), image count
- ICONDIRENTRY: width/height (0 = 256), palette colours, reserved, planes/bpp or cursor hotspot X/Y, data size, data offset
- BMP images: DIB header (shared with the BMP parser, height = XOR + AND), colour table, XOR colour bitmap, AND transparency mask; all kept inside the entry's declared size
- PNG images: mapped by the PNG parser at their offset (chunks, CRC-32 checked)

Limits:
- At most 1024 directory entries are read (MAX_IMAGES).
- Images sharing an offset are mapped once; overlapping images keep the first fields.

### SVG

Specification: [SVG 2, Document structure](https://www.w3.org/TR/SVG2/struct.html), [XML 1.0](https://www.w3.org/TR/xml/)

Mapped structures:
- UTF-8 byte order mark
- XML declaration and other processing instructions, comments, DOCTYPE (with an internal subset), CDATA sections
- The root `<svg>` start tag split into its name, each attribute (xmlns, width, height, viewBox and the rest) and the tag end
- Every other start tag with its attributes listed, end tags, text runs and whitespace between tags
- One region per top-level child of the root element

Limits:
- Gzip-compressed SVG (.svgz) is shown as gzip.
- At most 20 000 tokens are mapped; the rest is one field.
- Entities are not expanded, and attributes of elements other than the root stay in their tag's field.

### TGA

Specification: Truevision TGA File Format Specification, version 2.0 (1989)

Mapped structures:
- 18-byte header: image ID length, colour map type, image type, colour map spec, origin, width, height, pixel depth, image descriptor (alpha bits, row order)
- Image ID and colour map
- Pixel data: one field when uncompressed, one field per RLE packet when run-length encoded
- Developer area bytes before the extension area
- TGA 2.0 extension area (495 bytes): author, comments, timestamp, job, software, key colour, aspect ratio, gamma, table offsets, attributes type
- TGA 2.0 footer: extension and developer offsets, `TRUEVISION-XFILE.` signature

Limits:
- TGA has no leading magic; files without the 2.0 footer are recognised only when the header is consistent with the file size.
- At most 2 000 RLE packets are mapped one by one; the rest are one field.
- The developer directory, colour correction table, postage stamp and scan line table are not decoded.

### DDS

Specification: [DDS_HEADER](https://learn.microsoft.com/en-us/windows/win32/direct3ddds/dds-header), [DDS_PIXELFORMAT](https://learn.microsoft.com/en-us/windows/win32/direct3ddds/dds-pixelformat), [DDS_HEADER_DXT10](https://learn.microsoft.com/en-us/windows/win32/direct3ddds/dds-header-dxt10)

Mapped structures:
- `DDS ` magic and the 124-byte header: flags, height, width, pitch or linear size, depth, mipmap count, reserved words (often the writing tool's name)
- Pixel format: flags, FourCC (DXT1-DXT5, ATI1/ATI2, DX10 or a Direct3D 9 format number), bit count and channel masks
- Caps 1-4 with cube map faces and the volume flag
- DX10 header: DXGI format with its name, resource dimension, cube flag, array size, alpha mode
- One field per surface (array slice × cube face × mip level), sized from the format: 8 or 16 bytes per 4×4 block, or bits per pixel

Limits:
- At most 2 000 surfaces are mapped one by one; the rest are one field.
- Formats whose size is unknown (planar video formats, rare D3D9 codes) leave the surface data as one field.
- Block contents (endpoint colours and indices) are not decoded.

### AVIF

Specification: [AVIF](https://aomediacodec.github.io/av1-avif/), ISO/IEC 23008-12 (HEIF), ISO/IEC 14496-12 (ISO base media file format)

Mapped structures:
- Every box: size (32 or 64 bit), type, body, recursively for meta, iinf, iref, iprp and ipco
- ftyp brands; hdlr with the pict handler
- pitm primary item; iloc field sizes and each item's extents; infe item ID, type and name
- ispe width and height, pixi bits per channel, av1C profile, level, bit depth and chroma subsampling, colr nclx primaries, transfer, matrix and range, irot
- ipma property associations with essential flags; mdat as the coded image

Limits:
- At most 1 000 iloc and ipma entries are decoded.
- The AV1 bitstream itself is not decoded.

### DICOM

Specification: [DICOM PS3.10 Media Storage and File Format, chapter 7](https://dicom.nema.org/medical/dicom/current/output/html/part10.html#chapter_7), [PS3.5 Data Structures and Encoding, sections 7 and A.4](https://dicom.nema.org/medical/dicom/current/output/html/part05.html#chapter_7), [PS3.6 Data Dictionary](https://dicom.nema.org/medical/dicom/current/output/html/part06.html)

Mapped structures:
- 128-byte preamble and the `DICM` prefix
- File Meta Information (group 0002, always explicit VR little endian): group length, version, SOP class and instance UIDs, transfer syntax UID, implementation class UID and version name
- Every data element as its own group named by tag and attribute name: tag, VR, reserved bytes, 16- or 32-bit length, value (strings trimmed, UIDs named, numbers with units, short binaries as hex)
- Data sets in explicit VR little endian, implicit VR little endian and explicit VR big endian, chosen by the transfer syntax
- Sequences (SQ, and UN of undefined length) with defined or undefined length: items, item delimiters and sequence delimiters, nested elements marked with `>`
- Pixel Data (7FE0,0010) with its size from Rows, Columns and Bits Allocated; encapsulated pixel data as the Basic Offset Table and one field per compressed fragment

Limits:
- Only a curated set of common attributes is named; other tags show as unknown or private attributes, and their VR is UN in implicit VR files.
- A deflated data set (1.2.840.10008.1.2.1.99) is one field; it is not inflated.
- Files without the preamble and `DICM` (bare data sets) are not recognised.
- At most 5 000 elements are mapped one by one, and sequences nested deeper than 8 levels are one field.

### TIFF

Specification: [TIFF Revision 6.0](https://www.itu.int/itudoc/itu-t/com16/tiff-fx/docs/tiff6.pdf), [Exif 2.32 (CIPA DC-008)](https://www.cipa.jp/std/documents/e/DC-008-Translation-2019-E.pdf), [TIFF at the Library of Congress](https://www.loc.gov/preservation/digital/formats/fdd/fdd000022.shtml)

Mapped structures:
- 8-byte header: byte order (`II` little-endian or `MM` big-endian), the number 42, IFD0 offset
- A raw Exif blob: the `Exif\0\0` identifier, then the same TIFF structure with offsets counted from its header
- Every IFD: entry count, each 12-byte entry as tag (named from baseline TIFF, Exif, GPS and Interoperability tables), type, count and inline value or value offset, then the next IFD offset
- Out-of-line values (strings, rationals, arrays) with decoded values and units (px, bit, s, f-number, mm, compression and colour model names)
- IFD chain (IFD0, IFD1, …), Exif IFD (0x8769), GPS IFD (0x8825), Interoperability IFD (0xA005) and SubIFDs (0x014A)
- Pixel data: one field per strip (StripOffsets/StripByteCounts) or tile (TileOffsets/TileByteCounts); an IFD1 JPEG thumbnail
- NewSubfileType bits (reduced resolution, page, transparency mask)
- Word-alignment padding and bytes no offset points at

Limits:
- BigTIFF (43, 8-byte offsets) is not supported.
- At most 64 IFDs, 4096 entries per IFD, 16 SubIFDs and 50 000 strips or tiles per IFD are mapped.
- Pixel data is not decompressed, and maker notes are shown as one value.

### GIMP brush

Specification: [GIMP brush file format (devel-docs/gbr.txt)](https://gitlab.gnome.org/GNOME/gimp/-/blob/master/devel-docs/gbr.txt), GIMP project; [GIMP manual: Brushes](https://docs.gimp.org/en/gimp-concepts-brushes.html)

Mapped structures:
- Header, all big-endian 32-bit: header size, version, width, height, bytes per pixel (1 greyscale, 4 RGBA)
- Version 2: `GIMP` magic at offset 20 and spacing (percent of the brush size)
- Brush name: zero-terminated UTF-8 text up to the header size
- Pixel data: width × height × bytes per pixel, row by row from the top, as one field
- Bytes after the last pixel as trailing data

Limits:
- Version 1 brushes have no magic; they are recognised only when the header is consistent with the file size.
- Animated brushes (.gih) and the 16-bit version 3 variant are not mapped.
- Pixels are not decoded into an image.

### ICC profile

Specification: [ICC.1:2022, Image technology colour management, profile version 4.4](https://www.color.org/specification/ICC.1-2022-05.pdf), [ICC.1:2001-04, profile version 2.4](https://www.color.org/ICC_Minor_Revision_for_Web.pdf), [ICC specifications index](https://www.color.org/icc_specs2.xalter)

Mapped structures:
- 128-byte header: profile size, preferred CMM, version, device class, colour space, PCS, creation date, `acsp` signature, platform, flags (embedded, not independent), manufacturer, model, device attributes (transparency, matte, negative, black and white), rendering intent, PCS illuminant, creator, profile ID (MD5 checked), reserved bytes
- Tag table: tag count and 12-byte entries (signature, offset, size); offsets past the end are flagged, entries that share one data element are noted
- Tag data, one group per element (shared elements once, named after every tag that uses them): type signature and reserved bytes, then XYZType values, curveType (identity, gamma, sample table), parametricCurveType (function type, parameters), multiLocalizedUnicodeType (name records, UTF-16 text), version 2 textDescriptionType (ASCII, Unicode and ScriptCode parts), textType, s15Fixed16ArrayType, signatureType, dateTimeType
- Zero padding that aligns tag data to 4 bytes, unreferenced bytes inside the profile, and appended data past the declared profile size

Limits:
- At most 1 000 tag table entries are mapped one by one; the rest are one field.
- lut8, lut16, lutAToB, lutBToA, measurement, viewing conditions, named colour and other types are one field after their type signature.
- The profile ID is checked for profiles up to 8 MiB.

### NITF

Spec: [Joint BIIF Profile JBP-2024.1 (NSG Standards Registry), the current definition of NITF 2.1](https://nsgreg.nga.mil/doc/view?i=5582), [MIL-STD-2500C, NITF version 2.1 (EverySpec copy)](https://everyspec.com/MIL-STD/MIL-STD-2000-2999/MIL-STD-2500C_2997/), [NITF Extensions compendium STDI-0002](https://nsgreg.nga.mil/doc/view?i=5584)

Maps:
- File header: profile and version (`NITF02.10` or `NSIF01.00`), complexity level, `BF01` standard type, originating station, date, title
- The 167-byte security block (classification, system, codewords, handling, release, declassification and downgrade, authority, control number), copy numbers, encryption
- Originator: binary background colour, name, phone
- Segment table: file and header lengths, then for images, graphics, reserved, text, DES and RES segments the count and each subheader and data length; user-defined and extended header data
- Image subheader: identifiers, date, target, security, source, rows, columns, pixel type, representation, category, bits per pixel, justification, coordinate system and 60-byte geolocation, comments, compression and rate, bands (representation, subcategory, filter, lookup tables), mode, blocking, display and attachment levels, location, magnification, user-defined and extended data
- Image data as one region, summarised as columns × rows × bands × bits
- Graphic, text, DES and RES subheaders with their fixed fields; text shown as text, other data as one region each
- Bytes past the file length (FL) as trailing data

Limits:
- NITF 2.0 (`NITF02.00`), with its different security layout, is not recognised.
- TREs inside user-defined and extended data are one region; they are not split into tags.
- Image blocks, block masks and compressed streams (JPEG, JPEG 2000, VQ) are not decoded.

### PCX

Spec: [ZSoft PCX File Format Technical Reference Manual](https://web.archive.org/web/20100206055706/http://www.qzx.com/pc-gpe/pcx.txt), [Encyclopedia of Graphics File Formats: PCX](https://www.fileformat.info/format/pcx/egff.htm)

Maps:
- 128-byte header: manufacturer 0x0A, version (PC Paintbrush 2.5 to 3.0), encoding, bits per pixel, image window Xmin/Ymin/Xmax/Ymax (width and height derived), horizontal and vertical DPI, 16-colour EGA palette (marked used or not used at this depth), reserved byte, colour planes, bytes per line, palette info, screen size, filler
- Image data: one field per scan line (all planes of the row) with its encoded size, decoded size and the count of RLE runs and literal bytes; runs that cross into the next line are carried over
- Uncompressed scan lines when the encoding is 0
- VGA palette: the 0x0C marker and 256 RGB entries in the last 769 bytes of 8-bit, one-plane files
- Bytes between the last scan line and the palette; bytes after the image when there is no palette, as trailing data

Limits:
- PCX has a one-byte signature; files are recognised only when the header is consistent (version, encoding, depth, planes, window, bytes per line).
- At most 2 000 scan lines are mapped one by one; the rest are one field.
- Pixels are not decoded to colours; DCX multi-page containers are a separate format.

### DCX

Spec: [ZSoft PCX technical reference (DCX section, Encyclopedia of Graphics File Formats copy)](https://www.fileformat.info/format/pcx/egff.htm), [Library of Congress: PCX format description](https://www.loc.gov/preservation/digital/formats/fdd/fdd000585.shtml)

Maps:
- Magic 0x3ADE68B1, stored little-endian (B1 68 DE 3A)
- Page table: one 32-bit offset per page in page order, the zero that ends it, and the unused zero slots when the writer reserved all 1024
- Pages: each mapped by the PCX parser at its offset (128-byte header, RLE scan lines, VGA palette), running to the next page in file order or the end of the file
- Bytes before the first page that no entry points to

Limits:
- At most 1023 page offsets are read; offsets past the end of the file or inside the table are flagged and skipped.
- Pages sharing an offset are mapped once; only the last page can be cut short or carry trailing data.

### PIF

Specification: [PIF Format Specification](https://github.com/gfcwfzkm/PIF-Image-Format/tree/main/Specification) (PDF and spreadsheet), [PIF-Image-Format repository](https://github.com/gfcwfzkm/PIF-Image-Format) with its C decoder and Python library

Mapped structures:
- 12-byte file header: `PIF\0` signature, file size, pixel data offset
- 16-byte information header: image type (eight 16-bit codes), bits per pixel, width, height, image size, colour table size in bytes (with the colour count for indexed types), compression (0 or `0x7DDE` RLE)
- Colour table at `0x1C` (RGB888, RGB565 or RGB332 entries) and any unused bytes before the pixel data offset
- Pixel data: one field when raw, one field per RLE packet (signed count byte, then one pixel or that many raw pixels)
- Bytes after the image data as trailing data

Limits:
- At most 2 000 RLE packets are mapped one by one; the rest are one field.
- Pixels and colour table entries are not decoded into colours.
- The 4-byte magic is short, so the format is not carved out of other files.

### PSX TIM

Specification: Sony PlayStation TIM image format, as documented in [psx-spx: CDROM File Formats, TIM](https://psx-spx.consoledev.net/cdromfileformats/)

Mapped structures:
- 8-byte header: ID 0x10 (with version 0), flags (pixel mode in bits 0-2: 4-bit, 8-bit, 16-bit, 24-bit, mixed; CLUT flag in bit 3)
- CLUT block when bit 3 is set: block length, VRAM X and Y, colours per CLUT, CLUT count, 16-bit colour entries
- Image block: block length, VRAM X and Y, width in 16-bit units (with the pixel width for the mode), height, pixel data
- Bytes after the image block as trailing data

Limits:
- Colours and pixels are not decoded one by one; the CLUT entries and pixels are one field each.
- Mixed mode (4) is shown with its width in 16-bit units only.

### WMF

Specification: [[MS-WMF]: Windows Metafile Format](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-wmf/4813e7fd-52d0-4f42-965f-228c8b7488d2) (Microsoft Open Specifications); the placeable header is section 2.3.2.3, META_PLACEABLE

Mapped structures:
- Aldus placeable header (22 bytes, optional): key `0x9AC6CDD7`, handle, bounding box, units per inch, reserved, checksum (XOR of the first ten 16-bit words, verified)
- META_HEADER (18 bytes): type (memory or disk), header size, version (0x0100 or 0x0300), file size in words (checked against the file), object count, largest record, members
- Records, one group each, named by function (META_SETWINDOWORG, META_CREATEPENINDIRECT, META_RECTANGLE, ... META_EOF): size in words and function number
- Decoded parameters: window and viewport origin and extent, MOVETO/LINETO, rectangle, ellipse, round rectangle and clip rectangles, map and background mode, colours (ColorRef), object indexes, pen style (style, end cap and join bits), pen width, brush style, polygon and polyline points, TEXTOUT text and position, STRETCHDIB raster operation, source and destination and its embedded DIB (header, colour table, pixels)
- Bytes after META_EOF as trailing data

Limits:
- Other records keep their parameters as one field.
- At most 5 000 records are mapped one by one; the rest up to META_EOF are one field.
- Fonts (CREATEFONTINDIRECT), regions, palettes and ESCAPE payloads are not decoded.
- A record size below 3 words stops the walk; the rest is one field.

### XWD

Specification: [X11 XWDFile.h (XWD_FILE_VERSION 7)](https://gitlab.freedesktop.org/xorg/proto/xorgproto/-/blob/master/include/X11/XWDFile.h), X.Org; [xwd(1) manual](https://www.x.org/releases/current/doc/man/man1/xwd.1.xhtml); [Xlib image formats (XImage)](https://www.x.org/releases/current/doc/libX11/libX11/libX11.html#Transferring_Images_between_Client_and_Server)

Mapped structures:
- 100-byte big-endian header of 25 32-bit fields: header size, file version (7), pixmap format, depth, width, height, x offset, byte order, bitmap unit, bit order and pad, bits per pixel, bytes per line, visual class, red/green/blue masks, bits per RGB, colour map entries, number of colours, window width, height, x, y and border width
- Window name: header size − 100 bytes, zero-terminated
- Colour map: number of colours × 12-byte entries (pixel value, 16-bit red, green, blue, DoRed/DoGreen/DoBlue flags, padding)
- Pixel data: one field per scan line (ZPixmap, XYBitmap) or per bit plane (XYPixmap)
- Bytes after the pixel data as trailing data

Limits:
- XWD has no magic text; files are recognised by version 7 at offset 4 and a header whose enumerated fields are in range. Headers written little-endian are accepted too.
- At most 1 024 colour map entries and 2 000 scan lines or bit planes are mapped one by one; the rest are one field each.
- X10 dumps (version 6) are not parsed; pixels are not decoded into colours.

## Audio

### WAV

Spec: [Microsoft RIFF / WAVE (Multimedia Programming Interface and Data Specifications 1.0)](https://www.mmsp.ece.mcgill.ca/Documents/AudioFormats/WAVE/Docs/riffmci.pdf), [WAVE_FORMAT_EXTENSIBLE](https://learn.microsoft.com/en-us/windows/win32/api/mmreg/ns-mmreg-waveformatextensible)

- RIFF header: signature, RIFF size (compared with the file size), WAVE form type
- Chunk header for every chunk: ID, size, odd-size pad byte
- `fmt `: format tag, channels, sample rate, byte rate, block align, bits per sample, extension size; EXTENSIBLE valid bits, channel mask, sub-format GUID
- `data`: one field with frame count and duration
- `LIST`: list type, sub-chunks (INFO decoded as text: title, artist, software…), remaining list bytes
- `fact`: sample length
- Other chunks (cue, smpl, bext, iXML, id3, JUNK…): one described data field each

Limits:
- RF64/BW64 (ds64 64-bit sizes) are not parsed; upgrade when files over 4 GB matter
- At most 10 000 chunks and 1 000 LIST sub-chunks are mapped (the rest of a LIST is one field)

### FLAC

Spec: [RFC 9639 – Free Lossless Audio Codec (FLAC)](https://www.rfc-editor.org/rfc/rfc9639)

- `fLaC` signature
- Metadata block header: last-block flag + type, 24-bit length
- STREAMINFO: min/max block size, min/max frame size, bit-packed sample rate / channels / bits / total samples (one field), MD5
- SEEKTABLE: every seek point (sample, offset, samples; placeholders marked)
- VORBIS_COMMENT: vendor string, comment count, each NAME=value (little-endian lengths)
- PICTURE: type (all 21 ID3 picture types), MIME, description, dimensions, depth, colours, picture data
- APPLICATION: ID + data; PADDING and CUESHEET as one field
- Frames: sync + blocking strategy, block size / sample rate, channels / sample size, coded frame or sample number, explicit size/rate bytes, CRC-8 (recomputed), subframes, CRC-16 (recomputed, valid/MISMATCH)
- Frame boundaries: a valid header (CRC-8) preceded by bytes whose CRC-16 matches; bytes before the first valid header are one field

Limits:
- CUESHEET contents are one field; upgrade when cue sheets need a per-track view
- Only the first 5 000 frames are mapped one by one, the rest is one field; upgrade with paging in the viewer
- Subframes (prediction, residual) are not decoded
- After false syncs exhaust a scan budget (4× file size), the next valid CRC-8 header is taken as the boundary

### MP3

Spec: [ISO/IEC 11172-3 and 13818-3 (MPEG audio)](https://www.iso.org/standard/22412.html), [ID3v2.3](https://id3.org/id3v2.3.0), [ID3v2.4](https://id3.org/id3v2.4.0-structure), [ID3v1](https://id3.org/ID3v1)

- ID3v2 header: signature, version, flags, syncsafe size; extended header as one field; footer (2.4)
- ID3v2 frames (2.2, 2.3, 2.4): ID, size, flags; text frames and WXXX (encoding + decoded text), URL frames, COMM/USLT (encoding, language, text), APIC/PIC (encoding, MIME, picture type, description, picture data); padding
- MPEG frame header split into sync/version/layer, bitrate/sample rate/padding, channel mode
- CRC-16 when protected (recomputed for Layer III), Layer III side information, audio data
- Xing/Info VBR header in the first frame: flags, frame count, byte count, seek TOC, quality, LAME encoder string and tag
- Lost sync: bytes up to the next valid header (or trailing bytes too short for one) become one non-audio field
- ID3v1/1.1 tag: title, artist, album, year, comment, track, genre

Limits:
- Free-format bitrate (index 0) is rejected; upgrade if such files show up
- Unsynchronised ID3v2 tags are mapped as stored, without undoing the 0xFF 0x00 escaping
- Layer I/II CRCs are not checked
- LAME tag fields (gain, delays, CRCs) are one field; upgrade for gapless-playback details
- APEv2 tags, VBRI headers and ID3v2 tags at the end of the file stay unmapped
- Only the first 5 000 frames are mapped one by one, the rest is one field with a frame count

### Ogg (Opus, Vorbis)

Spec: [RFC 3533 (Ogg encapsulation)](https://www.rfc-editor.org/rfc/rfc3533), [RFC 7845 (Ogg Opus)](https://www.rfc-editor.org/rfc/rfc7845), [RFC 6716 §3.1 (Opus TOC)](https://www.rfc-editor.org/rfc/rfc6716), [Vorbis I spec](https://xiph.org/vorbis/doc/Vorbis_I_spec.html).

Mapped structures:
- Page header: capture pattern `OggS`, version, header type flags (continued, BOS, EOS), granule position, serial number, page sequence, CRC-32, segment count, lacing table
- Page CRC (polynomial 0x04C11DB7, not reflected) recomputed and shown as valid/MISMATCH
- Packets split from the lacing table, including packets that continue across pages
- `OpusHead`: version, channels, pre-skip, input rate, output gain, mapping family
- `OpusTags` and Vorbis comment header: vendor and each comment
- Vorbis identification header: channels, rate, signed bit rates, block sizes, framing bit; setup header magic
- Opus audio packets: TOC byte (config, mode, bandwidth, frame duration, stereo, frame count)
- Junk between pages is skipped by searching for the next `OggS`

Limits:
- At most 10 000 pages (to stay under the viewer's field limit); later pages are one "Not listed" field
- Codec headers are decoded only when the packet sits wholly in one page
- Vorbis setup codebooks and FLAC/Theora/Speex headers are one data field; only the codec is named
- Junk between pages stays an unmapped region

### AAC

Specification: ISO/IEC 13818-7 and 14496-3 (ADTS), [ADTS header layout](https://wiki.multimedia.cx/index.php/ADTS)

Mapped structures:
- Leading ID3v2 tag header and frames as one block
- Per ADTS frame: sync word with MPEG version and protection flag, profile and sample rate byte, channel configuration with frame length, buffer fullness and block count, CRC when present, raw data block
- Bytes that break the frame chain, up to the next valid frame

Limits:
- At most 5 000 frames are mapped one by one; the rest is one field.
- Header bit fields are shown per byte group, not per bit.
- The raw data blocks (spectral data, SBR, PS) are not decoded.

## Video

### MP4 / ISO base media

Spec: [ISO/IEC 14496-12 (ISO base media file format)](https://www.iso.org/standard/83102.html), QuickTime File Format for `meta` and sound description quirks.

Mapped structures:
- Box header: 32-bit size, type, 64-bit `largesize` (size 1), size 0 to end of parent, `uuid` extended type
- Containers walked recursively: moov, trak, edts, mdia, minf, dinf, stbl, udta, mvex, moof, traf, mfra, meta, dref, stsd, sample entries
- `ftyp`/`styp`: major brand, minor version, compatible brands
- `mvhd`, `tkhd`, `mdhd` (version 0 and 1): times (1904 epoch), timescale, duration, rate, volume, matrix, track ID, width/height (16.16), language
- `hdlr`, `vmhd`, `smhd` (signed balance), `url `, `pasp`, `btrt`
- Visual (avc1, hvc1, av01, vp09…) and audio (mp4a, Opus, fLaC…) sample entries, including QuickTime sound description versions 1 and 2; `avcC` profile, level, NAL length size
- Tables `stts`, `ctts`, `stss`, `stsc`, `stsz`, `stco`, `co64`, `elst` (signed media time): entry count plus one field with the first entries decoded
- `mdat`, `free`/`skip`: one field each

Limits:
- Fragment boxes (moof/traf/trun) and mdat samples are shown as data blocks, not per sample
- At most 50 000 boxes and depth 16; the rest is one "Not listed" field
- Unknown box bodies (esds, colr, hvcC, sgpd…) are one data field
- Handler and URL names are decoded from at most the first 512 bytes

### AVI

Specification: [AVI RIFF File Reference](https://learn.microsoft.com/en-us/windows/win32/directshow/avi-riff-file-reference), OpenDML AVI File Format Extensions 1.02

Mapped structures:
- RIFF and LIST chunk headers (id, size, form or list type) and pad bytes, recursively
- avih main header: frame duration, flags, frame and stream counts, size
- strh stream header: type, handler FourCC, scale, rate, length, sample size, frame rectangle
- strf as BITMAPINFOHEADER for video and WAVEFORMAT(EX) for audio
- strn names, INFO text chunks, JUNK padding, vprp, indx and dmlh as blocks
- movi data chunks named by stream number and type (dc, db, wb, pc, tx)
- idx1 entries: chunk id, keyframe flag, offset, size

Limits:
- At most 5 000 data chunks and 5 000 index entries are mapped one by one; the rest are one field each.
- OpenDML super and standard indexes are not decoded.

### Matroska

Specification: [RFC 9559 Matroska](https://www.rfc-editor.org/rfc/rfc9559), [RFC 8794 EBML](https://www.rfc-editor.org/rfc/rfc8794)

Mapped structures:
- Every EBML element: ID (marker bits kept), size (variable-length, unknown size shown), data
- About 100 named elements decoded by type: unsigned and signed integers, floats, ASCII and UTF-8 strings, dates (nanoseconds since 2001), binary
- Master elements recursively; each child of Segment is its own region
- SeekID with the element it points to, Duration in seconds using TimestampScale, TrackType names
- SimpleBlock and Block: track number, relative timestamp, flags (keyframe, invisible, lacing, discardable), frame data
- Unknown-size Segments and Clusters, ended by the next level-1 element

Limits:
- At most 20 000 elements are mapped; the rest of each element is one field.
- Laced frames are not split, and encrypted or compressed tracks are not decoded.

### WebM

Specification: [WebM container guidelines](https://www.webmproject.org/docs/container/), [RFC 9559](https://www.rfc-editor.org/rfc/rfc9559)

Mapped structures: the same EBML element tree as Matroska; the matcher picks WebM when DocType is `webm`.

Limits: as for Matroska.

### QuickTime

Specification: [QuickTime File Format](https://developer.apple.com/documentation/quicktime-file-format)

Mapped structures: the same box (atom) walker as MP4, with QuickTime sound description versions 1 and 2, meta without version and flags, wide and pnot atoms, and files that start without ftyp.

Limits: as for MP4.

## Archives

### ZIP

[PKWARE APPNOTE.TXT](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT)

- Local file headers: version, flags, method, DOS time and date, CRC-32, sizes, name, extra field, file data
- CRC-32 checked for stored (uncompressed) entries
- Data descriptors (with or without signature)
- Central directory entries: made-by system and version, attributes, Unix mode, local header offset, comment
- End of central directory record and archive comment

Limits:
- ZIP64 records are not followed.
- Without an end of central directory record, local headers are walked in order.
- At most 5000 entries.

### gzip

Specification: [RFC 1952 – GZIP file format](https://www.rfc-editor.org/rfc/rfc1952)

Mapped structures:
- Member header: ID1 ID2, CM, FLG (decoded bits), MTIME, XFL, OS
- FEXTRA: XLEN and each subfield (SI1 SI2, LEN, data)
- FNAME and FCOMMENT zero-terminated strings
- FHCRC header CRC-16, recomputed and shown as valid/MISMATCH
- DEFLATE stream as one field, with BFINAL/BTYPE of the first block
- Trailer: CRC-32 and ISIZE
- Contents tab for .tar.gz: the stream is inflated (up to 64 MiB) and, when it holds a tar, its files are listed

Limits:
- The end of the DEFLATE stream is not found by inflating: the last 8 bytes are taken as the trailer, so concatenated members stay inside the data field.
- The trailer CRC-32 and ISIZE are shown but not checked, as that needs the inflated data.

### tar (POSIX ustar / pax / GNU)

Specification: [POSIX.1-2017 pax – ustar Interchange Format](https://pubs.opengroup.org/onlinepubs/9699919799/utilities/pax.html#tag_20_92_13_06), [GNU tar header format](https://www.gnu.org/software/tar/manual/html_node/Standard.html)

Mapped structures:
- 512-byte header: name, mode, uid, gid, size, mtime, checksum (recomputed, valid/MISMATCH), typeflag, linkname
- ustar part: magic, version, uname, gname, devmajor, devminor, prefix, padding
- Old GNU headers (`ustar  \0`): atime, ctime and the sparse/multi-volume area; pre-POSIX (V7) headers get one padding field
- Octal numbers and GNU base-256 numbers
- File data and padding to the next 512-byte boundary
- PAX extended/global headers ('x', 'g'): each `length key=value` record; `path` renames and `size` resizes the next entry
- GNU long name/link ('L', 'K')
- Two end-of-archive zero blocks, record padding, trailing data

Limits:
- Entries past 20000 show as trailing data.
- Sparse files (GNU 'S') are shown as plain data; their extension blocks are not followed.
- Long names and PAX values are decoded up to 4096 bytes.

### 7-Zip

Specification: [7zFormat.txt](https://github.com/ip7z/7zip/blob/main/DOC/7zFormat.txt)

Mapped structures:
- Signature header: signature, version, start header CRC (checked), next header offset, size and CRC (checked)
- Packed streams as one region
- Plain header, property by property: pack info (position, sizes, CRCs), folders with each coder chain and dictionary size, unpack sizes, substreams (files per folder, sizes, CRCs)
- Files info: empty streams, empty files, names, creation, access and modification times, attributes
- Contents tab: the file tree with sizes, from a plain header

Limits:
- An encoded (compressed) header is shown as its streams info; the file names inside it are not decompressed.
- Packed data is not decompressed.

### RAR

Specification: [RAR 5.0 archive format](https://www.rarlab.com/technote.htm)

Mapped structures:
- Signature: RAR 5 (8 bytes) or RAR 1.5–4 (7 bytes)
- RAR 5 blocks: header CRC (checked), header size, type, flags, extra area size, data size
- Main archive header flags; file and service headers: file flags, unpacked size, attributes, modification time, data CRC, compression (version, solid, method, dictionary), host OS, name; extra area; data
- End of archive block; an encryption header stops the walk, as the rest is encrypted
- RAR 4 blocks: CRC, type, flags, size, added size; file headers with sizes, CRC, DOS time, method and name
- Contents tab: the file tree with sizes

Limits:
- Extra area records and packed data are not decoded.
- At most 20 000 blocks are mapped.

### ISO 9660

Specification: [ECMA-119](https://ecma-international.org/publications-and-standards/standards/ecma-119/), Joliet, IEEE P1282 (Rock Ridge), El Torito

Mapped structures:
- System area (zeros, or an MBR on hybrid images)
- Volume descriptors: primary and supplementary (Joliet) with every field, boot record with the El Torito catalog pointer, terminator
- L and M path tables, one entry per directory
- Directory records of every directory in both trees: extent, length, time, flags, name, SUSP / Rock Ridge entries (PX, NM, TF, ER...)
- File data and sector padding
- Contents tab: the Joliet (or primary) tree with sizes

Limits:
- At most 50 000 directory records and 32 directory levels are read.
- UDF structures and the boot images are not decoded.

## Executables

### ELF

[System V ABI / ELF specification](https://refspecs.linuxfoundation.org/elf/gabi4+/contents.html)

- e_ident: magic, class, byte order, version, OS ABI, padding
- ELF header: type, machine, entry point, table offsets and sizes
- Program headers: type, flags (RWX), offsets, addresses, sizes, alignment (32- and 64-bit layouts)
- Section headers with names from .shstrtab, and each section's contents

Limits:
- At most 256 program headers and 512 sections.
- Symbol and relocation tables are shown as one field per section.

### PE / EXE (Windows)

Spec: [Microsoft PE Format](https://learn.microsoft.com/en-us/windows/win32/debug/pe-format)

- DOS header (`e_magic` … `e_lfanew`); for plain MS-DOS files the relocation table and load module
- DOS stub with its message, and the Rich header (DanS block, tool entries, “Rich” + XOR key, key verified as the Rich checksum)
- PE signature and COFF file header (machine, sections, timestamp, characteristics)
- Optional header, PE32 and PE32+, read only within `SizeOfOptionalHeader`; `CheckSum` verified (valid / MISMATCH / not set)
- 16 data directories (RVA + size; the certificate entry as a file offset)
- Section table and each section's raw data
- Import directory: descriptors, DLL names, ILT/IAT entries (by name or ordinal), hint/name entries
- Authenticode certificate table (WIN_CERTIFICATE headers + blob)
- COFF symbol table and string table, overlay past the last section, zero alignment padding

Limits:
- Long section names (`/123` into the COFF string table) are shown as-is.
- Exports, resources, base relocations and debug data are not decoded; they stay inside their section field.
- The PE checksum assumes an even `e_lfanew` (CheckSum field 2-byte aligned).

### Mach-O

Spec: [Apple `mach-o/loader.h`](https://github.com/apple-oss-distributions/xnu/blob/main/EXTERNAL_HEADERS/mach-o/loader.h), code signature from `cs_blobs.h`

- `mach_header_64` (magic, cputype, filetype, ncmds, flags), little- or big-endian
- Load commands: `cmd`/`cmdsize` for all; decoded bodies for LC_SEGMENT_64 (+ section_64 headers), LC_SYMTAB, LC_DYSYMTAB, dylinker/dylib/rpath paths, LC_UUID, LC_BUILD_VERSION (+ tools), LC_VERSION_MIN_*, LC_SOURCE_VERSION, LC_MAIN, linkedit_data commands, LC_DYLD_INFO(_ONLY), LC_ENCRYPTION_INFO_64
- Section contents (C strings shown as text; zero-fill sections skipped) and section relocation entries
- __LINKEDIT: chained fixups header, exports trie, function starts, data-in-code, rebase/bind opcode blobs
- nlist_64 symbol entries (name, type, value) and the string table, indirect symbol table
- Code signature SuperBlob: index with slot types, blob headers, CodeDirectory fields by version (up to 0x20600), identifier, hash slots
- Zero runs from page/section alignment and header padding are labelled as padding

Limits:
- 32-bit (0xFEEDFACE) and fat/universal files are not parsed.
- LC_NOTE, LC_LINKER_OPTION, LC_THREAD and other rare commands keep their body as one field.
- Code signature page hashes are shown but not re-computed.
- At most 10 000 symbols are listed one by one; the rest is one field.

### WebAssembly

Spec: [WebAssembly Core Specification, Binary Format](https://webassembly.github.io/spec/core/binary/index.html)

Mapped structures:
- Module header: `\0asm` magic and version (core module vs component layer)
- Every section: id byte and LEB128 size
- type: function types (form, parameter and result value types, incl. typed refs `ref null <heaptype>` and GC/EH shorthands)
- import: module/item names, kind, type index, table/memory limits, global type, tag
- function, table, memory (limits incl. shared and 64-bit), global (type, mutability, init expr; i64 constants exact)
- export: name, kind, index; start function; datacount; tag
- code: body size, run-length local declarations, instructions as one field
- data: mode (active/passive/explicit memory), offset expression, bytes with a text preview
- custom sections: name; the `name` section split into subsections

Limits:
- Component-model binaries are shown as one body field, not decoded
- Only constant-expression opcodes are decoded in init expressions (no GC struct.new etc.)
- GC proposal rec/sub/struct/array types are not decoded; the rest of the type section is one field
- Tables with an explicit init expression stop the table section
- Element segments are one field after the count (8 encodings not decoded)
- Instructions are not disassembled; past 1,000 local declarations the rest of the body is one field
- Signatures show the first 16 value types (all are read)
- Entries are capped at 50,000 per section and 200,000 per module, sections at 10,000; each tail is one field

### Java class

Spec: [JVM Specification, Chapter 4: The class File Format](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-4.html)

Mapped structures:
- Header: 0xCAFEBABE, minor/major version (mapped to the Java release, preview flag)
- Constant pool: every entry (Utf8, Integer, Float, Long, Double, Class, String, refs, NameAndType, MethodHandle with named reference kind, MethodType, Dynamic, InvokeDynamic, Module, Package) with references resolved to text; Long/Double take two slots
- Class: access flags, this_class, super_class, interfaces
- Fields and methods: access flags, name, descriptor, attributes
- Attributes: name and length; Code (max_stack, max_locals, bytecode, exception table, nested attributes), ConstantValue, SourceFile, Signature, LineNumberTable

Limits:
- Other attributes (StackMapTable, BootstrapMethods, InnerClasses, annotations…) are one info field each
- Bytecode is not disassembled
- An unknown constant pool tag stops parsing: later offsets cannot be located
- Nested attributes are followed at most 3 levels deep
- After 50,000 listed attributes, each further attribute table is one field
- Modified UTF-8 is decoded as UTF-8; values show at most 200 bytes

### Debian package (.deb)

Specification: [deb(5)](https://manpages.debian.org/deb.5), [ar(5) on FreeBSD](https://man.freebsd.org/cgi/man.cgi?query=ar&sektion=5)

Mapped structures:
- ar signature `!<arch>\n`
- Every 60-byte member header: name (GNU trailing `/`, BSD `#1/<len>` long names), modification time, owner and group ids, octal mode, decimal size, the `` `\n `` end marker
- `debian-binary`: the format version
- `control.tar.*` and `data.tar.*`: compression named from the magic (gzip, xz, zstd, bzip2); gzip members split into signature, method, flags, time, extra flags/OS, DEFLATE data, CRC-32 and size; uncompressed tar members walked header by header
- The pad byte after odd-sized members
- Contents tree: the ar members

Limits:
- Compressed tars are not decompressed, so the files inside control.tar and data.tar are not listed.
- Optional gzip header fields (name, comment) stay inside the compressed data field.
- At most 10 000 members and 2 000 tar entries per uncompressed member are mapped.

### APK

Specification: [APK Signature Scheme v2](https://source.android.com/docs/security/features/apksigning/v2), [v3](https://source.android.com/docs/security/features/apksigning/v3)

Mapped structures:
- Every ZIP record, with AndroidManifest.xml, classes.dex, resources.arsc, res/, lib/, assets/ and the META-INF v1 signature files described
- APK Signing Block: block size, each ID-value pair (v2, v3, v3.1, verity padding, source stamp, Play metadata), size again and the "APK Sig Block 42" magic
- Zero padding before the block
- Contents tab: the file tree

Limits:
- Binary XML, DEX and the signer structures inside each pair are not decoded.

### DMG

Specification: [UDIF format notes](https://newosxbook.com/DMG.html)

Mapped structures:
- Data fork: every chunk of every blkx table, with its compression (zlib, bzip2, LZFSE, LZMA, ADC, raw) and the sectors it expands to, grouped by partition
- XML property list, with the number of chunks and partitions
- koly trailer: version, flags, data and resource fork offsets and lengths, segment fields, data and master checksums, XML offset and length, image variant, sector count

Limits:
- Chunks are not decompressed, so the file system inside is not listed.
- At most 20 000 chunks are mapped; without a readable property list the data fork is one field.

### MSI

Specification: [MS-CFB Compound File Binary](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-cfb/), [Windows Installer database](https://learn.microsoft.com/en-us/windows/win32/msi/installer-database)

Mapped structures:
- Header: signature, versions, sector and mini sector shifts, sector counts, first directory, mini FAT and DIFAT sectors, the 109-entry DIFAT
- FAT, DIFAT and mini FAT sectors
- Directory: every 128-byte entry (name with MSI decoding, type, colour, siblings and child, CLSID, times, start sector, size)
- Streams, in the regular or the mini stream, with mini sector padding; unused mini sectors and free sectors
- Values: SummaryInformation properties, string pool and string data, the table list, the Property table
- Contents tab: storages and streams

Limits:
- Tables other than _Tables and Property are not decoded, and embedded cabinets are not opened.
- At most 50 000 directory entries are read.

## Documents

### PDF

Specification: [ISO 32000-2 (PDF 2.0)](https://pdfa.org/resource/iso-32000-pdf/)

- Header: %PDF- signature, version, binary marker comment
- Indirect objects: N G obj header, dictionary or value, endobj; object type in the group name
- Streams: stream keyword, raw data checked against a direct /Length, filter name, endstream
- Cross-reference table: xref keyword, subsection headers, 20-byte entries checked against the object they point to
- Trailer dictionary, startxref offset (checked), %%EOF; incremental updates appear as repeated sections
- Comments and whitespace between tokens

Limits:
- Keywords are found by plain search, so stream/endobj inside a (string) can mislead the split.
- Indirect /Length (N G R) is not resolved; the endstream keyword is searched instead.
- Stream filters (FlateDecode, DCT...) are not decoded, so object streams and xref streams show as opaque data.
- Only the first 50 000 xref entries of the file are shown one by one; the rest of each subsection is one field.
- Whitespace inside an "N G obj" header is read up to 256 bytes.

### DOCX

Specification: [ECMA-376 Office Open XML](https://ecma-international.org/publications-and-standards/standards/ecma-376/), [ZIP APPNOTE](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT)

Mapped structures:
- Every ZIP record, as for ZIP: local headers, names, extra fields, compressed parts, central directory, EOCD
- Each part name described: [Content_Types].xml, relationships, word/document.xml, styles, settings, numbering, fonts, headers and footers, comments, theme, core and app properties, media
- Contents tab: the part tree

Limits:
- The XML inside the parts is not inflated or shown.

### XLSX

Specification: [ECMA-376 Office Open XML](https://ecma-international.org/publications-and-standards/standards/ecma-376/)

Mapped structures: the ZIP records, with workbook, worksheets, shared strings, styles, calculation chain, theme, relationships and properties described; Contents tab.

Limits: as for DOCX.

### PPTX

Specification: [ECMA-376 Office Open XML](https://ecma-international.org/publications-and-standards/standards/ecma-376/)

Mapped structures: the ZIP records, with presentation, slides, layouts, masters, notes, printer settings, theme, media, relationships and properties described; Contents tab.

Limits: as for DOCX.

## Databases

### SQLite 3

Specification: [Database File Format](https://www.sqlite.org/fileformat.html)

- 100-byte database header: magic string, page size, reserved space, payload fractions, change counter, page count, freelist head, schema cookie, text encoding, user version, application id, version-valid-for, library version
- B-tree pages (table/index, interior/leaf): page header, right-most child, cell pointer array, unallocated space, freeblock chain, reserved tail
- Cells: left child page, payload size and rowid varints (exact 64-bit, signed), first overflow page
- Records: header with serial types, then each column value (integer, real, text, blob) decoded; sqlite_schema columns named, also when the schema spans interior pages
- Overflow page chains, freelist trunk pages with leaf lists, freelist leaf pages, pointer-map pages (auto-vacuum)

Limits:
- Parsing of cells stops after 400 000 cells plus decoded columns (MAX_WORK); later cells stay unmapped.
- Fragmented free bytes (1-3 byte holes) stay unmapped.
- Column names are shown only for sqlite_schema rows; other tables show Column N. Schema pages numbered below their parent interior page get no names.
- WAL and rollback journal files are not parsed; the lock-byte page at 1 GiB is not special-cased.

### dBASE DBF

Specification: [dBASE III PLUS / dBASE IV table file structure (Xbase file format description)](https://www.clicketyclick.dk/databases/xbase/format/dbf.html), [Microsoft Visual FoxPro: Table File Structure (.dbc, .dbf, .frx, .lbx, .mnx, .pjx, .scx, .vcx)](https://learn.microsoft.com/en-us/previous-versions/visualstudio/foxpro/st4a0s68(v=vs.80))

Mapped structures:
- 32-byte header: version byte (version number, memo and SQL flag bits), last update date (YY MM DD), record count, header length, record length, incomplete transaction and encryption flags, multi-user area, production MDX flag or Visual FoxPro table flags (bits), language driver ID with its code page
- Column descriptors (32 bytes each): name, type, data address, length, decimal count, Visual FoxPro column flags (bits) and autoincrement values, reserved bytes
- Header terminator 0x0D, the 263-byte Visual FoxPro database backlink, any padding up to the header length
- Records: deletion flag (space or `*`), then one field per column with a typed value: C text, N/F numbers, D dates as YYYY-MM-DD, L logicals named, M/G/P/B memo block numbers, Visual FoxPro I integers, Y currency, T date-time, O/B doubles
- 0x1A end-of-file marker; bytes after it are trailing data

Limits:
- Records are mapped one by one up to 20 000 cells; the rest is one field.
- The record count is clamped to the records that fit in the file; a cut record is flagged.
- dBASE 7 tables (version 0x04, 0x8C) use a longer header and are not recognised; memo files (.dbt, .fpt) and index files (.mdx, .cdx, .ndx) are separate formats and not parsed.

### gettext MO

Specification: [The Format of GNU MO Files](https://www.gnu.org/software/gettext/manual/html_node/MO-Files.html) (GNU gettext manual), [msgfmt Invocation](https://www.gnu.org/software/gettext/manual/html_node/msgfmt-Invocation.html)

- 28-byte header: magic 0x950412DE read in either byte order (DE 12 04 95 little-endian, 95 04 12 DE big-endian), revision (major.minor), string count, original and translation table offsets, hash table size and offset; revision x.1 adds the five system-dependent string fields
- Original and translation tables: one (length, offset) pair per string, each offset showing the text it points to; offsets past the end of the file are marked
- Hash table: one 32-bit slot each, empty or naming the string it indexes (index + 1)
- Strings: every msgid and msgstr with its closing NUL; plural entries shown as their NUL-separated forms (msgid | plural msgid_plural, msgstr[0] | msgstr[1] …)
- PO header (the translation of the empty msgid): one field per "Name: value" line, such as Content-Type and Plural-Forms
- Bytes no table points to are mapped as unreferenced; bytes after the last string as trailing data

Limits:
- Tables and the hash table are mapped entry by entry for the first 20 000 entries; the rest of each is one field.
- System-dependent string tables (revision x.1) are not decoded; their bytes show as unreferenced.
- Overlapping strings are shown once, at the first offset; strings are decoded as UTF-8 whatever the charset in the PO header.

### InfluxDB TSM

Specification: [InfluxDB storage engine and the Time-Structured Merge Tree](https://docs.influxdata.com/influxdb/v1/concepts/storage_engine/), [tsm1 source (writer.go, encoding.go)](https://github.com/influxdata/influxdb/tree/1.8/tsdb/engine/tsm1)

Mapped structures:
- 5-byte header: magic `16 D1 16 D1`, version 1
- Data blocks, placed from the index entries: CRC-32 (IEEE) of the block, checked; block type (float, integer, boolean, string, unsigned); varint timestamp-section length
- Timestamp and value sections: the first byte's high 4 bits name the encoding (uncompressed, simple8b, RLE, Gorilla XOR, bit-packed, Snappy), for timestamps the low 4 bits are the divisor exponent; run-length timestamps show first timestamp, interval and count
- Index, one group per key: key length, key (`measurement,tags#!~#field`), block type, entry count, entries of min time, max time, block offset and block size, all big-endian
- 8-byte footer: index offset

Limits:
- Encoded values and non-RLE timestamps are one field each; simple8b, Gorilla, bit-packed and Snappy data are not decoded.
- At most 2 000 index entries and blocks are mapped one by one; the rest are one field.
- Block bytes no index entry points to are one field; without a valid index offset the blocks and index are one field.
- Tombstone (.tombstone) and WAL (.wal) files are not parsed.

## Certificates & keys

### X.509 / PEM

Specifications: [RFC 5280 – X.509 certificate profile](https://www.rfc-editor.org/rfc/rfc5280), [RFC 7468 – PEM textual encodings](https://www.rfc-editor.org/rfc/rfc7468), [ITU-T X.690 – DER](https://www.itu.int/rec/T-REC-X.690), [RFC 5958 – PKCS#8 private keys](https://www.rfc-editor.org/rfc/rfc5958), [RFC 8018 – PKCS#5 / PBES2](https://www.rfc-editor.org/rfc/rfc8018), [RFC 1421 – Proc-Type / DEK-Info headers](https://www.rfc-editor.org/rfc/rfc1421)

Mapped structures:
- PEM blocks (any label, up to 64 per file, so chains and key + certificate bundles): BEGIN and END lines, base64 body; each DER field is mapped back to the base64 characters that carry it
- PEM summary per block: key type and size (RSA modulus bits, EC curve, Ed25519...), signature algorithm and hash, cipher and KDF of an encrypted key
- Binary DER certificates, mapped byte for byte, with trailing data after the outer SEQUENCE
- Certificate: version, serial number, signature algorithm (both copies), issuer and subject attributes, validity (UTCTime/GeneralizedTime decoded), SubjectPublicKeyInfo (RSA modulus and exponent opened), signature value
- Extensions with decoded values: Subject/Issuer alternative name, Key usage bits, Basic constraints, Extended key usage, Subject and Authority key identifiers; others walked as generic DER; critical flag shown
- Other PEM objects (private keys, PKCS#8, encrypted PKCS#8 with PBES2/PBKDF2/scrypt, CSRs) as a generic ASN.1 walk with OIDs named
- Legacy OpenSSL encrypted keys: Proc-Type and DEK-Info headers

Limits:
- The signature is not verified and the validity dates are not compared with the current time.
- Legacy (DEK-Info) encrypted keys are not decrypted; the base64 body is one field.
- Binary DER is recognised only for certificates that start SEQUENCE, SEQUENCE, [0] version, so DER keys and v1 certificates (no version field) are not; a single DER element is read per file.
- ASN.1 nesting deeper than 40 levels, length fields longer than 4 bytes and indefinite (BER) lengths are rejected.
- Long strings are shown up to 200 characters (BMPString 100) and long byte values up to 32 bytes.

## 3D models

### OBJ

Specification: [Wavefront OBJ](https://paulbourke.net/dataformats/obj/)

Mapped structures:
- Every line: comments, v, vt, vn, vp (numbered), f, l, p (numbered faces), o and g (each object or group is its own region), s, mtllib, usemtl

Limits:
- At most 20 000 lines are mapped one by one; the rest is one field.
- The .mtl material file is separate and not read.

### glTF

Specification: [glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html)

Mapped structures:
- GLB header: magic, version, length
- Chunks: length, type (JSON, BIN), data
- JSON: one field per top-level member, with item counts and the asset fields; the same for a JSON .gltf file
- BIN: every buffer view of buffer 0, named by the mesh attributes and indices whose accessors read it; uncovered bytes as buffer data

Limits:
- Accessor values are not decoded; external and base64 buffers of a .gltf are not read.

### FBX

Specification: none published; [Blender's description of the binary format](https://code.blender.org/2013/08/fbx-binary-file-format-specification/)

Mapped structures:
- Header: magic, the 1A 00 bytes, version
- Node records: end offset, property count, property list length, name length, name (32-bit fields before 7500, 64-bit from 7500)
- Properties: Y, C, I, F, D, L values; S strings (name::class joins shown); R raw data; f, d, l, i, b arrays with count, encoding and compressed length
- Child lists and their null records; top-level nodes and their children as regions
- Footer

Limits:
- ASCII FBX is not recognised; zlib arrays are not inflated.
- At most 50 000 nodes, 10 000 properties per node and 32 levels are mapped.

### Blender

Specification: [Blender developer docs: blend file](https://developer.blender.org/docs/features/core/blend_file/)

Mapped structures:
- Header: magic, pointer size and byte order (12-byte) or header size, format version and version (17-byte)
- Block headers: code, length, old address, SDNA index (with the struct name), count; 20, 24 or 32 bytes
- Block data named by struct type; datablocks grouped under their ID name, DATA blocks under their owner
- DNA1: names, types, type lengths and structs decoded to find struct names and the ID.name offset; REND frame range and scene, TEST thumbnail size

Limits:
- Compressed files (zstd or gzip) are not recognised.
- Struct fields inside blocks are not mapped one by one; at most 50 000 blocks.

### 3DS

Specification: none published by Autodesk; [3DS chunk reference](https://en.wikipedia.org/wiki/.3ds)

Mapped structures:
- Every chunk: ID with its name, length
- Version and mesh version, master scale
- Materials: name, ambient, diffuse and specular colours (24-bit and float), percentages, texture map names
- Objects: name, triangle mesh with vertices, texture coordinates, faces with flags, face material groups, smoothing groups, local matrix

Limits:
- Keyframer chunks are mapped as chunks without decoding their tracks.
- At most 50 000 chunks and 10 000 list items per chunk are mapped one by one.

### Granny 3D

Specification: none published by RAD Game Tools; layout from [LSLib](https://github.com/Norbyte/lslib/blob/master/LSLib/Granny/GR2/Format.cs)

Mapped structures:
- Magic block: the 16-byte signature (byte order and pointer size), headers size, header format, reserved
- File header (version 6 or 7): version, file size, CRC-32 (checked over the bytes after the header), section header offset and count, root type and root object references, tag, extra tags, string table CRC
- Section headers: compression, data offset and sizes, alignment, Oodle stops, relocation and marshalling offsets and counts
- Section data; relocations (slot offset, target section and offset) and mixed-marshalling entries of uncompressed sections

Limits:
- Oodle and BitKnit sections are not decompressed, and objects are not decoded from their type descriptors.
