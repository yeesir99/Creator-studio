#!/usr/bin/env node
/**
 * Audit the runtime skill catalog and embedded skill packages separately.
 * Runtime discovery mirrors skill-engine.js: one skill directory under skills/.
 * Nested plugin/library skill docs are checked for metadata but don't collide
 * with runtime skill names (they are packaging payloads, not routable entries).
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || 'skills');
const problems = [];
const runtime = [];
const embedded = [];

function parseFrontmatter(text) {
  const match = /^---\s*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!match) return null;
  const fields = {};
  for (const line of match[1].split(/\r?\n/)) {
    const matchLine = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/.exec(line);
    if (matchLine) fields[matchLine[1]] = matchLine[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return fields;
}

function inspect(file, scope, output) {
  const relative = path.relative(root, file).split(path.sep).join('/');
  let meta;
  try { meta = parseFrontmatter(fs.readFileSync(file, 'utf8')); }
  catch (error) { problems.push(`${relative}: ${error.message}`); return; }
  if (!meta) { problems.push(`${relative}: missing YAML frontmatter`); return; }
  if (!meta.name) problems.push(`${relative}: missing name`);
  if (!meta.description) problems.push(`${relative}: missing description`);
  output.push({ path: relative, name: meta.name || '', scope });
}

function walkEmbedded(dir, depth = 0) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
  catch (error) { problems.push(`cannot read ${dir}: ${error.message}`); return; }
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory() && !['node_modules', '.git', 'vendor'].includes(entry.name)) walkEmbedded(abs, depth + 1);
    else if (depth > 0 && entry.isFile() && entry.name === 'SKILL.md') inspect(abs, 'embedded', embedded);
  }
}

if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
  console.error(`Skill directory not found: ${root}`);
  process.exitCode = 2;
} else {
  let dirs = [];
  try { dirs = fs.readdirSync(root, { withFileTypes: true }); }
  catch (error) { problems.push(`cannot read ${root}: ${error.message}`); }
  for (const dir of dirs) {
    if (!dir.isDirectory() || ['node_modules', '.git', 'vendor'].includes(dir.name)) continue;
    const base = path.join(root, dir.name);
    const runtimeFile = ['SKILL.cn.md', 'SKILL.md'].map((name) => path.join(base, name)).find((file) => fs.existsSync(file));
    if (runtimeFile) inspect(runtimeFile, 'runtime', runtime);
    walkEmbedded(base);
  }

  const byName = new Map();
  for (const entry of runtime) {
    if (!entry.name) continue;
    const list = byName.get(entry.name) || [];
    list.push(entry.path);
    byName.set(entry.name, list);
  }
  for (const [name, files] of byName) {
    if (files.length > 1) problems.push(`duplicate runtime skill name "${name}": ${files.join(', ')}`);
  }
  console.log(`Runtime skills: ${runtime.length}; embedded SKILL.md payloads: ${embedded.length}`);
  if (problems.length) {
    console.error(`Found ${problems.length} issue(s):`);
    for (const problem of problems) console.error(`- ${problem}`);
    process.exitCode = 1;
  } else {
    console.log('All runtime and embedded skill documents have required metadata; runtime names are unique.');
  }
}
