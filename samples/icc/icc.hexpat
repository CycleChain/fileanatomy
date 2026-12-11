// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description ICC colour profile (version 2 and 4)
#pragma MIME application/vnd.iccprofile
#pragma endian big

// Header, tag table and the tag data elements it points to; shared elements are placed once per entry.
// Spec: ICC.1:2022 (profile version 4.4), ICC.1:2001-04 (version 2)

struct XYZ {
    s32 x, y, z;
};

struct Header {
    u32 size;
    char cmm[4];
    u8 version_major;
    u8 version_minor_bugfix;
    padding[2];
    char device_class[4];
    char colour_space[4];
    char pcs[4];
    u16 date[6];
    char magic[4];
    char platform[4];
    u32 flags;
    char manufacturer[4];
    char model[4];
    u64 attributes;
    u32 rendering_intent;
    XYZ illuminant;
    char creator[4];
    u8 profile_id[16];
    padding[28];
};

struct TagData<auto len> {
    char type_signature[4];
    u32 reserved;
    u8 body[len - 8];
};

struct TagEntry {
    char signature[4];
    u32 offset;
    u32 size;
    TagData<size> data @ offset;
};

Header header @ 0x00;
u32 tag_count @ 0x80;
TagEntry tags[tag_count] @ 0x84;
