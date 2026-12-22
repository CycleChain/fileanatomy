meta:
  id: pe
  title: Portable Executable (PE / EXE)
  file-extension:
    - exe
    - dll
    - sys
    - efi
    - scr
  xref:
    mime: application/vnd.microsoft.portable-executable
  license: Apache-2.0
  endian: le
  ks-version: '0.11'
doc: |
  Windows Portable Executable image (EXE, DLL, SYS, EFI). The file opens with
  an MS-DOS header whose e_lfanew points at the "PE\0\0" signature. A COFF
  file header and an optional header (PE32 or PE32+) follow, then the
  section table. Data directories in the optional header hold RVAs (relative
  virtual addresses) that are mapped to file offsets through the section
  table; the certificate directory is the one exception and holds a file
  offset.
doc-ref: https://learn.microsoft.com/en-us/windows/win32/debug/pe-format
seq:
  - id: dos_header
    type: dos_header
instances:
  dos_stub:
    pos: 64
    size: dos_header.e_lfanew - 64
    if: dos_header.e_lfanew > 64 and dos_header.e_lfanew <= _io.size
    doc: |
      Real-mode program that prints a message under MS-DOS. Microsoft linkers
      also hide the XOR-masked Rich header ("DanS" ... "Rich" + key) at its end.
  pe_signature:
    pos: dos_header.e_lfanew
    type: u4
    if: dos_header.e_lfanew >= 64 and dos_header.e_lfanew + 24 <= _io.size
  is_pe:
    value: 'dos_header.e_lfanew >= 64 and dos_header.e_lfanew + 24 <= _io.size and pe_signature == 0x4550'
  pe:
    pos: dos_header.e_lfanew
    type: pe_header
    if: is_pe
    doc: Absent for plain MS-DOS executables and for NE, LE and LX files.
  certificate_table:
    pos: pe.optional_header.data_dirs[4].virtual_address
    size: pe.optional_header.data_dirs[4].size
    type: certificate_table
    if: 'is_pe and pe.optional_header.num_data_dirs > 4 and pe.optional_header.data_dirs[4].virtual_address != 0 and pe.optional_header.data_dirs[4].size != 0 and pe.optional_header.data_dirs[4].virtual_address + pe.optional_header.data_dirs[4].size <= _io.size'
    doc: Authenticode signatures. The directory entry is a file offset, not an RVA.
  import_offset:
    pos: 0
    size: 0
    type: rva_to_offset(pe.optional_header.data_dirs[1].virtual_address, 0)
    if: is_pe and pe.optional_header.num_data_dirs > 1 and pe.optional_header.data_dirs[1].virtual_address != 0
  imports:
    pos: import_offset.offset
    type: import_descriptor
    repeat: until
    repeat-until: '_.is_null or _io.pos + 20 > _io.size'
    if: is_pe and pe.optional_header.num_data_dirs > 1 and pe.optional_header.data_dirs[1].virtual_address != 0 and import_offset.offset >= 0
    doc: Import directory, ended by an all-zero descriptor.
  symbol_table:
    pos: pe.coff_header.pointer_to_symbol_table
    type: coff_symbol
    repeat: expr
    repeat-expr: pe.coff_header.number_of_symbols
    if: 'is_pe and pe.coff_header.pointer_to_symbol_table != 0 and pe.coff_header.number_of_symbols != 0 and pe.coff_header.pointer_to_symbol_table + pe.coff_header.number_of_symbols * 18 + 4 <= _io.size'
    doc: COFF symbol table, 18-byte records. Object files and some MinGW images only.
  string_table:
    pos: pe.coff_header.pointer_to_symbol_table + pe.coff_header.number_of_symbols * 18
    type: coff_string_table
    if: 'is_pe and pe.coff_header.pointer_to_symbol_table != 0 and pe.coff_header.number_of_symbols != 0 and pe.coff_header.pointer_to_symbol_table + pe.coff_header.number_of_symbols * 18 + 4 <= _io.size'
    doc: Long symbol and section names, right after the symbol table.
types:
  dos_header:
    seq:
      - id: e_magic
        contents: 'MZ'
        doc: Initials of Mark Zbikowski; marks an MS-DOS executable.
      - id: e_cblp
        type: u2
        doc: Bytes used on the last 512-byte page.
      - id: e_cp
        type: u2
        doc: Size of the DOS program in 512-byte pages.
      - id: e_crlc
        type: u2
        doc: Number of DOS relocation entries.
      - id: e_cparhdr
        type: u2
        doc: Header size in 16-byte paragraphs.
      - id: e_minalloc
        type: u2
      - id: e_maxalloc
        type: u2
      - id: e_ss
        type: u2
      - id: e_sp
        type: u2
      - id: e_csum
        type: u2
        doc: DOS checksum; almost always 0 and not checked.
      - id: e_ip
        type: u2
      - id: e_cs
        type: u2
      - id: e_lfarlc
        type: u2
        doc: File offset of the DOS relocation table.
      - id: e_ovno
        type: u2
      - id: e_res
        size: 8
      - id: e_oemid
        type: u2
      - id: e_oeminfo
        type: u2
      - id: e_res2
        size: 20
      - id: e_lfanew
        type: u4
        doc: File offset of the PE signature. Apart from the MZ signature, the only DOS header field that matters to Windows.
  pe_header:
    seq:
      - id: signature
        contents: [0x50, 0x45, 0, 0]
      - id: coff_header
        type: coff_header
      - id: optional_header
        size: coff_header.size_of_optional_header
        type: optional_header
        doc: Read only within SizeOfOptionalHeader.
      - id: sections
        type: section
        repeat: expr
        repeat-expr: coff_header.number_of_sections
  coff_header:
    seq:
      - id: machine
        type: u2
        enum: machine_type
        doc: Target CPU of the image.
      - id: number_of_sections
        type: u2
      - id: time_date_stamp
        type: u4
        doc: Link time in Unix seconds; reproducible builds store a hash instead.
      - id: pointer_to_symbol_table
        type: u4
      - id: number_of_symbols
        type: u4
      - id: size_of_optional_header
        type: u2
      - id: characteristics
        type: u2
        doc: |
          Flags: 0x1 RELOCS_STRIPPED, 0x2 EXECUTABLE_IMAGE, 0x20 LARGE_ADDRESS_AWARE,
          0x100 32BIT_MACHINE, 0x200 DEBUG_STRIPPED, 0x1000 SYSTEM, 0x2000 DLL.
  optional_header:
    seq:
      - id: magic
        type: u2
        enum: pe_format
        doc: PE32 (0x10b) or PE32+ (0x20b); sets the width of later fields.
      - id: major_linker_version
        type: u1
      - id: minor_linker_version
        type: u1
      - id: size_of_code
        type: u4
      - id: size_of_initialized_data
        type: u4
      - id: size_of_uninitialized_data
        type: u4
      - id: address_of_entry_point
        type: u4
        doc: RVA where execution starts.
      - id: base_of_code
        type: u4
      - id: base_of_data
        type: u4
        if: not is_pe32_plus
        doc: PE32 only.
      - id: image_base
        type:
          switch-on: is_pe32_plus
          cases:
            true: u8
            false: u4
        doc: Preferred load address.
      - id: section_alignment
        type: u4
      - id: file_alignment
        type: u4
      - id: major_operating_system_version
        type: u2
      - id: minor_operating_system_version
        type: u2
      - id: major_image_version
        type: u2
      - id: minor_image_version
        type: u2
      - id: major_subsystem_version
        type: u2
        doc: Oldest Windows version that can run the image.
      - id: minor_subsystem_version
        type: u2
      - id: win32_version_value
        type: u4
        doc: Reserved, must be 0.
      - id: size_of_image
        type: u4
      - id: size_of_headers
        type: u4
      - id: check_sum
        type: u4
        doc: Image checksum; required only for drivers and boot-time DLLs.
      - id: subsystem
        type: u2
        enum: subsystem
      - id: dll_characteristics
        type: u2
        doc: |
          Flags: 0x20 HIGH_ENTROPY_VA, 0x40 DYNAMIC_BASE (ASLR), 0x100 NX_COMPAT (DEP),
          0x400 NO_SEH, 0x4000 GUARD_CF, 0x8000 TERMINAL_SERVER_AWARE.
      - id: size_of_stack_reserve
        type:
          switch-on: is_pe32_plus
          cases:
            true: u8
            false: u4
      - id: size_of_stack_commit
        type:
          switch-on: is_pe32_plus
          cases:
            true: u8
            false: u4
      - id: size_of_heap_reserve
        type:
          switch-on: is_pe32_plus
          cases:
            true: u8
            false: u4
      - id: size_of_heap_commit
        type:
          switch-on: is_pe32_plus
          cases:
            true: u8
            false: u4
      - id: loader_flags
        type: u4
      - id: number_of_rva_and_sizes
        type: u4
      - id: data_dirs
        type: data_dir
        repeat: expr
        repeat-expr: num_data_dirs
        doc: |
          0 export, 1 import, 2 resource, 3 exception, 4 certificate (file offset),
          5 base relocation, 6 debug, 7 architecture, 8 global pointer, 9 TLS,
          10 load config, 11 bound import, 12 IAT, 13 delay import, 14 CLR, 15 reserved.
    instances:
      is_pe32_plus:
        value: magic == pe_format::pe32_plus
      data_dirs_room:
        value: '(_io.size - (is_pe32_plus ? 112 : 96)) / 8'
        doc: Directory slots that fit inside SizeOfOptionalHeader.
      num_data_dirs:
        value: 'number_of_rva_and_sizes < 16 ? (number_of_rva_and_sizes < data_dirs_room ? number_of_rva_and_sizes : data_dirs_room) : (16 < data_dirs_room ? 16 : data_dirs_room)'
  data_dir:
    seq:
      - id: virtual_address
        type: u4
        doc: RVA of the table, 0 when absent.
      - id: size
        type: u4
  section:
    seq:
      - id: name
        type: strz
        size: 8
        encoding: ASCII
        doc: NUL-padded; "/123" points into the COFF string table.
      - id: virtual_size
        type: u4
      - id: virtual_address
        type: u4
      - id: size_of_raw_data
        type: u4
      - id: pointer_to_raw_data
        type: u4
      - id: pointer_to_relocations
        type: u4
      - id: pointer_to_linenumbers
        type: u4
      - id: number_of_relocations
        type: u2
      - id: number_of_linenumbers
        type: u2
      - id: characteristics
        type: u4
        doc: |
          0x20 CODE, 0x40 INITIALIZED_DATA, 0x80 UNINITIALIZED_DATA,
          0x02000000 DISCARDABLE, 0x10000000 SHARED, 0x20000000 EXECUTE,
          0x40000000 READ, 0x80000000 WRITE; bits 20-23 hold the alignment.
    instances:
      body:
        io: _root._io
        pos: pointer_to_raw_data
        size: size_of_raw_data
        if: size_of_raw_data != 0 and pointer_to_raw_data + size_of_raw_data <= _root._io.size
  rva_to_offset:
    doc: |
      Maps an RVA to a file offset by walking the section table from `idx`.
      `offset` is -1 when no section's raw data holds the RVA.
    params:
      - id: rva
        type: u4
      - id: idx
        type: s4
    instances:
      in_range:
        value: idx < _root.pe.sections.size
      hit:
        value: 'in_range and rva >= _root.pe.sections[idx].virtual_address and rva - _root.pe.sections[idx].virtual_address < _root.pe.sections[idx].size_of_raw_data'
      next:
        pos: 0
        size: 0
        type: rva_to_offset(rva, idx + 1)
        if: in_range and not hit
      offset:
        value: 'hit ? (_root.pe.sections[idx].pointer_to_raw_data + (rva - _root.pe.sections[idx].virtual_address)).as<s8> : (in_range ? next.offset : -1).as<s8>'
  import_descriptor:
    seq:
      - id: original_first_thunk
        type: u4
        doc: RVA of the import lookup table (ILT).
      - id: time_date_stamp
        type: u4
        doc: 0 unless the imports are pre-bound.
      - id: forwarder_chain
        type: u4
      - id: name_rva
        type: u4
        doc: RVA of the DLL name.
      - id: first_thunk
        type: u4
        doc: RVA of the import address table (IAT) the loader overwrites.
    instances:
      is_null:
        value: original_first_thunk == 0 and name_rva == 0 and first_thunk == 0
      name_offset:
        pos: 0
        size: 0
        type: rva_to_offset(name_rva, 0)
        if: name_rva != 0
      name:
        io: _root._io
        pos: name_offset.offset
        type: strz
        encoding: ASCII
        if: name_rva != 0 and name_offset.offset >= 0
      ilt_offset:
        pos: 0
        size: 0
        type: rva_to_offset(original_first_thunk, 0)
        if: original_first_thunk != 0
      ilt:
        io: _root._io
        pos: ilt_offset.offset
        type: thunk
        repeat: until
        repeat-until: _.is_end or _io.eof
        if: original_first_thunk != 0 and ilt_offset.offset >= 0
      iat_offset:
        pos: 0
        size: 0
        type: rva_to_offset(first_thunk, 0)
        if: first_thunk != 0
      iat:
        io: _root._io
        pos: iat_offset.offset
        type: thunk
        repeat: until
        repeat-until: _.is_end or _io.eof
        if: first_thunk != 0 and iat_offset.offset >= 0
  thunk:
    doc: ILT/IAT entry, 4 bytes in PE32 and 8 in PE32+. The top bit set means import by ordinal.
    seq:
      - id: value
        type:
          switch-on: _root.pe.optional_header.is_pe32_plus
          cases:
            true: u8
            false: u4
    instances:
      is_end:
        value: value == 0
      by_ordinal:
        value: '_root.pe.optional_header.is_pe32_plus ? (value >> 63) == 1 : (value >> 31) == 1'
      ordinal:
        value: value & 0xffff
        if: by_ordinal
      hint_name_offset:
        pos: 0
        size: 0
        type: rva_to_offset((value & 0x7fffffff).as<u4>, 0)
        if: not is_end and not by_ordinal
      hint_name:
        io: _root._io
        pos: hint_name_offset.offset
        type: hint_name
        if: not is_end and not by_ordinal and hint_name_offset.offset >= 0
  hint_name:
    seq:
      - id: hint
        type: u2
        doc: Index into the DLL's export name table tried first.
      - id: name
        type: strz
        encoding: ASCII
  certificate_table:
    seq:
      - id: certificates
        type: win_certificate
        repeat: until
        repeat-until: '_.length < 8 or _io.pos + 8 > _io.size'
  win_certificate:
    seq:
      - id: length
        type: u4
        doc: Length of this entry including the 8-byte header.
      - id: revision
        type: u2
      - id: certificate_type
        type: u2
        enum: certificate_type
      - id: certificate
        size: length - 8
        if: length >= 8
        doc: Usually a DER-encoded PKCS#7 SignedData.
      - id: padding
        size: '(8 - length % 8) % 8 < _io.size - _io.pos ? (8 - length % 8) % 8 : _io.size - _io.pos'
        if: length >= 8
        doc: Entries are aligned to 8 bytes.
  coff_symbol:
    seq:
      - id: name
        size: 8
        doc: Short name, or 4 zero bytes + a string table offset.
      - id: value
        type: u4
      - id: section_number
        type: s2
      - id: type
        type: u2
      - id: storage_class
        type: u1
      - id: number_of_aux_symbols
        type: u1
  coff_string_table:
    seq:
      - id: size
        type: u4
        doc: Size of the table including this field.
      - id: strings
        size: 'size >= 4 ? size - 4 : 0'
enums:
  machine_type:
    0x0: unknown
    0x14c: i386
    0x1c0: arm
    0x1c4: armnt
    0x200: ia64
    0xebc: ebc
    0x5064: riscv64
    0x6264: loongarch64
    0x8664: amd64
    0xa641: arm64ec
    0xaa64: arm64
    0xc020: amd64_dotnet_macos
    0xec20: arm64_dotnet_macos
    0xfd1d: amd64_dotnet_linux
    0xd11d: arm64_dotnet_linux
  pe_format:
    0x107: rom
    0x10b: pe32
    0x20b: pe32_plus
  subsystem:
    0: unknown
    1: native
    2: windows_gui
    3: windows_cui
    5: os2_cui
    7: posix_cui
    8: native_windows
    9: windows_ce_gui
    10: efi_application
    11: efi_boot_service_driver
    12: efi_runtime_driver
    13: efi_rom
    14: xbox
    16: windows_boot_application
  certificate_type:
    1: x509
    2: pkcs_signed_data
    3: reserved_1
    4: ts_stack_signed
