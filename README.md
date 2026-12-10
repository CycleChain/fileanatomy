# File Anatomy

Every byte of a file format, visualised and explained.

File Anatomy maps each byte of a file to a named field (offset, size, decoded value and what the specification says about it) and, over time, will provide ready-to-use parsers in several languages, plus Kaitai Struct (`.ksy`) and ImHex (`.hexpat`) exports and an MCP server.

Built by [CycleChain](https://github.com/CycleChain). Site: [fileanatomy.com](https://fileanatomy.com).

## Status

Early preview, with hand-written parsers for PNG, ZIP and ELF.

- Pick a sample (PNG, ZIP, ELF) or open or drop your own file. Files never leave the browser.
- Click a byte, a field or a block in the structure ribbon to see its offset, size, value and description.
- Unrecognised formats are shown as raw hex with a best-guess format name.

Known limits: no ZIP64, the hex view pages through 16 KB windows, and the field list stops at 3000 rows.

## How it works

The site is static. At build time [Bun](https://bun.sh) runs the same TypeScript parsers and renderer that the browser uses and writes one complete HTML page per sample, so every page reads fine without JavaScript. [CycleWire](https://github.com/CycleChain/CycleWire) then activates it: the viewer code (`src/client/actions/viewer.ts`) is only downloaded when someone hovers, clicks or opens a file.

```
src/core/      byte reader, field model, helpers
src/formats/   one parser per format, plus detection by magic bytes
src/view/      HTML for each panel, shared by build and browser
src/site/      page template, samples list, stylesheet
src/client/    CycleWire entry and actions
scripts/       build and local preview
samples/       small sample files made for this project
test/          parser tests, including every truncation of every sample
```

## Develop

Requires [Bun](https://bun.sh) 1.4 or later.

```bash
bun install
bun test           # parser tests
bun run typecheck  # tsc --noEmit
bun run build      # static site in dist/
bun run preview    # build, then serve dist/ on http://localhost:4173
```

## License

- Source code (site, tools, generators, MCP server): [Apache License 2.0](LICENSE). See [NOTICE](NOTICE).
- Format definitions and written descriptions: will be published under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) once they move into their own folder.
- Parser code that File Anatomy generates for you: free to use under [MIT-0](https://github.com/aws/mit-0), with no attribution required, so it can be pasted into any project.

Copyright 2026 CycleChain.
