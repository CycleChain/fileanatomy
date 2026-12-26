meta:
  id: stl
  title: STL 3D model, binary
  file-extension: stl
  xref:
    mime: model/stl
  license: Apache-2.0
  ks-version: '0.11'
  encoding: ASCII
  endian: le
doc: |
  A list of triangles. The file has no signature: it is binary STL when its size is 84 + 50 times the
  triangle count. The text variant, which starts with "solid" and has one statement per line, is not
  described here; a binary header may start with the same word.
doc-ref: http://www.fabbers.com/tech/STL_Format
seq:
  - id: header
    size: 80
    doc: Any text; readers ignore it. Materialise Magics keeps COLOR= and MATERIAL= here.
  - id: num_triangles
    type: u4
  - id: triangles
    type: triangle
    repeat: expr
    repeat-expr: num_triangles
instances:
  is_size_right:
    value: _io.size == 84 + 50 * num_triangles
types:
  triangle:
    seq:
      - id: normal
        type: vec3
        doc: Unit vector out of the solid, or 0, 0, 0 when it was left out.
      - id: vertices
        type: vec3
        repeat: expr
        repeat-expr: 3
        doc: Counter-clockwise when seen from outside.
      - id: attribute
        type: u2
        doc: |
          Attribute byte count, zero in standard files. Unofficial colours: with bit 15 set, blue, green and
          red from the lowest bit up (VisCAM, SolidView); with COLOR= in the header and bit 15 clear, red,
          green and blue from the lowest bit up (Materialise Magics).
  vec3:
    seq:
      - id: x
        type: f4
      - id: y
        type: f4
      - id: z
        type: f4
