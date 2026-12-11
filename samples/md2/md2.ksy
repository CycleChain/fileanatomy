meta:
  id: md2
  title: Quake II MD2 model
  application: Quake II
  file-extension: md2
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A 68-byte header ('IDP2', version 8, skin size, frame size, six counts, five lump
  offsets and the end offset), then the lumps it points to: 64-byte skin names, s/t
  texture coordinates, triangles, frames of compressed vertices and the GL command list.
doc-ref: https://github.com/id-Software/Quake-2/blob/master/qcommon/qfiles.h
seq:
  - id: magic
    contents: IDP2
  - id: version
    type: s4
  - id: skin_width
    type: s4
  - id: skin_height
    type: s4
  - id: frame_size
    type: s4
  - id: num_skins
    type: s4
  - id: num_vertices
    type: s4
  - id: num_texcoords
    type: s4
  - id: num_triangles
    type: s4
  - id: num_glcmds
    type: s4
  - id: num_frames
    type: s4
  - id: ofs_skins
    type: s4
  - id: ofs_texcoords
    type: s4
  - id: ofs_triangles
    type: s4
  - id: ofs_frames
    type: s4
  - id: ofs_glcmds
    type: s4
  - id: ofs_end
    type: s4
instances:
  skins:
    pos: ofs_skins
    type: strz
    size: 64
    encoding: ASCII
    repeat: expr
    repeat-expr: num_skins
  texcoords:
    pos: ofs_texcoords
    type: texcoord
    repeat: expr
    repeat-expr: num_texcoords
  triangles:
    pos: ofs_triangles
    type: triangle
    repeat: expr
    repeat-expr: num_triangles
  frames:
    pos: ofs_frames
    type: frame
    size: frame_size
    repeat: expr
    repeat-expr: num_frames
  glcmds:
    pos: ofs_glcmds
    type: glcmd
    repeat: until
    repeat-until: _.count == 0
types:
  texcoord:
    seq:
      - id: s
        type: s2
      - id: t
        type: s2
  triangle:
    seq:
      - id: vertex_indexes
        type: u2
        repeat: expr
        repeat-expr: 3
      - id: texcoord_indexes
        type: u2
        repeat: expr
        repeat-expr: 3
  vec3:
    seq:
      - id: x
        type: f4
      - id: y
        type: f4
      - id: z
        type: f4
  frame:
    seq:
      - id: scale
        type: vec3
      - id: translate
        type: vec3
      - id: name
        type: strz
        size: 16
        encoding: ASCII
      - id: vertices
        type: vertex
        repeat: expr
        repeat-expr: _root.num_vertices
  vertex:
    seq:
      - id: x
        type: u1
      - id: y
        type: u1
      - id: z
        type: u1
      - id: normal_index
        type: u1
  glcmd:
    seq:
      - id: count
        type: s4
      - id: vertices
        type: glvertex
        repeat: expr
        repeat-expr: 'count < 0 ? -count : count'
  glvertex:
    seq:
      - id: s
        type: f4
      - id: t
        type: f4
      - id: vertex_index
        type: s4
