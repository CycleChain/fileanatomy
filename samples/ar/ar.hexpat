// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Unix ar archive (static library)
#pragma MIME application/x-archive
#pragma endian little

// "!<arch>\n", then members with a 60-byte ASCII header, data, and a "\n" after odd-sized members.
// "/" and "__.SYMDEF" members are symbol tables, "//" holds long names. In a thin archive ("!<thin>\n")
// only the tables have data. Specs: https://man.freebsd.org/cgi/man.cgi?query=ar&sektion=5 and
// https://learn.microsoft.com/en-us/windows/win32/debug/pe-format#archive-library-file-format

import std.string;
import std.mem;

char magic[8] @ 0x00;
bool thin = magic == "!<thin>\n";
u32 index = 0;

fn ascii_number(str s) {
    return std::string::parse_int(std::string::trim(s), 10);
};

struct GnuSymbols {
    be u32 count;
    be u32 member_offsets[count];
    std::string::NullString names[count];
};

struct GnuSymbols64 {
    be u64 count;
    be u64 member_offsets[count];
    std::string::NullString names[count];
};

struct CoffSymbols {
    u32 member_count;
    u32 member_offsets[member_count];
    u32 symbol_count;
    u16 member_indexes[symbol_count];
    std::string::NullString names[symbol_count];
};

struct BsdEntry {
    u32 name_offset;
    u32 member_offset;
};

struct BsdSymbols {
    u32 entries_size;
    BsdEntry entries[entries_size / 8];
    u32 names_size;
    char names[names_size];
};

struct Member {
    char name[16];
    char mtime[12];
    char owner_id[6];
    char group_id[6];
    char mode[8];
    char size[10];
    char end_marker[2];
    str short = std::string::trim(name);
    u64 left = ascii_number(size);
    u64 start = $;
    if (!thin || short == "/" || short == "//" || short == "/SYM64/") {
        if (std::string::starts_with(short, "#1/")) {
            char long_name[std::string::parse_int(std::string::substr(short, 3, std::string::length(short) - 3), 10)];
            if (std::string::starts_with(long_name, "__.SYMDEF_64"))
                u8 symbols64[left - ($ - start)];
            else if (std::string::starts_with(long_name, "__.SYMDEF"))
                BsdSymbols symbols;
        } else if (short == "/" && index == 0)
            GnuSymbols symbols;
        else if (short == "/")
            CoffSymbols symbols;
        else if (short == "/SYM64/")
            GnuSymbols64 symbols;
        else if (std::string::starts_with(short, "__.SYMDEF"))
            BsdSymbols symbols;
        if ($ - start < left)
            u8 data[left - ($ - start)];
        if (left % 2 == 1 && !std::mem::eof())
            padding[1];
    }
    index = index + 1;
};

Member members[while(!std::mem::eof())] @ 0x08;
