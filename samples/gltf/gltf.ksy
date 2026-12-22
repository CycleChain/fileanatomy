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
  is the JSON alone. Container version 1, the KHR_binary_glTF extension of glTF 1.0, has no
  chunks: the length and format of the JSON follow the total length, then the JSON and the body.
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
    if: version != 1
  - id: v1
    type: v1
    if: version == 1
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
  v1:
    doc-ref: https://github.com/KhronosGroup/glTF/tree/main/extensions/1.0/Khronos/KHR_binary_glTF
    seq:
      - id: content_length
        type: u4
      - id: content_format
        type: u4
        enum: content_format
      - id: content
        size: content_length
      - id: body
        size: _root.length - 20 - content_length
enums:
  content_format:
    0: json
  chunk_type:
    0x4e4f534a: json
    0x004e4942: bin
