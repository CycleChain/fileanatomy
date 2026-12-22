// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description PDF
#pragma MIME application/pdf
#pragma endian little
#pragma array_limit 0x40000
#pragma pattern_limit 0x400000

import std.mem;
import std.string;

// ISO 32000-2 (PDF 2.0): https://pdfa.org/resource/iso-32000-pdf/
// A PDF is read from the end: the last "startxref" names the offset of the
// newest cross-reference section, whose entries point at every object.
// The newest section and the one its /Prev names are mapped; an update or a
// linearized file has two, a file updated more than once has more. Objects are
// mapped by their header only, and the entries of a cross-reference stream
// (PDF 1.5+) are compressed and stay unread.
// Line ends may be LF, CR or CR LF.

// The byte at an offset; 256 past the end of the file.
fn code_at(u128 at) {
    if (at >= std::mem::size()) return 256;
    return std::mem::read_unsigned(at, 1);
};

fn is_digit(u128 at) {
    auto c = code_at(at);
    return c >= 0x30 && c <= 0x39;
};

fn is_space(u128 at) {
    auto c = code_at(at);
    return c == 0x20 || c == 0x0A || c == 0x0D || c == 0x09 || c == 0x0C || c == 0x00;
};

fn in_line(u128 at) {
    auto c = code_at(at);
    return c != 0x0A && c != 0x0D && c != 256;
};

fn has_word(u128 at, str word) {
    auto len = std::string::length(word);
    if (at + len > std::mem::size()) return false;
    return std::mem::read_string(at, len) == word;
};

fn skip_spaces(u128 at) {
    u128 p = at;
    while (is_space(p)) p = p + 1;
    return p;
};

// The number at an offset, after optional white space.
fn number_at(u128 at) {
    u128 p = skip_spaces(at);
    u128 v = 0;
    while (is_digit(p)) {
        v = v * 10 + std::mem::read_unsigned(p, 1) - 0x30;
        p = p + 1;
    }
    return v;
};

// Offset of the last "startxref" in the last 1024 bytes; the file size if it is missing.
fn find_startxref() {
    u128 size = std::mem::size();
    if (size < 9) return size;
    u128 stop = 0;
    if (size > 1024) stop = size - 1024;
    u128 i = size - 9;
    while (i > stop && !has_word(i, "startxref"))
        i = i - 1;
    if (has_word(i, "startxref")) return i;
    return size;
};

// Offset of the first `word` from `start` on; `stop` if there is none before it.
fn find_word(u128 start, u128 stop, str word) {
    i128 p = std::mem::find_string_in_range(0, start, stop, word);
    if (p < 0) return stop;
    if (p + std::string::length(word) > stop) return stop;
    return p;
};

// Bytes per entry: 20 by the specification; some writers end entries with one
// byte instead of two, and readers accept those 19-byte entries.
fn entry_size(u128 at) {
    auto c = code_at(at + 18);
    if ((c == 0x0A || c == 0x0D) && (is_digit(at + 19) || has_word(at + 19, "trailer"))) return 19;
    return 20;
};

enum EntryKind : u8 {
    InUse = 0x6E, // 'n'
    Free = 0x66   // 'f'
};

// One line with its end of line.
struct Line {
    char text[while(in_line($))];
    if (code_at($) == 0x0D)
        char cr [[comment("Carriage return")]];
    if (code_at($) == 0x0A)
        char lf [[comment("Line feed")]];
};

struct Header {
    char magic[5] [[comment("%PDF-")]];
    Line version [[comment("Declared version, e.g. 1.7; the catalog's /Version can raise it")]];
    if (code_at($) == 0x25 && code_at($ + 1) >= 0x80 && code_at($ + 1) < 256)
        Line binary_marker [[comment("Comment with bytes above 127 so transfer tools treat the file as binary")]];
};

struct ObjectHead {
    char object_number[while(is_digit($))];
    char space1[while(is_space($))];
    char generation[while(is_digit($))];
    char space2[while(is_space($))];
    if (has_word($, "obj"))
        char keyword[3] [[comment("obj")]];
};

struct XrefEntry {
    char offset[10] [[comment("Byte offset of the object (n) or next free object number (f)")]];
    char sep1;
    char generation[5];
    char sep2;
    EntryKind kind;
    char eol[parent.len_entry - 18] [[comment("Space+LF, space+CR or CR+LF; one byte in 19-byte entries")]];
    // some writers list objects they never wrote at offset 0; readers take those as missing
    if (kind == EntryKind::InUse && offset != "0000000000") {
        auto object_at = skip_spaces(number_at(addressof(offset)));
        if (is_digit(object_at))
            ObjectHead object @ object_at [[comment("Should be N G obj")]];
    }
};

struct XrefSubsection {
    char first_object[while(is_digit($))] [[comment("Object number of the first entry")]];
    char space1[while(is_space($))];
    char count[while(is_digit($))] [[comment("Number of entries")]];
    char space2[while(is_space($))];
    auto len_entry = entry_size($);
    auto entry_count = std::string::parse_int(count, 10);
    if (entry_count > (std::mem::size() - $) / len_entry)
        entry_count = (std::mem::size() - $) / len_entry;
    XrefEntry entries[entry_count];
    char space3[while(is_space($))];
};

// What "startxref" and /Prev point to: a table or a cross-reference stream object.
struct XrefSection {
    u128 dict_end = std::mem::size();
    if (has_word($, "xref")) {
        char keyword[4] [[comment("xref")]];
        char space1[while(is_space($))];
        XrefSubsection subsections[while(is_digit($))];
        if (has_word($, "trailer")) {
            char trailer_keyword[7] [[comment("trailer")]];
            char space2[while(is_space($))];
        }
        dict_end = find_word($, dict_end, "startxref");
    } else {
        ObjectHead object;
        char space1[while(is_space($))];
        dict_end = find_word($, dict_end, "stream");
    }
    u128 prev = 0;
    auto prev_key = find_word($, dict_end, "/Prev");
    if (prev_key < dict_end)
        prev = number_at(prev_key + 5);
    if ($ < dict_end)
        char dictionary[dict_end - $] [[comment("/Size, /Root, /Info, /ID, /Prev...; in a stream also /W field widths and /Index object numbers")]];
};

struct StartXref {
    char keyword[9] [[comment("startxref")]];
    char space1[while(is_space($))];
    char xref_offset[while(is_digit($))] [[comment("Offset of the newest cross-reference section")]];
    char space2[while(is_space($))];
    Line eof_marker [[comment("%%EOF")]];
};

// Readers skip white space before a section.
fn is_section(u128 at) {
    return has_word(at, "xref") || is_digit(at);
};

struct PDF {
    Header header [[color("2E86C1")]];
    auto tail_at = find_startxref();
    if (tail_at < std::mem::size()) {
        StartXref startxref @ tail_at [[color("C0392B")]];
        auto xref_at = skip_spaces(number_at(tail_at + 9));
        if (is_section(xref_at)) {
            XrefSection xref @ xref_at [[color("27AE60")]];
            if (xref.prev > 0) {
                auto prev_at = skip_spaces(xref.prev);
                if (is_section(prev_at))
                    XrefSection previous_xref @ prev_at [[color("8E44AD")]];
            }
        }
    }
};

PDF pdf @ 0x00;
