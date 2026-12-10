// Files imported with `with { type: 'text' }` (Bun) arrive as strings.
declare module '*.md' {
  const text: string;
  export default text;
}
