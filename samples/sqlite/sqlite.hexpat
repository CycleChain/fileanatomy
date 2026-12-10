// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description SQLite
#pragma MIME application/vnd.sqlite3
#pragma endian big

// SQLite 3 database file: https://www.sqlite.org/fileformat.html
// Every page is walked in order and parsed as a b-tree page when its type byte
// says so; a freelist leaf that still holds an old b-tree is parsed as one too.

import std.mem;
import std.io;
import std.core;

enum FormatVersion : u8 {
    Legacy = 1,
    WAL = 2
};

enum TextEncoding : u32 {
    UTF8 = 1,
    UTF16LE = 2,
    UTF16BE = 3
};

enum BTreePageType : u8 {
    IndexInterior = 2,
    TableInterior = 5,
    IndexLeaf = 10,
    TableLeaf = 13
};

enum PtrmapType : u8 {
    RootPage = 1,
    FreePage = 2,
    OverflowFirst = 3,
    OverflowNext = 4,
    BTreeChild = 5
};

auto PAGE_SIZE_RAW = std::mem::read_unsigned(16, 2, std::mem::Endian::Big);
auto PAGE_SIZE = PAGE_SIZE_RAW == 1 ? 65536 : PAGE_SIZE_RAW;
auto USABLE_SIZE = PAGE_SIZE - std::mem::read_unsigned(20, 1);
auto NUM_PAGES = std::mem::size() / PAGE_SIZE;
auto AUTO_VACUUM = std::mem::read_unsigned(52, 4, std::mem::Endian::Big) != 0;

// Big-endian base-128 varint: 7 bits per byte while the high bit is set, a 9th byte gives 8 bits.
fn varint_value(u128 at) {
    u64 v = 0;
    u8 i = 0;
    while (i < 8) {
        u8 c = std::mem::read_unsigned(at + i, 1);
        v = (v << 7) | (c & 0x7F);
        if ((c & 0x80) == 0)
            return v;
        i = i + 1;
    }
    return (v << 8) | std::mem::read_unsigned(at + 8, 1);
};

fn format_varint(ref auto v) {
    return std::format("{}", varint_value(addressof(v)));
};

struct Varint {
    auto start = $;
    u8 continuation[while($ - start < 8 && (std::mem::read_unsigned($, 1) & 0x80) != 0)];
    u8 last;
} [[format("format_varint")]];

struct DatabaseHeader {
    char magic[16] [[comment("SQLite format 3 followed by NUL")]];
    u16 page_size_raw [[comment("Power of two from 512 to 32768; 1 means 65536")]];
    FormatVersion write_version;
    FormatVersion read_version;
    u8 reserved_space [[comment("Bytes at the end of each page kept for extensions")]];
    u8 max_payload_fraction [[comment("Must be 64")]];
    u8 min_payload_fraction [[comment("Must be 32")]];
    u8 leaf_payload_fraction [[comment("Must be 32")]];
    u32 file_change_counter;
    u32 database_size_pages [[comment("Valid only when version_valid_for equals the change counter")]];
    u32 first_freelist_trunk;
    u32 freelist_page_count;
    u32 schema_cookie;
    u32 schema_format [[comment("1 to 4")]];
    u32 default_cache_size;
    u32 largest_root_btree_page [[comment("Non-zero only with auto-vacuum")]];
    TextEncoding text_encoding;
    u32 user_version;
    u32 incremental_vacuum;
    u32 application_id;
    padding[20];
    u32 version_valid_for;
    u32 sqlite_version [[comment("SQLITE_VERSION_NUMBER of the last writer")]];
};

// One record column; the serial type comes from the record header.
struct Column {
    auto st = varint_value(addressof(parent.serial_types[std::core::array_index()]));
    if (st == 1)
        s8 int_value;
    else if (st == 2)
        s16 int_value;
    else if (st == 3)
        u8 int_bytes[3];
    else if (st == 4)
        s32 int_value;
    else if (st == 5)
        u8 int_bytes[6];
    else if (st == 6)
        s64 int_value;
    else if (st == 7)
        double real_value;
    else if (st >= 12 && st % 2 == 0)
        u8 blob_value[(st - 12) / 2];
    else if (st >= 13)
        char text_value[(st - 13) / 2];
};

struct Record {
    auto start = $;
    Varint header_size [[comment("Record header size, this varint included")]];
    auto header_end = start + varint_value(start);
    Varint serial_types[while($ < header_end)] [[comment("0 NULL, 1-6 int, 7 real, 8/9 const 0/1, even>=12 BLOB, odd>=13 TEXT")]];
    Column values[std::core::member_count(serial_types)];
};

struct OverflowPage {
    u32 next_page [[comment("0 for the last page of the chain")]];
    u8 data[USABLE_SIZE - 4];
    if (next_page != 0 && next_page <= NUM_PAGES)
        OverflowPage next @ (next_page - 1) * PAGE_SIZE;
};

struct Cell {
    auto base = ($ / PAGE_SIZE) * PAGE_SIZE;
    auto kind = std::mem::read_unsigned(base + (base == 0 ? 100 : 0), 1);
    if (kind == 2 || kind == 5)
        u32 left_child [[comment("Page with keys <= this cell's key")]];
    if (kind != 5)
        Varint payload_size [[comment("Total record bytes, overflow included")]];
    if (kind == 5 || kind == 13)
        Varint rowid;
    if (kind != 5) {
        auto total = varint_value(addressof(payload_size));
        auto max_local = kind == 13 ? USABLE_SIZE - 35 : (USABLE_SIZE - 12) * 64 / 255 - 23;
        auto min_local = (USABLE_SIZE - 12) * 32 / 255 - 23;
        if (total > max_local) {
            auto k = min_local + (total - min_local) % (USABLE_SIZE - 4);
            auto local_size = k <= max_local ? k : min_local;
            u8 payload_local[local_size] [[comment("Start of a record that continues on overflow pages")]];
            u32 first_overflow_page;
            if (first_overflow_page != 0 && first_overflow_page <= NUM_PAGES)
                OverflowPage overflow @ (first_overflow_page - 1) * PAGE_SIZE;
        } else {
            Record payload;
        }
    }
};

struct CellPointer {
    auto base = ($ / PAGE_SIZE) * PAGE_SIZE;
    u16 offset [[comment("Page offset of the cell")]];
    Cell cell @ base + offset;
};

struct Freeblock {
    auto base = ($ / PAGE_SIZE) * PAGE_SIZE;
    u16 next [[comment("Page offset of the next freeblock, 0 for the last")]];
    u16 size [[comment("Freeblock size, these 4 bytes included")]];
    if (size > 4)
        u8 free_bytes[size - 4];
    if (next != 0 && base + next > addressof(this))
        Freeblock next_block @ base + next;
};

struct BTreePage {
    auto base = ($ / PAGE_SIZE) * PAGE_SIZE;
    BTreePageType page_type;
    u16 first_freeblock;
    u16 num_cells;
    u16 cell_content_start [[comment("0 means 65536")]];
    u8 fragmented_free_bytes;
    if (page_type == BTreePageType::IndexInterior || page_type == BTreePageType::TableInterior)
        u32 right_most_child;
    CellPointer cell_pointers[num_cells];
    if (first_freeblock != 0)
        Freeblock first_free @ base + first_freeblock;
};

struct PtrmapEntry {
    PtrmapType page_type;
    u32 parent_page [[comment("0 for root pages and free pages")]];
};

struct Page {
    auto base = ($ / PAGE_SIZE) * PAGE_SIZE;
    auto number = base / PAGE_SIZE + 1;
    auto kind = std::mem::read_unsigned($, 1);
    // Pointer-map pages (auto-vacuum only): page 2, then every USABLE_SIZE/5 + 1 pages.
    if (AUTO_VACUUM && number >= 2 && (number - 2) % (USABLE_SIZE / 5 + 1) == 0)
        PtrmapEntry ptrmap[USABLE_SIZE / 5];
    else if (kind == 2 || kind == 5 || kind == 10 || kind == 13)
        BTreePage btree;
    u8 data[base + USABLE_SIZE - $] [[comment("Cell content, unallocated space, or a non-b-tree page")]];
    if (PAGE_SIZE > USABLE_SIZE)
        u8 reserved_tail[PAGE_SIZE - USABLE_SIZE];
};

struct FreelistTrunkPage {
    u32 next_trunk [[comment("0 for the last trunk page")]];
    u32 num_leaves;
    u32 leaf_pages[num_leaves] [[comment("Free pages; their content is stale")]];
    if (next_trunk != 0 && next_trunk <= NUM_PAGES)
        FreelistTrunkPage next @ (next_trunk - 1) * PAGE_SIZE;
};

struct SQLITE {
    DatabaseHeader header;
    Page pages[NUM_PAGES];
    if (header.first_freelist_trunk != 0 && header.first_freelist_trunk <= NUM_PAGES)
        FreelistTrunkPage freelist @ (header.first_freelist_trunk - 1) * PAGE_SIZE;
};

SQLITE file @ 0x00;
