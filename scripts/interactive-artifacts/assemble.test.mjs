import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assemble } from './assemble.mjs';

const fixture = { title: 'A <report> & "plan"', description: 'A "quoted" & useful description', actions: 'local-only', html: '<p>Report</p>' };
test('complete deterministic escaped document with bundled design and notice', () => {
  const a = assemble(fixture);
  assert.equal(a, assemble(fixture));
  assert.match(a, /^<!doctype html>/);
  assert.match(a, /<title>A &lt;report&gt; &amp; &quot;plan&quot;<\/title>/);
  assert.match(a, /content="A &quot;quoted&quot; &amp; useful description"/);
  assert.match(a, /<h1>A &lt;report&gt; &amp; &quot;plan&quot;<\/h1>/);
  assert.match(a, /Copyright \(c\) Atai Barkai/);
});
test('refuses unsupported resources and inline handlers', () => {
  for (const html of ['<img src=missing.png>', '<img src="data:image/png;base64,AA==" srcset="missing.png 1x">', '<div style="background:url(missing.png)">', '<button onclick="window[\'send\'+\'Prompt\'](1)">Ask</button>', '<svg><image href="bad.svg"></image></svg>']) assert.throws(() => assemble({ ...fixture, html }), /Unsupported/);
  assert.throws(() => assemble({ ...fixture, css: 'a{background:url(image.png)}' }), /Unsupported/);
});
test('missing dependencies and action declaration identify recovery', () => {
  assert.throws(() => assemble({ ...fixture, designPath: '/nonexistent/design.css' }), /Missing or unreadable design CSS/);
  assert.throws(() => assemble({ ...fixture, licensePath: '/nonexistent/license' }), /Missing or unreadable MIT license/);
  assert.throws(() => assemble({ ...fixture, actions: undefined }), /local-only/);
  assert.throws(() => assemble({ ...fixture, title: ' ' }), /non-empty title and description/);
});
test('ordinary links and inline SVG survive', () => {
  const html = '<a href="#method">Method</a><a href="https://example.com">Read</a><a href="./guide.html#details">Guide</a><a href="docs/guide.html?mode=quick&amp;view=full#details">Nested</a><svg><circle cx="5" cy="5" r="4"></circle></svg>';
  assert.ok(assemble({ ...fixture, html }).includes(html));
  for (const href of ['guide.html?mode=quick', 'guide.html?mode=quick&view=full#details', 'guide.html?text=hello%20world#details', 'guide.html?']) {
    assert.ok(assemble({ ...fixture, html: `<a href="${href}">Guide</a>` }).includes(href));
  }
});
test('relative links reject escaping and unsupported URL forms', () => {
  for (const href of ['../escape.html?mode=quick', 'docs/../escape.html', '/root.html?mode=quick', '//example.com', 'javascript:alert(1)', 'foo%2f..%2fsecret', 'foo\\bar', 'foo?mode=%zz', '&#46;&#46;/escape.html']) {
    assert.throws(() => assemble({ ...fixture, html: `<a href="${href}">bad</a>` }), /Unsupported resource/, href);
  }
});
