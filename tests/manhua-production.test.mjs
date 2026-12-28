import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAssetLock,
  compileSevenPartPrompt,
  validateAndCompileShots,
  validateShotAgainstAssetLock,
} from '../lib/core/manhua-production.js';

const source = {
  characters: [{ id: 'c1', name: '林澈', description: '黑发，左眉有浅疤', continuity_rules: ['始终穿深蓝外套'] }],
  scenes: [{ id: 's1', name: '旧车站', description: '雨夜，绿色站牌，湿润地面' }],
  props: [{ id: 'p1', name: '铜怀表', description: '圆形黄铜怀表，表盖有划痕' }],
};

test('buildAssetLock creates a categorized snapshot from project assets', () => {
  const { lock, errors } = buildAssetLock(source);
  assert.deepEqual(errors, []);
  assert.equal(lock.version, 1);
  assert.equal(lock.assets.characters[0].visualIdentity, '黑发，左眉有浅疤');
  assert.deepEqual(lock.assets.characters[0].continuityRules, ['始终穿深蓝外套']);
  assert.equal(lock.assets.scenes[0].category, 'scene');
});

test('buildAssetLock reports missing and duplicate identifiers/names', () => {
  const { errors } = buildAssetLock({
    characters: [{ id: '', name: '无 ID' }, { id: 'c1', name: '同名' }, { id: 'c2', name: '同名' }, { id: 'c1', name: '重复 ID' }],
  });
  assert.ok(errors.some((item) => item.code === 'ASSET_ID_REQUIRED'));
  assert.ok(errors.some((item) => item.code === 'ASSET_NAME_AMBIGUOUS'));
  assert.ok(errors.some((item) => item.code === 'ASSET_ID_DUPLICATE'));
});

test('validateShotAgainstAssetLock blocks invalid duration, missing scene and unknown refs', () => {
  const { lock } = buildAssetLock(source);
  const report = validateShotAgainstAssetLock({
    duration: 18, visual: '人物走进车站', character_ids: ['missing'], scene_ids: [],
  }, lock);
  assert.equal(report.valid, false);
  assert.ok(report.errors.some((item) => item.code === 'P0_DURATION_RANGE'));
  assert.ok(report.errors.some((item) => item.code === 'P0_SCENE_REQUIRED'));
  assert.ok(report.errors.some((item) => item.code === 'P0_ASSET_REFERENCE_UNKNOWN'));
});

test('validateShotAgainstAssetLock accepts valid shot references', () => {
  const { lock } = buildAssetLock(source);
  const report = validateShotAgainstAssetLock({
    duration: 8, visual: '林澈在雨夜车站打开怀表', character_ids: ['c1'],
    scene_ids: ['s1'], prop_ids: ['p1'],
  }, lock);
  assert.equal(report.valid, true);
  assert.deepEqual(report.errors, []);
});

test('compileSevenPartPrompt compiles locked identity, action, camera and continuity', () => {
  const { lock } = buildAssetLock(source);
  const compiled = compileSevenPartPrompt({
    shot: {
      visual: '林澈抬头望向站牌', sub_shots: '0-3秒：走入车站；3-8秒：打开怀表',
      character_ids: ['c1'], scene_ids: ['s1'], prop_ids: ['p1'], camera: '中景，缓慢推进',
    },
    lock,
    style: '电影感国漫',
    model: 'MiniMax H3',
  });
  assert.equal(compiled.sections.length, 7);
  assert.match(compiled.prompt, /左眉有浅疤/);
  assert.match(compiled.prompt, /始终穿深蓝外套/);
  assert.match(compiled.prompt, /中景，缓慢推进/);
  assert.match(compiled.prompt, /目标模型：MiniMax H3/);
});

test('validateAndCompileShots returns aggregate gate results and compiled prompts', () => {
  const { lock } = buildAssetLock(source);
  const result = validateAndCompileShots({
    shots: [
      { id: 'ok', idx: 1, duration: 8, visual: '动作', scene_ids: ['s1'] },
      { id: 'bad', idx: 2, duration: 0, visual: '' },
    ],
    lock,
  });
  assert.deepEqual(result.summary, {
    total: 2, passed: 1, failed: 1, assetLockErrors: 0, readyForProduction: false,
  });
  assert.equal(result.results[0].compiled.sections.length, 7);
  assert.equal(result.results[1].validation.valid, false);
});

test('asset lock errors prevent production readiness even when every shot passes', () => {
  const { lock } = buildAssetLock(source);
  const result = validateAndCompileShots({
    shots: [{ id: 'ok', duration: 8, visual: '动作', scene_ids: ['s1'] }],
    lock,
    assetLockErrors: [{ code: 'ASSET_NAME_AMBIGUOUS' }],
  });
  assert.equal(result.summary.failed, 0);
  assert.equal(result.summary.readyForProduction, false);
});
