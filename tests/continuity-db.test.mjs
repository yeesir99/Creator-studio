import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('shots continuity snapshots survive SQLite create/update round-trips', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-continuity-db-'));
  const script = `
    import assert from 'node:assert/strict';
    import { Projects, Shots } from './lib/core/index.js';

    const project = Projects.create({
      name: 'Continuity SQLite integration',
      chapters: [{ title: '第1章' }],
    });
    const initial = {
      scene_key: 'tea-house',
      transition: 'new_scene',
      entry_state: {
        characters: { c1: { world_pos: 'west side', screen_pos: 'screen-left', facing: 'screen-right', held_props: ['p1'] } },
        props: { p1: { anchor: 'table center', holder: 'c1', hand: 'right', state: 'held' } },
        axis: { line: 'c1-c2', camera_side: 'south' },
        lighting: { direction: 'window-left', color: 'warm', quality: 'soft' },
      },
      exit_state: {
        characters: { c1: { world_pos: 'west side', screen_pos: 'screen-left', facing: 'screen-right', held_props: ['p1'] } },
        props: { p1: { anchor: 'table center', holder: 'c1', hand: 'right', state: 'held' } },
        axis: { line: 'c1-c2', camera_side: 'south' },
        lighting: { direction: 'window-left', color: 'warm', quality: 'soft' },
      },
      changes: [],
    };
    const created = Shots.create(project.id, {
      chapter: '第1章',
      idx: 1,
      scene_name: '茶馆',
      continuity: initial,
    });
    assert.deepEqual(created.continuity, initial, 'create must deserialize the stored state');
    const updatedState = {
      ...initial,
      transition: 'continuous',
      exit_state: {
        ...initial.exit_state,
        characters: {
          ...initial.exit_state.characters,
          c1: { ...initial.exit_state.characters.c1, screen_pos: 'screen-right' },
        },
      },
      changes: [{ entity: 'character', id: 'c1', reason: 'Walks around the table from left to right.' }],
    };
    const updated = Shots.update(created.id, { continuity: updatedState });
    assert.deepEqual(updated.continuity, updatedState, 'update must persist and deserialize the replacement state');
    assert.deepEqual(Shots.get(created.id).continuity, updatedState, 'read-after-write must retain nested state');
    console.log('SQLite continuity round-trip passed');
  `;
  try {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        IC_DB_SQLITE_PATH: path.join(temp, 'test.db'),
        IC_DATA_DIR: path.join(temp, 'data'),
        IC_MEDIA_DIR: path.join(temp, 'media'),
      },
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /SQLite continuity round-trip passed/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
