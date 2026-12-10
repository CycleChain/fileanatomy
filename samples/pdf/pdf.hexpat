// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description PDF
#pragma MIME application/pdf
#pragma endian little

import std.mem;
import std.string;

// ISO 32000-2 (PDF 2.0): https://pdfa.org/resource/iso-32000-pdf/
// A PDF is read from the end: the "startxref" line names the offset of the
// last cross-reference section, whose entries point at every object.
// The body (objects and streams) is kept as raw bytes, as in pdf.ksy.

fn is_digit(u128 addr) {
    auto c = std::mem::read_unsigned(addr, 1);
    return c >= 0x30 && c <= 0x39;
};

// Searches the last 1024 bytes backwards for "startxref" and returns the
// number that follows it; 0 if it is missing.
fn find_startxref() {
    auto size = std::mem::size();
    if (size < 9) return 0;
    auto stop = 0;
    if (size > 1024) stop = size - 1024;
    auto i = 0;
    if (size > 9) i = size - 9;
    while (i > stop && std::mem::read_string(i, 9) != "startxref")
        i = i - 1;
    if (std::mem::read_string(i, 9) != "startxref") return 0;
    auto p = i + 9;
    while (p < size && !is_digit(p)) p = p + 1;
    auto v = 0;
    while (p < size && is_digit(p)) {
        v = v * 10 + std::mem::read_unsigned(p, 1) - 0x30;
        p = p + 1;
    }
    return v;
};

enum EntryKind : u8 {
    InUse = 0x6E, // 'n'
    Free = 0x66   // 'f'
};

// One line up to and including its LF; a CR before the LF stays in text.
struct Line {
    char text[while($ < std::mem::size() && std::mem::read_unsigned($, 1) != 0x0A)];
    if ($ < std::mem::size())
        char lf [[comment("Line feed")]];
};

struct Header {
    char magic[5] [[comment("%PDF-")]];
    Line version [[comment("Declared version, e.g. 1.7; the catalog's /Version can raise it")]];
    if (std::mem::read_unsigned($, 1) == 0x25)
        Line binary_marker [[comment("Comment with bytes above 127 so transfer tools treat the file as binary")]];
};

struct XrefEntry {
    char offset[10] [[comment("Byte offset of the object (n) or next free object number (f)")]];
    char sep1;
    char generation[5];
    char sep2;
    EntryKind kind;
    char eol[2] [[comment("Space+LF, space+CR or CR+LF")]];
    if (kind == EntryKind::InUse) {
        auto off = std::string::parse_int(offset, 10);
        if (off < std::mem::size())
            Line object_head @ off [[comment("Should start with N G obj")]];
    }
};

struct XrefSubsection {
    char first_object[while(is_digit($))] [[comment("Object number of the first entry")]];
    char sep;
    char count[while(is_digit($))] [[comment("Number of 20-byte entries")]];
    Line eol;
    XrefEntry entries[std::string::parse_int(count, 10)];
};

struct Trailer {
    char keyword[7] [[comment("trailer")]];
    Line dictionary[while($ + 9 <= std::mem::size() && std::mem::read_string($, 9) != "startxref")]
        [[comment("/Size, /Root, /Info, /ID, /Prev...")]];
    Line startxref_keyword;
    Line startxref_offset [[comment("Offset of this xref section")]];
    if ($ < std::mem::size())
        Line eof_marker [[comment("%%EOF")]];
};

struct XrefSection {
    char keyword[4] [[comment("xref")]];
    Line keyword_eol;
    XrefSubsection subsections[while($ + 7 <= std::mem::size() && std::mem::read_string($, 7) != "trailer")];
    Trailer trailer [[color("8E44AD")]];
};

struct PDF {
    Header header [[color("2E86C1")]];
    auto xref_at = find_startxref();
    if (xref_at > $ && xref_at < std::mem::size()) {
        u8 body[xref_at - $] [[comment("Indirect objects and streams, kept raw"), color("7F8C8D")]];
        if (std::mem::read_string($, 4) == "xref")
            XrefSection xref [[color("27AE60")]];
        else
            Line xref_stream_head [[comment("Cross-reference stream object (PDF 1.5+), compressed")]];
    }
    u8 rest[while(!std::mem::eof())] [[comment("Anything after the last section")]];
};

PDF pdf @ 0x00;
