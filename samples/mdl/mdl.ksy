meta:
  id: mdl
  title: Quake MDL (alias model, IDPO version 6)
  application: Quake
  file-extension: mdl
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  An 84-byte header ('IDPO', version 6, scale and origin, radius, eye position, counts,
  sync type, flags, size), then the skins (one byte per pixel, single or grouped), one
  texture coordinate per vertex, the triangles, and the frames (single poses or timed
  groups of poses), each vertex packed into 4 bytes.
doc-ref: https://github.com/id-Software/Quake/blob/master/WinQuake/modelgen.h
seq:
  - id: magic
    contents: IDPO
  - id: version
    type: s4
  - id: scale
    type: vec3
  - id: origin
    type: vec3
  - id: bounding_radius
    type: f4
  - id: eye_position
    type: vec3
  - id: num_skins
    type: s4
  - id: skin_width
    type: s4
  - id: skin_height
    type: s4
  - id: num_verts
    type: s4
  - id: num_tris
    type: s4
  - id: num_frames
    type: s4
  - id: sync_type
    type: s4
  - id: flags
    type: s4
  - id: size
    type: f4
  - id: skins
    type: skin
    repeat: expr
    repeat-expr: num_skins
  - id: st_verts
    type: st_vert
    repeat: expr
    repeat-expr: num_verts
  - id: triangles
    type: triangle
    repeat: expr
    repeat-expr: num_tris
  - id: frames
    type: frame
    repeat: expr
    repeat-expr: num_frames
types:
  vec3:
    seq:
      - id: x
        type: f4
      - id: y
        type: f4
      - id: z
        type: f4
  skin:
    seq:
      - id: type
        type: s4
      - id: pixels
        size: _root.skin_width * _root.skin_height
        if: type == 0
      - id: group
        type: skin_group
        if: type != 0
  skin_group:
    seq:
      - id: num_skins
        type: s4
      - id: intervals
        type: f4
        repeat: expr
        repeat-expr: num_skins
      - id: pixels
        size: _root.skin_width * _root.skin_height
        repeat: expr
        repeat-expr: num_skins
  st_vert:
    seq:
      - id: on_seam
        type: s4
      - id: s
        type: s4
      - id: t
        type: s4
  triangle:
    seq:
      - id: faces_front
        type: s4
      - id: vertices
        type: s4
        repeat: expr
        repeat-expr: 3
  trivertx:
    seq:
      - id: x
        type: u1
      - id: y
        type: u1
      - id: z
        type: u1
      - id: normal_index
        type: u1
  pose:
    seq:
      - id: bbox_min
        type: trivertx
      - id: bbox_max
        type: trivertx
      - id: name
        type: strz
        size: 16
        encoding: ASCII
      - id: verts
        type: trivertx
        repeat: expr
        repeat-expr: _root.num_verts
  frame:
    seq:
      - id: type
        type: s4
      - id: single
        type: pose
        if: type == 0
      - id: group
        type: frame_group
        if: type != 0
  frame_group:
    seq:
      - id: num_frames
        type: s4
      - id: bbox_min
        type: trivertx
      - id: bbox_max
        type: trivertx
      - id: intervals
        type: f4
        repeat: expr
        repeat-expr: num_frames
      - id: poses
        type: pose
        repeat: expr
        repeat-expr: num_frames
