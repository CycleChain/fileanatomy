// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description Truevision TGA (TARGA) image
#pragma MIME image/x-tga
#pragma endian little

// Header, image ID, colour map, RLE packets and the TGA 2.0 extension area and footer.
// Spec: Truevision TGA File Format Specification 2.0

import std.mem;

enum ImageType : u8 {
    NoImage = 0, ColorMapped = 1, TrueColor = 2, Grayscale = 3,
    RleColorMapped = 9, RleTrueColor = 10, RleGrayscale = 11
};

struct Header {
    u8 id_len;
    u8 color_map_type;
    ImageType image_type;
    u16 color_map_first;
    u16 color_map_len;
    u8 color_map_depth;
    u16 x_origin;
    u16 y_origin;
    u16 width;
    u16 height;
    u8 pixel_depth;
    u8 descriptor;
};

struct Footer {
    u32 ext_area_ofs;
    u32 dev_dir_ofs;
    char signature[18];
};

struct ExtensionArea {
    u16 size;
    char author_name[41];
    char author_comments[324];
    u16 timestamp[6];
    char job_name[41];
    u16 job_time[3];
    char software_id[41];
    u16 software_version;
    char software_letter;
    u32 key_color;
    u16 pixel_aspect[2];
    u16 gamma[2];
    u32 color_corr_ofs;
    u32 postage_stamp_ofs; // small copy of the image: width byte, height byte, pixels
    u32 scan_line_ofs;
    u8 attributes_type; // 3 real alpha, 4 premultiplied; 0, 1 or 2: no usable alpha
};

Header header @ 0x00;
char image_id[header.id_len] @ 0x12;
u8 color_map[header.color_map_type == 1 ? header.color_map_len * ((header.color_map_depth + 7) / 8) : 0] @ 0x12 + header.id_len;

u32 footer_at = std::mem::size() - 26;
bool has_footer = std::mem::size() >= 44 && std::mem::read_string(footer_at + 8, 17) == "TRUEVISION-XFILE.";
if (has_footer) {
    Footer footer @ footer_at;
    if (footer.ext_area_ofs != 0)
        ExtensionArea extension_area @ footer.ext_area_ofs;
}
