meta:
  id: macho
  title: Mach-O executable and library format
  file-extension:
    - macho
    - dylib
    - bundle
  xref:
    mime: application/x-mach-binary
  license: Apache-2.0
  ks-version: '0.11'
doc: |
  Mach-O object file used by macOS, iOS and the other Apple platforms: a
  mach_header (32 or 64 bit), then `ncmds` load commands. Each command starts
  with `cmd` and `cmdsize`; segment commands carry section headers, and the
  rest point into __LINKEDIT (symbol and string tables, dyld info, chained
  fixups, the code signature) by file offset. The magic picks both the word
  size and the byte order of everything after it, except the code signature,
  which is always big-endian. Fat/universal files (0xCAFEBABE) are not covered.
doc-ref:
  - https://github.com/apple-oss-distributions/xnu/blob/main/EXTERNAL_HEADERS/mach-o/loader.h
  - https://github.com/apple-oss-distributions/xnu/blob/main/osfmk/kern/cs_blobs.h
seq:
  - id: magic
    type: u4be
    enum: magic_type
    doc: Read big-endian; 0xCFFAEDFE is a little-endian 64-bit file.
  - id: header
    type: mach_o
    doc: Header and load commands, read in the byte order the magic names.
instances:
  is_64:
    value: magic == magic_type::le_64 or magic == magic_type::be_64
  is_le:
    value: magic == magic_type::le_64 or magic == magic_type::le_32
types:
  mach_o:
    meta:
      endian:
        switch-on: _root.is_le
        cases:
          true: le
          false: be
    seq:
      - id: cputype
        type: u4
        enum: cpu_type
        doc: Target processor architecture.
      - id: cpusubtype
        type: u4
        doc: CPU variant; the top byte holds capability bits (for ARM64, subtype 2 is arm64e).
      - id: filetype
        type: u4
        enum: file_type
      - id: ncmds
        type: u4
        doc: Number of load commands after the header.
      - id: sizeofcmds
        type: u4
        doc: Total size of all load commands in bytes.
      - id: flags
        type: u4
        doc: MH_* bits, e.g. 0x1 NOUNDEFS, 0x4 DYLDLINK, 0x80 TWOLEVEL, 0x200000 PIE.
      - id: reserved
        type: u4
        if: _root.is_64
        doc: Padding to 8-byte alignment; 64-bit headers only.
      - id: load_commands
        type: load_command
        repeat: expr
        repeat-expr: ncmds
    instances:
      is_pie:
        value: (flags & 0x200000) != 0
    types:
      load_command:
        seq:
          - id: cmd
            type: u4
            enum: load_command_type
            doc: Command type; the high bit (LC_REQ_DYLD) means dyld must understand it.
          - id: cmdsize
            type: u4
            doc: Size of the whole command including these 8 bytes; a multiple of 4 or 8.
          - id: body
            size: cmdsize - 8
            type:
              switch-on: cmd
              cases:
                'load_command_type::segment': segment_command
                'load_command_type::segment_64': segment_command_64
                'load_command_type::symtab': symtab_command
                'load_command_type::dysymtab': dysymtab_command
                'load_command_type::load_dylib': dylib_command
                'load_command_type::id_dylib': dylib_command
                'load_command_type::lazy_load_dylib': dylib_command
                'load_command_type::load_weak_dylib': dylib_command
                'load_command_type::reexport_dylib': dylib_command
                'load_command_type::load_upward_dylib': dylib_command
                'load_command_type::load_dylinker': lc_str_command
                'load_command_type::id_dylinker': lc_str_command
                'load_command_type::dyld_environment': lc_str_command
                'load_command_type::rpath': lc_str_command
                'load_command_type::uuid': uuid_command
                'load_command_type::build_version': build_version_command
                'load_command_type::version_min_macosx': version_min_command
                'load_command_type::version_min_iphoneos': version_min_command
                'load_command_type::version_min_tvos': version_min_command
                'load_command_type::version_min_watchos': version_min_command
                'load_command_type::source_version': source_version_command
                'load_command_type::main': entry_point_command
                'load_command_type::code_signature': linkedit_data_command
                'load_command_type::segment_split_info': linkedit_data_command
                'load_command_type::function_starts': linkedit_data_command
                'load_command_type::data_in_code': linkedit_data_command
                'load_command_type::dylib_code_sign_drs': linkedit_data_command
                'load_command_type::linker_optimization_hint': linkedit_data_command
                'load_command_type::atom_info': linkedit_data_command
                'load_command_type::dyld_exports_trie': linkedit_data_command
                'load_command_type::dyld_chained_fixups': linkedit_data_command
                'load_command_type::dyld_info': dyld_info_command
                'load_command_type::dyld_info_only': dyld_info_command
                'load_command_type::encryption_info': encryption_info_command
                'load_command_type::encryption_info_64': encryption_info_command_64
                'load_command_type::linker_option': linker_option_command
                'load_command_type::note': note_command
            doc: Command body; unknown commands (LC_THREAD and others) stay raw bytes.

      segment_command_64:
        seq:
          - id: segname
            type: str
            size: 16
            terminator: 0
            encoding: ASCII
            doc: Segment name such as __TEXT or __LINKEDIT, NUL-padded.
          - id: vmaddr
            type: u8
            doc: Virtual address the segment is mapped at.
          - id: vmsize
            type: u8
          - id: fileoff
            type: u8
            doc: File offset of the segment data.
          - id: filesize
            type: u8
          - id: maxprot
            type: u4
            doc: Most permissive protection allowed (1 r, 2 w, 4 x).
          - id: initprot
            type: u4
            doc: Protection when first mapped.
          - id: nsects
            type: u4
          - id: flags
            type: u4
          - id: sections
            type: section_64
            repeat: expr
            repeat-expr: nsects

      section_64:
        seq:
          - id: sectname
            type: str
            size: 16
            terminator: 0
            encoding: ASCII
          - id: segname
            type: str
            size: 16
            terminator: 0
            encoding: ASCII
          - id: addr
            type: u8
            doc: Virtual address of the section.
          - id: size
            type: u8
          - id: offset
            type: u4
            doc: File offset of the section data; 0 for zero-fill sections.
          - id: align
            type: u4
            doc: Alignment as a power of two.
          - id: reloff
            type: u4
          - id: nreloc
            type: u4
          - id: flags
            type: u4
            doc: Low byte is the section type, the upper 24 bits are attributes.
          - id: reserved1
            type: u4
            doc: Index into the indirect symbol table for stub and pointer sections.
          - id: reserved2
            type: u4
            doc: Stub size for __stubs.
          - id: reserved3
            type: u4
        instances:
          section_type:
            value: flags & 0xff
            enum: section_type
          is_zerofill:
            value: >-
              section_type == section_type::zerofill or
              section_type == section_type::gb_zerofill or
              section_type == section_type::thread_local_zerofill
          data:
            io: _root._io
            pos: offset
            size: size
            if: offset != 0 and not is_zerofill
          relocations:
            io: _root._io
            pos: reloff
            type: relocation_info
            repeat: expr
            repeat-expr: nreloc
            if: nreloc != 0

      segment_command:
        seq:
          - id: segname
            type: str
            size: 16
            terminator: 0
            encoding: ASCII
          - id: vmaddr
            type: u4
          - id: vmsize
            type: u4
          - id: fileoff
            type: u4
          - id: filesize
            type: u4
          - id: maxprot
            type: u4
          - id: initprot
            type: u4
          - id: nsects
            type: u4
          - id: flags
            type: u4
          - id: sections
            type: section
            repeat: expr
            repeat-expr: nsects

      section:
        doc: 32-bit section header; same fields as section_64 with 4-byte addr and size.
        seq:
          - id: sectname
            type: str
            size: 16
            terminator: 0
            encoding: ASCII
          - id: segname
            type: str
            size: 16
            terminator: 0
            encoding: ASCII
          - id: addr
            type: u4
          - id: size
            type: u4
          - id: offset
            type: u4
          - id: align
            type: u4
          - id: reloff
            type: u4
          - id: nreloc
            type: u4
          - id: flags
            type: u4
          - id: reserved1
            type: u4
          - id: reserved2
            type: u4
        instances:
          section_type:
            value: flags & 0xff
            enum: section_type
          is_zerofill:
            value: >-
              section_type == section_type::zerofill or
              section_type == section_type::gb_zerofill or
              section_type == section_type::thread_local_zerofill
          data:
            io: _root._io
            pos: offset
            size: size
            if: offset != 0 and not is_zerofill
          relocations:
            io: _root._io
            pos: reloff
            type: relocation_info
            repeat: expr
            repeat-expr: nreloc
            if: nreloc != 0

      relocation_info:
        doc: |
          Relocation: r_address, then a word packing r_symbolnum (24 bits),
          r_pcrel, r_length (2), r_extern and r_type (4). The bit order follows the
          file's byte order, so the packed word is kept whole.
        seq:
          - id: r_address
            type: s4
          - id: r_info
            type: u4

      symtab_command:
        seq:
          - id: symoff
            type: u4
            doc: File offset of the nlist symbol table.
          - id: nsyms
            type: u4
          - id: stroff
            type: u4
            doc: File offset of the symbol string table.
          - id: strsize
            type: u4
        instances:
          symbols:
            io: _root._io
            pos: symoff
            type: nlist
            repeat: expr
            repeat-expr: nsyms
            if: nsyms != 0
          strings:
            io: _root._io
            pos: stroff
            size: strsize
            type: string_table
            if: strsize != 0

      string_table:
        seq:
          - id: items
            type: strz
            encoding: UTF-8
            eos-error: false
            repeat: eos
            doc: NUL-separated symbol names; trailing padding shows up as empty strings.

      nlist:
        doc: nlist_64 (16 bytes) or nlist (12 bytes) symbol entry.
        seq:
          - id: n_strx
            type: u4
            doc: Index of the name in the string table.
          - id: n_type
            type: u1
            doc: Bits 0xE0 STAB, 0x10 PEXT, 0x0E type (UNDF, ABS, SECT, PBUD, INDR), 0x01 EXT.
          - id: n_sect
            type: u1
            doc: 1-based section number, or 0 (NO_SECT).
          - id: n_desc
            type: u2
          - id: n_value
            type:
              switch-on: _root.is_64
              cases:
                true: u8
                false: u4
            doc: Symbol address or value.
        instances:
          is_stab:
            value: (n_type & 0xe0) != 0
          is_external:
            value: (n_type & 0x01) != 0
          symbol_type:
            value: n_type & 0x0e
            enum: nlist_type
          name:
            io: _root._io
            pos: _parent.stroff + n_strx
            type: strz
            encoding: UTF-8
            if: n_strx < _parent.strsize

      dysymtab_command:
        seq:
          - id: ilocalsym
            type: u4
          - id: nlocalsym
            type: u4
          - id: iextdefsym
            type: u4
          - id: nextdefsym
            type: u4
          - id: iundefsym
            type: u4
          - id: nundefsym
            type: u4
          - id: tocoff
            type: u4
          - id: ntoc
            type: u4
          - id: modtaboff
            type: u4
          - id: nmodtab
            type: u4
          - id: extrefsymoff
            type: u4
          - id: nextrefsyms
            type: u4
          - id: indirectsymoff
            type: u4
            doc: File offset of the indirect symbol table used by stubs and GOT entries.
          - id: nindirectsyms
            type: u4
          - id: extreloff
            type: u4
          - id: nextrel
            type: u4
          - id: locreloff
            type: u4
          - id: nlocrel
            type: u4
        instances:
          indirect_symbols:
            io: _root._io
            pos: indirectsymoff
            type: u4
            repeat: expr
            repeat-expr: nindirectsyms
            if: nindirectsyms != 0
            doc: Symbol-table index for each stub and lazy or non-lazy pointer.
          external_relocations:
            io: _root._io
            pos: extreloff
            type: relocation_info
            repeat: expr
            repeat-expr: nextrel
            if: nextrel != 0
          local_relocations:
            io: _root._io
            pos: locreloff
            type: relocation_info
            repeat: expr
            repeat-expr: nlocrel
            if: nlocrel != 0

      lc_str_command:
        doc: LC_LOAD_DYLINKER, LC_ID_DYLINKER, LC_DYLD_ENVIRONMENT and LC_RPATH.
        seq:
          - id: name_offset
            type: u4
            doc: Offset of the string from the start of the load command.
        instances:
          name:
            pos: name_offset - 8
            type: strz
            encoding: UTF-8
            if: name_offset >= 12

      dylib_command:
        seq:
          - id: name_offset
            type: u4
            doc: Offset of the install name from the start of the load command.
          - id: timestamp
            type: u4
          - id: current_version
            type: packed_version
            doc: Version of the library the file was linked against.
          - id: compatibility_version
            type: packed_version
            doc: Oldest library version that still works.
        instances:
          name:
            pos: name_offset - 8
            type: strz
            encoding: UTF-8
            if: name_offset >= 24

      packed_version:
        doc: X.Y.Z packed as xxxx.yy.zz in 16.8.8 bits.
        seq:
          - id: raw
            type: u4
        instances:
          major:
            value: raw >> 16
          minor:
            value: (raw >> 8) & 0xff
          patch:
            value: raw & 0xff

      uuid_command:
        seq:
          - id: uuid
            size: 16
            doc: Unique build ID; matches the binary to its dSYM.

      build_version_command:
        seq:
          - id: platform
            type: u4
            enum: platform
          - id: minos
            type: packed_version
            doc: Minimum OS version required.
          - id: sdk
            type: packed_version
          - id: ntools
            type: u4
          - id: tools
            type: build_tool_version
            repeat: expr
            repeat-expr: ntools

      build_tool_version:
        seq:
          - id: tool
            type: u4
            enum: tool
          - id: version
            type: packed_version

      version_min_command:
        seq:
          - id: version
            type: packed_version
            doc: Minimum OS version required.
          - id: sdk
            type: packed_version

      source_version_command:
        seq:
          - id: version
            type: u8
            doc: A.B.C.D.E packed into 24.10.10.10.10 bits.

      entry_point_command:
        doc: LC_MAIN.
        seq:
          - id: entryoff
            type: u8
            doc: File offset of main().
          - id: stacksize
            type: u8
            doc: Initial stack size; 0 means the default.

      linkedit_data_command:
        seq:
          - id: dataoff
            type: u4
            doc: File offset of the data inside __LINKEDIT.
          - id: datasize
            type: u4
        instances:
          data:
            io: _root._io
            pos: dataoff
            size: datasize
            if: datasize != 0
            type:
              switch-on: _parent.cmd
              cases:
                'load_command_type::code_signature': cs_super_blob
                'load_command_type::dyld_chained_fixups': dyld_chained_fixups_header

      dyld_info_command:
        doc: Offsets of the compressed dyld opcode streams and the export trie.
        seq:
          - id: rebase_off
            type: u4
          - id: rebase_size
            type: u4
          - id: bind_off
            type: u4
          - id: bind_size
            type: u4
          - id: weak_bind_off
            type: u4
          - id: weak_bind_size
            type: u4
          - id: lazy_bind_off
            type: u4
          - id: lazy_bind_size
            type: u4
          - id: export_off
            type: u4
          - id: export_size
            type: u4
        instances:
          rebase:
            io: _root._io
            pos: rebase_off
            size: rebase_size
            if: rebase_size != 0
          bind:
            io: _root._io
            pos: bind_off
            size: bind_size
            if: bind_size != 0
          weak_bind:
            io: _root._io
            pos: weak_bind_off
            size: weak_bind_size
            if: weak_bind_size != 0
          lazy_bind:
            io: _root._io
            pos: lazy_bind_off
            size: lazy_bind_size
            if: lazy_bind_size != 0
          export_trie:
            io: _root._io
            pos: export_off
            size: export_size
            if: export_size != 0

      encryption_info_command:
        seq:
          - id: cryptoff
            type: u4
          - id: cryptsize
            type: u4
          - id: cryptid
            type: u4
            doc: 0 = not encrypted.

      encryption_info_command_64:
        seq:
          - id: cryptoff
            type: u4
            doc: Start of the encrypted range.
          - id: cryptsize
            type: u4
          - id: cryptid
            type: u4
            doc: 0 = not encrypted.
          - id: pad
            type: u4

      linker_option_command:
        seq:
          - id: count
            type: u4
          - id: options
            type: strz
            encoding: UTF-8
            repeat: expr
            repeat-expr: count

      note_command:
        seq:
          - id: data_owner
            type: str
            size: 16
            terminator: 0
            encoding: ASCII
          - id: offset
            type: u8
          - id: size
            type: u8

      dyld_chained_fixups_header:
        seq:
          - id: fixups_version
            type: u4
          - id: starts_offset
            type: u4
            doc: Offset of dyld_chained_starts_in_image within this blob.
          - id: imports_offset
            type: u4
          - id: symbols_offset
            type: u4
          - id: imports_count
            type: u4
            doc: Number of imported symbols dyld binds.
          - id: imports_format
            type: u4
            enum: chained_import_format
          - id: symbols_format
            type: u4
            doc: 0 = uncompressed, 1 = zlib.
          - id: chains
            size-eos: true
            doc: Starts, imports and symbol names; not decoded here.

  cs_super_blob:
    meta:
      endian: be
    doc: Embedded code signature; always big-endian.
    seq:
      - id: magic
        type: u4
        enum: cs_magic
      - id: length
        type: u4
      - id: count
        type: u4
        doc: Number of blobs in the index.
      - id: index
        type: cs_blob_index
        repeat: expr
        repeat-expr: count

  cs_blob_index:
    meta:
      endian: be
    seq:
      - id: slot_type
        type: u4
        enum: cs_slot
      - id: offset
        type: u4
        doc: Offset of the blob from the start of the SuperBlob.
    instances:
      blob:
        io: _parent._io
        pos: offset
        type: cs_blob

  cs_blob:
    meta:
      endian: be
    seq:
      - id: magic
        type: u4
        enum: cs_magic
      - id: length
        type: u4
        doc: Blob length including magic and length.
      - id: body
        size: length - 8
        type:
          switch-on: magic
          cases:
            'cs_magic::code_directory': cs_code_directory

  cs_code_directory:
    meta:
      endian: be
    doc: |
      CodeDirectory body (after magic and length); offsets below count from the
      blob start, so instances subtract 8. Later versions append fields.
    seq:
      - id: version
        type: u4
      - id: flags
        type: u4
        doc: 0x2 ad-hoc, 0x10000 hardened runtime, 0x20000 linker-signed.
      - id: hash_offset
        type: u4
        doc: Offset of code slot 0.
      - id: ident_offset
        type: u4
      - id: n_special_slots
        type: u4
        doc: Hashes of Info.plist, requirements, entitlements… stored before slot 0.
      - id: n_code_slots
        type: u4
        doc: One hash per page up to code_limit.
      - id: code_limit
        type: u4
      - id: hash_size
        type: u1
      - id: hash_type
        type: u1
        enum: cs_hash_type
      - id: platform
        type: u1
      - id: page_size_log2
        type: u1
      - id: spare2
        type: u4
      - id: scatter_offset
        type: u4
        if: version >= 0x20100
      - id: team_offset
        type: u4
        if: version >= 0x20200
      - id: spare3
        type: u4
        if: version >= 0x20300
      - id: code_limit_64
        type: u8
        if: version >= 0x20300
      - id: exec_seg_base
        type: u8
        if: version >= 0x20400
      - id: exec_seg_limit
        type: u8
        if: version >= 0x20400
      - id: exec_seg_flags
        type: u8
        if: version >= 0x20400
        doc: 1 = main binary.
      - id: runtime
        type: u4
        if: version >= 0x20500
      - id: pre_encrypt_offset
        type: u4
        if: version >= 0x20500
      - id: linkage_hash_type
        type: u1
        if: version >= 0x20600
      - id: linkage_application_type
        type: u1
        if: version >= 0x20600
      - id: linkage_application_sub_type
        type: u2
        if: version >= 0x20600
      - id: linkage_offset
        type: u4
        if: version >= 0x20600
      - id: linkage_size
        type: u4
        if: version >= 0x20600
    instances:
      identifier:
        pos: ident_offset - 8
        type: strz
        encoding: UTF-8
        if: ident_offset >= 8
        doc: Signing identifier, usually the bundle ID or file name.
      hashes:
        pos: hash_offset - 8 - n_special_slots * hash_size
        size: (n_special_slots + n_code_slots) * hash_size
        if: hash_offset >= 8 + n_special_slots * hash_size
        doc: Special slot hashes (in reverse order), then one hash per code page.

enums:
  magic_type:
    0xfeedface: be_32
    0xfeedfacf: be_64
    0xcefaedfe: le_32
    0xcffaedfe: le_64
  cpu_type:
    7: x86
    0x01000007: x86_64
    12: arm
    0x0100000c: arm64
    0x0200000c: arm64_32
    18: powerpc
    0x01000012: powerpc64
  file_type:
    1: object
    2: execute
    3: fvmlib
    4: core
    5: preload
    6: dylib
    7: dylinker
    8: bundle
    9: dylib_stub
    10: dsym
    11: kext_bundle
    12: fileset
  load_command_type:
    0x1: segment
    0x2: symtab
    0x3: symseg
    0x4: thread
    0x5: unixthread
    0xb: dysymtab
    0xc: load_dylib
    0xd: id_dylib
    0xe: load_dylinker
    0xf: id_dylinker
    0x19: segment_64
    0x1b: uuid
    0x1d: code_signature
    0x1e: segment_split_info
    0x20: lazy_load_dylib
    0x21: encryption_info
    0x22: dyld_info
    0x24: version_min_macosx
    0x25: version_min_iphoneos
    0x26: function_starts
    0x27: dyld_environment
    0x29: data_in_code
    0x2a: source_version
    0x2b: dylib_code_sign_drs
    0x2c: encryption_info_64
    0x2d: linker_option
    0x2e: linker_optimization_hint
    0x2f: version_min_tvos
    0x30: version_min_watchos
    0x31: note
    0x32: build_version
    0x36: atom_info
    0x80000018: load_weak_dylib
    0x8000001c: rpath
    0x8000001f: reexport_dylib
    0x80000022: dyld_info_only
    0x80000023: load_upward_dylib
    0x80000028: main
    0x80000033: dyld_exports_trie
    0x80000034: dyld_chained_fixups
    0x80000035: fileset_entry
  section_type:
    0: regular
    1: zerofill
    2: cstring_literals
    3: four_byte_literals
    4: eight_byte_literals
    5: literal_pointers
    6: non_lazy_symbol_pointers
    7: lazy_symbol_pointers
    8: symbol_stubs
    9: mod_init_func_pointers
    10: mod_term_func_pointers
    11: coalesced
    12: gb_zerofill
    13: interposing
    14: sixteen_byte_literals
    15: dtrace_dof
    16: lazy_dylib_symbol_pointers
    17: thread_local_regular
    18: thread_local_zerofill
    19: thread_local_variables
    20: thread_local_variable_pointers
    21: thread_local_init_function_pointers
    22: init_func_offsets
  nlist_type:
    0x0: undf
    0x2: abs
    0xa: indr
    0xc: pbud
    0xe: sect
  platform:
    1: macos
    2: ios
    3: tvos
    4: watchos
    5: bridgeos
    6: mac_catalyst
    7: ios_simulator
    8: tvos_simulator
    9: watchos_simulator
    10: driverkit
    11: visionos
    12: visionos_simulator
  tool:
    1: clang
    2: swift
    3: ld
    4: lld
  chained_import_format:
    1: import
    2: import_addend
    3: import_addend64
  cs_magic:
    0xfade0c00: requirement
    0xfade0c01: requirements
    0xfade0c02: code_directory
    0xfade0cc0: embedded_signature
    0xfade7171: embedded_entitlements
    0xfade7172: embedded_der_entitlements
    0xfade0b01: blob_wrapper
  cs_slot:
    0: code_directory
    1: info_slot
    2: requirements
    3: resource_dir
    4: application
    5: entitlements
    7: der_entitlements
    0x1000: alternate_code_directory_0
    0x1001: alternate_code_directory_1
    0x1002: alternate_code_directory_2
    0x1003: alternate_code_directory_3
    0x1004: alternate_code_directory_4
    0x10000: signature
    0x10001: identification
    0x10002: ticket
  cs_hash_type:
    1: sha1
    2: sha256
    3: sha256_truncated
    4: sha384
