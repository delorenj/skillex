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
export function assemble({ title, description, html, css = '', js = '', designPath = resolve(here, 'design.css'), licensePath = resolve(here, 'MIT-LICENSE.txt') }) {
  if (typeof title !== 'string' || !title.trim() || typeof description !== 'string' || !description.trim()) throw new Error('Provide a non-empty title and description.');
  if (typeof html !== 'string' || !html.trim()) throw new Error('Provide a non-empty HTML body.');
  if (/\b(sendPrompt|Websandbox|openLink|postMessage)\b/i.test(`${html}\n${js}`)) throw new Error('Parent bridge / prompt actions are unsupported. Replace them with local controls or ordinary links.');
  if (/<(?:script|link|img|iframe)\b[^>]*(?:src|href)\s*=\s*["'](?!data:|#)/i.test(html) || /(?:@import\b|url\(\s*["']?(?!data:|#))/i.test(css)) throw new Error('External or unresolved assets are unsupported; inline CSS, JS and data assets.');
  const design = read(designPath, 'design CSS');
  const license = read(licensePath, 'MIT license');
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(title)}</title>\n<meta name="description" content="${escapeHtml(description)}">\n<!-- OpenIntelligentUI adaptation, https://github.com/CopilotKit/OpenIntelligentUI, commit 6f93d01581ac97d46ef1ac8ebc078e36c50bd4cf; apps/mcp/src/renderer.ts, apps/app/src/components/generative-ui/export-utils.ts, packages/design-system/src/index.ts.\n${license.replaceAll('--', '- -')}-->\n<style>${block(design, 'style')}\n${block(css, 'style')}</style>\n</head>\n<body>\n${html}\n<script>${block(js, 'script')}</script>\n</body>\n</html>\n`;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [manifestPath, output] = process.argv.slice(2);
    if (!manifestPath || !output) throw new Error('Usage: node assemble.mjs MANIFEST.json OUTPUT.html');
    const base = dirname(resolve(manifestPath));
    const manifest = JSON.parse(read(resolve(manifestPath), 'manifest'));
    const source = (key, optional = false) => manifest[key] ? read(resolve(base, manifest[key]), key) : optional ? '' : (() => { throw new Error(`Manifest must name ${key}`); })();
    writeFileSync(resolve(output), assemble({ title: manifest.title, description: manifest.description, html: source('html'), css: source('css', true), js: source('js', true) }));
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
