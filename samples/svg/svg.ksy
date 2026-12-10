meta:
  id: svg
  title: Scalable Vector Graphics (SVG) document
  file-extension: svg
  xref:
    mime: image/svg+xml
  license: Apache-2.0
  ks-version: '0.11'
  encoding: UTF-8
doc: |
  SVG is an XML text format, so its structure is markup rather than fixed binary fields. This spec
  splits off an optional UTF-8 byte order mark and keeps the rest as text; an XML parser reads the
  prolog (XML declaration, comments, DOCTYPE) and the <svg> root element with its width, height and
  viewBox attributes.
doc-ref: https://www.w3.org/TR/SVG2/struct.html
seq:
  - id: bom
    contents: [0xef, 0xbb, 0xbf]
    if: has_bom
  - id: document
    type: str
    size-eos: true
instances:
  first3:
    pos: 0
    size: 3
    if: _io.size >= 3
  has_bom:
    value: _io.size >= 3 and first3 == [0xef, 0xbb, 0xbf]
