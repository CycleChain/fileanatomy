---
title: Inside GGUF and safetensors, the files of local AI models
description: What a local AI model file holds, byte by byte. The GGUF header, metadata and Q4_K_M blocks, the JSON header of safetensors, and why pickle is a risk.
date: 2026-12-26
tags: GGUF, safetensors, quantization, llama.cpp, AI models
formats: gguf, safetensors
---

A local AI model is one big file of numbers with a short description in front. The numbers are the weights. The description says what they are called, how they are stored and where each one starts. Two formats are common: [GGUF](/gguf/), which llama.cpp, LM Studio and Ollama run, and [safetensors](/safetensors/), in which many models are published.

Neither file is a program. This post follows the bytes of two small samples made for this site. They have the layout of a real model but invented weights, so they cannot chat.

## The first 24 bytes of a GGUF file

A GGUF file starts with four letters, a version and two counts. This is the start of the 3,936-byte [sample](/gguf/):

```
00000000: 4747 5546 0300 0000 0300 0000 0000 0000  GGUF............
00000010: 1200 0000 0000 0000 1400 0000 0000 0000  ................
00000020: 6765 6e65 7261 6c2e 6172 6368 6974 6563  general.architec
00000030: 7475 7265 0800 0000 0500 0000 0000 0000  ture............
```

| Offset | Size | Field | Here |
| --- | --- | --- | --- |
| 0 | 4 | Magic, the letters GGUF | [`47 47 55 46`](/magic/47-47-55-46/) |
| 4 | 4 | Version | 3 |
| 8 | 8 | Number of tensors | 3 |
| 16 | 8 | Number of metadata pairs | 18 |
| 24 | | First metadata pair | |

The numbers are [little-endian](/glossary/endianness/). Version 3 also allows big-endian files. No field says so; a reader notices it because the version makes no sense when read the wrong way round. Version 1 used 4 bytes for the counts, and llama.cpp no longer reads it.

## Metadata: a key, a type, a value

At offset 24 the first pair begins. `14 00 …` is the length of the key, 20 bytes, and the key is `general.architecture`. The next four bytes are the type of the value. Type 8 is a string, so a length follows again, 5, and then the text `llama`.

There are 13 types: integers of 8 to 64 bits, two kinds of float, BOOL, STRING and ARRAY. The pairs hold everything that is not a weight:

- `llama.context_length` and `llama.block_count`: the size of the context and the number of layers.
- `general.file_type`: how most tensors are stored. 15 stands for Q4_K_M.
- `tokenizer.ggml.tokens`: the vocabulary, an array of strings. The sample has 8 tokens; real models often have more than 100,000.
- `tokenizer.chat_template`: a small template that turns a chat into one prompt.

## Tensor records and the gap before the data

After the last pair comes one record for each tensor. The first one starts at 0x3FA:

```
000003f0: 2065 6e64 666f 7220 257d 1100 0000 0000   endfor %}......
00000400: 0000 746f 6b65 6e5f 656d 6264 2e77 6569  ..token_embd.wei
00000410: 6768 7402 0000 0000 0100 0000 0000 0008  ght.............
00000420: 0000 0000 0000 000c 0000 0000 0000 0000  ................
```

The name is `token_embd.weight`, 17 bytes. It has 2 dimensions, 256 and 8. The type is 0x0C = 12, which is Q4_K, and the offset is 0. The offset counts from the start of the tensor data, not of the file.

The records end at 0x4A4. The data must start at a multiple of `general.alignment`, or of 32 when that key is missing. So 28 zero bytes of [padding](/glossary/padding/) follow, and the first weight is at 0x4C0. This [alignment](/glossary/alignment/) lets a program map the file into memory and use the numbers where they are.

## What Q4_K_M and Q8_0 mean

Quantization stores each weight with fewer bits. GGUF does it in blocks: a group of weights shares a scale, and each weight becomes a small integer. Q8_0 is the simplest. This is where the third tensor starts:

```
00000d40: 011c 0052 7e6e 2bd3 9182 af02 547e 6d29  ...R~n+.....T~m)
```

The first two bytes, 0x1C01, are a 16-bit float: the scale, about 0.00391. Then come 32 signed bytes. The second one is 0x52 = 82, so that weight is 82 × 0.00391 = 0.3206. The value before packing was 0.3221. That small error is the price; the tensor takes about a quarter of the space of F32.

| Type | Weights in a block | Bytes in a block | Bits per weight |
| --- | --- | --- | --- |
| F16 | 1 | 2 | 16 |
| Q8_0 | 32 | 34 | 8.5 |
| Q5_K | 256 | 176 | 5.5 |
| Q4_K | 256 | 144 | 4.5 |
| Q2_K | 256 | 84 | 2.625 |

The K types pack 256 weights together and store the scales inside the block in 4 to 8 bits as well. The last letter in Q4_K_M is not a type of its own. S, M and L name mixes: most tensors get Q4_K and some important ones a better type. [llama.cpp's table](https://github.com/ggml-org/llama.cpp/blob/master/tools/quantize/README.md) gives 4.89 bits per weight for Llama 3.1 8B in Q4_K_M, which makes 4.9 GB.

The block sizes also let a reader check a file. The first tensor has 256 × 8 = 2,048 weights, or 8 blocks of 144 bytes: 1,152 bytes. The record of the second tensor gives the offset 1152, so it fits.

## safetensors: 8 bytes, JSON, numbers

A safetensors file is simpler still. It has no signature. The first 8 bytes are the length of a JSON text:

```
00000000: 7801 0000 0000 0000 7b22 5f5f 6d65 7461  x.......{"__meta
00000010: 6461 7461 5f5f 223a 7b22 666f 726d 6174  data__":{"format
00000020: 223a 2270 7422 2c22 7469 746c 6522 3a22  ":"pt","title":"
00000030: 5469 6e79 2073 616d 706c 6522 7d2c 226d  Tiny sample"},"m
```

0x178 is 376, so the header runs from byte 8 to byte 383, and the data starts at 0x180. Each tensor is a member like this one:

```json
"model.layers.0.mlp.weight": {"dtype": "F16", "shape": [16, 16], "data_offsets": [576, 1088]}
```

The two offsets count from the end of the header. The tensor is at 0x180 + 576 = 0x3C0. It has 16 × 16 numbers of 2 bytes, 512 bytes, and 1088 − 576 is 512 too. The tensors must follow each other without a hole, and the last one must end where the file ends.

The vocabulary and the settings are not in this file. They are in JSON files next to it.

## Why safetensors is safer than pickle

Older PyTorch files (`.pt`, `.bin`, `.ckpt`) use pickle, Python's own way to store objects. A pickle can name a function and have it called while the file is read. The [Python documentation](https://docs.python.org/3/library/pickle.html) warns that the module is not secure and that only trusted data should be unpickled. PyTorch 2.6 made a restricted mode the default for `torch.load`.

A safetensors file has nowhere to put a function. The library also refuses a header over 100 MB, overlapping offsets and unused bytes. GGUF holds no code that runs on loading either, with one thing to know: the chat template is a small program in the language Jinja. In 2024 a hole in llama-cpp-python, [CVE-2024-34359](https://www.cve.org/CVERecord?id=CVE-2024-34359), let a template run commands.

## Read the metadata without the model

Both formats put the description first, so the start of the file is enough. For safetensors, read 8 bytes and then as many as they say. For GGUF, some megabytes hold the metadata, the vocabulary and all tensor records:

```bash
curl -L -r 0-49999999 -o head.gguf https://example.com/model.gguf
```

Open `head.gguf` on the [GGUF page](/gguf/). It lists every key and tensor and reports that the weights are missing. Files up to 512 MB open whole.

## Frequently asked questions

### Does a GGUF file contain the whole model?

Usually yes: weights, vocabulary and settings are in one file. Very large models are split into parts named like `00001-of-00003`. Models that read images need a second file, whose name often starts with `mmproj`.

### Which quantization should I choose?

The largest that fits in your memory with some room left. The file size is close to the memory the weights need. Many people start with Q4_K_M; fewer bits save space and cost quality.

### Can I convert safetensors to GGUF?

Yes. llama.cpp has the script `convert_hf_to_gguf.py`, which reads the safetensors files and the JSON files next to them. The tool `llama-quantize` then makes a smaller type such as Q4_K_M.

### Can I turn a Q4 file back into the original?

No. The bits that were dropped are gone. Converting it to F16 makes the file larger, not better.
