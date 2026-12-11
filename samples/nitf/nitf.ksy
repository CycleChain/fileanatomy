meta:
  id: nitf
  title: NITF 2.1 / NSIF 1.0 (National Imagery Transmission Format)
  file-extension: [ntf, nitf, nsf]
  xref:
    mime: application/vnd.nitf
  license: Apache-2.0
  ks-version: '0.11'
  encoding: ASCII
doc: |
  An ASCII file header (profile, version, complexity level, dates, title, a 167-byte security
  block, file and header lengths, then a table of segment counts and lengths), followed by the
  image, graphic, text, data extension and reserved extension segments in that order. Each
  segment is a subheader of fixed-width ASCII fields and its data. Numbers are decimal text.
doc-ref: https://nsgreg.nga.mil/doc/view?i=5582
seq:
  - id: header
    type: file_header
  - id: header_rest
    size: header.hl - header._io.pos
    if: header.hl > header._io.pos
  - id: images
    type: image_segment(_index)
    repeat: expr
    repeat-expr: header.num_images
  - id: graphics
    type: plain_segment(header.graphic_lens[_index].sub_len, header.graphic_lens[_index].data_len)
    repeat: expr
    repeat-expr: header.num_graphics
  - id: texts
    type: plain_segment(header.text_lens[_index].sub_len, header.text_lens[_index].data_len)
    repeat: expr
    repeat-expr: header.num_texts
  - id: data_extensions
    type: plain_segment(header.des_lens[_index].sub_len, header.des_lens[_index].data_len)
    repeat: expr
    repeat-expr: header.num_des
  - id: reserved_extensions
    type: plain_segment(header.res_lens[_index].sub_len, header.res_lens[_index].data_len)
    repeat: expr
    repeat-expr: header.num_res
types:
  security:
    seq:
      - { id: classification, type: str, size: 1, doc: 'U, R, C, S or T' }
      - { id: class_system, type: str, size: 2 }
      - { id: codewords, type: str, size: 11 }
      - { id: control_handling, type: str, size: 2 }
      - { id: release, type: str, size: 20 }
      - { id: declass_type, type: str, size: 2 }
      - { id: declass_date, type: str, size: 8 }
      - { id: declass_exemption, type: str, size: 4 }
      - { id: downgrade, type: str, size: 1 }
      - { id: downgrade_date, type: str, size: 8 }
      - { id: class_text, type: str, size: 43 }
      - { id: class_authority_type, type: str, size: 1 }
      - { id: class_authority, type: str, size: 40 }
      - { id: class_reason, type: str, size: 1 }
      - { id: source_date, type: str, size: 8 }
      - { id: control_number, type: str, size: 15 }
  lens:
    params:
      - { id: sub_width, type: u1 }
      - { id: data_width, type: u1 }
    seq:
      - { id: sub_len_str, type: str, size: sub_width }
      - { id: data_len_str, type: str, size: data_width }
    instances:
      sub_len: { value: sub_len_str.to_i }
      data_len: { value: data_len_str.to_i }
  ext_block:
    seq:
      - { id: len_str, type: str, size: 5 }
      - { id: overflow, type: str, size: 3, if: len >= 3 }
      - { id: tres, size: len - 3, if: len >= 3 }
    instances:
      len: { value: len_str.to_i }
  file_header:
    seq:
      - { id: profile, type: str, size: 4, valid: { any-of: ['"NITF"', '"NSIF"'] } }
      - { id: version, type: str, size: 5 }
      - { id: clevel, type: str, size: 2 }
      - { id: stype, contents: BF01 }
      - { id: ostaid, type: str, size: 10 }
      - { id: fdt, type: str, size: 14 }
      - { id: ftitle, type: str, size: 80 }
      - { id: security, type: security }
      - { id: fscop, type: str, size: 5 }
      - { id: fscpys, type: str, size: 5 }
      - { id: encryp, type: str, size: 1 }
      - { id: background_rgb, size: 3 }
      - { id: oname, type: str, size: 24 }
      - { id: ophone, type: str, size: 18 }
      - { id: fl_str, type: str, size: 12 }
      - { id: hl_str, type: str, size: 6 }
      - { id: numi, type: str, size: 3 }
      - { id: image_lens, type: 'lens(6, 10)', repeat: expr, repeat-expr: num_images }
      - { id: nums, type: str, size: 3 }
      - { id: graphic_lens, type: 'lens(4, 6)', repeat: expr, repeat-expr: num_graphics }
      - { id: numx, type: str, size: 3 }
      - { id: numt, type: str, size: 3 }
      - { id: text_lens, type: 'lens(4, 5)', repeat: expr, repeat-expr: num_texts }
      - { id: numdes, type: str, size: 3 }
      - { id: des_lens, type: 'lens(4, 9)', repeat: expr, repeat-expr: num_des }
      - { id: numres, type: str, size: 3 }
      - { id: res_lens, type: 'lens(4, 7)', repeat: expr, repeat-expr: num_res }
      - { id: user_header, type: ext_block }
      - { id: extended_header, type: ext_block }
    instances:
      fl: { value: fl_str.to_i }
      hl: { value: hl_str.to_i }
      num_images: { value: numi.to_i }
      num_graphics: { value: nums.to_i }
      num_texts: { value: numt.to_i }
      num_des: { value: numdes.to_i }
      num_res: { value: numres.to_i }
  image_segment:
    params:
      - { id: i, type: u4 }
    seq:
      - { id: subheader, type: image_subheader, size: '_root.header.image_lens[i].sub_len' }
      - { id: data, size: '_root.header.image_lens[i].data_len' }
  plain_segment:
    params:
      - { id: sub_len, type: u4 }
      - { id: data_len, type: u4 }
    seq:
      - { id: subheader, size: sub_len }
      - { id: data, size: data_len }
  band:
    seq:
      - { id: irepband, type: str, size: 2 }
      - { id: isubcat, type: str, size: 6 }
      - { id: ifc, type: str, size: 1 }
      - { id: imflt, type: str, size: 3 }
      - { id: nluts_str, type: str, size: 1 }
      - { id: nelut_str, type: str, size: 5, if: nluts > 0 }
      - { id: luts, size: nluts * nelut_str.to_i, if: nluts > 0 }
    instances:
      nluts: { value: nluts_str.to_i }
  image_subheader:
    seq:
      - { id: im, contents: IM }
      - { id: iid1, type: str, size: 10 }
      - { id: idatim, type: str, size: 14 }
      - { id: tgtid, type: str, size: 17 }
      - { id: iid2, type: str, size: 80 }
      - { id: security, type: security }
      - { id: encryp, type: str, size: 1 }
      - { id: isorce, type: str, size: 42 }
      - { id: nrows, type: str, size: 8 }
      - { id: ncols, type: str, size: 8 }
      - { id: pvtype, type: str, size: 3 }
      - { id: irep, type: str, size: 8 }
      - { id: icat, type: str, size: 8 }
      - { id: abpp, type: str, size: 2 }
      - { id: pjust, type: str, size: 1 }
      - { id: icords, type: str, size: 1 }
      - { id: igeolo, type: str, size: 60, if: "icords != ' '" }
      - { id: nicom, type: str, size: 1 }
      - { id: comments, type: str, size: 80, repeat: expr, repeat-expr: nicom.to_i }
      - { id: ic, type: str, size: 2 }
      - { id: comrat, type: str, size: 4, if: "ic != 'NC' and ic != 'NM'" }
      - { id: nbands, type: str, size: 1 }
      - { id: xbands, type: str, size: 5, if: "nbands == '0'" }
      - { id: bands, type: band, repeat: expr, repeat-expr: 'nbands == "0" ? xbands.to_i : nbands.to_i' }
      - { id: isync, type: str, size: 1 }
      - { id: imode, type: str, size: 1, doc: 'B, P, R or S' }
      - { id: nbpr, type: str, size: 4 }
      - { id: nbpc, type: str, size: 4 }
      - { id: nppbh, type: str, size: 4 }
      - { id: nppbv, type: str, size: 4 }
      - { id: nbpp, type: str, size: 2 }
      - { id: idlvl, type: str, size: 3 }
      - { id: ialvl, type: str, size: 3 }
      - { id: iloc, type: str, size: 10 }
      - { id: imag, type: str, size: 4 }
      - { id: user_data, type: ext_block }
      - { id: extended_data, type: ext_block }
