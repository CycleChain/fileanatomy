meta:
  id: gltf
  title: glTF binary (GLB)
  file-extension: [glb, gltf]
  xref:
    mime: model/gltf-binary
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  A GLB file is a 12-byte header (magic "glTF", version 2, total length) and chunks, each a
  length, a type and data: first JSON (0x4E4F534A) with the scene description, then BIN
  (0x004E4942) with the binary buffer that bufferViews and accessors point into. A .gltf file
  is the JSON alone.
doc-ref: https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#glb-file-format-specification
seq:
  - id: magic
    contents: glTF
  - id: version
    type: u4
  - id: length
    type: u4
  - id: chunks
    type: chunk
    repeat: eos
types:
  chunk:
    seq:
      - id: length
        type: u4
      - id: type
        type: u4
        enum: chunk_type
      - id: data
        size: length
enums:
  chunk_type:
    0x4e4f534a: json
    0x004e4942: bin
