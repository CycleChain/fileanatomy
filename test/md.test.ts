import { expect, test } from 'bun:test';
import { md } from '../src/client/md';

test('renders the Markdown small models write', () => {
  expect(md('# Title\n\nSome **bold** and *it* with `code`.')).toBe('<h3>Title</h3><p>Some <strong>bold</strong> and <em>it</em> with <code>code</code>.</p>');
  expect(md('Intro:\n- **A**: one\n- B\n\n1. x\n2. y')).toBe('<p>Intro:</p><ul><li><strong>A</strong>: one</li><li>B</li></ul><ol><li>x</li><li>y</li></ol>');
  expect(md('```\na < b\n```')).toBe('<pre><code>a &lt; b</code></pre>');
});

test('escapes HTML from the model', () => {
  expect(md('<img src=x onerror=alert(1)> **<b>x</b>**')).not.toContain('<img');
  expect(md('<script>alert(1)</script>')).toBe('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
});
