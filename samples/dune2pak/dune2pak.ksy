meta:
  id: dune2pak
  title: Westwood Dune II PAK archive
  file-extension: pak
  license: Apache-2.0
  ks-version: '0.11'
  endian: le
doc: |
  No magic. A table of entries, each a 32-bit file offset and a NUL-terminated DOS 8.3 name,
  ended by a 0 offset (or by an offset equal to the archive size in some writers); then the
  files. The first offset equals the table length; a file runs to the next offset.
doc-ref: https://moddingwiki.shikadi.net/wiki/PAK_Format_(Westwood)
seq:
  - id: entries
    type: entry
    repeat: until
    repeat-until: _.offset == 0 or _.offset == _io.size
types:
  entry:
    seq:
      - id: offset
        type: u4
      - id: name
        type: strz
        encoding: ASCII
        if: offset != 0 and offset != _io.size
instances:
  first_file:
    pos: entries[0].offset
    size: entries[1].offset - entries[0].offset
    if: entries.size > 2
