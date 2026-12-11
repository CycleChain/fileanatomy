meta:
  id: rws
  title: RenderWare binary stream (.dff, .txd, .rws)
  file-extension: [dff, txd, rws]
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A RenderWare binary stream is a tree of chunks. Every chunk is a 12-byte header (type,
  body size that excludes the header, and a library ID stamp with the RenderWare version and
  build) followed by its body. Container chunks such as Clump, Frame List, Geometry List,
  Geometry, Material, Atomic, Texture Dictionary and Extension hold further chunks; a Struct
  chunk holds the parent's own fields and a String chunk NUL-terminated text.
doc-ref: https://gtamods.com/wiki/RenderWare_binary_stream_file
seq:
  - id: chunks
    type: chunk
    repeat: eos
types:
  chunk:
    seq:
      - id: type
        type: u4
        enum: chunk_type
      - id: size
        type: u4
      - id: library_id
        type: u4
      - id: body
        size: size
        type:
          switch-on: type
          cases:
            'chunk_type::string': str_body
            'chunk_type::extension': chunks
            'chunk_type::texture': chunks
            'chunk_type::material': chunks
            'chunk_type::material_list': chunks
            'chunk_type::world': chunks
            'chunk_type::frame_list': chunks
            'chunk_type::geometry': chunks
            'chunk_type::clump': chunks
            'chunk_type::atomic': chunks
            'chunk_type::texture_native': chunks
            'chunk_type::texture_dictionary': chunks
            'chunk_type::geometry_list': chunks
    instances:
      stamped:
        value: (library_id & 0xffff0000) != 0
        doc: True for stamps written by RenderWare 3.1.0.1 and later.
      version:
        value: 'stamped ? ((((library_id >> 14) & 0x3ff00) + 0x30000) | ((library_id >> 16) & 0x3f)) : library_id << 8'
        doc: The version as 0x3MRBB, e.g. 0x36003 for 3.6.0.3.
      build:
        value: 'stamped ? library_id & 0xffff : 0'
  chunks:
    seq:
      - id: chunks
        type: chunk
        repeat: eos
  str_body:
    seq:
      - id: value
        type: strz
        encoding: ASCII
      - id: padding
        size-eos: true
enums:
  chunk_type:
    0x01: struct
    0x02: string
    0x03: extension
    0x05: camera
    0x06: texture
    0x07: material
    0x08: material_list
    0x0b: world
    0x0e: frame_list
    0x0f: geometry
    0x10: clump
    0x12: light
    0x14: atomic
    0x15: texture_native
    0x16: texture_dictionary
    0x1a: geometry_list
    0x1b: anim_animation
    0x2b: uv_animation_dictionary
