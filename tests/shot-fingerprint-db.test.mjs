import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Shots.create/update persist render_fingerprint_used through the actual database layer', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-shot-fingerprint-db-'));
  const dbPath = path.join(temp, 'test.db');
  const script = `
    import assert from 'node:assert/strict';
    import { Projects, Shots, getDb } from './lib/core/index.js';
    const project = Projects.create({ name: 'fingerprint roundtrip' });
    const shot = Shots.create(project.id, {
      chapter: '第1章',
      idx: 1,
      status: 'done',
      video_prompt: 'A cinematic shot',
      video_prompt_used: 'A cinematic shot',
      render_fingerprint_used: 'sha256:create-value',
    });
    assert.equal(Shots.get(shot.id).render_fingerprint_used, 'sha256:create-value');
    const beforeLogs = Number(getDb().prepare('SELECT COUNT(*) AS n FROM change_logs WHERE entity_id = ?').get(shot.id).n);
    Shots.update(shot.id, { render_fingerprint_used: 'sha256:update-value' });
    assert.equal(Shots.get(shot.id).render_fingerprint_used, 'sha256:update-value');
    const afterLogs = Number(getDb().prepare('SELECT COUNT(*) AS n FROM change_logs WHERE entity_id = ?').get(shot.id).n);
    assert.equal(afterLogs, beforeLogs, 'render fingerprint metadata must not create content changelog entries');
    console.log('database round-trip passed');
  `;
  try {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, IC_DB_SQLITE_PATH: dbPath },
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /database round-trip passed/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
