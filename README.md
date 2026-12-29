# File Anatomy

Every byte of a file format, visualised and explained.

File Anatomy maps each byte of a file to a named field (offset, size, decoded value and what the specification says about it) and, over time, will provide ready-to-use parsers in several languages, plus Kaitai Struct (`.ksy`) and ImHex (`.hexpat`) exports and an MCP server.

Built by [CycleChain](https://github.com/CycleChain). Site: [fileanatomy.com](https://fileanatomy.com).

## Status

Early preview, with a hand-written parser for every format below.

<details>
<summary><b>Supported formats (96)</b></summary>

| Format | Category | What is mapped |
|---|---|---|
| [PNG](SPEC.md#png) | Images | Signature, chunks with CRC-32 check, IHDR fields, text chunks. |
| [JPEG](SPEC.md#jpeg) | Images | Marker segments of a JPEG/JFIF file: SOI, APP0 JFIF header, APP1 Exif (TIFF IFDs with tag names and values, thumbnail), comments, quantization and Huffman tables, frame and scan headers, entropy-coded scan data with restart markers, EOI and trailing data. |
| [GIF](SPEC.md#gif) | Images | Blocks of a GIF87a/89a file: header, logical screen descriptor, global and local colour tables, graphic control, comment, plain text and application extensions (NETSCAPE loop count), image descriptors, LZW image data and the trailer. |
| [WebP](SPEC.md#webp) | Images | Google image format in a RIFF container: VP8 lossy or VP8L lossless data, with optional alpha, animation and metadata chunks. |
| [BMP](SPEC.md#bmp) | Images | Windows bitmap: a file header, a DIB header that names its version, an optional colour table and rows of pixels. |
| [ICO](SPEC.md#ico--cur) | Images | Windows icon or cursor: a directory of sizes, each pointing to a BMP-style image or a full PNG. |
| [SVG](SPEC.md#svg) | Images | XML prolog, root `<svg>` attributes (width, height, viewBox), every tag, text run and whitespace, one region per top-level element. |
| [TGA](SPEC.md#tga) | Images | Header, image ID, colour map, raw pixels or RLE packets, TGA 2.0 extension area and footer. |
| [DDS](SPEC.md#dds) | Images | Header, pixel format (FourCC, masks), caps, DX10 header with DXGI format, every mip level of every face and array slice. |
| [AVIF](SPEC.md#avif) | Images | ftyp brands, meta (pitm, iloc extents, infe items, ispe, pixi, av1C, colr, ipma), mdat with the AV1 image. |
| [HEIC](SPEC.md#heic) | Images | HEIF photo coded with HEVC: ftyp brands, items (tiles, grid, thumbnail, Exif, XMP), their references, properties (hvcC with its parameter sets, ispe, colr, irot, clap) and places, the NAL units of each image, Exif tags. |
| [DICOM](SPEC.md#dicom) | Images | Preamble, DICM prefix, File Meta Information, every data element (tag, VR, length, value) in explicit or implicit VR, sequences with undefined lengths, Pixel Data and encapsulated fragments. |
| [TIFF](SPEC.md#tiff) | Images | Byte order and 42, the IFD chain with named baseline, Exif and GPS tags, out-of-line values, pixel strips or tiles; raw Exif blobs too. |
| [PSD](SPEC.md#psd) | Images | Photoshop documents, PSD and PSB: header, colour table, named image resources, layer records with channels, blend modes, masks, Unicode names and groups, 16- and 32-bit layers, and the merged image with its PackBits rows and ZIP data checked. |
| [GIMP brush](SPEC.md#gimp-brush) | Images | Big-endian header, GIMP magic and spacing (version 2), UTF-8 brush name, greyscale or RGBA pixels, trailing data. |
| [ICC profile](SPEC.md#icc-profile) | Images | Colour profile: 128-byte header (version, device class, colour spaces, rendering intent, MD5 profile ID), tag table, typed tag data (mluc, desc, text, XYZ, curv, para, sf32), shared elements. |
| [NITF](SPEC.md#nitf) | Images | ASCII file header, security block, segment length table, image subheader fields, pixel data, text and DES segments. |
| [PCX](SPEC.md#pcx) | Images | 128-byte header with EGA palette, RLE scan lines, 256-colour VGA palette at the end. |
| [DCX](SPEC.md#dcx) | Images | Magic, page offset table ended by zero, one full PCX image per page. |
| [PIF](SPEC.md#pif) | Images | File header, information header, optional colour table, raw pixels or RLE packets, trailing data. |
| [PSX TIM](SPEC.md#psx-tim) | Images | Header with pixel mode flags, optional CLUT block of 16-bit colours, image block with its VRAM position and pixels. |
| [WMF](SPEC.md#wmf) | Images | Windows Metafile: optional Aldus placeable header with a checked checksum, META_HEADER, then GDI records named by function, with pens, brushes, shapes, text and embedded DIBs decoded. |
| [XWD](SPEC.md#xwd) | Images | Big-endian header, window name, colour map with DoRed/DoGreen/DoBlue flags, scan lines or XYPixmap bit planes, trailing data. |
| [WAV](SPEC.md#wav) | Audio | Uncompressed audio in a RIFF container: a fmt chunk describing the samples, then a data chunk, plus optional metadata chunks. |
| [RF64 / BW64](SPEC.md#rf64--bw64) | Audio | WAV for recordings over 4 GiB: a ds64 chunk with the 64-bit sizes, then the chunks of WAV; bext broadcast details, chna track IDs, axml text. |
| [AIFF](SPEC.md#aiff) | Audio | Big-endian FORM container, AIFF and AIFF-C: COMM with the 80-bit sample rate and compression type, SSND sound data, markers, loops, comments and text. |
| [CAF](SPEC.md#caf) | Audio | Core Audio Format: chunks with 64-bit sizes, the format description, packet table, magic cookie of AAC and ALAC, channel layout, information strings, markers, regions, audio data. |
| [FLAC](SPEC.md#flac) | Audio | Lossless audio: metadata blocks (STREAMINFO, tags, seek table) followed by frames, each with a CRC-8 header and a CRC-16 trailer. |
| [MP3](SPEC.md#mp3) | Audio | MPEG audio: an ID3v2 tag with text frames, then self-contained frames, each starting with a 4-byte sync header, and an optional ID3v1 tag at the end. |
| [Ogg](SPEC.md#ogg-opus-vorbis) | Audio | Stream of pages, each with a capture pattern, a granule position, a lacing table and a CRC; carries Opus, Vorbis, FLAC or Theora. |
| [AAC](SPEC.md#aac) | Audio | ID3v2 tag, ADTS frame headers (profile, sample rate, channels, frame length), CRC, raw data blocks. |
| [MP4](SPEC.md#mp4--iso-base-media) | Video | ISO base media file: nested boxes (ftyp, moov, mdat), each with a size and a four-character type. |
| [AVI](SPEC.md#avi) | Video | RIFF/LIST chunks, main and stream headers, BITMAPINFOHEADER, WAVEFORMATEX, movi frames per stream, idx1 index. |
| [Matroska](SPEC.md#matroska) | Video | EBML header, Segment, SeekHead, Info, Tracks, Clusters with SimpleBlock headers, Cues, Tags; unknown sizes. |
| [WebM](SPEC.md#webm) | Video | The Matroska EBML tree with DocType webm: VP8/VP9/AV1 and Opus/Vorbis tracks, clusters, blocks, cues. |
| [FLV](SPEC.md#flv) | Video | Header, tags with type, size and time, onMetaData (AMF0), H.264 and AAC configurations, older codecs, Enhanced RTMP. |
| [SWF](SPEC.md#swf) | Video | Header, stage size, tags by frame, ActionScript 1/2 instructions, images, sounds; zlib (CWS) and LZMA (ZWS) movies unpacked. |
| [QuickTime](SPEC.md#quicktime) | Video | Atoms: ftyp qt, wide, mdat, moov with track headers, sample descriptions and sample tables. |
| [ZIP](SPEC.md#zip) | Archives | Local headers, file data with CRC check, central directory, end record. |
| [gzip](SPEC.md#gzip) | Archives | Single compressed file (RFC 1952): a small header with optional name, comment and extra field, a DEFLATE stream and a CRC-32/size trailer. |
| [XZ](SPEC.md#xz) | Archives | LZMA2-compressed streams of blocks: block headers with their filters, every LZMA2 chunk, CRC-32, CRC-64 and SHA-256 checks, index and footer; a .tar.xz lists its files. |
| [LZMA](SPEC.md#lzma) | Archives | The older .lzma format without signature or checksum: settings, dictionary size, unpacked size and the range-coded data, which is unpacked to find damage; a .tar.lzma lists its files. |
| [tar](SPEC.md#tar-posix-ustar--pax--gnu) | Archives | Uncompressed archive of 512-byte blocks: a header per entry with octal fields and a checksum, followed by the file data. |
| [7-Zip](SPEC.md#7-zip) | Archives | Signature header with checked CRCs, packed streams, plain header (pack info, coder chains, substreams, names, times, attributes); an encoded header is unpacked and checked for the file list; contents tree. |
| [RAR](SPEC.md#rar) | Archives | RAR 5 blocks with checked header CRCs, file headers (flags, sizes, times, compression, names), data, end block; RAR 4 blocks; contents tree. |
| [ISO 9660](SPEC.md#iso-9660) | Archives | System area, volume descriptors (primary, Joliet, El Torito), path tables, directory records with Rock Ridge, file data; contents tree. |
| [UDF](SPEC.md#udf) | Archives | Volume recognition sequence, anchors, volume descriptors with checksum and CRC, file set, file entries, directories and file data; metadata, virtual and sparable partitions; contents tree. |
| [ELF](SPEC.md#elf) | Executables | Identification, ELF header, program headers, section headers and contents. |
| [PE / EXE](SPEC.md#pe--exe-windows) | Executables | Windows executables and DLLs: MS-DOS header and stub, Rich header, COFF and optional headers, data directories, section table, imports and the image checksum. |
| [Mach-O](SPEC.md#mach-o) | Executables | macOS and iOS binaries, 64- and 32-bit, and universal (fat) files with every slice: Mach-O header, load commands, segments and sections, symbol and string tables, chained fixups and the embedded code signature. |
| [WebAssembly](SPEC.md#webassembly) | Executables | WebAssembly binary module: the \0asm header, then every section (type, import, function, table, memory, global, export, start, element, datacount, code, data, tag, custom) with its id and LEB128 size, decoded entries, function signatures, typed references, constant init expressions, function bodies and the debug name section. |
| [Java class](SPEC.md#java-class) | Executables | Java class file: magic, version (mapped to the Java release), every constant pool entry with resolved references, class flags, this/super class and interfaces, each field and method with its access flags and descriptor, and attributes such as Code, ConstantValue, LineNumberTable and SourceFile. |
| [Debian package](SPEC.md#debian-package-deb) | Executables | ar archive members with their 60-byte headers, debian-binary, control and data tars with their compression named. |
| [ar archive](SPEC.md#ar-archive) | Archives | Static libraries (.a, .lib, .rlib) and thin archives: member headers, GNU, BSD/macOS and Windows symbol tables checked against the members, long names, and the kind of each object file; contents tree. |
| [COFF object](SPEC.md#coff-object) | Executables | Windows .obj files: sections, relocations with type names for x64, x86, ARM and ARM64, line numbers, symbols with their auxiliary records and checksums, string table, /bigobj, import records; x86 and AArch64 disassembly. |
| [APK](SPEC.md#apk) | Executables | Android package: ZIP records with manifest, DEX and resources named, APK Signing Block pairs (v2, v3, padding); contents tree. |
| [DMG](SPEC.md#dmg) | Executables | Apple disk image: compressed chunks per partition and sector range, XML property list, koly trailer with checksums. |
| [MSI](SPEC.md#msi) | Executables | Compound File Binary: header, FAT, directory, streams; MSI names, summary information, string pool, tables and properties decoded; contents tree. |
| [PDF](SPEC.md#pdf) | Documents | PDF document: header and binary marker, indirect objects with dictionaries and streams, cross-reference table entries checked against object offsets, trailer, startxref and %%EOF. |
| [DOCX](SPEC.md#docx) | Documents | Word package: ZIP records with each part named (document.xml, styles, relationships, properties); contents tree. |
| [XLSX](SPEC.md#xlsx) | Documents | Excel package: ZIP records with workbook, worksheets, shared strings and styles named; contents tree. |
| [PPTX](SPEC.md#pptx) | Documents | PowerPoint package: ZIP records with presentation, slides, layouts and masters named; contents tree. |
| [SQLite](SPEC.md#sqlite-3) | Data files | SQLite 3 database: 100-byte header, b-tree pages with cell pointers, cells, records and column values, overflow chains, freelist trunk and leaf pages, pointer-map pages. |
| [dBASE DBF](SPEC.md#dbase-dbf) | Data files | dBASE/FoxPro table: 32-byte header, column descriptors ended by 0x0D, Visual FoxPro backlink, records with deletion flag and typed values, 0x1A end marker. |
| [gettext MO](SPEC.md#gettext-mo) | Data files | Compiled message catalog in either byte order: header, original and translation tables naming their strings, hash table slots, msgids and msgstrs with plural forms, PO header lines. |
| [InfluxDB TSM](SPEC.md#influxdb-tsm) | Data files | InfluxDB TSM storage file: magic and version, data blocks with a checked CRC-32, block type and the encoding of each timestamp and value section, the key index with time ranges, and the footer. |
| [Parquet](SPEC.md#parquet) | Data files | Column-oriented tables: Thrift footer with schema, row groups, column chunks and statistics, page headers with checksums, dictionaries and values of uncompressed pages, page index, Bloom filters, encrypted modules. |
| [GGUF](SPEC.md#gguf) | Data files | AI models for llama.cpp, Ollama and LM Studio: metadata of all 13 value types, tensor list with quantization names, block sizes and offsets checked, versions 1 to 3, big-endian. |
| [Safetensors](SPEC.md#safetensors) | Data files | AI model weights, checkpoints and LoRA files: header length, JSON header, metadata, every tensor with type, shape and offsets; holes, overlaps and wrong sizes are reported. |
| [PCAP / pcapng](SPEC.md#pcap--pcapng) | Data files | Network captures: file header and packet records of pcap in both byte orders, micro- and nanoseconds; pcapng blocks with options; Ethernet, VLAN, ARP, IPv4, IPv6, TCP, UDP, ICMP and DNS headers with their checksums. |
| [X.509 / PEM](SPEC.md#x509--pem) | Certificates & keys | X.509 certificates, CSRs and keys in PEM or DER: every ASN.1 element mapped back to its base64 characters, with the key type and size, curve, signature algorithm and private-key encryption (PBES2 or legacy DEK-Info) named. |
| [OBJ](SPEC.md#obj) | 3D models | Text model: vertices, texture coordinates, normals and faces numbered line by line, objects, groups and materials. |
| [glTF](SPEC.md#gltf) | 3D models | GLB header and chunks, JSON members, BIN buffer views named by mesh attribute (POSITION, NORMAL, indices); JSON .gltf too; glTF 1.0 as JSON and in its older binary container. |
| [FBX](SPEC.md#fbx) | 3D models | Binary FBX: header, node tree with every record, typed property and array, null records and footer. Text (ASCII) FBX: every statement, with object, connection, vertex and polygon counts. |
| [Blender](SPEC.md#blender) | 3D models | .blend header and every file block, named by SDNA struct and ID name; DNA1 catalogue decoded. |
| [3DS](SPEC.md#3ds) | 3D models | Chunk tree: materials and colours, objects with vertices, UVs, faces, material groups and matrix. |
| [Granny 3D](SPEC.md#granny-3d) | 3D models | GR2 magic and byte order, header with checked CRC-32, section headers, section data, relocation and marshalling tables. |
| [STL](SPEC.md#stl) | 3D models | Binary and ASCII: header, triangle count checked against the file size, normals checked against the vertices, bounding box, attribute colours of Materialise Magics and VisCAM. |
| [Doom WAD](SPEC.md#doom-wad) | Game data | id Software game data: IWAD/PWAD header, lumps grouped by name with THINGS, LINEDEFS, SIDEDEFS, VERTEXES, SECTORS and PLAYPAL fields, directory with size-0 markers. |
| [Quake PAK](SPEC.md#quake-pak) | Game data | Quake and Quake II PACK archive: header with the directory offset and length, one group per file named by its path, 64-byte directory entries with path, offset and size. |
| [Heaps PAK](SPEC.md#heaps-pak) | Game data | Heaps engine resource pak: "PAK" header with sizes, tree of directory and file entries with positions, sizes and Adler-32 checksums, DATA marker, file bytes. |
| [Gran Turismo VOL](SPEC.md#gran-turismo-vol) | Game data | GTFS volume of Gran Turismo 2 (PlayStation, GT2.VOL): header, offset table of 2048-byte block addresses, directory of named entries, file data and block padding. |
| [Saints Row 2 VPP_PC](SPEC.md#saints-row-2-vpp_pc) | Game data | Volition packfile version 4: header with names, flags and block sizes, 28-byte directory entries naming their files and extensions, name and extension pools, stored files, one zlib stream or one zlib stream per file, 2048-byte padding. |
| [Allegro DAT](SPEC.md#allegro-dat) | Game data | Allegro 4 datafile: slh./slh! packfile magic, ALL. object list, prop chunks (NAME, ORIG, DATE), typed objects with sizes, nested FILE datafiles, BMP depth, width and height. |
| [Quake II MD2](SPEC.md#quake-ii-md2) | Game data | IDP2 header with counts and offsets, skins, texture coordinates, triangles, frames of byte-packed vertices, GL strips and fans. |
| [Quake MDL](SPEC.md#quake-mdl) | Game data | 84-byte IDPO header with scale, origin, counts and effect flags, palette-indexed skins and skin groups, texture coordinates, triangles, single frames and frame groups with decoded vertices. |
| [Warcraft II PUD](SPEC.md#warcraft-ii-pud) | Game data | Warcraft II map: one group per named section, TYPE tag and ID, version, player controllers and races, terrain, map size, tile map and 8-byte unit records. |
| [Minecraft NBT](SPEC.md#minecraft-nbt) | Game data | Named Binary Tag, big-endian for Java edition and little-endian for Bedrock edition (.mcstructure, level.dat): tags with type, name length and name, one group per tag named by its path, lists, compounds and arrays with their values; gzip files are named. |
| [Minecraft region](SPEC.md#minecraft-region) | Game data | Region file, Anvil .mca and McRegion .mcr: the tables of 1024 chunk locations and timestamps, then each chunk with its length, compression byte, data and padding; free sectors; contents tree. |
| [Heroes of Might and Magic BMP](SPEC.md#heroes-of-might-and-magic-bmp) | Game data | 6-byte header with the 0x0021 magic, width and height, then one palette index byte per pixel, no palette of its own. |
| [Dune II PAK](SPEC.md#dune-ii-pak) | Game data | Westwood resource archive without magic: offset and 8.3 name table ended by 0 or the archive size, then the stored files. |
| [Heroes of Might and Magic AGG](SPEC.md#heroes-of-might-and-magic-agg) | Game data | No magic: file count, 12-byte entries with checked name hash, offset and size, uncompressed files, 15-byte 8.3 names at the end. |
| [Fallout DAT](SPEC.md#fallout-dat) | Game data | Fallout 1 big-endian archive: header, directory names, directory blocks with file entries (plain or LZSS attributes, offset, sizes), file data. |
| [Fallout 2 DAT](SPEC.md#fallout-2-dat) | Game data | Fallout 2 archive read from its footer: file data, directory tree of backslash paths with compressed flag, sizes and offsets, zlib header bytes and Adler-32, tree size and archive size. |
| [FTL DAT](SPEC.md#ftl-dat) | Game data | FTL: Faster Than Light pre-1.6.1 resource archive: slot count, index of offsets naming each path, empty slots, and per file its data size, path length, path and data. |
| [RenderWare binary stream](SPEC.md#renderware-binary-stream) | Game data | Nested chunks of .dff and .txd files: type, size and library ID with the decoded version, clump, frames, geometry with triangles and vertices, materials, atomics, texture dictionary. |

Details and limits per format: [SPEC.md](SPEC.md).

</details>

- Formats are grouped by category: images, audio, video, archives, executables, documents, databases and data files, certificates and keys, 3D models, game data.
- Each format page shows a sample; open or drop your own file on any page. Files never leave the browser.
- Click a byte, a field or a block in the structure ribbon to see its offset, size, value and description. Click a region's name in the ribbon to select the whole region.
- The Contents tab lists the files inside an archive, and Open shows one of them in place of the archive, nested archives included: ZIP, DOCX, XLSX, PPTX, APK, tar, tar.gz, tar.xz, tar.lzma, gzip, XZ, LZMA, deb, static libraries (.a, .lib), ISO, UDF, MSI, Minecraft region chunks, RAR entries that are stored, and 7-Zip entries that are stored or packed with LZMA, LZMA2, BZip2, PPMd, Deflate, Deflate64 or Zstandard, also behind BCJ2 and the other filters. A compressed file may unpack to 64 MB; encrypted data and other methods are not opened, and the row says why.
- Unrecognised formats are shown as raw hex with a best-guess format name.
- English by default (`/`), Turkish under `/tr/`. Light, dark or system theme.
- Search formats by name or extension (`.dll`, `jar`, `image/webp`) from the header.
- Every format page has an FAQ in both languages, also published as FAQPage structured data.
- Optional on-device AI: the box at the bottom of a viewer page explains the selected field in the page's language. It runs [WebLLM](https://github.com/mlc-ai/web-llm) with Qwen2.5 1.5B on WebGPU; the model (~1 GB) is downloaded only after you press *Enable AI*, and nothing leaves the browser.
- MCP server at `https://fileanatomy.com/mcp` (Streamable HTTP) with `search_formats`, `get_format` and `parse_bytes` (files up to 1 MB), limited to 30 requests a minute per address:

  ```json
  { "mcpServers": { "fileanatomy": { "type": "http", "url": "https://fileanatomy.com/mcp" } } }
  ```
- For search engines and language models: per-page Open Graph cards, JSON-LD, `sitemap.xml`, and `llms.txt` / `llms-full.txt` for the site, every category and every format.

Known limits: the hex view pages through 16 KB windows, the field list stops at 3000 rows and a file shows at most 200,000 fields. Per-format limits are in [SPEC.md](SPEC.md).

## How it works

The pages are static. At build time [Bun](https://bun.sh) runs the same TypeScript parsers and renderer that the browser uses and, through [Edge](https://edgejs.dev) templates, writes complete HTML for the home page, each category and each format, in every language, so every page reads fine without JavaScript. [CycleWire](https://github.com/CycleChain/CycleWire) then activates it: the viewer code (`src/client/actions/viewer.ts`) is only downloaded when someone hovers, clicks or opens a file. Each format's parser is a download of its own: the parse worker (`src/client/formats.ts`) tells the format with the matchers in `src/formats/kinds.ts` and loads that parser, plus those of any files found inside.

Open Graph cards are Edge templates too, laid out with [satori](https://github.com/vercel/satori) and rasterised with [resvg](https://github.com/thx/resvg-js); each format's card shows the first fields of its sample. In production `src/server/main.ts` serves `dist/` and answers MCP requests at `/mcp`; behind a reverse proxy set `TRUST_PROXY=1` so the rate limit sees client addresses.

Whole-file loops run in Rust compiled to WebAssembly (`wasm/`, about 9 KB). Today that is CRC-32 (slice-by-8), used to verify PNG chunks and stored ZIP entries; if the module cannot load, the JavaScript version is used. Release and dev builds carry no debug info and strip symbols.

```
src/core/      byte reader, field model, translations (i18n), helpers
src/formats/   one parser per format; a new one gets a line in kinds.ts (name, matcher, detection order),
               load.ts (the browser's download) and index.ts (sample, text); the types name what is missing
src/view/      HTML for each panel, shared by build and browser
src/site/      Edge views (layout, pages, OG card), page data and SEO, llms.txt text, stylesheet
src/client/    CycleWire entry, actions (viewer, ribbon, search, theme, ask), parse and LLM workers, service worker
src/server/    Bun server: static files and the MCP endpoint
wasm/          Rust crate compiled to WebAssembly
scripts/       build
samples/       one folder per format: the sample file made for this project,
               its ImHex pattern (<key>.hexpat) and Kaitai Struct spec (<key>.ksy)
test/          parser, page and WASM tests, including every truncation of every sample
```

## Develop

Requires [Bun](https://bun.sh) 1.4 or later and [Rust](https://rustup.rs) with the WebAssembly target:

```bash
rustup target add wasm32-unknown-unknown
```

```bash
bun install
bun run test       # Rust tests, build, then bun test (browser tests use Chrome, and WebKit on macOS)
bun run typecheck  # tsc --noEmit
bun run build      # WASM core and static site in dist/
bun run preview    # build, then serve dist/ and /mcp on http://localhost:4173
bun run start      # serve an existing dist/ (production)
```

## License

- Source code (site, tools, generators, MCP server): [Apache License 2.0](LICENSE). See [NOTICE](NOTICE).
- Format definitions and written descriptions: will be published under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) once they move into their own folder.
- Parser code that File Anatomy generates for you: free to use under [MIT-0](https://github.com/aws/mit-0), with no attribution required, so it can be pasted into any project.

Copyright 2026 CycleChain.
