meta:
  id: lzma
  title: LZMA alone (.lzma)
  file-extension:
    - lzma
    - tlz
  xref:
    mime: application/x-lzma
  license: Apache-2.0
  endian: le
  ks-version: '0.11'
doc: |
  An .lzma file is a header of 13 bytes and one stream of range-coded LZMA data.
  It has no signature and no checksum. The data itself is not decoded here.
doc-ref: https://github.com/tukaani-project/xz/blob/master/doc/lzma-file-format.txt
seq:
  - id: properties
    type: u1
    valid:
      max: 224
    doc: (pb * 5 + lp) * 9 + lc; xz wants lc + lp to be at most 4.
  - id: len_dictionary
    type: u4
    doc: How far back a copy may reach.
  - id: len_unpacked
    type: u8
    doc: All bits set when the size is not known; an end marker then closes the data.
  - id: range_coder_start
    contents: [0]
    doc: The first byte of the range coder never carries data.
  - id: data
    size-eos: true
instances:
  lc:
    value: properties % 9
    doc: Bits of the previous byte that choose the probabilities of a literal.
  lp:
    value: properties / 9 % 5
    doc: Bits of the position that choose the probabilities of a literal.
  pb:
    value: properties / 45
    doc: Bits of the position that choose the other probabilities.
  is_size_known:
    value: len_unpacked != 0xffffffffffffffff
