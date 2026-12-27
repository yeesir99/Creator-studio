import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('技能审计脚本能解析运行时与嵌入式技能，并隔离同名包技能', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-skill-audit-'));
  try {
    fs.mkdirSync(path.join(temp, 'director', 'plugin', 'skills', 'director'), { recursive: true });
    fs.writeFileSync(path.join(temp, 'director', 'SKILL.md'), '---\nname: director\ndescription: |\n  Runtime director\n  with a multiline description\n---\n# Runtime\n');
    fs.writeFileSync(path.join(temp, 'director', 'plugin', 'skills', 'director', 'SKILL.md'), '---\nname: director\ndescription: Embedded plugin director\n---\n# Plugin\n');
    const script = path.join(root, 'scripts', 'audit-skills.mjs');
    const result = spawnSync(process.execPath, [script, temp], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /Runtime skills: 1; embedded SKILL\.md payloads: 1/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('技能审计脚本拒绝缺少 name/description 的运行时技能', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-skill-audit-bad-'));
  try {
    fs.mkdirSync(path.join(temp, 'broken'), { recursive: true });
    fs.writeFileSync(path.join(temp, 'broken', 'SKILL.md'), '---\nname: broken\n---\n');
    const script = path.join(root, 'scripts', 'audit-skills.mjs');
    const result = spawnSync(process.execPath, [script, temp], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /missing description/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
