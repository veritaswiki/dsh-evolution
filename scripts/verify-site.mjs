#!/usr/bin/env node
/**
 * Static-site integrity check for the GitHub Pages landing page.
 * Verifies local links, images, anchors, and required Pages files.
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve("site");
const htmlPath = path.join(root, "index.html");
const html = fs.readFileSync(htmlPath, "utf8");
const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const errors = [];
let checked = 0;

for (const match of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
  const value = match[1].trim();
  if (!value || value.startsWith("mailto:") || value.startsWith("http://") || value.startsWith("https://")) {
    continue;
  }
  checked += 1;
  if (value.startsWith("#")) {
    if (!ids.has(value.slice(1))) errors.push(`missing anchor: ${value}`);
    continue;
  }
  if (value.startsWith("/")) {
    errors.push(`root-absolute local path: ${value}`);
    continue;
  }
  const target = path.join(root, value.split("?")[0].split("#")[0]);
  if (!fs.existsSync(target)) errors.push(`missing local file: ${value}`);
}

for (const match of html.matchAll(/<use\s+href="#([^"]+)"/g)) {
  if (!ids.has(match[1])) errors.push(`missing SVG symbol: #${match[1]}`);
}

const required = ["404.html", "robots.txt", "sitemap.xml", "styles.css", "app.js"];
for (const file of required) {
  if (!fs.existsSync(path.join(root, file))) errors.push(`missing required file: ${file}`);
}

const zhPanels = (html.match(/data-lang-panel="zh"/g) || []).length;
const enPanels = (html.match(/data-lang-panel="en"/g) || []).length;
if (zhPanels === 0 || enPanels === 0) errors.push("missing zh/en language panel");
if (zhPanels !== enPanels) errors.push(`language panel mismatch: zh=${zhPanels}, en=${enPanels}`);

if (errors.length) {
  console.error(`site-check: ${errors.length} issue(s)`);
  for (const error of errors) console.error(`  ${error}`);
  process.exit(1);
}

console.log(`site-check: clean (${checked} local links, ${ids.size} anchors, ${zhPanels} zh/en panels)`);