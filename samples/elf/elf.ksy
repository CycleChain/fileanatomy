meta:
  id: elf
  title: Executable and Linkable Format (ELF)
  file-extension:
    - elf
    - so
    - o
    - out
  xref:
    mime: application/x-elf
  license: Apache-2.0
  ks-version: '0.11'
doc: |
  ELF object file: a 16-byte identification block (e_ident), the ELF header,
  a program header table (segments, for loading) and a section header table
  (sections, for linking). EI_CLASS picks 32- or 64-bit field widths and
  EI_DATA picks the byte order of everything after e_ident. Counts too big for the 16-bit
  header fields are in section header 0 (extended numbering).
doc-ref: https://refspecs.linuxfoundation.org/elf/gabi4+/contents.html
seq:
  - id: ident
    type: e_ident
  - id: body
    type: elf_body
    doc: Everything after e_ident, read in the byte order EI_DATA names.
types:
  e_ident:
    seq:
      - id: magic
        contents: [0x7f, 'ELF']
      - id: ei_class
        type: u1
        enum: ei_class
        doc: 1 = 32-bit, 2 = 64-bit addresses and offsets.
      - id: ei_data
        type: u1
        enum: ei_data
        doc: 1 = little-endian, 2 = big-endian.
      - id: ei_version
        type: u1
      - id: ei_osabi
        type: u1
        enum: os_abi
      - id: ei_abiversion
        type: u1
      - id: padding
        size: 7
  elf_body:
    meta:
      endian:
        switch-on: _root.ident.ei_data
        cases:
          'ei_data::lsb': le
          'ei_data::msb': be
    seq:
      - id: e_type
        type: u2
        enum: obj_type
      - id: e_machine
        type: u2
        enum: machine
        doc: Target processor architecture.
      - id: e_version
        type: u4
      - id: e_entry
        type:
          switch-on: _root.ident.ei_class
          cases:
            'ei_class::b32': u4
            'ei_class::b64': u8
        doc: |
          Virtual address where execution starts. With PowerPC64 ELFv1 it is the address of a function
          descriptor; on ARM and MIPS an odd address selects the Thumb or compressed instruction set.
      - id: e_phoff
        type:
          switch-on: _root.ident.ei_class
          cases:
            'ei_class::b32': u4
            'ei_class::b64': u8
        doc: File offset of the program header table.
      - id: e_shoff
        type:
          switch-on: _root.ident.ei_class
          cases:
            'ei_class::b32': u4
            'ei_class::b64': u8
        doc: File offset of the section header table.
      - id: e_flags
        type: u4
        doc: Architecture-specific flags.
      - id: e_ehsize
        type: u2
      - id: e_phentsize
        type: u2
      - id: e_phnum
        type: u2
        doc: 0xFFFF (PN_XNUM) means the count is in sh_info of section header 0.
      - id: e_shentsize
        type: u2
      - id: e_shnum
        type: u2
        doc: 0 with a section header table means the count is in sh_size of section header 0.
      - id: e_shstrndx
        type: u2
        doc: |
          Index of the section that holds section names (.shstrtab); 0xFFFF (SHN_XINDEX) means it is
          in sh_link of section header 0.
    instances:
      section_zero:
        pos: e_shoff
        size: e_shentsize
        type: section_header
        if: e_shoff != 0 and e_shentsize != 0
        doc: Section header 0; its size, link and info hold the counts that do not fit the ELF header.
      num_program_headers:
        value: 'e_phnum == 0xffff and e_shoff != 0 ? section_zero.sh_info : e_phnum'
      num_section_headers:
        value: 'e_shnum == 0 and e_shoff != 0 and e_shentsize != 0 ? section_zero.sh_size : e_shnum'
      name_section_index:
        value: 'e_shstrndx == 0xffff and e_shoff != 0 ? section_zero.sh_link : e_shstrndx'
      program_headers:
        pos: e_phoff
        size: e_phentsize
        type: program_header
        repeat: expr
        repeat-expr: num_program_headers
        if: e_phoff != 0 and e_phentsize != 0
      section_headers:
        pos: e_shoff
        size: e_shentsize
        type: section_header
        repeat: expr
        repeat-expr: num_section_headers
        if: e_shoff != 0 and e_shentsize != 0
      shstrtab:
        value: section_headers[name_section_index]
        if: e_shoff != 0 and e_shentsize != 0 and name_section_index < num_section_headers
        doc: Section header of the section-name string table.
    types:
      program_header:
        doc: One segment. ELF64 moves p_flags right after p_type for alignment.
        seq:
          - id: p_type
            type: u4
            enum: ph_type
          - id: p_flags64
            type: u4
            if: _root.ident.ei_class == ei_class::b64
          - id: p_offset
            type:
              switch-on: _root.ident.ei_class
              cases:
                'ei_class::b32': u4
                'ei_class::b64': u8
            doc: Start of the segment in the file.
          - id: p_vaddr
            type:
              switch-on: _root.ident.ei_class
              cases:
                'ei_class::b32': u4
                'ei_class::b64': u8
            doc: Virtual address it is mapped to.
          - id: p_paddr
            type:
              switch-on: _root.ident.ei_class
              cases:
                'ei_class::b32': u4
                'ei_class::b64': u8
          - id: p_filesz
            type:
              switch-on: _root.ident.ei_class
              cases:
                'ei_class::b32': u4
                'ei_class::b64': u8
          - id: p_memsz
            type:
              switch-on: _root.ident.ei_class
              cases:
                'ei_class::b32': u4
                'ei_class::b64': u8
            doc: If larger than p_filesz, the rest is zero-filled (.bss).
          - id: p_flags32
            type: u4
            if: _root.ident.ei_class == ei_class::b32
          - id: p_align
            type:
              switch-on: _root.ident.ei_class
              cases:
                'ei_class::b32': u4
                'ei_class::b64': u8
        instances:
          p_flags:
            value: '_root.ident.ei_class == ei_class::b64 ? p_flags64 : p_flags32'
            doc: Permission bits, 4 = R, 2 = W, 1 = X.
          body:
            io: _root._io
            pos: p_offset
            size: p_filesz
            if: p_filesz != 0
      section_header:
        seq:
          - id: sh_name
            type: u4
            doc: Offset of the section name inside .shstrtab.
          - id: sh_type
            type: u4
            enum: sh_type
          - id: sh_flags
            type:
              switch-on: _root.ident.ei_class
              cases:
                'ei_class::b32': u4
                'ei_class::b64': u8
            doc: |
              1 = W writable, 2 = A occupies memory, 4 = X executable, 0x10 = M mergeable, 0x20 = S strings,
              0x40 = I sh_info is a section index, 0x80 = L link order, 0x100 = O OS-specific, 0x200 = G group,
              0x400 = T thread-local, 0x800 = C compressed.
          - id: sh_addr
            type:
              switch-on: _root.ident.ei_class
              cases:
                'ei_class::b32': u4
                'ei_class::b64': u8
          - id: sh_offset
            type:
              switch-on: _root.ident.ei_class
              cases:
                'ei_class::b32': u4
                'ei_class::b64': u8
          - id: sh_size
            type:
              switch-on: _root.ident.ei_class
              cases:
                'ei_class::b32': u4
                'ei_class::b64': u8
          - id: sh_link
            type: u4
          - id: sh_info
            type: u4
          - id: sh_addralign
            type:
              switch-on: _root.ident.ei_class
              cases:
                'ei_class::b32': u4
                'ei_class::b64': u8
          - id: sh_entsize
            type:
              switch-on: _root.ident.ei_class
              cases:
                'ei_class::b32': u4
                'ei_class::b64': u8
            doc: Size of one entry for table sections (symbols, relocations).
        instances:
          has_body:
            value: sh_type != sh_type::null_type and sh_type != sh_type::nobits and sh_size != 0
          name:
            io: _root._io
            pos: _parent.shstrtab.sh_offset + sh_name
            type: strz
            encoding: ASCII
            if: _parent.name_section_index < _parent.num_section_headers and _parent.shstrtab.has_body
          body:
            io: _root._io
            pos: sh_offset
            size: sh_size
            type:
              switch-on: sh_type
              cases:
                'sh_type::strtab': string_table
            if: has_body
            doc: Section contents. String tables are split into names; others stay raw.
  string_table:
    seq:
      - id: entries
        type: strz
        encoding: ASCII
        repeat: eos
enums:
  ei_class:
    1: b32
    2: b64
  ei_data:
    1: lsb
    2: msb
  os_abi:
    0: system_v
    1: hp_ux
    2: netbsd
    3: linux
    6: solaris
    7: aix
    8: irix
    9: freebsd
    12: openbsd
    97: arm
    255: standalone
  obj_type:
    0: none
    1: rel
    2: exec
    3: dyn
    4: core
  machine:
    0: none
    2: sparc
    3: x86
    8: mips
    20: powerpc
    21: powerpc64
    22: s390
    40: arm
    43: sparcv9
    62: x86_64
    183: aarch64
    243: riscv
    247: bpf
    258: loongarch
    0x9026: alpha
  ph_type:
    0: null_type
    1: load
    2: dynamic
    3: interp
    4: note
    5: shlib
    6: phdr
    7: tls
    0x6474e550: gnu_eh_frame
    0x6474e551: gnu_stack
    0x6474e552: gnu_relro
    0x6474e553: gnu_property
  sh_type:
    0: null_type
    1: progbits
    2: symtab
    3: strtab
    4: rela
    5: hash
    6: dynamic
    7: note
    8: nobits
    9: rel
    10: shlib
    11: dynsym
    14: init_array
    15: fini_array
    16: preinit_array
    17: group
    18: symtab_shndx
    0x6ffffff6: gnu_hash
    0x6ffffffd: verdef
    0x6ffffffe: verneed
    0x6fffffff: versym
