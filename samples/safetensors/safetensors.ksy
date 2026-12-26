meta:
  id: safetensors
  title: Safetensors tensor file
  file-extension: safetensors
  license: Apache-2.0
  ks-version: '0.11'
  encoding: UTF-8
  endian: le
doc: |
  Named arrays of numbers: the length of a JSON header, the header, then the data. The header is an object
  with a member for each tensor, such as "name":{"dtype":"F32","shape":[2,2],"data_offsets":[0,16]}, and an
  optional member __metadata__ that maps strings to strings. The offsets count from the end of the header.
  The tensors cover the data without a hole. There is no signature.
doc-ref: https://github.com/huggingface/safetensors#format
seq:
  - id: len_header
    type: u8
    valid:
      max: 100000000
  - id: header
    type: str
    size: len_header
    doc: JSON text that begins with "{" and may end with spaces.
  - id: data
    size-eos: true
