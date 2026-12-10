// Per-format sections of SPEC.md, for llms.txt, JSON-LD and the MCP server.
// SPEC.md is bundled as text so the MCP server needs no file system access.
import spec from '../../SPEC.md' with { type: 'text' };
/** The SPEC.md section of one format, without its heading. */
export const specOf = (name: string) => {
  // headings may add detail after the name: "### SQLite 3", "### ICO / CUR", "### Ogg (Opus, Vorbis)"
  const start = spec.search(new RegExp(`^### ${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[ \n])`, 'm'));
  if (start < 0) return '';
  const rest = spec.slice(start).split('\n');
  const end = rest.findIndex((line, i) => i > 0 && /^##/.test(line));
  return rest.slice(1, end < 0 ? undefined : end).join('\n').trim();
};

/** The specifications a section links to. */
export const specLinks = (section: string) => [...section.matchAll(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g)].map(([, name, url]) => ({ name: name!, url: url! }));

/** A section as plain text: link targets and Markdown marks removed. */
export const specText = (section: string) =>
  section.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[`*]/g, '').replace(/\n{2,}/g, '\n').trim();
