// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Debian binary package (ar archive)
#pragma MIME application/vnd.debian.binary-package
#pragma endian little

// A .deb is a Unix ar archive: "!<arch>\n", then members with a 60-byte ASCII header,
// data, and a "\n" pad byte after odd-sized members. Spec: https://manpages.debian.org/deb.5

import std.string;
import std.mem;

fn ascii_number(str s) {
    return std::string::parse_int(std::string::trim(s), 10);
};

struct Member {
    char name[16];
    char mtime[12];
    char owner_id[6];
    char group_id[6];
    char mode[8];
    char size[10];
    char end_marker[2];
    u8 data[ascii_number(size)];
    if (ascii_number(size) % 2 == 1)
        padding[1];
};

char magic[8] @ 0x00;
Member members[while(!std::mem::eof())] @ 0x08;
