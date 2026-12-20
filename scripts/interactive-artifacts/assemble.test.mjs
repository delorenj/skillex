import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assemble } from './assemble.mjs';

const fixture = { title: 'A <report> & "plan"', description: 'A "quoted" & useful description', html: '<h1>Report</h1>' };
test('complete deterministic escaped document with bundled design and notice', () => {
  const a = assemble(fixture);
  assert.equal(a, assemble(fixture));
  assert.match(a, /^<!doctype html>/);
  assert.match(a, /<title>A &lt;report&gt; &amp; &quot;plan&quot;<\/title>/);
  assert.match(a, /content="A &quot;quoted&quot; &amp; useful description"/);
  assert.match(a, /Copyright \(c\) Atai Barkai/);
  assert.match(a, /--font-sans/);
});
test('refuses unsupported bridges and unresolved assets', () => {
  for (const html of ['<button onclick="sendPrompt(1)">Go</button>', '<img src="missing.svg">', '<script src="https://example.com/a.js"></script>']) assert.throws(() => assemble({ ...fixture, html }), /unsupported|unresolved/);
  assert.throws(() => assemble({ ...fixture, css: 'a{background:url(image.png)}' }), /unresolved/);
});
test('missing dependencies and metadata identify recovery', () => {
  assert.throws(() => assemble({ ...fixture, designPath: '/nonexistent/design.css' }), /Missing or unreadable design CSS/);
  assert.throws(() => assemble({ ...fixture, licensePath: '/nonexistent/license' }), /Missing or unreadable MIT license/);
  assert.throws(() => assemble({ ...fixture, title: ' ' }), /non-empty title and description/);
});
test('ordinary links and inline data assets survive', () => {
  const html = '<a href="#method">Method</a><a href="https://example.com">Read</a><img src="data:image/png;base64,AA==">';
  assert.ok(assemble({ ...fixture, html }).includes(html));
});
