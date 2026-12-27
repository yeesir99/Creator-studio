#!/usr/bin/env node
/**
 * Audit the bundled skill catalog without loading the application database.
 * Usage: node scripts/audit-skills.mjs [skills-directory]
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || 'skills');
const problems = [];
const entries = [];

function parseFrontmatter(text) {
  const match = /^---\\s*\\r?\\n([\\s\\S]*?)\\r?\\n---(?:\\r?\\n|$)/.exec(text);
  if (!match) return null;
  const fields = {};
  for (const line of match[1].split(/\\r?\\n/)) {
    const m = /^([A-Za-z][A-Za-z0-9_-]*):\\s*(.*)$/.exec(line);
    if (m) fields[m[1]] = m[2].trim().replace(/^(['"])(.*)\\1$/, '$2');
  }
  return fields;
}

function walk(dir) {
  let items;
  try { items = fs.readdirSync(dir, { withFileTypes: true }); }
  catch (error) { problems.push(`cannot read ${dir}: ${error.message}`); return; }
  items.sort((a, b) => a.name.localeCompare(b.name));
  for (const item of items) {
    const abs = path.join(dir, item.name);
    if (item.isDirectory()) {
      if (['node_modules', '.git', 'vendor'].includes(item.name)) continue;
      walk(abs);
    } else if (item.isFile() && item.name === 'SKILL.md') {
      const relative = path.relative(root, abs).split(path.sep).join('/');
      let meta;
      try { meta = parseFrontmatter(fs.readFileSync(abs, 'utf8')); }
      catch (error) { problems.push(`${relative}: ${error.message}`); continue; }
      if (!meta) { problems.push(`${relative}: missing YAML frontmatter`); continue; }
      if (!meta.name) problems.push(`${relative}: missing name`);
      if (!meta.description) problems.push(`${relative}: missing description`);
      entries.push({ path: relative, name: meta.name || '', description: meta.description || '' });
    }
  }
}

if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
  console.error(`Skill directory not found: ${root}`);
  process.exitCode = 2;
} else {
  walk(root);
  const byName = new Map();
  for (const entry of entries) {
    if (!entry.name) continue;
    const list = byName.get(entry.name) || [];
    list.push(entry.path);
    byName.set(entry.name, list);
  }
  for (const [name, paths] of byName) {
    if (paths.length > 1) problems.push(`duplicate skill name "${name}": ${paths.join(', ')}`);
  }
  console.log(`Scanned ${entries.length} SKILL.md files under ${root}`);
  if (problems.length) {
    console.error(`Found ${problems.length} issue(s):`);
    for (const problem of problems) console.error(`- ${problem}`);
    process.exitCode = 1;
  } else {
    console.log('Skill catalog metadata is valid (name/description present; names unique).');
  }
}
