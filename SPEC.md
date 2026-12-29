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

[ITU-T T.81](https://www.w3.org/Graphics/JPEG/itu-t81.pdf), [JFIF 1.02](https://www.w3.org/Graphics/JPEG/jfif3.pdf), [ITU-T T.872 (the Adobe APP14 segment)](https://www.itu.int/rec/T-REC-T.872-201206-I/en), [Exif 2.32 (CIPA DC-008)](https://www.cipa.jp/std/documents/e/DC-008-Translation-2019-E.pdf)

- Markers and fill bytes; segment length
- APP0 JFIF: version, density units and values, RGB thumbnail
- APP1 Exif: byte order, TIFF magic, IFD0/IFD1 and Exif/GPS/Interop IFDs (tag, type, count, inline value or offset, out-of-line value), special values named as in [TIFF](#tiff), JPEG thumbnail
- APP14 Adobe: identifier, version, two flag words, colour transform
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

Spec: [Microsoft BITMAPINFOHEADER / BITMAPV5HEADER](https://learn.microsoft.com/en-us/windows/win32/gdi/bitmap-structures), [Windows CE BITMAPINFOHEADER (BI_ALPHABITFIELDS)](https://learn.microsoft.com/en-us/previous-versions/windows/embedded/aa452885(v=msdn.10)), [Mozilla BMPHeaders.h (52 and 56-byte headers)](https://raw.githubusercontent.com/mozilla-firefox/firefox/main/image/BMPHeaders.h)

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

Spec: [Microsoft Icons (ICONDIR / ICONDIRENTRY)](https://learn.microsoft.com/en-us/previous-versions/ms997538(v=msdn.10)), [Mozilla ICOFileHeaders.h (cursor hotspot fields)](https://github.com/mozilla-firefox/firefox/blob/main/image/ICOFileHeaders.h)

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
- At most 20 000 tokens are mapped; the rest is one field and is not checked.
- Entities are not expanded, except one that gives the namespace; attributes of elements other than the root stay in their tag's field.

### TGA

Specification: [Truevision TGA File Format Specification, version 2.0 (1989)](https://www.opennet.ru/docs/formats/targa.pdf)

Mapped structures:
- 18-byte header: image ID length, colour map type, image type, colour map spec, origin, width, height, pixel depth, image descriptor (alpha bits, row order)
- Image ID and colour map
- Pixel data: one field when uncompressed, one field per RLE packet when run-length encoded
- Bytes around the extension area: the postage stamp (its size in pixels) when the extension area points to it, developer area bytes when the footer gives a developer directory, other data otherwise
- Alpha: the attributes type of the extension area decides whether the image has alpha; without that area the descriptor’s alpha bits do, and a 32-bit colour map keeps its fourth byte as alpha
- Missing pixels are reported also when a footer or an extension area follows them
- TGA 2.0 extension area (495 bytes): author, comments, timestamp, job, software, key colour, aspect ratio, gamma, table offsets, attributes type
- TGA 2.0 footer: extension and developer offsets, `TRUEVISION-XFILE.` signature

Limits:
- TGA has no leading magic; files without the 2.0 footer are recognised only when the header is consistent with the file size.
- At most 2 000 RLE packets are mapped one by one; the rest are one field.
- The developer directory, colour correction table, postage stamp and scan line table are not decoded.

### DDS

Specification: [DDS_HEADER](https://learn.microsoft.com/en-us/windows/win32/direct3ddds/dds-header), [DDS_PIXELFORMAT](https://learn.microsoft.com/en-us/windows/win32/direct3ddds/dds-pixelformat), [DDS_HEADER_DXT10](https://learn.microsoft.com/en-us/windows/win32/direct3ddds/dds-header-dxt10), [Textures with alpha channels (DXT2 to DXT5)](https://learn.microsoft.com/en-us/windows/win32/direct3d9/textures-with-alpha-channels)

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
- The other HEIF boxes listed under [HEIC](#heic), read by the same code

Limits:
- At most 1 000 iloc and ipma entries are decoded.
- The AV1 bitstream itself is not decoded.
- An Exif item is one field after its 4-byte offset; its tags are decoded in HEIC files only.

### HEIC

Specification: ISO/IEC 23008-12 (HEIF), ISO/IEC 14496-12 (ISO base media file format), ISO/IEC 14496-15 (hvcC and NAL unit storage), [ITU-T H.265](https://www.itu.int/rec/T-REC-H.265) (HEVC), [HEIF technical information](https://nokiatech.github.io/heif/technical.html), [image/heic registration](https://www.iana.org/assignments/media-types/image/heic)

Mapped structures:
- Every box: size (32 or 64 bit), type, body, recursively for meta, iinf, iref, iprp and ipco
- ftyp brands. A major brand of heic, heix, heim, heis, hevc, hevx, hevm, hevs, mif1, mif2 or msf1 is read as HEIC, unless avif or avis is among the brands; behind another major brand, one of these counts only when meta follows ftyp
- pitm primary item; infe item ID, type, name and hidden flag; iref references (dimg, thmb, cdsc, auxl) with their item IDs; grpl entity groups
- hvcC: profile, level, chroma format, bit depths, NAL length size, and the VPS, SPS and PPS NAL units with their headers
- ispe, pixi, colr (nclx codes or an ICC profile), irot, imir, clap, auxC, clli, mdcv and amve; ipma associations with essential flags
- iloc field sizes and extents, in the file (construction method 0) or in idat (method 1); grid descriptions with rows, columns and output size
- mdat by item: each NAL unit with its length, header and coded data; the Exif item as TIFF directories with named tags; XMP as text; bytes no item points to

Limits:
- The bodies of the slices and of the VPS, SPS and PPS are named, not decoded.
- iloc construction method 2 (data inside another item) is named but not followed.
- At most 1 000 iloc and ipma entries are decoded.
- Items of other types, such as tmap and uri, are one field each.
- Files with the mif3 brand, whose compact mini box replaces meta, are not covered.

### DICOM

Specification: [DICOM PS3.10 Media Storage and File Format, chapter 7](https://dicom.nema.org/medical/dicom/current/output/html/part10.html#chapter_7), [PS3.5 Data Structures and Encoding, sections 7 and A.4](https://dicom.nema.org/medical/dicom/current/output/html/part05.html#chapter_7), [PS3.6 Data Dictionary](https://dicom.nema.org/medical/dicom/current/output/html/part06.html)

Mapped structures:
- 128-byte preamble and the `DICM` prefix
- File Meta Information (group 0002, always explicit VR little endian): group length, version, SOP class and instance UIDs, transfer syntax UID, implementation class UID and version name
- Every data element as its own group named by tag and attribute name: tag, VR, reserved bytes, 16- or 32-bit length, value (strings trimmed, UIDs named, numbers with units, short binaries as hex)
- Data sets in explicit VR little endian, implicit VR little endian and explicit VR big endian, chosen by the transfer syntax. When the first element has no VR letters and its length fits as implicit VR, the data set is read as implicit VR and the transfer syntax is reported
- Text values (SH, LO, ST, LT, PN, UC and UT) decoded with Specific Character Set (0008,0005), which an item can redefine: UTF-8, GB18030, GBK, the single-byte sets, and ISO 2022 code extensions for every defined term ([PS3.5 section 6.1.2.5](https://dicom.nema.org/medical/dicom/current/output/html/part05.html#sect_6.1.2.5), [PS3.3 section C.12.1.1.2](https://dicom.nema.org/medical/dicom/current/output/html/part03.html#sect_C.12.1.1.2)). An unknown escape sequence, or a byte no active set gives a character for, is written in octal, such as `\033`
- Sequences (SQ, and UN of undefined length) with defined or undefined length: items, item delimiters and sequence delimiters, nested elements marked with `>`. A file that ends before the delimiter of an undefined length is reported as cut at every depth; a wrong tag in place of the delimiter is a warning
- Pixel Data (7FE0,0010) with its size from Rows, Columns and Bits Allocated of the same data set (an icon in an item has its own); encapsulated pixel data as the Basic Offset Table and one field per compressed fragment

Limits:
- Only a curated set of common attributes is named; other tags show as unknown or private attributes, and their VR is UN in implicit VR files.
- A deflated data set (1.2.840.10008.1.2.1.99) is one field; it is not inflated.
- Files without the preamble and `DICM` (bare data sets) are not recognised.
- At most 5 000 elements are mapped one by one, and sequences nested deeper than 64 levels are one field; both are still walked to find where they end and whether the file is cut.

### TIFF

Specification: [TIFF Revision 6.0](https://www.itu.int/itudoc/itu-t/com16/tiff-fx/docs/tiff6.pdf), [Exif 2.32 (CIPA DC-008)](https://www.cipa.jp/std/documents/e/DC-008-Translation-2019-E.pdf), [TIFF at the Library of Congress](https://www.loc.gov/preservation/digital/formats/fdd/fdd000022.shtml)

Mapped structures:
- 8-byte header: byte order (`II` little-endian or `MM` big-endian), the number 42, IFD0 offset
- A raw Exif blob: the `Exif\0\0` identifier, then the same TIFF structure with offsets counted from its header
- Every IFD: entry count, each 12-byte entry as tag (named from baseline TIFF, Exif, GPS and Interoperability tables), type, count and inline value or value offset, then the next IFD offset
- Out-of-line values (strings, rationals, arrays) with decoded values and units (px, bit, s, f-number, mm, compression and colour model names)
- Exif values with a fixed meaning are named after the number, in TIFF, JPEG and HEIC alike: a SubjectDistance of `FFFFFFFF` is infinity and 0 is unknown, 0/0 in LensSpecification is an unknown f-number, a DigitalZoomRatio of 0 means no digital zoom, and a blank Make, Model or date is unknown
- IFD chain (IFD0, IFD1, …), Exif IFD (0x8769), GPS IFD (0x8825), Interoperability IFD (0xA005) and SubIFDs (0x014A)
- Pixel data: one field per strip (StripOffsets/StripByteCounts) or tile (TileOffsets/TileByteCounts); an IFD1 JPEG thumbnail
- NewSubfileType bits (reduced resolution, page, transparency mask)
- Word-alignment padding and bytes no offset points at

Limits:
- BigTIFF (43, 8-byte offsets) is not supported.
- At most 64 IFDs, 4096 entries per IFD, 16 SubIFDs and 50 000 strips or tiles per IFD are mapped.
- Pixel data is not decompressed, and maker notes are shown as one value.

### PSD

Specification: [Adobe Photoshop File Formats Specification](https://www.adobe.com/devnet-apps/photoshop/fileformatashtml/), [media type image/vnd.adobe.photoshop (IANA)](https://www.iana.org/assignments/media-types/image/vnd.adobe.photoshop)

Mapped structures:
- 26-byte header: `8BPS`, version (1 PSD, 2 PSB), channels, height, width, bits per channel, colour mode; values outside the specified range are reported
- Colour mode data: the colour table of an indexed image as three planes of 256 bytes, or the settings of a duotone
- Image resources: signature, ID with its name, Pascal name, size and data. Fields of their own for resolution (1005), thumbnail (1033, 1036), grid and guides (1032) and version info (1057, with the flag for a real merged image); readable values for names, URLs, XMP, angles, digest and pixel aspect ratio
- Layer section: lengths, layer count (a negative count is explained), and for each layer the edges, channels, blend mode, opacity, clipping, flags, mask, blending ranges, both names and the tagged blocks
- Groups: the block `lsct` is matched from the top layer down, a layer shows the group it is in, and a folder without its divider is reported
- Layers in the blocks `Lr16`, `Lr32` and `Layr` at the end of the section
- Pixels of each channel and the merged image: compression, sizes of the PackBits rows, data. PackBits rows are unpacked and their length compared; ZIP data is inflated and its size and Adler-32 checked, up to 64 MB for a file
- PSB: 8-byte lengths of the layer section, layer info, channel data and the tagged blocks the specification lists; 4-byte row sizes
- Caps: 500 layers, 12,000 tagged blocks and 2,000 image resources have fields of their own; the rest is counted in one field
- Not decoded: descriptors (effects, text, smart objects), the contents of ICC, Exif and IPTC blocks, and the picture itself, except that an uncompressed 8-bit grey image can be drawn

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
- Tags that overlap: each gets its own fields up to the start of the next, and the rest of a longer one follows the tag inside it
- Zero padding that aligns tag data to 4 bytes, unreferenced bytes inside the profile, and appended data past the declared profile size

Limits:
- At most 1 000 tag table entries are mapped one by one; the rest are one field.
- lut8, lut16, lutAToB, lutBToA, measurement, viewing conditions, named colour and other types are one field after their type signature.
- The profile ID is checked for profiles up to 8 MiB.

### NITF

Spec: [Joint BIIF Profile JBP-2024.1 (NSG Standards Registry), the current definition of NITF 2.1](https://nsgreg.nga.mil/doc/view?i=5582), [MIL-STD-2500C, NITF version 2.1 (EverySpec copy)](https://everyspec.com/MIL-STD/MIL-STD-2000-2999/MIL-STD-2500C_2997/), [STANAG 4545 Edition 1, NSIF 1.0 (EverySpec copy)](https://everyspec.com/NATO/NATO-STANAG/STANAG-4545%28EDITION1%29_6294/), [NITF Extensions compendium STDI-0002](https://nsgreg.nga.mil/doc/view?i=5584), [MIL-STD-2500A, NITF version 2.0 (EverySpec copy)](https://everyspec.com/MIL-STD/MIL-STD-2000-2999/MIL-STD-2500A_2996/)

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
- 128-byte header: manufacturer 0x0A, version (PC Paintbrush 2.5 to 3.0), encoding, bits per pixel, image window Xmin/Ymin/Xmax/Ymax (width and height derived), horizontal and vertical DPI, 16-colour EGA palette (marked used, not used at this depth, or not used in versions 0 and 3), reserved byte, colour planes, bytes per line, palette info, screen size, filler
- Image data: one field per scan line (all planes of the row) with its encoded size, decoded size and the count of RLE runs and literal bytes; runs that cross into the next line are carried over
- Uncompressed scan lines when the encoding is 0
- VGA palette: the 0x0C marker and 256 RGB entries in the last 769 bytes of 8-bit, one-plane files; scan lines missing before it are reported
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
- Pixel data: one field when raw, one field per RLE packet (signed count byte, then one pixel or that many raw pixels); too few or too many pixels for width × height are reported
- Bytes after the image data as trailing data

Limits:
- At most 2 000 RLE packets are mapped one by one; the rest are one field.
- Pixels and colour table entries are not decoded into colours.
- The 4-byte magic is short, so the format is not carved out of other files.

### PSX TIM

Specification: Sony PlayStation TIM image format, as documented in [psx-spx: CDROM File Formats, TIM](https://psx-spx.consoledev.net/cdromfileformats/)

Mapped structures:
- 8-byte header: ID 0x10 (with version 0), flags (pixel mode in bits 0-2: 4-bit, 8-bit, 16-bit, 24-bit, mixed; CLUT flag in bit 3); set bits above bit 3 are a warning
- CLUT block when bit 3 is set: block length, VRAM X and Y, colours per CLUT, CLUT count, 16-bit colour entries
- Image block: block length, VRAM X and Y, width in 16-bit units (with the pixel width for the mode), height, pixel data; a block length too small for the rows is reported, and the rows are mapped
- Bytes after the image block as trailing data

Limits:
- Colours and pixels are not decoded one by one; the CLUT entries and pixels are one field each.
- Mixed mode (4) is shown with its width in 16-bit units only.

### WMF

Specification: [[MS-WMF]: Windows Metafile Format](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-wmf/4813e7fd-52d0-4f42-965f-228c8b7488d2) (Microsoft Open Specifications); the placeable header is section 2.3.2.3, META_PLACEABLE. [Microsoft KB Q66949, Aldus Placeable Metafiles (archived copy)](https://jeffpar.github.io/kbarchive/kb/066/Q66949/)

Mapped structures:
- Aldus placeable header (22 bytes, optional): key `0x9AC6CDD7`, handle, bounding box, units per inch, reserved, checksum (XOR of the first ten 16-bit words, verified)
- META_HEADER (18 bytes): type (memory or disk), header size, version (0x0100 or 0x0300), file size in words (checked against the file; a size that counts the placeable header too is accepted when it is the whole file and META_EOF ends it), object count, largest record, members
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

Spec: [Microsoft RIFF / WAVE (Multimedia Programming Interface and Data Specifications 1.0)](https://www.mmsp.ece.mcgill.ca/Documents/AudioFormats/WAVE/Docs/riffmci.pdf), [WAVE_FORMAT_EXTENSIBLE](https://learn.microsoft.com/en-us/windows/win32/api/mmreg/ns-mmreg-waveformatextensible), [EBU Tech 3285 (Broadcast Wave Format, bext)](https://tech.ebu.ch/docs/tech/tech3285.pdf)

- RIFF header: signature, RIFF size (compared with the file size), WAVE form type
- Chunk header for every chunk: ID, size, odd-size pad byte (a missing one is noticed when a known chunk starts right after the data)
- Size 0xFFFFFFFF in the RIFF header or in `data`: a stream placeholder, not an error; the audio runs to the end of the file
- Bytes past the RIFF size that form no whole chunk: trailing data
- `fmt `: format tag, channels, sample rate, byte rate, block align, bits per sample, extension size; EXTENSIBLE valid bits, channel mask, sub-format GUID
- `data`: one field with the frame count (PCM, float, A-law, µ-law) or block count (ADPCM), and the duration when the byte rate is set
- `LIST`: list type, sub-chunks (INFO decoded as text: title, artist, software…), remaining list bytes
- `fact`: sample length
- `bext`: description, originator, reference, date and time, time reference, version, UMID (version 1), loudness values (version 2), coding history
- `JUNK` of 28 bytes or more before the audio: named as room for a ds64 chunk
- Other chunks (cue, smpl, iXML, id3…): one described data field each

Limits:
- Files that start with RF64 or BW64 have a section of their own: [RF64 / BW64](#rf64--bw64)
- At most 10 000 chunks and 1 000 LIST sub-chunks are mapped (the rest of a LIST is one field)

### RF64 / BW64

Spec: [EBU Tech 3306 (RF64)](https://tech.ebu.ch/docs/tech/tech3306v1_1.pdf), [ITU-R BS.2088 (BW64)](https://www.itu.int/rec/R-REC-BS.2088), [EBU Tech 3285 (Broadcast Wave Format, bext)](https://tech.ebu.ch/docs/tech/tech3285.pdf)

- Header: signature RF64 or BW64, 32-bit size, WAVE form type
- `ds64`, the first chunk: 64-bit outer size (compared with the file size), data size and sample count (a dummy field in BW64), then a table of chunk IDs with 64-bit sizes
- A 32-bit size of 0xFFFFFFFF in the header, `data`, `fact` or a chunk in the table means the value in ds64; any other 32-bit size is used as it is
- `chna`: number of tracks and track UIDs, then track index, UID, track format and pack format per entry; `axml` as text
- `bext`, `fmt `, `data`, `fact`, `LIST` and the other chunks as in [WAV](#wav), read by the same code

Limits:
- Files over 512 MB are not opened in the browser, so a recording over 4 GiB cannot be shown
- A ds64 whose sizes are all 0 is a warning; the audio then runs to the end of the file
- A ds64 sample count that does not agree with the audio is not reported
- `bxml`, `sxml`, `r64m` and `iXML` are one described data field each; the ADM XML in `axml` is shown, not interpreted
- At most 10 000 chunks, 1 000 ds64 table entries and 1 000 chna entries are mapped

### AIFF

Spec: [Audio Interchange File Format 1.3](https://www.mmsp.ece.mcgill.ca/Documents/AudioFormats/AIFF/Docs/AIFF-1.3.pdf), [AIFF-C draft, 26 September 1991](https://www.mmsp.ece.mcgill.ca/Documents/AudioFormats/AIFF/Docs/AIFF-C.9.26.91.pdf)

- FORM header: signature, FORM size (compared with the chunks), form type AIFF or AIFC
- Chunk header for every chunk: ID, 32-bit big-endian size, odd-size pad byte
- `COMM`: channels, sample frames, sample size, 80-bit extended sample rate; in AIFC the compression type and its name
- `SSND`: offset, block size, alignment bytes, then the sound data as one field with the frame count and the duration
- `MARK`: markers with ID, position and name; `INST`: notes, velocities, gain and the two loops with the frames of their markers
- `COMT`: comments with time and marker; `NAME`, `AUTH`, `(c) ` and `ANNO` as text; `FVER` compared with the one defined value
- `APPL` with its signature (XMP as text), `SAXL`, `CHAN`, `PEAK` and `ID3 `
- Verdicts: a chunk past the end of the file, a missing COMM, or frames without SSND are errors; more frames than the sound data holds, a loop that names a missing marker or a wrong FORM size are warnings
- Bytes after the FORM chunk: trailing data

Limits:
- Compressed sound is named, not decoded
- The frame count is not checked against the sound data for GSM, G.722, G.726, G.728, DWVW, QDesign, PureVoice, SDX2, CBD2, ADP4 and VAPC
- `basc` and chunks of single programs without a public specification are one data field each
- An AIFC file without FVER is not reported
- At most 10 000 chunks are mapped

### CAF

Spec: [Apple Core Audio Format Specification 1.0](https://developer.apple.com/library/archive/documentation/MusicAudio/Reference/CAFSpec/CAF_spec/CAF_spec.html)

- File header: signature, version, flags; chunk header for every chunk: type and signed 64-bit big-endian size
- `desc`: 64-bit float sample rate, format ID, format flags (float and byte order of PCM), bytes and frames per packet, channels, bits per channel
- `data`: edit count and the audio with its frame count and duration; size -1 means the audio runs to the end of the file
- `pakt`: packet count, valid, priming and remainder frames, then the variable-length packet sizes; their sum is compared with the audio
- `kuki`: the ES descriptors of AAC and the ALAC setup; `chan`: layout tag, bitmap and channel descriptions
- `info`, `strg`, `mark`, `regn`, `inst`, `midi`, `peak`, `ovvw`, `edct`, `umid`, `uuid`, `free` and `ldsc`
- Verdicts: a version other than 1, a chunk past the end, a missing desc or data chunk, packets of varying size without a pakt chunk, or a table larger than the audio are errors; a table smaller than the audio, frame totals that do not add up, or a desc chunk that is not first are warnings

Limits:
- Compressed audio is named, not decoded
- The magic cookie of codecs other than AAC and ALAC, and the content of `uuid` chunks, are one data field each
- The first 64 packet table entries are mapped one by one, the rest as one field
- At most 10 000 chunks, and 500 entries per list, are mapped

### FLAC

Spec: [RFC 9639 – Free Lossless Audio Codec (FLAC)](https://www.rfc-editor.org/rfc/rfc9639)

- ID3v2 tags in front of the stream: header and frames as one block each
- `fLaC` signature
- Metadata block header: last-block flag + type, 24-bit length
- STREAMINFO missing or not first, and a comment count larger than the block holds, are warnings
- STREAMINFO: min/max block size, min/max frame size, bit-packed sample rate / channels / bits / total samples (one field), MD5
- SEEKTABLE: every seek point (sample, offset, samples; placeholders marked)
- VORBIS_COMMENT: vendor string, comment count, each NAME=value (little-endian lengths)
- PICTURE: type (all 21 ID3 picture types), MIME, description, dimensions, depth, colours, picture data
- APPLICATION: ID + data; PADDING and CUESHEET as one field
- Frames: sync + blocking strategy, block size / sample rate, channels / sample size, coded frame or sample number, explicit size/rate bytes, CRC-8 (recomputed), subframes, CRC-16 (recomputed, valid/MISMATCH)
- Frame boundaries: a valid header (CRC-8) preceded by bytes whose CRC-16 matches; bytes before the first valid header are one field. The search starts within the STREAMINFO maximum frame size and goes on to 2 MB when that finds nothing
- Bytes after the last frame that belong to no frame are an unmapped region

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
- A stream without an EOS page is a warning when every page and packet is whole and data follows the codec headers, else an error

Limits:
- At most 10 000 pages (to stay under the viewer's field limit); later pages are one "Not listed" field
- Codec headers are decoded only when the packet sits wholly in one page
- Vorbis setup codebooks and FLAC/Theora/Speex headers are one data field; only the codec is named
- Junk between pages stays an unmapped region

### AAC

Specification: ISO/IEC 13818-7 and 14496-3 (ADTS), [ADTS header layout](https://wiki.multimedia.cx/index.php/ADTS)

Mapped structures:
- ID3v2 tags before and between the ADTS frames: header and frames as one block each
- Per ADTS frame: sync word with MPEG version and protection flag, profile and sample rate byte, channel configuration with frame length, buffer fullness and block count, block positions (CRC frames with several blocks) and CRC when present, raw data block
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
- `mvhd`, `tkhd`, `mdhd` (version 0 and 1): times (1904 epoch), timescale, duration, rate, volume, matrix, track ID, width/height (16.16), language (three letters or a Macintosh language code)
- `hdlr` (QuickTime component type and counted name too), `vmhd`, `smhd` (signed balance), `url `, `pasp`, `btrt`
- Visual (avc1, hvc1, av01, vp09…) and audio (mp4a, Opus, fLaC…) sample entries, including QuickTime sound description versions 1 (one field) and 2 (rate, channels and format field by field); `avcC` profile, level, NAL length size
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
- strf as BITMAPINFOHEADER for video and WAVEFORMAT(EX) for audio, then the palette or codec data as one field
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
- Bytes after a known-size Segment that start no top-level element: trailing data

Limits:
- At most 20 000 elements are mapped; the rest of each element is one field.
- Laced frames are not split, and encrypted or compressed tracks are not decoded.

### WebM

Specification: [WebM container guidelines](https://www.webmproject.org/docs/container/), [RFC 9559](https://www.rfc-editor.org/rfc/rfc9559)

Mapped structures: the same EBML element tree as Matroska; the matcher picks WebM when DocType is `webm`.

Limits: as for Matroska.

### FLV

Specification: [Adobe Flash Video File Format Specification 10.1](https://veovera.org/docs/legacy/video-file-format-v10-1-spec.pdf) (Annex E and F), [Enhanced RTMP v2](https://veovera.org/docs/enhanced/enhanced-rtmp-v2)

Mapped structures:
- Header: signature, version, audio and video flags, header length
- Tags: type and filter bit, 24-bit size, 24+8-bit timestamp, stream ID, and the size that follows each tag, checked against it
- Script data: AMF0 numbers, booleans, strings, objects, ECMA and strict arrays, dates, long strings, references; codec numbers of onMetaData by name
- Audio header bits, AAC packet type and AudioSpecificConfig
- Video header bits, H.264 packet type, composition time and AVCDecoderConfigurationRecord with SPS and PPS; block and picture size of Screen video; seek commands
- Enhanced RTMP: packet types, FourCC, composition time of AVC, HEVC and VVC, metadata tags

Limits:
- At most 5 000 tags are mapped one by one; the rest are one field.
- Compressed frames, encrypted tags and Enhanced RTMP multitrack and ModEx packets are one field each.
- The decoder configurations of Enhanced RTMP codecs (vpcC, av1C, hvcC, OpusHead) are one field.

### SWF

Specification: [SWF File Format Specification 19](https://open-flash.github.io/mirrors/swf-spec-19.pdf). The packed length of a ZWS file and the tags 41, 63, 72 and 94 are not in it; they are mapped as existing players and compilers use them.

Mapped structures:
- Header: signature (FWS, CWS, ZWS), version, file length, frame size as a bit-packed RECT, frame rate, frame count
- Every tag with its code, name, short or long length, grouped by frame; the tags inside a sprite
- Fields of FileAttributes, Metadata, SetBackgroundColor, FrameLabel, scene and label names, ScriptLimits, ExportAssets, ImportAssets, SymbolClass, ProductInfo, PlaceObject and RemoveObject, DefineSound, SoundStreamHead, video streams, bitmaps, binary data, fonts and the bounds of shapes and texts
- ActionScript 1 and 2: one field per instruction, with the addresses and labels it names; ActionScript 3: flags, name and ABC version
- CWS and ZWS: zlib header, packed data checked by unpacking it, Adler-32
- Contents tab: the unpacked movie of a CWS or ZWS file; JPEG, PNG and GIF images, MP3 sounds and embedded data of an FWS file

Limits:
- At most 20 000 tags, instructions and list entries are mapped one by one; the rest are one field.
- Shape edges, glyph outlines, button records, matrices, colour transforms and filters are one field each.
- ActionScript 3 bytecode is not disassembled, and the operands of most ActionScript 1 and 2 instructions are not decoded.
- Packed movies are unpacked up to 64 MB.
- The alpha channel of DefineBitsJPEG3 and 4 is not joined with the saved JPEG; zlib-packed bitmaps and shapes are not listed as files.

### QuickTime

Specification: [QuickTime File Format](https://developer.apple.com/documentation/quicktime-file-format)

Mapped structures: the same box (atom) walker as MP4, with QuickTime sound description versions 1 and 2, meta without version and flags, wide and pnot atoms, and files that start without ftyp.

Limits: as for MP4.

## Archives

**Opening a file inside an archive.** Every file in the Contents tab has an Open button, or a few words that say why it has none. Open shows the file in place of the archive, with its own fields and, for an archive in an archive, its own Contents tab; the button "← Back to …" goes one level up. All of it runs in the browser.

- Opens: ZIP, DOCX, XLSX, PPTX and APK entries (stored, Deflate, Deflate64, BZip2, LZMA, XZ, Zstandard; ZIP64 too), tar entries, the files of a ZIP behind a program (also a signed one, whose certificate table follows the ZIP), the files of a .tar.gz, .tar.xz or .tar.lzma, the one file in any other .gz, .xz or .lzma, members of a .deb or a static library, the static libraries inside a universal Mach-O file, files of an ISO 9660 or UDF image, MSI streams, RAR entries stored without compression, 7z entries stored or packed with LZMA, LZMA2, BZip2, PPMd, Deflate, Deflate64 or Zstandard (all of them also behind BCJ2 and the Delta, x86, PPC, IA64, ARM, ARMT, SPARC and ARM64 filters), and Minecraft region chunks (gzip, zlib, uncompressed).
- Checked while unpacking: the size when the archive gives one, CRC-32 (ZIP, gzip, XZ, and RAR and 7z when present), CRC-64 and SHA-256 (XZ), the checksums inside BZip2 data, and Adler-32 (zlib chunks). A BLAKE2sp hash (RAR 5) is not computed, and a note says so when it is the only check. LZMA files have no checksum: a file from a damaged or cut .tar.lzma opens with a note. Damaged data that unpacks in part is shown with a note; when nothing comes out, the archive stays open with a message.

Limits:
- Compressed data may unpack to at most 64 MiB; in a .tar.gz, .tar.xz or .tar.lzma the file must end within the first 64 MiB of the stream. Stored data has no limit of its own.
- Not opened: encrypted entries, PPMd in a ZIP (method 98) and other methods, 7z entries whose PPMd model needs more than 256 MB, that were packed twice (one packing method on top of another) or that have more than five coders, compressed RAR entries, parts of a multi-volume archive, members of a thin ar archive, sparse tar files, interleaved ISO files, and region chunks that use LZ4, a custom algorithm or a .mcc file.
- Zstandard entries need the WebAssembly core.
- A Contents tab lists at most 5 000 entries.

### ZIP

[PKWARE APPNOTE.TXT](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT)

- Local file headers: version, flags, method, DOS time and date, CRC-32, sizes, name, extra field, file data
- CRC-32 checked for stored (uncompressed) entries, and for a compressed one when it is opened from the Contents tab
- Data descriptors (with or without signature)
- Central directory entries: made-by system and version, attributes, Unix mode, local header offset, comment
- End of central directory record and archive comment
- Data before the archive (a script line, a launcher, a stub), one field. The archive is found from its end record: the directory ends where the end records start, so its real place gives the shift for offsets that count from the start of the ZIP; offsets that count from the start of the file need none. When that data starts like another ZIP, the file is suspicious: it is two joined archives, or one that was cut after a ZIP it holds
- Contents tab: the file tree; also for a PE, ELF or Mach-O program that ends in a ZIP, and for a signed PE program whose certificate table follows the ZIP or stands in its comment

Limits:
- ZIP64 end records and extra fields (0x0001) are followed; split (multi-disk) archives are not.
- Without an end of central directory record, local headers are walked in order.
- A ZIP that does not start with the file is recognised only when no other format claims the first bytes, the archive has an entry and the end record, with its comment, ends the file.
- Names that are not valid UTF-8 are read as CP437 when flag bit 11 is clear.
- At most 5000 entries are mapped; past that the map is marked partial.

### gzip

Specification: [RFC 1952 – GZIP file format](https://www.rfc-editor.org/rfc/rfc1952)

Mapped structures:
- Member header: ID1 ID2, CM, FLG (decoded bits), MTIME, XFL, OS
- FEXTRA: XLEN and each subfield (SI1 SI2, LEN, data)
- FNAME and FCOMMENT zero-terminated strings
- FHCRC header CRC-16, recomputed and shown as valid/MISMATCH
- DEFLATE stream as one field, with BFINAL/BTYPE of the first block
- Trailer: CRC-32 and ISIZE, compared with the inflated data
- Concatenated members, each with its own header, stream and trailer
- Contents tab: the stream is inflated (up to 64 MiB); a tar inside has its files listed, anything else is one file, named by FNAME or else by the archive without .gz

Limits:
- When a member is damaged or inflates to more than 64 MiB, the end of its stream is unknown: the last 8 bytes are taken as the trailer, and nothing after them is read.

### XZ

Specification: [The .xz File Format 1.2.1](https://tukaani.org/xz/xz-file-format.txt)

Mapped structures:
- Stream header: signature, stream flags (type of the check), CRC-32
- Block header: size, flags, the optional compressed and unpacked sizes, every filter with its ID and properties (LZMA2 dictionary size, Delta distance, start offset of a BCJ filter), padding, CRC-32
- LZMA2 chunks: control byte with its resets, unpacked and packed size, LZMA properties (lc, lp, pb), data; the zero byte that ends them
- Block padding and check: CRC-32, CRC-64 and SHA-256 are compared with the unpacked data
- Index: number of records and both sizes of every block, compared with the blocks; padding, CRC-32
- Stream footer: CRC-32, backward size, stream flags, compared with the index and the header
- Stream padding, further streams, trailing data
- Contents tab: the data is unpacked (up to 64 MiB) with its Delta and BCJ filters undone; a tar inside has its files listed, anything else is one file, named by the archive without .xz

Limits:
- Blocks that end after the first 64 MiB of unpacked data have their check shown as not checked, and so do blocks with a RISC-V filter or a check ID that the specification reserves.
- The first 4 000 LZMA2 chunks of a file are mapped one by one; the others of a block are one field.
- After damage to the structure the rest of the file is one field: blocks behind it are not looked up in the index.

### LZMA

Specification: [The .lzma File Format](https://github.com/tukaani-project/xz/blob/master/doc/lzma-file-format.txt), [LZMA SDK](https://www.7-zip.org/sdk.html)

Mapped structures:
- Header: LZMA properties (lc, lp, pb), dictionary size, unpacked size or eight FF bytes when it is not known
- First byte of the range coder, which must be zero
- LZMA data, unpacked (up to 64 MiB) to its size or its end marker; damage, a cut and a wrong size are shown, with how much came out
- Trailing data: the format holds one stream, and xz reports an error for what follows
- Contents tab: a tar inside has its files listed, anything else is one file, named by the archive without .lzma; .tlz stands for .tar.lzma

Recognised without a signature: properties and dictionary size that xz accepts (lc + lp at most 4; 2^n or 2^n + 2^(n-1), at least 4 KiB, or FF FF FF FF), an unpacked size below 256 GiB or not known, a zero byte after the header, and a first symbol that is a literal, or an end marker when nothing is packed.

Limits:
- The format has no checksum. A changed byte that still unpacks to the end cannot be found by any program, and what comes out before the damage is noticed may already be wrong.
- Files with lc + lp above 4 or another dictionary size, which the LZMA SDK allows and xz refuses, are not recognised.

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
- Contents tab: the file tree

Limits:
- Entries past 20000 show as trailing data.
- Sparse files (GNU 'S') are shown as plain data; their map extension blocks are mapped as one field each, not decoded.
- V7 archives have no magic: the first header's checksum tells them.
- Long names and PAX values are decoded up to 4096 bytes.

### 7-Zip

Specification: [7zFormat.txt](https://github.com/ip7z/7zip/blob/main/DOC/7zFormat.txt)

Mapped structures:
- Signature header: signature, version, start header CRC (checked), next header offset, size and CRC (checked)
- Packed streams as one region, and the packed header as a field of its own when the header is encoded
- Encoded header: it is unpacked (LZMA, LZMA2, Deflate, Zstandard or stored; up to 64 MiB, or 16 MiB behind filters or BCJ2, and up to four times when it is encoded again), its CRC-32 is checked, and the reading tour and the Contents tab use the file list in it
- Plain header, property by property: pack info (position, sizes, CRCs), folders with each coder chain and dictionary size, unpack sizes, substreams (files per folder, sizes, CRCs)
- Files info: empty streams, empty files, names, creation, access and modification times, attributes
- Contents tab: the file tree with sizes. In a solid folder the data before a file is unpacked with it; the CRC-32 of the file is checked

Limits:
- The bytes of an unpacked header are not bytes of the file, so they have no fields; the map shows its packed stream and the streams info. With an AES-256 encrypted header no name can be read.
- Packed data is one field in the map. The Contents tab opens files that are stored or packed with LZMA, LZMA2, BZip2, PPMd (a model of up to 256 MB), Deflate, Deflate64 or Zstandard, also behind BCJ2, Delta and branch filters. AES-256 is not undone.
- An encoded header packed with BZip2, PPMd or Deflate64 is named but not unpacked, so its files are not listed.
- In a solid folder a file must end within the first 64 MiB of the unpacked data.
- A header with more than 500 000 files, folders or streams is not read.

### RAR

Specification: [RAR 5.0 archive format](https://www.rarlab.com/technote.htm)

Mapped structures:
- Signature: RAR 5 (8 bytes) or RAR 1.5–4 (7 bytes)
- RAR 5 blocks: header CRC (checked), header size, type, flags, extra area size, data size
- Main archive header flags; file and service headers: file flags, unpacked size, attributes, modification time, data CRC, compression (version, solid, method, dictionary), host OS, name; extra area; data
- End of archive block; an encryption header stops the walk, as the rest is encrypted
- RAR 4 blocks: CRC (checked), type, flags, size, added size; file headers with sizes (64-bit with the large file flag), CRC, DOS time, method and name (the packed Unicode form when there is one); a main header with encrypted headers stops the walk
- RAR 4 archives without an end block: a warning when every file needs a version below 2.9, as RAR before 3.0 wrote no end block, else an error
- Contents tab: the file tree with sizes

Limits:
- Extra area records and packed data are not decoded; the Contents tab opens stored files only.
- At most 20 000 blocks are mapped.

### ISO 9660

Specification: [ECMA-119](https://ecma-international.org/publications-and-standards/standards/ecma-119/), Joliet, [IEEE P1281 draft (SUSP)](https://web.archive.org/web/20170404132301/http://www.ymi.com/ymi/sites/default/files/pdf/Systems%20Use%20P1281.pdf), [IEEE P1282 draft (Rock Ridge)](https://web.archive.org/web/20160303170142/http://www.ymi.com/ymi/sites/default/files/pdf/Rockridge.pdf), El Torito

Mapped structures:
- System area (zeros, or an MBR on [hybrid images](https://wiki.syslinux.org/wiki/index.php?title=Isohybrid))
- Volume descriptors: primary and supplementary (Joliet) with every field, boot record with the El Torito catalog pointer, terminator
- El Torito boot catalog: validation, default and section entries, and each boot image as one field
- Descriptor sets of further sessions, with their path tables and trees
- The text a mastering program (mkisofs, libarchive) leaves after the terminator
- UDF volume recognition sectors, and UDF structures named by their descriptor tag (checksum and CRC checked)
- L and M path tables, one entry per directory
- Directory records of every directory in both trees: extent, length, time, flags, name, SUSP / Rock Ridge entries (PX, NM, TF, ER...), also in the continuation areas CE entries point to
- File data and sector padding
- Contents tab: the Joliet (or primary) tree of the first session with sizes; the extents of one file are joined

Limits:
- At most 50 000 directory records and 32 directory levels are read; a continuation area is read up to the end of its sector.
- A disc with both ISO 9660 and UDF is read as ISO 9660: its UDF structures are named, not read, so a file that only UDF lists stays an unmapped region. An image with UDF alone has [its own section](#udf). Boot images are not decoded, and only the first sector of a boot catalog is read.
- At most 16 further descriptor sets are read.

### UDF

Specification: [ECMA-167](https://ecma-international.org/publications-and-standards/standards/ecma-167/), and the OSTA UDF revisions as published in ECMA TR/112, such as [UDF 2.01](https://ecma-international.org/wp-content/uploads/ECMA_TR-112-4_1st_edition_december_2023.pdf)

Mapped structures:
- Volume recognition sequence from byte 32768: BEA01, NSR02 or NSR03, TEA01
- Anchor volume descriptor pointers; the sector size (512, 1024, 2048 or 4096 bytes) follows from the one in sector 256
- Main and reserve volume descriptor sequences: primary, implementation use, partition, logical volume, unallocated space, terminating; the logical volume integrity descriptor
- Every descriptor tag, with its checksum and CRC-16 checked
- Partition maps: physical, virtual (virtual allocation table), sparable (sparing tables) and metadata (metadata, mirror and bitmap files)
- File set descriptor, file entries and extended file entries, directories with every file identifier, extended attributes, named streams, symbolic links, space bitmaps
- File data by path, in all its extents or embedded in the file entry
- Verdicts: a wrong checksum or CRC, or data past the end of the file, is an error; a closed volume with only one anchor misses its closing record; a partition longer than the image is normal on a write-once disc
- Contents tab: the file tree with sizes; deleted entries are left out

Limits:
- Chains of file entries (strategy 4096), volumes split over several discs and later sessions of a multi-session disc are not followed.
- A file entry is spelled out until 60 000 fields and is one field after that; no more files are read after 160 000 fields. Directories are followed 64 levels deep, and the contents tab lists 5 000 entries.
- An image cut before the NSR descriptor at 0x8800 is not recognised.

## Executables

### ELF

[System V ABI / ELF specification](https://refspecs.linuxfoundation.org/elf/gabi4+/contents.html)

- e_ident: magic, class, byte order, version, OS ABI, padding
- ELF header: type, machine, entry point, table offsets and sizes
- Program headers: type, flags (RWX), offsets, addresses, sizes, alignment (32- and 64-bit layouts)
- Section headers with names from .shstrtab, and each section's contents; flags as readelf's letters, other bits as hex
- Extended numbering: section header 0 gives the section count (`e_shnum` 0), the program header count (`e_phnum` 0xFFFF) and the name table index (`e_shstrndx` 0xFFFF)
- Entry point: followed through the function descriptor of PowerPC64 ELFv1, and without the Thumb or MIPS16/microMIPS bit
- A file without section headers is reported as cut when a LOAD segment runs past its end
- Notes (build ID, ABI tag, GNU properties) with the section's 4- or 8-byte alignment; the trap instructions LLD fills the last code page with

Limits:
- The first 256 program headers are split into fields; the rest are one field, though their LOAD segments are still mapped. At most 65 536 section headers are read.
- The notes of at most 512 note sections are read one by one, 256 per section; further notes and note sections are one field each.
- Symbol and relocation tables are shown as one field per section.

### PE / EXE (Windows)

Spec: [Microsoft PE Format](https://learn.microsoft.com/en-us/windows/win32/debug/pe-format)

- DOS header (`e_magic` … `e_lfanew`); for plain MS-DOS files the relocation table and load module; for 16-bit and OS/2 files (`NE`, `LE`, `LX` at `e_lfanew`) also the signature and the rest as one field
- DOS stub with its message, and the Rich header (DanS block, tool entries, “Rich” + XOR key, key verified as the Rich checksum)
- PE signature and COFF file header (machine, sections, timestamp, characteristics)
- Optional header, PE32 and PE32+, read only within `SizeOfOptionalHeader`; `CheckSum` verified (valid / MISMATCH / not set); a wrong one is an error only for drivers (Subsystem 1), a warning elsewhere, and a wrong Rich key is a warning
- 16 data directories (RVA + size; the certificate entry as a file offset)
- Section table and each section's raw data; long names (`/123`) are read from the COFF string table
- Import directory: descriptors, DLL names, ILT/IAT entries (by name or ordinal), hint/name entries
- Authenticode certificate table (WIN_CERTIFICATE headers + blob)
- COFF symbol table and string table, overlay past the last section, zero alignment padding

Limits:
- Exports, resources, base relocations and debug data are not decoded; they stay inside their section field.
- The PE checksum assumes an even `e_lfanew` (CheckSum field 2-byte aligned).

### Mach-O

Spec: [Apple `mach-o/loader.h`](https://github.com/apple-oss-distributions/xnu/blob/main/EXTERNAL_HEADERS/mach-o/loader.h), code signature from `cs_blobs.h`

- Fat (universal) header and `fat_arch` / `fat_arch_64` records, then every slice as a Mach-O file of its own; `CA FE BA BE` is read as fat when the next 32-bit value is 1 to 44 (a Java class file has its version, 45 or more, there)
- `mach_header_64` and the 32-bit `mach_header` (magic, cputype, filetype, ncmds, flags), little- or big-endian
- Load commands: `cmd`/`cmdsize` for all; decoded bodies for LC_SEGMENT_64 and LC_SEGMENT (+ section headers), LC_SYMTAB, LC_DYSYMTAB, dylinker/dylib/rpath paths, LC_UUID, LC_BUILD_VERSION (+ tools), LC_VERSION_MIN_*, LC_SOURCE_VERSION, LC_MAIN, linkedit_data commands, LC_DYLD_INFO(_ONLY), LC_ENCRYPTION_INFO(_64)
- Section contents (C strings shown as text; zero-fill sections skipped), section relocation entries, and the external and local ones of LC_DYSYMTAB
- __LINKEDIT: chained fixups header, exports trie, function starts, data-in-code, rebase/bind opcode blobs
- nlist_64 and nlist symbol entries (name, type, value) and the string table, indirect symbol table
- Code signature SuperBlob: index with slot types, blob headers, CodeDirectory fields by version (up to 0x20600), identifier, hash slots
- Zero runs from page/section alignment and header padding are labelled as padding

Limits:
- A slice that is a static library (`!<arch>`) is one field; the Contents tab lists each such slice, and Open shows its members as an ar archive.
- Offsets inside a slice are shown as stored, counted from the start of the slice.
- The disassembly of a fat file lists its x86 and arm64 slices; slices for other processors are left out.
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
- The map does not look inside compressed tars. From the Contents tab a .tar.gz member opens as gzip, a .tar.xz member as XZ and a .tar.lzma member as LZMA, whose own Contents tab lists its files; .tar.zst and .tar.bz2 are not unpacked.
- Optional gzip header fields (name, comment) stay inside the compressed data field.
- At most 10 000 members and 2 000 tar entries per uncompressed member are mapped.

### ar archive

Specification: [ar(5) on FreeBSD](https://man.freebsd.org/cgi/man.cgi?query=ar&sektion=5), [Archive (Library) File Format in the PE specification](https://learn.microsoft.com/en-us/windows/win32/debug/pe-format#archive-library-file-format), [llvm-ar](https://llvm.org/docs/CommandGuide/llvm-ar.html)

Mapped structures:
- Signature `!<arch>\n`, or `!<thin>\n` for a thin archive, whose member data stays in other files
- Every 60-byte member header: name (GNU trailing `/`, `/<offset>` into the long name table, BSD `#1/<len>`), modification time, owner and group ids, octal mode, decimal size, the `` `\n `` end marker
- Symbol tables: GNU `/` (32-bit big-endian) and `/SYM64/`, BSD and macOS `__.SYMDEF`, `__.SYMDEF SORTED` and their `_64` forms (either byte order), and the two linker members of a Windows .lib. Each entry shows the symbol and the member it leads to, and is checked against the member headers
- `//`, the long name table: one field per name, closed by `/` and a newline (GNU) or a zero byte (Microsoft)
- Member data, named by what it is: ELF, Mach-O, COFF, LLVM bitcode, WebAssembly or Go object, Windows import record, Rust metadata
- The pad byte after odd-sized members, and data after the last member
- Contents tree: the member files, without the symbol and name tables. An ELF, Mach-O or COFF object and an import record open in their own format

Limits:
- The first 500 entries of each symbol or name table have a field each; the rest are one field, whose first million entries are checked too.
- At most 20 000 members are mapped, and the Contents tab lists the first 5 000.
- The further linker tables of a .lib (`/<ECSYMBOLS>/`, `/<HYBRIDMAP>/`, `/<XFGHASHMAP>/`) are one field each.
- A Debian package is an ar archive too and has its own page. A universal macOS library opens as Mach-O; its Contents tab lists one library per CPU.
- AIX big archives (`<bigaf>`) are not read.

### COFF object

Specification: [PE Format, COFF object files, relocations, symbol table and import library format](https://learn.microsoft.com/en-us/windows/win32/debug/pe-format), [winnt.h](https://learn.microsoft.com/en-us/windows/win32/api/winnt/)

Mapped structures:
- File header: machine, number of sections, time, symbol table offset and count, characteristics; the optional header that Visual C++ 6 left in the objects of its import libraries is one field
- Section headers: names, also those kept in the string table (`/123`, `//` and base64), characteristics in words, alignment
- Section data by purpose: code, `.drectve` as text, `.rdata$zzz` as text, `.debug$S`, `.debug$T` and `.debug$P` with their CodeView signature, `.pdata`, `.xdata`
- Relocations with the symbol they name and the type for x64, x86, ARM and ARM64, and the real count of a section with more than 65,535 (`IMAGE_SCN_LNK_NRELOC_OVFL`); COFF line numbers
- Symbol table: value, section, type, storage class, and the auxiliary records of functions, `.bf`/`.ef`, section definitions (COMDAT selection, checksum), weak externals and `.file`
- String table: one field per name
- /bigobj objects with 32-bit section numbers and 20-byte symbols; import records (version 0) with symbol, DLL, import type and name type; other anonymous objects, such as those of `/GL`, by class id with their data as one field
- Disassembly: functions from the symbol table, x86, x86-64 and AArch64; the names of called functions and used variables come from the relocations

Checks: every table lies inside the file, tables do not overlap, relocations name an existing symbol and a place inside the section, symbols lie inside their section, names end inside the string table, the section checksum (CRC-32 from 0, not inverted) matches, the section record repeats the header.

Limits:
- COFF has no signature. A file is recognised by a known machine type, section headers that make sense and tables that fit the file; a cut file only when all its section headers look like those of a compiler.
- CodeView, DWARF, `.pdata` and `.xdata` are named but not decoded. The intermediate code of `/GL` objects is not read. LLVM bitcode (`-flto`) is another format.
- The first 5,000 sections, 8,000 symbols, 15,000 relocations and 2,500 line numbers have fields of their own; the rest are one field per table.
- Objects for MIPS (R4000 and later), PowerPC, SuperH, Alpha, IA-64, RISC-V and LoongArch are read too, but their relocation types stay numbers and their code is not disassembled. Other machine types, and machine type 0, are not recognised.

### APK

Specification: [APK Signature Scheme v2](https://source.android.com/docs/security/features/apksigning/v2), [v3](https://source.android.com/docs/security/features/apksigning/v3)

Mapped structures:
- Every ZIP record, with AndroidManifest.xml, classes.dex, resources.arsc, res/, lib/, assets/ and the META-INF v1 signature files described
- APK Signing Block: block size, each ID-value pair (v2, v3, v3.1, verity padding, source stamp, Play metadata), size again and the "APK Sig Block 42" magic
- Zero padding before the block
- Contents tab: the file tree
- Recognised by AndroidManifest.xml together with classes.dex, resources.arsc or a lib/<abi>/*.so library, or by a manifest in Android binary XML alone, as split packages have

Limits:
- Binary XML, DEX and the signer structures inside each pair are not decoded.

### DMG

Specification: [UDIF format notes](https://newosxbook.com/DMG.html), [Keramics UDIF notes](https://keramics.github.io/udif.html) (image flags)

Mapped structures:
- Data fork: every chunk of every blkx table, with its compression (zlib, bzip2, LZFSE, LZMA, ADC, raw) and the sectors it expands to, grouped by partition
- Bytes of the data fork that no chunk uses
- Data checksum and master checksum recomputed, whatever the size of the data fork, shown as valid/MISMATCH
- XML property list, with the number of chunks and partitions
- koly trailer: version, flags, data and resource fork offsets and lengths, segment fields, data and master checksums, XML offset and length, image variant, sector count

Limits:
- Chunks are not decompressed, so the file system inside is not listed.
- At most 20 000 chunks are mapped; without a readable property list the data fork is one field.

### MSI

Specification: [MS-CFB Compound File Binary](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-cfb/), [Windows Installer database](https://learn.microsoft.com/en-us/windows/win32/msi/installer-database), [Summary Information Stream Property Set](https://learn.microsoft.com/en-us/windows/win32/msi/summary-information-stream-property-set), [Wine dlls/msi/table.c](https://github.com/wine-mirror/wine/blob/master/dlls/msi/table.c) (stream names and table layout)

Mapped structures:
- Header: signature, versions, sector and mini sector shifts, sector counts, first directory, mini FAT and DIFAT sectors, the 109-entry DIFAT
- FAT, DIFAT and mini FAT sectors
- Directory: every 128-byte entry (name with MSI decoding, type, colour, siblings and child, CLSID, creation and modification times, start sector, size)
- Streams, in the regular or the mini stream, with mini sector padding; unused mini sectors and free sectors
- Values: SummaryInformation properties with their dates, string pool and string data, the table list, the Property table; strings are decoded in the code page that _StringPool (for the tables) or property 1 (for SummaryInformation) names
- Contents tab: storages and streams

Limits:
- Tables other than _Tables and Property are not decoded, and the files inside embedded cabinets are not listed.
- At most 50 000 directory entries are read.
- A code page this site cannot decode, or none (0), is named as such; text outside ASCII is then read as UTF-8 when it is valid, else as Windows-1252.
- A file that stops inside the padding of its last sector gives a warning; one that lacks bytes of a stream is reported as cut.

## Documents

### PDF

Specifications: [ISO 32000-2 (PDF 2.0)](https://pdfa.org/resource/iso-32000-pdf/), [ISO 32000-1 (PDF 1.7)](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf)

- Header: %PDF- signature, version, binary marker comment
- Indirect objects: N G obj header, dictionary or value, endobj; object type in the group name
- Streams: stream keyword, raw data checked against a direct /Length, filter name, endstream
- Cross-reference table: xref keyword, subsection headers, 20-byte entries (19 when the line end is one byte, which readers accept) checked against the object they point to; one that leads nowhere is flagged, except offset 0
- Trailer dictionary, startxref offset (checked; the last one is flagged when it leads nowhere, the 0 in the first section of a linearized file is a placeholder), %%EOF; incremental updates appear as repeated sections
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
- The map does not inflate the parts. A part opened from the Contents tab shows its XML as raw bytes with their text.

### XLSX

Specification: [ECMA-376 Office Open XML](https://ecma-international.org/publications-and-standards/standards/ecma-376/)

Mapped structures: the ZIP records, with workbook, worksheets, shared strings, styles, calculation chain, theme, relationships and properties described; Contents tab.

Limits: as for DOCX.

### PPTX

Specification: [ECMA-376 Office Open XML](https://ecma-international.org/publications-and-standards/standards/ecma-376/)

Mapped structures: the ZIP records, with presentation, slides, layouts, masters, notes, printer settings, theme, media, relationships and properties described; Contents tab.

Limits: as for DOCX.

## Data files

### SQLite 3

Specification: [Database File Format](https://www.sqlite.org/fileformat.html)

- 100-byte database header: magic string, page size, reserved space, payload fractions, change counter, page count, freelist head, schema cookie, text encoding, user version, application id, version-valid-for, library version
- B-tree pages (table/index, interior/leaf): page header, right-most child, cell pointer array, unallocated space, freeblock chain, fragments (small holes between cells), reserved tail
- Cells: left child page, payload size and rowid varints (exact 64-bit, signed), first overflow page
- Records: header with serial types, then each column value (integer, real, text, blob) decoded; sqlite_schema columns named, also when the schema spans interior pages
- Overflow page chains, freelist trunk pages with leaf lists, freelist leaf pages, pointer-map pages (auto-vacuum)

Limits:
- Parsing of cells stops after 400 000 cells plus decoded columns (MAX_WORK); later cells stay unmapped.
- Holes between cells are named as fragments only when they add up to the count in the page header; otherwise they stay unmapped.
- Column names are shown only for sqlite_schema rows; other tables show Column N. Schema pages numbered below their parent interior page get no names.
- WAL and rollback journal files are not parsed; the lock-byte page at 1 GiB is not special-cased.

### dBASE DBF

Specification: [dBASE III PLUS / dBASE IV table file structure (Xbase file format description)](https://www.clicketyclick.dk/databases/xbase/format/dbf.html), [Microsoft Visual FoxPro: Table File Structure (.dbc, .dbf, .frx, .lbx, .mnx, .pjx, .scx, .vcx)](https://learn.microsoft.com/en-us/previous-versions/visualstudio/foxpro/st4a0s68(v=vs.80)), [Microsoft Visual FoxPro: RECCOUNT( ) Function](https://learn.microsoft.com/en-us/previous-versions/ctf3dt6d(v=vs.90))

Mapped structures:
- 32-byte header: version byte (version number, memo and SQL flag bits), last update date (year minus 1900 or its last two digits, MM, DD; a year byte below 80 means 20xx), record count, header length, record length, incomplete transaction and encryption flags, multi-user area, production MDX flag or Visual FoxPro table flags (bits), language driver ID with its code page
- Column descriptors (32 bytes each): name, type, data address, length, decimal count, Visual FoxPro column flags (bits) and autoincrement values, reserved bytes
- Header terminator 0x0D, the 263-byte Visual FoxPro database backlink, any padding up to the header length
- Records: deletion flag (space or `*`), then one field per column with a typed value: C and V text decoded in the header’s code page, N/F numbers, D dates as YYYY-MM-DD, L logicals named, M/G/P/B memo block numbers, Visual FoxPro I integers, Y currency, T date-time with milliseconds, O/B doubles; V and Q cells end at the length in their last byte when their bit in _NullFlags is set; Q, W and null flags as hex
- 0x1A end-of-file marker; bytes after it are trailing data

Limits:
- Records are mapped one by one up to 20 000 cells; the rest is one field.
- The record count is clamped to the records that fit in the file; a cut record is flagged.
- Code pages 895, 10006 and 10029 are named but not decoded. With those, or when the header names no code page, text outside ASCII is read as UTF-8 when it is valid, else as Windows-1252, and the field says so. Binary character columns with bytes outside ASCII show as hex.
- NULL cells show the value stored under them.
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
- Overlapping strings are shown once, at the first offset; strings are decoded in the charset the PO header names, UTF-8 when it names none, and only the first 256 bytes of each are shown.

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
- At most 2 000 index entries and blocks are mapped one by one; the rest are one field per run, but they are read too: every entry is checked against the file and every block against its CRC-32.
- Block bytes no index entry points to are one field; without a valid index offset the blocks and index are one field.
- Tombstone (.tombstone) and WAL (.wal) files are not parsed.

### Parquet

Specification: [Apache Parquet format](https://github.com/apache/parquet-format), [parquet.thrift](https://github.com/apache/parquet-format/blob/master/src/main/thrift/parquet.thrift), [Encodings](https://github.com/apache/parquet-format/blob/master/Encodings.md), [Modular encryption](https://github.com/apache/parquet-format/blob/master/Encryption.md), [Thrift compact protocol](https://github.com/apache/thrift/blob/master/doc/specs/thrift-compact-protocol.md)

Mapped structures:
- `PAR1` or `PARE` at both ends, the footer length, and data after the closing magic
- FileMetaData field by field in the Thrift compact protocol: schema with logical types, row groups, column chunks, codecs, encodings, statistics shown in the type of the column, key-value metadata, column orders
- Pages found through the footer: page headers (version 1 and 2, dictionary), CRC-32, repetition and definition levels
- Values of uncompressed pages: PLAIN, dictionary indexes with their entries, BYTE_STREAM_SPLIT, RLE booleans, the header of DELTA_BINARY_PACKED; other encodings and compressed pages are one field
- Column index, offset index and Bloom filter; the copy of the column metadata that old writers put behind a chunk
- Encryption: FileCryptoMetaData, encrypted modules (length, nonce, ciphertext, tag), signature of a readable footer
- Checks: offsets and sizes in range, value counts and sizes of pages against the footer, page index against pages, smallest value above the largest, number of columns and rows, required fields that are missing, dictionary numbers past the last entry
- Without a usable footer the pages are walked from offset 4
- Caps: 4,000 pages, 100 values per page and 8,000 per file, 1,500 column chunks and 2,000 schema elements shown one by one; the rest is grouped with its count

### GGUF

Specification: [GGUF](https://github.com/ggml-org/ggml/blob/master/docs/gguf.md), [gguf.cpp](https://github.com/ggml-org/llama.cpp/blob/master/ggml/src/gguf.cpp) (the reader), [ggml.h](https://github.com/ggml-org/llama.cpp/blob/master/ggml/include/ggml.h) (tensor types), [ggml-common.h](https://github.com/ggml-org/llama.cpp/blob/master/ggml/src/ggml-common.h) (block layouts), [llama.h](https://github.com/ggml-org/llama.cpp/blob/master/include/llama.h) (file types)

Mapped structures:
- Header: magic, version with the byte order, tensor count, metadata count. Version 1 has 32-bit counts, lengths and dimensions
- Metadata: key, value type and value for all 13 types, arrays with element type and count; `general.file_type` and token types in words
- Tensor records: name, dimensions, type by name (F32, Q4_K, Q8_0, IQ and TQ types…), offset
- Padding up to `general.alignment`, 32 when missing
- Tensor data: one field for each tensor, with the first values of number types

Checks: the version is known, types exist, keys and tensor names are not repeated and hold no zero byte, no key is empty, the alignment is usable, a row is a whole number of blocks, each offset is the padded sum of the sizes before it, the data ends inside the file.

Limits: 4,000 metadata pairs, 40 strings of an array, 2,000 tensor records and 5,000 tensors get their own fields; the rest are grouped and a field says how many. Quantized blocks are sized, not decoded. A model split into parts is read one part at a time. Files up to 512 MB open in the page; the start of a larger one shows all metadata.

### Safetensors

Specification: [Safetensors, Format](https://github.com/huggingface/safetensors#format), [tensor.rs](https://github.com/huggingface/safetensors/blob/main/safetensors/src/tensor.rs) (the reader)

Mapped structures:
- Header length: 64-bit little-endian
- Header: the JSON text member by member, `__metadata__` with its strings, the spaces that pad it
- Tensor data: one field for each tensor in the order of the offsets, with type, shape and first values

Checks: the length fits in the file and is at most 100 MB, the header is valid UTF-8 and complete JSON, types are known, shape × type gives the size between the offsets, the tensors follow each other without holes or overlaps, the last one ends where the file ends, no name is repeated.

Limits: 5,000 header members and 10,000 tensors get their own fields; the rest are grouped and a field says how many. Models split over several files are read one file at a time; the `.index.json` next to them is not read. Files up to 512 MB open in the page.

### PCAP / pcapng

Specification: [PCAP Capture File Format (draft-ietf-opsawg-pcap)](https://datatracker.ietf.org/doc/draft-ietf-opsawg-pcap/), [pcapng (draft-ietf-opsawg-pcapng)](https://datatracker.ietf.org/doc/draft-ietf-opsawg-pcapng/), [link types (draft-ietf-opsawg-pcaplinktype)](https://datatracker.ietf.org/doc/draft-ietf-opsawg-pcaplinktype/), [tcpdump.org link types](https://www.tcpdump.org/linktypes.html)

Mapped structures:
- pcap file header: magic number in both byte orders, for microseconds and nanoseconds, version, SnapLen, link type, FCS length
- Packet records: time, captured and original length; versions 2.0 to 2.3, whose two lengths may be swapped, are read like libpcap does
- pcapng blocks: Section Header, Interface Description, Enhanced, Simple and the obsolete Packet Block, Name Resolution, Interface Statistics, Decryption Secrets, Custom; other types by their length. Options by name with their values, time units from `if_tsresol` and `if_tsoffset`, sections in different byte orders
- Link layers: Ethernet with VLAN tags, BSD loopback, raw IP, Linux cooked capture v1 and v2; packets of other link types stay one field
- Inside packets: ARP, IPv4, IPv6 with extension headers, TCP, UDP, ICMP, ICMPv6, DNS with compressed names; other protocols by EtherType, protocol number or port
- Checks: lengths against the file, the block and SnapLen, both block lengths, interface ids, section length, fractions of a second; checksums of IPv4, TCP, UDP and ICMP, where a value left to the network card is told apart
- The first 1,000 packets or blocks are split into fields, those up to 20,000 have one line each, the rest is one field whose lengths are still checked; at most 10,000 options have fields

## Certificates & keys

### X.509 / PEM

Specifications: [RFC 5280 – X.509 certificate profile](https://www.rfc-editor.org/rfc/rfc5280), [RFC 7468 – PEM textual encodings](https://www.rfc-editor.org/rfc/rfc7468), [ITU-T X.690 – DER](https://www.itu.int/rec/T-REC-X.690), [RFC 5958 – PKCS#8 private keys](https://www.rfc-editor.org/rfc/rfc5958), [RFC 8017 – PKCS#1 RSAPrivateKey](https://www.rfc-editor.org/rfc/rfc8017), [RFC 5915 – ECPrivateKey](https://www.rfc-editor.org/rfc/rfc5915), [RFC 8410 – Ed25519, Ed448, X25519 and X448 keys](https://www.rfc-editor.org/rfc/rfc8410), [RFC 8018 – PKCS#5 / PBES2](https://www.rfc-editor.org/rfc/rfc8018), [RFC 1421 – Proc-Type / DEK-Info headers](https://www.rfc-editor.org/rfc/rfc1421)

Mapped structures:
- PEM blocks (any label except OpenPGP armour, up to 1,000 per file, so chains, key + certificate files and CA bundles): BEGIN and END lines, base64 body; each DER field is mapped back to the base64 characters that carry it
- Text and blank lines before, between and after the blocks, which readers ignore (RFC 7468); text before the first BEGIN line does not hide the file
- Bytes after the first DER element of a block: the OpenSSL trust settings of a TRUSTED CERTIFICATE, otherwise trailing data
- PEM summary per block: key type and size (RSA modulus bits, EC curve, Ed25519...), signature algorithm and hash, cipher and KDF of an encrypted key
- Binary DER certificates (v1 to v3), certificate requests and public keys, mapped byte for byte, with trailing data after the outer SEQUENCE
- Certificate: version, serial number, signature algorithm (both copies), issuer and subject attributes, validity (UTCTime/GeneralizedTime decoded), SubjectPublicKeyInfo (RSA modulus and exponent opened), signature value
- Extensions with decoded values: Subject/Issuer alternative name, Key usage bits, Basic constraints, Extended key usage, Subject and Authority key identifiers; others walked as generic DER; critical flag shown
- Other PEM objects (private keys, PKCS#8, encrypted PKCS#8 with PBES2/PBKDF2/scrypt, CSRs) as a generic ASN.1 walk with OIDs named
- Legacy OpenSSL encrypted keys: Proc-Type and DEK-Info headers

Limits:
- The signature is not verified and the validity dates are not compared with the current time.
- Legacy (DEK-Info) encrypted keys are not decrypted; the base64 body is one field.
- PEM after other text is recognised when the BEGIN line is in the first 8 KiB, its label is a known one and the file ends with an END line or inside a base64 body.
- PEM blocks after the first 1,000 are one field and are not checked.
- OpenSSH private keys use their own binary layout; the base64 body is one field.
- Binary DER private keys and CRLs are not recognised; v1 certificates, requests and public keys only when the DER fills the file; a single DER element is read per file.
- ASN.1 nesting deeper than 40 levels, length fields longer than 4 bytes and indefinite (BER) lengths are rejected.
- Long strings are shown up to 200 characters (BMPString 100) and long byte values up to 32 bytes.

## 3D models

### OBJ

Specification: [Wavefront OBJ](https://paulbourke.net/dataformats/obj/)

Mapped structures:
- Every line: comments, v, vt, vn, vp (numbered), f, l, p (numbered faces), o and g (each object or group is its own region), s, mtllib, usemtl; the other statements of the format, such as curves and surfaces, under one common name; a statement continued with a backslash is one field; a comment that ends a statement (a # at the start of a word) is not part of its values, except where the rest of the line is a name (o, g, usemtl, mtllib, usemap, maplib, shadow_obj, trace_obj) or a command (call, csh): there the # stays, as in the readers of Blender and three.js for the first four
- Detection: the first 4 KiB must hold only OBJ statements, or the extensions vw (skin weights) and t (OpenSubdiv tags), and at least one v; when they hold only comments, the first 64 KiB

Limits:
- At most 20 000 lines are mapped one by one; the rest is one field.
- The .mtl material file is separate and not read.

### glTF

Specification: [glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html), [glTF 1.0](https://github.com/KhronosGroup/glTF/tree/main/specification/1.0) and its binary container [KHR_binary_glTF](https://github.com/KhronosGroup/glTF/tree/main/extensions/1.0/Khronos/KHR_binary_glTF)

Mapped structures:
- GLB header: magic, version, length
- Chunks: length, type (JSON, BIN), data
- JSON: one field per top-level member, with item counts and the asset fields; the same for a JSON .gltf file, told by a version in its top-level asset member within the first 16 MiB
- BIN: every buffer view of buffer 0, named by the mesh attributes and indices whose accessors read it; uncovered bytes as buffer data
- Float accessors in the BIN chunk, sparse values included: a NaN or an infinity, which glTF 2.0 forbids in vertex attributes, morph targets, inverse bind matrices of the joints and animation data, is a warning on the buffer view, with the accessor and the offset of its first bad value
- Marked as errors: a length too small to hold a chunk, a chunk that runs past the GLB, a first chunk that is not JSON, JSON that does not parse as an object or has no asset.version; as a warning: a chunk length that is not a multiple of 4
- glTF 1.0: container version 1 with total length, content length, content format 0 (JSON), the JSON content and the binary body; members with their count and IDs, among them techniques, programs and GLSL shaders; buffer views of the buffer `binary_glTF` named by what reads them
- glTF 1.0 errors: a content length of 0 or past the end, another content format, JSON that does not parse, or an asset without a version; as a warning: a body that does not start at a multiple of 4

Limits:
- Accessor values are checked for NaN and infinity but not shown, apart from the first vertex in the read-order tour; glTF 1.0, which has no such rule, is not checked; external and base64 buffers of a .gltf are not read.

### FBX

Specification: none published; [Blender's description of the binary format](https://code.blender.org/2013/08/fbx-binary-file-format-specification/); for the text form, the reader in [ufbx](https://github.com/ufbx/ufbx)

Mapped structures:
- Header: magic, a byte that is normally 1A, the byte order flag (0 little-endian, 1 big-endian), version
- Node records: end offset, property count, property list length, name length, name (32-bit fields before 7500, 64-bit from 7500)
- Properties: Y, C, Z, I, F, D, L values (a C byte is shown as a bool or as its letter); S strings (name::class joins shown); R raw data; f, d, l, i, b arrays with count, encoding and compressed length
- A NaN or an infinity in a geometry or transform array (Vertices, Normals, UV, Matrix, Weights and others, stored, zlib or, before version 7000, one property per value) or in a translation, rotation or scaling property is a warning; the array names the index of its first bad value
- Child lists and their null records; top-level nodes and their children as regions
- Footer
- Text (ASCII) FBX: every statement (`Name: values`), block and its closing brace, comment and blank run, with arrays (`*N { a: … }`), objects, connections, vertices and polygons counted; versions 6 (Properties60, Connect by name) and 7 (Properties70, C by ID)
- Text form detection: a first comment `; FBX N.N.N project file`, or `FBXHeaderExtension: {` as the first statement within the first 64 KiB
- Text form errors: a block, string or array still open at the end of the file, text that is no statement, a stray brace; as a warning: an array whose count differs from its `*N`

Limits:
- Values of zlib arrays of the binary form are not shown; the arrays named above are inflated only to check them, up to 64 MiB per file. The text form is not checked for NaN.
- The text form has no closing record, so a file cut exactly between two top-level blocks, or in a comment there, is not reported as cut. A text file that starts with a byte order mark is not recognised, and the first 50 000 statements, comments and blank runs are mapped one by one.
- At most 50 000 nodes, 10 000 properties per node and 32 levels are mapped.

### Blender

Specification: [Blender developer docs: blend file](https://developer.blender.org/docs/features/core/blend_file/)

Mapped structures:
- Header: magic, pointer size and byte order (12-byte) or header size, format version and version (17-byte)
- Block headers: code, length, old address, SDNA index (with the struct name; 0 marks raw data and gets no name), count; 20, 24 or 32 bytes
- Block data named by struct type; datablocks grouped under their ID name, DATA blocks under their owner
- DNA1: names, types, type lengths and structs decoded to find struct names and the ID.name offset; REND frame range and scene, TEST thumbnail size

Limits:
- A zstd-compressed file is decompressed first, up to 64 MiB, and offsets count in the result. A gzip-compressed one opens as gzip; Open in its Contents tab shows the Blender file.
- Struct fields inside blocks are not mapped one by one; at most 50 000 blocks.

### 3DS

Specification: none published by Autodesk; [3DS chunk reference](https://en.wikipedia.org/wiki/.3ds), [3D Studio File Format Information](https://files.scene.org/view/resources/code/docs/3dsinfo.txt) (community notes: mesh version, camera bank in degrees), [3D-Studio File Format](https://www.cis.temple.edu/~latecki/Courses/CIS601-03/Lectures/Matlab/3d/DOC/3ds-fileformat.rtf) (community notes with reader code: camera lens in mm)

Mapped structures:
- Every chunk: ID with its name, length
- Version and mesh version, master scale
- Materials: name, ambient, diffuse and specular colours (24-bit and float), percentages, texture map names
- Objects: name, triangle mesh with vertices, texture coordinates, faces with flags, face material groups, smoothing groups, local matrix
- A NaN or an infinity in a vertex, texture coordinate, matrix, scale, percentage, float colour, light or camera is a warning
- Bytes after the end of the main chunk as trailing data

Limits:
- Keyframer chunks are mapped as chunks without decoding their tracks.
- At most 50 000 chunks and 10 000 list items per chunk are mapped one by one.

### Granny 3D

Specification: none published by RAD Game Tools; layout from [LSLib](https://github.com/Norbyte/lslib/blob/master/LSLib/Granny/GR2/Format.cs), names of the compression methods from [opengr2](https://github.com/arves100/opengr2/blob/HEAD/libopengrn/compression.h)

Mapped structures:
- Magic block: the 16-byte signature (byte order and pointer size), headers size, header format, reserved
- File header (version 6 or 7): version, file size, CRC-32 (checked over the bytes after the header), section header offset and count, root type and root object references, tag, extra tags, string table CRC
- Section headers: compression, data offset and sizes, alignment, Oodle stops, relocation and marshalling offsets and counts
- Section data; relocations (slot offset, target section and offset) and mixed-marshalling entries of uncompressed sections; for compressed sections each table is one block (BitKnit2: a uint32 size and the compressed table)

Limits:
- Oodle and BitKnit sections and their tables are not decompressed; at most 10 000 entries per table are mapped one by one, and objects are not decoded from their type descriptors.

### STL

Specification: [The StL Format](http://www.fabbers.com/tech/STL_Format) (after the StereoLithography Interface Specification, 3D Systems, 1989), [model/stl at IANA](https://www.iana.org/assignments/media-types/model/stl), [Library of Congress, STL binary](https://www.loc.gov/preservation/digital/formats/fdd/fdd000505.shtml)

Mapped structures:
- Binary: 80-byte header, triangle count, then for each triangle the normal, three vertices and the attribute word
- Colour extensions: `COLOR=` and `,MATERIAL=` of Materialise Magics in the header, 15-bit colours in the attribute word by the Magics or the VisCAM/SolidView convention
- ASCII: one field per statement, several solids, any line ends, several statements on one line
- Bounding box and triangle count over the whole model

Checks: file size against 84 + 50 × count, each normal against the vertex order and for length 1, unusable numbers, triangles that are one point, three vertices per facet, a missing endsolid. A normal of 0, 0, 0 is accepted.

Limits:
- STL has no signature. Binary files are recognised by their size, or by normals that fit their vertices when the size does not fit.
- The first 5,000 triangles (35,000 lines of text) have fields of their own; the rest is one field, but is still counted and checked, up to 5 million binary triangles or 64 MiB of text.
- Whether the surface is closed, and whether triangles overlap, is not checked. Units are not stored in the format.

## Game data

### Doom WAD

Specification: [The Unofficial Doom Specs, v1.666 (Matthew S Fell)](https://www.gamers.org/dhs/helpdocs/dmsp1666.html), [WAD](https://doomwiki.org/wiki/WAD), [Thing](https://doomwiki.org/wiki/Thing), [Linedef](https://doomwiki.org/wiki/Linedef), [PLAYPAL](https://doomwiki.org/wiki/PLAYPAL) (Doom Wiki). WAD is community-documented: id Software published the engine source but no formal file specification.

Mapped structures:
- 12-byte header: identification `IWAD` (internal, complete game data) or `PWAD` (patch), lump count, directory offset (little-endian 32-bit)
- Directory: 16-byte entries of lump offset, lump size and 8-byte NUL-padded name; size-0 entries named as markers (`MAP01`, `E1M1`, `S_START`, `S_END`); offsets and sizes past the end of the file are flagged, and so is a lump that starts inside the header; a WAD whose directory lies past the end of the file is still recognised and reported as cut (up to 65 536 lumps and a directory offset below 512 MB)
- One group per lump, named after the lump
- THINGS (10-byte records): position, angle, type (player and deathmatch starts named), flags as bits (skill levels, ambush, multiplayer only, Boom and MBF bits)
- LINEDEFS (14-byte records): start and end vertex (a number past the map's VERTEXES is an error), flags as bits (impassable, two-sided, unpegged, secret, automap bits), special, sector tag, right and left sidedef
- SIDEDEFS (30 bytes): texture offsets, upper, lower and middle texture names, sector; VERTEXES (4 bytes): X, Y; SECTORS (26 bytes): floor and ceiling heights and flats, light level, special, tag
- PLAYPAL: the first colour as RGB, the rest as palette data
- Other lumps as one data field; bytes no entry points to as unreferenced, bytes after the last part as trailing data

Limits:
- Graphics, sounds, the node lumps (SEGS, SSECTORS, NODES, REJECT, BLOCKMAP) and other lumps are not decoded.
- Hexen-format maps (a BEHAVIOR lump in the directory) use longer THINGS and LINEDEFS records; those lumps are shown as data.
- At most 20 000 directory entries, 2 000 records per lump and 100 000 record fields per file are mapped one by one, and only mapped linedefs have their vertices checked; lumps that overlap the header, the directory or an earlier lump are mapped once.

### Quake PAK

Specification: no official document; the format is defined by id Software's released source code: [Quake `common.c`](https://github.com/id-Software/Quake/blob/master/WinQuake/common.c) (`dpackheader_t`, `dpackfile_t`, `COM_LoadPackFile`) and [Quake II `qcommon/files.c`](https://github.com/id-Software/Quake-2/blob/master/qcommon/files.c), with [`qfiles.h`](https://github.com/id-Software/Quake-2/blob/master/qcommon/qfiles.h) for the structures

- 12-byte header: magic PACK, directory offset and directory length (32-bit little-endian); the length shown with its entry count (length / 64); a length that is not a multiple of 64 or a directory past the end of the file is marked
- Directory: one 64-byte entry per file, each as its 56-byte NUL-padded path, offset and size; offsets and sizes past the end of the file are marked
- Files: one group per file, named by its path, with its bytes as one field and a quoted preview when the file is printable text
- Works with the directory at the end (as the id tools write it) or anywhere after the header; a PAK whose directory lies past the end of the file is still recognised and reported as cut (up to 65 536 entries and a directory offset below 512 MB), except when the offset reads as a Git pack's big-endian version 2 or 3
- Bytes no entry points to are mapped as unreferenced; bytes after the last file and the directory as trailing data

Limits:
- The directory is mapped entry by entry for the first 20 000 entries; the rest is one field.
- Overlapping files are shown once, at the first offset.
- File contents (BSP maps, MDL models, WAV sounds) are not parsed; the matching format pages decode them on their own.
- Daikatana's 72-byte compressed PACK entries and SiN's SPAK are not read.

### Heaps PAK

Specification: [hxd/fmt/pak/Reader.hx](https://github.com/HeapsIO/heaps/blob/master/hxd/fmt/pak/Reader.hx), [hxd/fmt/pak/Writer.hx](https://github.com/HeapsIO/heaps/blob/master/hxd/fmt/pak/Writer.hx) and [hxd/fmt/pak/Build.hx](https://github.com/HeapsIO/heaps/blob/master/hxd/fmt/pak/Build.hx) (Heaps engine source, MIT); the format has no separate written specification, so this layout is taken from that reader and writer code.

- 12-byte header, little-endian: "PAK", version byte (0), header size (bytes up to the first data byte, counting the 12 header bytes, the tree, alignment padding and the DATA marker), data size
- File tree, depth first from an unnamed root directory: 1-byte name length, UTF-8 name, flags byte (bits: 0 directory, 1 64-bit position); directories hold a 32-bit child count and their children, files a data position (32-bit integer, or a 64-bit double when bit 1 is set), a size and an Adler-32 checksum checked against the bytes; each entry is a group named by its full path
- Alignment padding before the DATA marker, then the 4-byte "DATA" marker
- File data: each file's bytes at header size + position, named by its path; zero padding between files when the pak was built with alignment, other unreferenced bytes as such; bytes after the data size as trailing data

Limits:
- The tree is mapped entry by entry for the first 5 000 entries; the rest is one field.
- Child counts are clamped to what fits in the header; positions or sizes past the data area are flagged.
- Files that share bytes (the builder deduplicates identical files) are shown once, at the first entry; diff paks, whose positions are entry indexes, are not told apart.

### Gran Turismo VOL

Specification: no official specification; the layout is community-documented. Sources: the [Kaitai Struct format gallery description of the GTFS volume](https://formats.kaitai.io/gran_turismo_vol/), [GTVolTools](https://github.com/adeyblue/GTVolTools) (timestamp, flags and directory index) and [Wikidata Q32096599](https://www.wikidata.org/wiki/Q32096599). The layout is that of GT2.VOL, the single volume of Gran Turismo 2 on the original PlayStation. Field meanings these sources do not give are named Unknown.

Mapped structures:
- Header: `GTFS` plus four zero bytes, offset count, entry count, reserved zero word
- Offset table: 32-bit offsets, bits 11-31 a 2048-byte block address and bits 0-10 the padding after the data (size = next offset with the low bits cleared − this stored offset); offset 0 is the header block, offset 1 the directory, the last one the end of the volume
- Directory at offset 1: 32-byte entries with timestamp (shown as Unix seconds), offset index, flags (bit 0 directory, bit 7 last entry, bits 1-6 Unknown) and a 25-byte zero-padded name
- One region per file entry, then zero padding up to the next block; bytes after the end-of-volume offset are trailing data

Limits:
- At most 20 000 directory entries are mapped.
- The directory is read as the flat list the entry count gives; sub-directory listings and the game's own compressed files inside the volume are not decoded.
- Gran Turismo 3 and later use other volume layouts (GT3 uses RoFS) and are not recognised.

### Saints Row 2 VPP_PC

Specification: no official specification; Volition never published version 4. Sources: [ASM and VPP file formats](https://saintsrowmods.com/forum/threads/asm-and-vpp-file-formats.8448) (Saints Row Mods forum, a Volition developer's description of the packfile header and entry), [Saints Row 2 VPP_PC](https://formats.kaitai.io/saints_row_2_vpp_pc/) (Kaitai Struct format gallery, community spec), [Gibbed.Volition PackageFileV4.cs](https://github.com/gibbed/Gibbed.Volition/blob/HEAD/projects/Gibbed.Volition.FileFormats/PackageFileV4.cs) (rounding of the blocks to 2048 bytes), [Volition VPP notes](https://saintsrowmods2.github.io/volition-docs/SRTT/formats/vpp) (later packfile versions)

- Header (0x000-0x17B, padded with zeros to 2048 bytes): magic 0x51890ACE (CE 0A 89 51), version 4, 65-byte short name, 256-byte path name, 3 bytes of alignment, flags (bit 0 compressed, bit 1 condensed), an unknown word, file count, package size, directory size, file names size, extensions size, uncompressed data size, compressed data size (0xFFFFFFFF when stored) and three unknown words
- Directory at 0x800: one 28-byte entry per file with its name offset and extension offset (each showing the string it points to), an unknown word, data offset from the start of the data block, size, compressed size and the run-time package pointer (0 on disk)
- File names and extensions: two pools of NUL-terminated strings, each starting on the next 2048-byte boundary; entries can share an extension
- Data block on the next 2048-byte boundary: one field per stored file, named by its file name, with the bytes between files as padding; with flag bits 0 and 1 both set the data is one zlib stream field, with only bit 0 set each file is its own zlib stream
- Padding after each block up to the next 2048-byte boundary; bytes past the package size in the header are trailing data

Limits:
- Undocumented header words and the third directory word are named Unknown.
- Compressed data is mapped as one field and not decompressed; per-file compressed sizes are shown but not used to split the stream.
- Directory entries and pool strings are mapped one by one for the first 20 000; the rest is one field.

### Allegro DAT

Specification: [Allegro 4 documentation, "Datafile format"](https://liballeg.org/stabledocs/en/datafile.html), [Allegro 4 datafile API](https://liballeg.org/stabledocs/en/alleg012.html), [Allegro 4.4 source: src/datafile.c and src/lzss.c](https://github.com/liballeg/allegro5/tree/4.4/src). The format is defined by the Allegro library's own documentation and source; there is no separate standard.

Mapped structures:
- Packfile magic: `slh.` (stored) or `slh!` (everything after it is one LZSS stream, shown as one field)
- `ALL.` datafile magic and the 32-bit big-endian object count
- Property chunks: `prop`, 4-character property type (NAME, ORIG, DATE, XPOS, YPOS, ...), 32-bit size, text value
- Objects: 4-character type (DATA, FILE, FONT, BMP, RLE, CMP, XCMP, PAL, SAMP, MIDI, PAT, FLIC, info), compressed size, uncompressed size (negative: the object alone is LZSS-packed), data
- FILE objects: a nested datafile with no magic of its own (its data starts with the object count), mapped recursively up to 8 levels
- BMP objects: colour depth (8, 15, 16, 24, 32; -32 for 32-bit with alpha), width, height, pixels
- Bytes after the last object as trailing data

Limits:
- LZSS-packed files and individually packed objects are not decompressed; their payload is one field.
- At most 5 000 objects per datafile are mapped one by one; the rest is one field.
- Only the BMP header is decoded; FONT, RLE, PAL, SAMP, MIDI and other object bodies are one field each.
- Allegro 5 does not use this format; its data files are plain files or PhysicsFS archives.

### Quake II MD2

Specification: no separate document; the layout is defined by id Software's released Quake II source code, [qcommon/qfiles.h](https://github.com/id-Software/Quake-2/blob/master/qcommon/qfiles.h) (`dmdl_t`, `dstvert_t`, `dtriangle_t`, `daliasframe_t`, `dtrivertx_t`), with the reader in [ref_gl/gl_model.c](https://github.com/id-Software/Quake-2/blob/master/ref_gl/gl_model.c) and the GL command drawing in [ref_gl/gl_mesh.c](https://github.com/id-Software/Quake-2/blob/master/ref_gl/gl_mesh.c)

Mapped structures:
- 68-byte header: magic `IDP2`, version 8, skin width and height, frame size, counts of skins, vertices, texture coordinates, triangles, GL command words and frames, the five lump offsets and the end offset, all little-endian 32-bit
- Skins: 64-byte NUL-padded paths
- Texture coordinates: s and t as signed 16-bit skin pixels, with the 0-1 value (divided by the skin size)
- Triangles: three 16-bit vertex indexes and three 16-bit texture coordinate indexes, checked against the counts
- Frames, one group each named by the frame: scale and translate (three 32-bit floats each), 16-byte name, and every vertex as x, y, z bytes and a normal index, with the decoded position byte × scale + translate
- GL commands: each signed count (positive triangle strip, negative triangle fan), its s, t float and vertex index triples, and the 0 terminator
- A NaN or an infinity in the scale or translate of a frame or in the s, t of a GL command is a warning
- Bytes no offset points to, and bytes after the end offset as trailing data

Limits:
- The 162-entry normal table is not part of the file, so normals are shown as indexes.
- Skin images are separate files and are not loaded.
- Only the first 10 000 rows of each table and 10 000 frames are mapped one by one.

### Quake MDL

Specification: no official document; the format is defined by id Software's released source code: [Quake `modelgen.h`](https://github.com/id-Software/Quake/blob/master/WinQuake/modelgen.h) (`mdl_t`, `stvert_t`, `dtriangle_t`, `trivertx_t`, `daliasframe_t`, `daliasgroup_t`, `daliasskingroup_t`), the loader in [`model.c`](https://github.com/id-Software/Quake/blob/master/WinQuake/model.c) (`Mod_LoadAliasModel`) and the effect flags in [`model.h`](https://github.com/id-Software/Quake/blob/master/WinQuake/model.h) (`EF_ROCKET` … `EF_TRACER3`); community write-up: David Henry, [MD2/MDL file format specifications](http://tfc.duke.free.fr/coding/mdl-specs-en.html)

- 84-byte header: magic IDPO, version (marked when not 6), scale and origin (three floats each), bounding radius and eye position in Quake units, skin count, skin width and height in pixels, vertex, triangle and frame counts (negative counts marked), sync type (0 synchronized, 1 random), flags with their eight effect bits named, and the size float
- Skins: type, then for a single skin its pixels (one palette index byte per pixel); for a skin group the image count, one end time per image in seconds and each image's pixels
- Texture coordinates: per vertex the on-seam flag and s and t in pixels
- Triangles: per triangle the faces-front flag and its three vertex indexes; an index outside the vertex count is marked
- Frames: one group per frame; a single frame as its bounding box, 16-byte name and vertices; a frame group as its pose count, bounding box, end times and one group per pose; each vertex shown packed and decoded to Quake units with its normal index
- A NaN or an infinity in the scale, origin, bounding radius, eye position, size or a group end time is a warning
- Bytes after the last frame are mapped as trailing data

Limits:
- Texture coordinates, triangles and each frame's vertices are mapped row by row for the first 4096 rows; the rest of a table is one field.
- Skin pixels are one field; the palette (gfx/palette.lmp) is not in the file, so colours are not shown.
- Quake II MD2 (IDP2), Hexen II (RAPO) and Half-Life ([IDST](https://github.com/ValveSoftware/halflife/blob/master/utils/studiomdl/studiomdl.h)) models are other formats and are not read here.

### Warcraft II PUD

Specification: no official specification; Blizzard never published one and the format is community-documented. Sources used: Daniel Lemberg's [PUD file format description](http://web.archive.org/web/20191231002028/http://cade.datamax.bg/war2x/pudspec.html) (archived copy; section list, OWNR, SIDE, ERA and UNIT values) and the open-source [Wargus `pud.cpp`](https://github.com/Wargus/wargus/blob/master/pud.cpp) converter, which reads TYPE, OWNR, SIDE, ERA/ERAX, DIM and UNIT and stores gold and oil as the unit value times 2500

- Sections: one group per section, named by its 4-character name, with the name and its 32-bit little-endian length; a length past the end of the file is marked
- TYPE: the 10-byte `WAR2 MAP` text, two undocumented bytes (named Unknown) and the 32-bit ID tag that multiplayer games compare
- VER: 17 for Warcraft II, 19 for Beyond the Dark Portal; DESC: the 32-byte NUL-padded description
- OWNR and SIDE: one byte per player slot (players 1-8, unused 9-15, neutral), shown as controller and race
- ERA / ERAX: the tileset (forest, winter, wasteland, swamp); DIM: width and height in tiles
- MTXM: the tile map as one field with its tile count; the lengths of MTXM, SQM, REGM and OILM are checked against the size in DIM
- UNIT: 8-byte records of position, type, owner and value; gold mines, oil patches and oil wells (0x56, 0x57) show their resources (value × 2500), other units passive or active; a position outside the map is a warning
- Other sections (UDTA, ALOW, UGRD, SGLD, SLBR, SOIL, AIPL, SQM, OILM, REGM) are one field each; bytes that do not start with a section name are trailing data

Limits:
- The first 2 000 units are mapped one by one; the rest is one field.
- Unit types are named only for footman, grunt, peasant, peon, gold mine, oil patch and the two start locations; others show their number.
- Tile numbers, movement and action maps, unit stats and upgrades are not decoded.

### Minecraft NBT

Specification: no official document from Mojang; the format is community-documented: [NBT format on the Minecraft Wiki](https://minecraft.wiki/w/NBT_format) and Markus Persson's original [NBT specification](https://web.archive.org/web/20110723210920/http://www.minecraft.net/docs/NBT.txt) (2011), extended since with TAG_Int_Array (11) and TAG_Long_Array (12)

- Root: one named tag, normally TAG_Compound (10); type byte, unsigned 16-bit name length and the name; big-endian and modified UTF-8 in Java edition, little-endian and UTF-8 in Bedrock edition
- Bedrock edition: `.mcstructure` files, and `level.dat` with its 8-byte header (version, length of the NBT data); a length that differs from the data is a warning, one past the end of the file an error
- Every tag as its own group, named by its path (`Data.Pos`, `Data.Inventory[0].id`); an unnamed root shows as Root
- Scalars: Byte, Short, Int, Long, Float and Double shown as signed values
- Strings: 16-bit length and the quoted text, decoded from modified UTF-8 (C0 80 as NUL, surrogate pairs as one character); arrays (Byte, Int, Long): signed 32-bit count and the first 16 values
- Lists: element type and count, scalar elements one by one (first 256), string, list and compound elements recursively with `[i]` paths; compounds end with their TAG_End byte
- Unknown tag types, negative counts and nesting deeper than 512 levels are marked; a file cut inside a tag is marked short; bytes after the root are trailing data
- A file starting 1F 8B opens as gzip; Open in its Contents tab shows the NBT inside

Limits:
- The map covers uncompressed NBT only; a file that is one bare zlib stream must be decompressed first. The varint NBT of the Bedrock network protocol is not read.
- Little-endian NBT is recognised only with a TAG_Compound root and at least one whole named tag in it. In a file with several roots in a row the first one is mapped and the rest is trailing data.
- Region files have a section of their own: [Minecraft region](#minecraft-region).
- A lone surrogate in modified UTF-8 shows as one replacement character.

### Minecraft region

Specification: no official document from Mojang; community-documented: [Region file format](https://minecraft.wiki/w/Region_file_format) and [Anvil file format](https://minecraft.wiki/w/Anvil_file_format) on the Minecraft Wiki

- Location table, the first 4096 bytes: 1024 big-endian entries, each a 3-byte sector offset and a 1-byte sector count, named by chunk x and z; runs of zero entries as one field
- Timestamp table, the next 4096 bytes: seconds since 1970 per chunk
- Each chunk: 32-bit length, compression byte (1 gzip, 2 zlib, 3 uncompressed, 4 LZ4, 127 custom with its name, 128 added for data in a .mcc file), the data and the padding up to the end of its last sector
- zlib chunks: header, deflate stream, Adler-32 checked against the inflated data; xPos and zPos when they agree with the chunk's place in the table
- Sectors that no entry points to, and the bytes after the last whole sector
- Detection, as there is no magic: more than 8 KiB, at least one chunk whose length fits its sectors and whose data starts as its compression byte says, and no more wrong or overlapping entries than right ones
- Verdicts: an entry that points past the end or into the tables, overlapping chunks, a wrong length or a checksum that does not match are errors; missing padding after the last chunk is a cut end; unused sectors are normal
- Contents tab: the chunks, such as `chunk 3, 2.nbt`

Limits:
- The NBT inside a chunk is not part of the map; Open in the Contents tab shows it as an NBT file of its own.
- At most 8 MiB of zlib data is inflated per file; the Adler-32 of later chunks shows "not checked". gzip and LZ4 chunks are checked by their first bytes only.
- A region file without any chunk, or cut before its first one, is not recognised.
- `.mcc` files are not recognised on their own.

### Heroes of Might and Magic BMP

Specification: no official specification; the format is community-documented. Sources used: the [fheroes2](https://github.com/ihhub/fheroes2) open-source engine, which reads the HEROES2.AGG archive, and the [Kaitai Struct format gallery entry](https://formats.kaitai.io/heroes_of_might_and_magic_bmp/) for the Heroes of Might and Magic BMP layout

Mapped structures:
- 6-byte header: magic `0x0021` (bytes `21 00`), width and height in pixels, all little-endian 16-bit
- Pixel data: width × height bytes, one row per field, top row first; fheroes2 reads each byte as a code: 1 is drawn white (index 11 of the game palette, KB.PAL, a separate entry in the same archive), 2 in the palette colour named by header byte 0, and every other value is transparent
- Bytes after width × height pixels as trailing data

Limits:
- The palette is not in the file, so pixels are shown as counts of white, black and transparent codes, not colours.
- Only the first 2 000 rows are mapped one by one; the rest is one field.
- The file is recognised only when its size is exactly 6 + width × height bytes, because the 2-byte magic alone is too weak.

### Dune II PAK

Specification: no official document; Westwood Studios never published the format. Community documentation used: [ModdingWiki: PAK Format (Westwood)](https://moddingwiki.shikadi.net/wiki/PAK_Format_(Westwood)) and the reader in [OpenDUNE `src/file.c`](https://github.com/OpenDUNE/OpenDUNE/blob/master/src/file.c), a reimplementation of the Dune II engine

Mapped structures:
- File table: per entry a 32-bit little-endian offset (shown with the file size, next offset minus this one) and a NUL-terminated DOS 8.3 name; names that are not 8.3, offsets past the end of the file, before the first file or going down are marked
- End of table: a 0 offset, or an offset equal to the archive size in writers that end the table that way
- Files: one field per stored file, named by its entry, running to the next start or the end of the archive; bytes between the table and the first file that no entry points to

Limits:
- There is no magic number: recognition needs the first offset to equal the table length, 8.3 names and ascending offsets inside the file, with the table at most 64 KiB.
- File contents (VOC, SHP, WSA, CPS and others) are shown as data, not parsed; entries sharing an offset are mapped once.

### Heroes of Might and Magic AGG

Spec: community-documented, no official specification. Sources: [fheroes2 engine source: AGG reader and name hash (agg_file.cpp)](https://github.com/ihhub/fheroes2/blob/master/src/engine/agg_file.cpp), [fheroes2 engine source: 15-byte name entry (agg_file.h)](https://github.com/ihhub/fheroes2/blob/master/src/engine/agg_file.h), [fheroes2 notes on the Heroes II and Heroes I data files](https://thaddeus002.github.io/fheroes2-WoT/infos/informations.html)

Maps:
- File count: 16-bit little-endian
- File table: one 12-byte entry per file: 32-bit name hash, checked against the hash of its name (name read backwards, upper-cased, hash rotated left by 5 then plus a running character sum plus the character), 32-bit offset, 32-bit size; offsets or sizes outside the data area are flagged
- File data: each file at its offset, named by its file name, stored uncompressed; bytes no entry points to are mapped as unused
- Name table: the last count × 15 bytes, one per file in table order: a 13-byte zero-ended DOS 8.3 name and 2 bytes named Unknown (undocumented, read as padding)

Limits:
- Only the Heroes II layout is read. Heroes I HEROES.AGG uses 14-byte entries whose fields the sources describe differently, so it is not recognised.
- Entries, files and names are mapped one by one up to 2 000 each; the rest of each part is one field.
- The name table is trusted only when the files fit before it or every name reads; otherwise the file is reported as cut and the files run to its end.
- Resources inside (ICN sprites, TIL tiles, palettes, 82M sounds, maps) are not parsed.

### Fallout DAT

Specification: none published by Interplay; the layout is community-documented: [DAT file formats (fodev.net, after Shadowbird's notes)](https://fodev.net/files/fo2/dat.html), [DAT file (The Vault, Fallout Wiki)](https://fallout.fandom.com/wiki/DAT_file)

Mapped structures:
- Header (big-endian): directory count, Unknown 1 (usually 0x0A, read as an allocation hint), Unknown 2 (0), timestamp (Unix time)
- Directory names: length byte and name for each directory, "." for the root
- Directory blocks: file count, Unknown 1 (usually 0x0A), Unknown 2 (0x10), timestamp, then per file: name length, name, attributes (storage mode bits: 0x10 one LZSS stream, 0x20 plain, 0x40 LZSS blocks), absolute offset (flagged when it points past the end), original size, packed size
- File data per file in offset order, named by its path; plain text shown, bytes no entry points to named, trailing bytes after the last file

Limits:
- LZSS data is one field per file and is not decompressed.
- Fallout 2 DAT (little-endian, zlib, file list at the end) is a different format.

### Fallout 2 DAT

Specification: community-documented, no official specification. Sources: [DAT file formats (fodev.net, after Shadowbird's notes)](https://fodev.net/files/fo2/dat.html), [Falltergeist DAT2 reader](https://github.com/falltergeist/falltergeist/tree/develop/src/Format/Dat) (open-source engine reimplementation), [RFC 1950: ZLIB Compressed Data Format](https://www.rfc-editor.org/rfc/rfc1950); also [DAT file format](https://falloutmods.fandom.com/wiki/DAT_file_format) (Fallout modding wiki, Fallout 2 section)

Mapped structures:
- Footer (last 8 bytes): tree size, counting the file count field, and archive size, checked against the file length; parsing starts here
- Directory tree (tree size + 8 bytes before the end): file count, then per entry the name length, the name (backslash path), the compressed flag (0 stored, 1 zlib), unpacked size, packed size and data offset; offsets whose data runs into the tree or past the end are marked
- File data from byte 0: stored files as one field each; zlib files as CMF and FLG bytes (method, window, level, dictionary bits; header check verified), the deflate data and the big-endian Adler-32
- Data bytes no entry points to are mapped as unreferenced data; tree bytes no entry uses as Unknown

Limits:
- Entries are mapped one by one up to 5 000; the rest of the tree is one field.
- Deflate data is not decompressed and the Adler-32 is not verified.
- A file whose footer does not give its length (cut or appended to) is shown as one data field and marked short.

### FTL DAT

Specification: no official specification; the layout is community-documented. Sources: [Slipstream Mod Manager](https://github.com/Vhati/Slipstream-Mod-Manager) (FTLDat reader and writer for the pre-1.6.1 archives), [ftl_dat in the Kaitai Struct format gallery](https://formats.kaitai.io/ftl_dat/)

- No magic number: the file is recognised by a slot count of 1 to 65 536 whose index fits the file, used offsets that point past the index, and a first entry with a printable path and data inside the file
- Index: the little-endian 32-bit slot count, then one 32-bit offset per slot, each showing the path of the entry it points to; 0 marks an empty slot; offsets inside the index or past the end of the file are marked
- Entries, one group per used slot: data size, path length, the path (forward slashes, no closing NUL byte) and the file data, uncompressed, with a text preview when it is printable
- Bytes no slot points to are mapped as unreferenced; bytes after the last file as trailing data

Limits:
- The index is mapped slot by slot for the first 20 000 slots, the rest as one field; at most 20 000 entries are mapped.
- Two slots that point at the same offset show one entry; overlapping entries are shown once, at the first offset.
- The FTL 1.6.1 package format (magic PKG and a newline byte, with hashes and compression) is a different layout and is not parsed here.

### RenderWare binary stream

Specification: no public specification; Criterion's RenderWare Graphics SDK documentation was never published openly. Layout from community documentation: [RenderWare binary stream file](https://gtamods.com/wiki/RenderWare_binary_stream_file), [List of RW sections](https://gtamods.com/wiki/List_of_RW_section_IDs), [Library ID stamp](https://gtamods.com/wiki/RenderWare#Version_Numbers), [Clump](https://gtamods.com/wiki/RpClump), [Frame List](https://gtamods.com/wiki/Frame_List_(RW_Section)), [Geometry](https://gtamods.com/wiki/RpGeometry), [Material](https://gtamods.com/wiki/RpMaterial), [Atomic](https://gtamods.com/wiki/Atomic_(RW_Section)), [Texture Dictionary](https://gtamods.com/wiki/Texture_Dictionary_(RW_Section)); cross-checked against the open-source reimplementation [librw](https://github.com/aap/librw)

Mapped structures:
- Every chunk: type with its name, body size (the 12-byte header not counted), library ID with the decoded version (3.x formula, or the pre-3.1.0.1 stamp shifted by 8) and build, and its bits; sizes past the parent chunk or the end of the file are marked
- Container chunks (Clump, Frame List, Geometry List, Geometry, Material List, Material, Texture, Atomic, Texture Dictionary, Texture Native, World, Extension and others) are walked recursively, one group per chunk
- Structs: Clump atomic, light and camera counts; frames with rotation matrix, position, parent and matrix flags; geometry count; geometry format flags as bits, triangle, vertex and morph target counts, lighting (before 3.4), prelit colours, UV sets, triangles and morph targets with bounding sphere, positions and normals; material list indices; material colour, textured flag and lighting; atomic frame and geometry index and flags; texture dictionary count and device ID
- A NaN or an infinity in a frame, bounding sphere, lighting value, texture coordinate, position or normal is a warning; an array names the offset of its first bad value
- String chunks as text; a chain of top-level chunks; bytes after the last chunk as trailing data

Limits:
- Plugin chunks (Bin Mesh, Skin, HAnim, Material Effects, Native Data and game-specific plugins) and Texture Native bodies are mapped as data, not decoded.
- Native (platform-specific) geometry stops after the counts.
- Chunks nested deeper than 32 levels are mapped as data.
