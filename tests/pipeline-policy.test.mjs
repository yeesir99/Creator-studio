import test from 'node:test';
import assert from 'node:assert/strict';
import { requiresTtsBeforeVideo } from '../lib/agent/pipeline-policy.js';

test('独立音色参考默认是视频生产的软依赖', () => {
  assert.equal(requiresTtsBeforeVideo({}), false);
  assert.equal(requiresTtsBeforeVideo({ generation: {} }), false);
  assert.equal(requiresTtsBeforeVideo({ generation: { requireVoiceReference: false } }), false);
});

test('项目可显式要求视频必须具备独立音色参考', () => {
  assert.equal(requiresTtsBeforeVideo({ generation: { requireVoiceReference: true } }), true);
  assert.equal(requiresTtsBeforeVideo({ generation: { requireVoiceReference: 1 } }), false);
});

test('阶段选择按依赖顺序归一化并去重', async () => {
  const { normalizeStageSelection } = await import('../lib/agent/pipeline-policy.js');
  assert.deepEqual(normalizeStageSelection(['video', 'image', 'llm', 'video', 'unknown']), ['llm', 'image', 'video']);
  assert.deepEqual(normalizeStageSelection(['tts', 'video']), ['tts', 'video']);
  assert.deepEqual(normalizeStageSelection([]), []);
});
