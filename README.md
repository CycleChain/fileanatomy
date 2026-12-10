# File Anatomy

Every byte of a file format, visualised and explained.

File Anatomy maps each byte of a file to a named field (offset, size, decoded value and what the specification says about it) and, over time, will provide ready-to-use parsers in several languages, plus Kaitai Struct (`.ksy`) and ImHex (`.hexpat`) exports and an MCP server.

Built by [CycleChain](https://github.com/CycleChain). Site: [fileanatomy.com](https://fileanatomy.com).

## Status

Early preview. The `demo/` folder holds a single-page prototype with hand-written parsers for PNG, ZIP and ELF.

## Run the demo

Open `demo/index.html` in a browser. No build step, no server.

- Pick a sample (PNG, ZIP, ELF) or open or drop your own file.
- Click a byte, a field or a block in the structure ribbon to see its offset, size, value and description.
- Unrecognised formats are shown as raw hex with a best-guess format name.

Known limits of the prototype: no ZIP64, the hex view pages through 16 KB windows, and the field list stops at 3000 rows.

## License

- Source code (site, tools, generators, MCP server): [Apache License 2.0](LICENSE). See [NOTICE](NOTICE).
- Format definitions and written descriptions: will be published under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) once they move into their own folder.
- Parser code that File Anatomy generates for you: free to use under [MIT-0](https://github.com/aws/mit-0), with no attribution required, so it can be pasted into any project.

Copyright 2026 CycleChain.
