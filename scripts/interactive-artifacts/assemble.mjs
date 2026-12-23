#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const escapeHtml = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
function read(path, label) {
  try { return readFileSync(path, 'utf8'); } catch (e) { throw new Error(`Missing or unreadable ${label}: ${path} (${e.message})`); }
}
function block(text, tag) { return text.replace(new RegExp(`</${tag}`, 'gi'), `<\\/${tag}`); }
// A forward-only path stays within the output document's bundle directory.
// Deliberately exclude encoded paths and dot segments from this dialect.
function linkAllowed(value) {
  return /^(?:#|https?:\/\/)/i.test(value) || /^(?:\.\/)?[a-z0-9_-][a-z0-9._-]*(?:\/[a-z0-9_-][a-z0-9._-]*)*(?:\?(?:[a-z0-9._~+=-]|%[a-f0-9]{2}|&amp;|&)*)?(?:#[a-z0-9_.-]+)?$/i.test(value);
}

// Deliberately bounded trusted-author HTML dialect. Resource-bearing elements and
// inline handlers/styles are not supported; use inline SVG, CSS and separate JS.
function validateHtml(html) {
  const tag = /<!--(?:[^-]|-(?!->))*-->|<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+(?:[^\s"'<>/=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'`=<>]+))?)*\s*\/?>/gy;
  const allowed = new Set(['main', 'header', 'footer', 'nav', 'section', 'article', 'aside', 'div', 'span', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'a', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'strong', 'em', 'small', 'br', 'hr', 'code', 'pre', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'form', 'label', 'input', 'button', 'select', 'option', 'textarea', 'output', 'svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'title', 'desc']);
  let pos = 0;
  while (pos < html.length) {
    const start = html.indexOf('<', pos);
    if (start < 0) break;
    tag.lastIndex = start;
    const match = tag.exec(html);
    if (!match) throw new Error(`Unsupported or malformed HTML near: ${html.slice(start, start + 80)}`);
    const token = match[0];
    pos = tag.lastIndex;
    if (token.startsWith('<!--')) continue;
    const nameMatch = /^<\/?([\w-]+)/.exec(token);
    const name = nameMatch[1].toLowerCase();
    if (!allowed.has(name)) throw new Error(`Unsupported HTML element/resource: ${token.slice(0, 160)}; use supported local markup or inline SVG.`);
    const attrs = token.slice(nameMatch[0].length).replace(/\/?\s*>$/, '');
    const attr = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/g;
    for (const a of attrs.matchAll(attr)) {
      const key = a[1].toLowerCase();
      const value = a[2] ?? a[3] ?? a[4] ?? '';
      if (key === 'style' || key.startsWith('on') || /url\s*\(|\\|&/i.test(value) && !(name === 'a' && key === 'href')) throw new Error(`Unsupported HTML attribute ${key} on <${name}>; use separate CSS and local-only JS.`);
      if (['src', 'srcset', 'href', 'xlink:href', 'poster', 'data', 'action', 'formaction', 'background', 'cite'].includes(key)) {
        if (name !== 'a' || key !== 'href' || !linkAllowed(value)) throw new Error(`Unsupported resource ${key}=${value} on <${name}>; use http(s), fragments or forward-only relative links and include their targets in the bundle.`);
      }
    }
  }
}
function validateCss(css, label) {
  if (/\\|@import\b|url\s*\(/i.test(css)) throw new Error(`Unsupported resource reference or CSS escape in ${label}; inline SVG in HTML and remove imports/urls.`);
}
export function assemble({ title, description, html, css = '', js = '', actions, designPath = resolve(here, 'design.css'), licensePath = resolve(here, 'MIT-LICENSE.txt') }) {
  if (typeof title !== 'string' || !title.trim() || typeof description !== 'string' || !description.trim()) throw new Error('Provide a non-empty title and description.');
  if (typeof html !== 'string' || !html.trim()) throw new Error('Provide a non-empty HTML body.');
  if (actions !== 'local-only') throw new Error('Declare actions: "local-only"; prompt, parent-bridge and network actions are unsupported.');
  validateHtml(html);
  validateCss(css, 'CSS');
  const design = read(designPath, 'design CSS');
  validateCss(design, 'design CSS');
  const license = read(licensePath, 'MIT license');
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(title)}</title>\n<meta name="description" content="${escapeHtml(description)}">\n<!-- OpenIntelligentUI adaptation, https://github.com/CopilotKit/OpenIntelligentUI, commit 6f93d01581ac97d46ef1ac8ebc078e36c50bd4cf; apps/mcp/src/renderer.ts, apps/app/src/components/generative-ui/export-utils.ts, packages/design-system/src/index.ts.\n${license.replaceAll('--', '- -')}-->\n<style>${block(design, 'style')}\n${block(css, 'style')}</style>\n</head>\n<body>\n<header class="artifact-context"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></header>\n<p id="artifact-unsupported" role="alert" hidden></p>\n${html}\n<script>\nwindow.sendPrompt = function () { const message = document.getElementById('artifact-unsupported'); message.hidden = false; message.textContent = 'Prompt actions are not supported in this standalone artifact.'; };\n</script>\n<script>${block(js, 'script')}</script>\n</body>\n</html>\n`;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [manifestPath, output] = process.argv.slice(2);
    if (!manifestPath || !output) throw new Error('Usage: node assemble.mjs MANIFEST.json OUTPUT.html');
    const base = dirname(resolve(manifestPath));
    const manifest = JSON.parse(read(resolve(manifestPath), 'manifest'));
    const source = (key, optional = false) => manifest[key] ? read(resolve(base, manifest[key]), key) : optional ? '' : (() => { throw new Error(`Manifest must name ${key}`); })();
    writeFileSync(resolve(output), assemble({ title: manifest.title, description: manifest.description, actions: manifest.actions, html: source('html'), css: source('css', true), js: source('js', true) }));
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
