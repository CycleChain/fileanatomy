// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description PowerPoint presentation (PPTX)
#pragma MIME application/vnd.openxmlformats-officedocument.presentationml.presentation
#pragma endian little

// PowerPoint presentation (PPTX): an Office Open XML package, which is a ZIP archive per PKWARE APPNOTE.TXT:
// https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT
// The file is walked front to back as "PK" records: local files (header, name,
// extra field, data), data descriptors, central directory entries, ZIP64 end
// records and the end of central directory record (EOCD).

import std.mem;
import std.io;

enum SectionType : u16 {
    CentralDirEntry           = 0x0201,
    LocalFile                 = 0x0403,
    DigitalSignature          = 0x0505,
    EndOfCentralDir           = 0x0605,
    Zip64EndOfCentralDir      = 0x0606,
    Zip64EndOfCentralDirLocator = 0x0706,
    DataDescriptor            = 0x0807
};

enum Compression : u16 {
    None              = 0,
    Shrunk            = 1,
    Reduced1          = 2,
    Reduced2          = 3,
    Reduced3          = 4,
    Reduced4          = 5,
    Imploded          = 6,
    Deflated          = 8,
    Deflate64         = 9,
    PkwareDclImploded = 10,
    Bzip2             = 12,
    LZMA              = 14,
    IbmTerse          = 18,
    IbmLz77z          = 19,
    ZstdDeprecated    = 20,
    Zstd              = 93,
    MP3               = 94,
    XZ                = 95,
    JPEG              = 96,
    WavPack           = 97,
    PPMd              = 98,
    AexEncryption     = 99
};

enum HostOS : u8 {
    MsDos       = 0,
    Amiga       = 1,
    OpenVMS     = 2,
    Unix        = 3,
    VmCms       = 4,
    AtariST     = 5,
    OS2HPFS     = 6,
    Macintosh   = 7,
    ZSystem     = 8,
    CPM         = 9,
    NTFS        = 10,
    MVS         = 11,
    VSE         = 12,
    AcornRisc   = 13,
    VFAT        = 14,
    AlternateMVS = 15,
    BeOS        = 16,
    Tandem      = 17,
    OS400       = 18,
    OSX         = 19
};

enum ExtraId : u16 {
    Zip64                 = 0x0001,
    AvInfo                = 0x0007,
    OS2                   = 0x0009,
    NTFS                  = 0x000A,
    OpenVMS               = 0x000C,
    PkwareUnix            = 0x000D,
    StrongEncryption      = 0x0017,
    ExtendedTimestamp     = 0x5455,
    InfoZipUnix           = 0x5855,
    InfoZipUnicodeComment = 0x6375,
    InfoZipUnicodePath    = 0x7075,
    InfoZipUnixNew        = 0x7875,
    AexEncryption         = 0x9901,
    JarMarker             = 0xCAFE
};

// General purpose bit flags, bit 0 first.
bitfield GPFlags {
    encrypted           : 1;
    deflate_mode        : 2;
    has_data_descriptor : 1 [[comment("CRC and sizes are zero here and follow the data")]];
    reserved_4          : 1;
    compressed_patched  : 1;
    strong_encrypt      : 1;
    reserved_7_10       : 4;
    utf8_names          : 1 [[comment("Name and comment are UTF-8")]];
    reserved_12         : 1;
    mask_header_values  : 1;
    reserved_14_15      : 2;
};

bitfield DOSTime {
    second_div2 : 5;
    minute      : 6;
    hour        : 5;
};

bitfield DOSDate {
    day           : 5;
    month         : 4;
    year_minus_1980 : 7;
};

fn format_dos_time(auto t) {
    return std::format("{:02}:{:02}:{:02}", t.hour, t.minute, t.second_div2 * 2);
};

fn format_dos_date(auto d) {
    return std::format("{:04}-{:02}-{:02}", d.year_minus_1980 + 1980, d.month, d.day);
};

struct DOSDateTime {
    DOSTime time [[format("format_dos_time")]];
    DOSDate date [[format("format_dos_date")]];
};

// Extra field records (tag, length, body)

struct ExtraExtendedTimestamp {
    u8 flags [[comment("Bit 0 mtime, bit 1 atime, bit 2 ctime present")]];
    u32 times[(parent.len_body - 1) / 4] [[comment("Unix seconds")]];
};

struct ExtraInfoZipUnixNew {
    u8 version;
    u8 len_uid;
    u8 uid[len_uid];
    u8 len_gid;
    u8 gid[len_gid];
};

struct ExtraField {
    ExtraId header_id;
    u16 len_body;
    auto body_end = $ + len_body;
    match (header_id) {
        (ExtraId::ExtendedTimestamp): ExtraExtendedTimestamp body;
        (ExtraId::InfoZipUnixNew): ExtraInfoZipUnixNew body;
        (_): u8 body[len_body];
    }
    if ($ < body_end)
        padding[body_end - $];
};

// Records (each body starts right after the 4-byte "PK xx yy" signature)

struct LocalFileHeader {
    u16 version_needed [[comment("major*10 + minor")]];
    GPFlags flags;
    Compression compression_method;
    DOSDateTime last_modified;
    u32 crc32 [[comment("CRC-32 of the uncompressed data"), color("E0A030")]];
    u32 len_body_compressed;
    u32 len_body_uncompressed;
    u16 len_file_name;
    u16 len_extra;
    char file_name[len_file_name] [[color("40A0E0")]];
    auto extra_end = $ + len_extra;
    ExtraField extra[while($ < extra_end)];
};

struct LocalFile {
    LocalFileHeader header;
    // With flag bit 3 the sizes here are often 0 and the real ones follow in a
    // data descriptor; such entries cannot be walked front to back.
    u8 body[header.len_body_compressed] [[comment("File data, compressed with compression_method"), color("808080")]];
};

struct LocalFileRecord {
    char magic[2];
    SectionType section_type;
    LocalFile file;
};

struct DataDescriptor {
    u32 crc32;
    u32 len_body_compressed;
    u32 len_body_uncompressed;
};

struct CentralDirEntry {
    u8 version_made_by [[comment("major*10 + minor")]];
    HostOS os_made_by;
    u16 version_needed;
    GPFlags flags;
    Compression compression_method;
    DOSDateTime last_modified;
    u32 crc32 [[color("E0A030")]];
    u32 len_body_compressed;
    u32 len_body_uncompressed;
    u16 len_file_name;
    u16 len_extra;
    u16 len_comment;
    u16 disk_number_start;
    u16 internal_attrs [[comment("Bit 0: probably text")]];
    u32 external_attrs [[comment("On Unix the high 16 bits are the file mode")]];
    if (std::mem::read_unsigned($, 4) != 0xFFFFFFFF)
        LocalFileRecord *local_header : u32 [[comment("Offset of this entry's local file header")]];
    else
        u32 ofs_local_header [[comment("0xFFFFFFFF: real offset is in the ZIP64 extra field")]];
    char file_name[len_file_name] [[color("40A0E0")]];
    auto extra_end = $ + len_extra;
    ExtraField extra[while($ < extra_end)];
    char comment[len_comment];
};

struct EndOfCentralDir {
    u16 disk_number;
    u16 disk_of_central_dir;
    u16 num_entries_on_disk;
    u16 num_entries_total;
    u32 len_central_dir;
    u32 ofs_central_dir [[comment("0xFFFFFFFF: real value is in the ZIP64 end record")]];
    u16 len_comment;
    char comment[len_comment];
};

struct Zip64EndOfCentralDir {
    u64 len_record [[comment("Size of the rest of this record")]];
    u16 version_made_by;
    u16 version_needed;
    u32 disk_number;
    u32 disk_of_central_dir;
    u64 num_entries_on_disk;
    u64 num_entries_total;
    u64 len_central_dir;
    u64 ofs_central_dir;
    if (len_record > 44)
        u8 extensible_data[len_record - 44];
};

struct Zip64Locator {
    u32 disk_of_zip64_eocd;
    u64 ofs_zip64_eocd;
    u32 num_disks;
};

struct DigitalSignature {
    u16 len_data;
    u8 data[len_data];
};

struct PKSection {
    char magic[2] [[color("FF6060")]];
    SectionType section_type [[color("FF6060")]];
    match (section_type) {
        (SectionType::LocalFile): LocalFile body;
        (SectionType::CentralDirEntry): CentralDirEntry body;
        (SectionType::EndOfCentralDir): EndOfCentralDir body;
        (SectionType::DataDescriptor): DataDescriptor body;
        (SectionType::Zip64EndOfCentralDir): Zip64EndOfCentralDir body;
        (SectionType::Zip64EndOfCentralDirLocator): Zip64Locator body;
        (SectionType::DigitalSignature): DigitalSignature body;
        (_): u8 rest[std::mem::size() - $] [[comment("Unrecognised signature")]];
    }
};

struct ZIP {
    PKSection sections[while(!std::mem::eof())];
};

ZIP file @ 0x00;
