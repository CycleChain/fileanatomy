meta:
  id: deb
  title: Debian binary package (ar archive)
  file-extension:
    - deb
    - udeb
  xref:
    mime: application/vnd.debian.binary-package
  license: Apache-2.0
  ks-version: '0.11'
  encoding: ASCII
doc: |
  A .deb file is a Unix ar archive: the 8-byte signature "!<arch>\n", then members, each with a
  60-byte text header and its data, padded to an even offset with "\n". Debian packages hold three
  members in this order: debian-binary ("2.0\n"), control.tar.{gz,xz,zst} and data.tar.{gz,xz,zst,bz2}.
  Numbers in member headers are decimal ASCII (the mode is octal), padded with spaces.
doc-ref: https://manpages.debian.org/deb.5
seq:
  - id: magic
    contents: "!<arch>\n"
  - id: members
    type: member
    repeat: eos
types:
  member:
    seq:
      - id: name
        type: str
        size: 16
        doc: Space-padded name; GNU ar ends it with "/", BSD long names are "#1/<len>".
      - id: mtime
        type: str
        size: 12
        doc: Modification time, decimal seconds since 1970-01-01 UTC.
      - id: owner_id
        type: str
        size: 6
      - id: group_id
        type: str
        size: 6
      - id: mode
        type: str
        size: 8
        doc: Octal permission bits.
      - id: size_str
        type: str
        size: 10
        pad-right: 0x20
      - id: end_marker
        contents: "`\n"
      - id: data
        size: size
      - id: pad
        size: size % 2
        doc: One "\n" after an odd-sized member keeps members at even offsets.
    instances:
      size:
        value: size_str.to_i
      compression:
        value: >-
          size >= 2 and data[0] == 0x1f and data[1] == 0x8b ? "gzip" :
          size >= 6 and data[0] == 0xfd and data[1] == 0x37 ? "xz" :
          size >= 4 and data[0] == 0x28 and data[1] == 0xb5 ? "zstd" :
          size >= 3 and data[0] == 0x42 and data[1] == 0x5a ? "bzip2" : "none"
