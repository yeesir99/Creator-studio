import test from 'node:test';
import assert from 'node:assert/strict';
import { pickShotFields } from '../lib/core/shot-write.js';

test('shot write API accepts structured continuity object', () => {
  const continuity = {
    scene_key: 'tea-house',
    transition: 'new_scene',
    entry_state: { characters: {}, props: {}, axis: { line: 'none', camera_side: 'south' }, lighting: { direction: 'window-left', color: 'warm', quality: 'soft' } },
    exit_state: { characters: {}, props: {}, axis: { line: 'none', camera_side: 'south' }, lighting: { direction: 'window-left', color: 'warm', quality: 'soft' } },
    changes: [],
  };
  const result = pickShotFields({ idx: 1, continuity });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.patch.continuity, continuity);
});

test('shot write API rejects non-object continuity payload', () => {
  const result = pickShotFields({ continuity: ['not', 'an object'] });
  assert.ok(result.errors.some((message) => /continuity 必须是 JSON 对象/.test(message)));
});
