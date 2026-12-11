// SPDX-License-Identifier: Apache-2.0
#pragma author CycleChain
#pragma description NITF 2.1 / NSIF 1.0 (National Imagery Transmission Format)
#pragma MIME application/vnd.nitf
#pragma endian big

// An ASCII file header with a segment table, then image, graphic, text, DES and RES segments,
// each a subheader of fixed-width ASCII fields plus its data. Numbers are decimal text.
// Spec: MIL-STD-2500C (NITF 2.1), STANAG 4545 (NSIF 1.0)

import std.string;
import std.mem;

fn num(str s) {
    return std::string::parse_int(std::string::trim(s), 10);
};

struct Security {
    char classification;
    char class_system[2];
    char codewords[11];
    char control_handling[2];
    char release[20];
    char declass_type[2];
    char declass_date[8];
    char declass_exemption[4];
    char downgrade;
    char downgrade_date[8];
    char class_text[43];
    char class_authority_type;
    char class_authority[40];
    char class_reason;
    char source_date[8];
    char control_number[15];
};

struct ImageLens { char sub_len[6]; char data_len[10]; };
struct GraphicLens { char sub_len[4]; char data_len[6]; };
struct TextLens { char sub_len[4]; char data_len[5]; };
struct DesLens { char sub_len[4]; char data_len[9]; };
struct ResLens { char sub_len[4]; char data_len[7]; };

struct ExtBlock {
    char len[5];
    if (num(len) >= 3) {
        char overflow[3];
        u8 tres[num(len) - 3];
    }
};

struct FileHeader {
    char profile[4];
    char version[5];
    char clevel[2];
    char stype[4];
    char ostaid[10];
    char fdt[14];
    char ftitle[80];
    Security security;
    char fscop[5];
    char fscpys[5];
    char encryp;
    u8 background_rgb[3];
    char oname[24];
    char ophone[18];
    char fl[12];
    char hl[6];
    char numi[3];
    ImageLens image_lens[num(numi)];
    char nums[3];
    GraphicLens graphic_lens[num(nums)];
    char numx[3];
    char numt[3];
    TextLens text_lens[num(numt)];
    char numdes[3];
    DesLens des_lens[num(numdes)];
    char numres[3];
    ResLens res_lens[num(numres)];
    ExtBlock user_header;
    ExtBlock extended_header;
};

struct Band {
    char irepband[2];
    char isubcat[6];
    char ifc;
    char imflt[3];
    char nluts;
    if (num(nluts) > 0) {
        char nelut[5];
        u8 luts[num(nluts) * num(nelut)];
    }
};

struct ImageSubheader {
    char im[2];
    char iid1[10];
    char idatim[14];
    char tgtid[17];
    char iid2[80];
    Security security;
    char encryp;
    char isorce[42];
    char nrows[8];
    char ncols[8];
    char pvtype[3];
    char irep[8];
    char icat[8];
    char abpp[2];
    char pjust;
    char icords;
    if (icords != ' ')
        char igeolo[60];
    char nicom;
    char comments[num(nicom) * 80];
    char ic[2];
    if (ic != "NC" && ic != "NM")
        char comrat[4];
    char nbands;
    if (nbands == '0') {
        char xbands[5];
        Band bands[num(xbands)];
    } else {
        Band bands[num(nbands)];
    }
    char isync;
    char imode;
    char nbpr[4];
    char nbpc[4];
    char nppbh[4];
    char nppbv[4];
    char nbpp[2];
    char idlvl[3];
    char ialvl[3];
    char iloc[10];
    char imag[4];
    ExtBlock user_data;
    ExtBlock extended_data;
};

FileHeader header @ 0x00;
u32 pos = num(header.hl);

for (u32 i = 0, i < num(header.numi), i += 1) {
    ImageSubheader image_subheader @ pos;
    u8 image_data[num(header.image_lens[i].data_len)] @ pos + num(header.image_lens[i].sub_len);
    pos += num(header.image_lens[i].sub_len) + num(header.image_lens[i].data_len);
}
for (u32 i = 0, i < num(header.nums), i += 1) {
    u8 graphic_subheader[num(header.graphic_lens[i].sub_len)] @ pos;
    u8 graphic_data[num(header.graphic_lens[i].data_len)] @ pos + num(header.graphic_lens[i].sub_len);
    pos += num(header.graphic_lens[i].sub_len) + num(header.graphic_lens[i].data_len);
}
for (u32 i = 0, i < num(header.numt), i += 1) {
    u8 text_subheader[num(header.text_lens[i].sub_len)] @ pos;
    char text[num(header.text_lens[i].data_len)] @ pos + num(header.text_lens[i].sub_len);
    pos += num(header.text_lens[i].sub_len) + num(header.text_lens[i].data_len);
}
for (u32 i = 0, i < num(header.numdes), i += 1) {
    u8 des_subheader[num(header.des_lens[i].sub_len)] @ pos;
    u8 des_data[num(header.des_lens[i].data_len)] @ pos + num(header.des_lens[i].sub_len);
    pos += num(header.des_lens[i].sub_len) + num(header.des_lens[i].data_len);
}
