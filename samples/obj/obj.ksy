meta:
  id: obj
  title: Wavefront OBJ
  file-extension: obj
  xref:
    mime: model/obj
  license: Apache-2.0
  ks-version: '0.11'
doc: |
  OBJ is plain text, one statement per line: v (vertex), vt (texture coordinate), vn (normal),
  f (face as 1-based index triples), o and g (object and group names), s (smoothing group),
  mtllib and usemtl (materials from a .mtl file); # starts a comment.
doc-ref: https://paulbourke.net/dataformats/obj/
seq:
  - id: lines
    type: str
    encoding: UTF-8
    terminator: 10
    eos-error: false
    repeat: eos
