import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAssetLock,
  compileSevenPartPrompt,
  validateAndCompileShots,
  validateShotAgainstAssetLock,
  evaluateProductionRenderGate,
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


test('compareAssetLocks reports added, removed and modified locked assets', async () => {
  const { compareAssetLocks } = await import('../lib/core/manhua-production.js');
  const before = buildAssetLock({
    characters: [{ id: 'c1', name: '林澈', description: '黑发' }, { id: 'c2', name: '旧角色' }],
    scenes: [{ id: 's1', name: '车站' }],
  }).lock;
  const after = buildAssetLock({
    characters: [{ id: 'c1', name: '林澈', description: '银发' }, { id: 'c3', name: '新角色' }],
    scenes: [{ id: 's1', name: '车站' }],
  }).lock;
  const diff = compareAssetLocks({ fromLock: before, toLock: after });
  assert.deepEqual(diff.summary, { added: 1, removed: 1, modified: 1, unchanged: 1 });
  assert.ok(diff.changes.some((item) => item.assetId === 'c1' && item.changedFields.includes('visualIdentity')));
  assert.ok(diff.changes.some((item) => item.assetId === 'c2' && item.type === 'removed'));
});

test('detectAffectedShots maps modified and removed assets to referenced shots', async () => {
  const { compareAssetLocks, detectAffectedShots } = await import('../lib/core/manhua-production.js');
  const before = buildAssetLock({
    characters: [{ id: 'c1', name: '林澈', description: '黑发' }, { id: 'c2', name: '旧角色' }],
    scenes: [{ id: 's1', name: '车站' }],
  }).lock;
  const after = buildAssetLock({
    characters: [{ id: 'c1', name: '林澈', description: '银发' }],
    scenes: [{ id: 's1', name: '车站' }, { id: 's2', name: '新站台' }],
  }).lock;
  const diff = compareAssetLocks({ fromLock: before, toLock: after });
  const impact = detectAffectedShots({
    diff,
    shots: [
      { id: 'shot-a', idx: 1, character_ids: ['c1'], scene_ids: ['s1'] },
      { id: 'shot-b', idx: 2, character_ids: ['c2'], scene_ids: ['s1'] },
      { id: 'shot-c', idx: 3, character_ids: ['new-unrelated'], scene_ids: ['s1'] },
    ],
  });
  assert.equal(impact.summary.affectedShots, 2);
  assert.equal(impact.summary.blockingShots, 1);
  assert.equal(impact.impacts.find((item) => item.shotId === 'shot-b').blocking, true);
  assert.equal(impact.impacts.find((item) => item.shotId === 'shot-a').blocking, false);
});

test('adding an asset alone does not invalidate existing shots', async () => {
  const { compareAssetLocks, detectAffectedShots } = await import('../lib/core/manhua-production.js');
  const before = buildAssetLock({ characters: [] }).lock;
  const after = buildAssetLock({ characters: [{ id: 'c1', name: '新角色' }] }).lock;
  const diff = compareAssetLocks({ fromLock: before, toLock: after });
  const impact = detectAffectedShots({ diff, shots: [{ id: 'shot-a', character_ids: [] }] });
  assert.equal(impact.summary.affectedShots, 0);
});


test('production render gate keeps legacy projects and initial locks compatible', () => {
  const shot = { id: 'shot-a', character_ids: ['c1'] };
  assert.equal(evaluateProductionRenderGate({ shots: [shot] }).allowed, true);
  assert.equal(evaluateProductionRenderGate({
    shots: [shot],
    latestLock: { id: 'lock-1', snapshot: buildAssetLock({ characters: [{ id: 'c1', name: '角色' }] }).lock },
  }).allowed, true);
});

test('production render gate blocks impacted shots without target-lock approval', () => {
  const before = buildAssetLock({ characters: [{ id: 'c1', name: '角色', description: '黑发' }] }).lock;
  const after = buildAssetLock({ characters: [{ id: 'c1', name: '角色', description: '银发' }] }).lock;
  const input = {
    shots: [{ id: 'shot-a', character_ids: ['c1'] }],
    previousLock: { id: 'lock-1', snapshot: before },
    latestLock: { id: 'lock-2', snapshot: after },
  };
  assert.equal(evaluateProductionRenderGate(input).allowed, false);
  assert.equal(evaluateProductionRenderGate({ ...input, reviews: [{ shot_id: 'shot-a', lock_id: 'lock-2', decision: 'needs_changes' }] }).allowed, false);
});

test('production render gate allows only approval bound to the exact latest lock', () => {
  const before = buildAssetLock({ characters: [{ id: 'c1', name: '角色', description: '黑发' }] }).lock;
  const after = buildAssetLock({ characters: [{ id: 'c1', name: '角色', description: '银发' }] }).lock;
  const base = {
    shots: [{ id: 'shot-a', character_ids: ['c1'] }],
    previousLock: { id: 'lock-1', snapshot: before },
    latestLock: { id: 'lock-2', snapshot: after },
  };
  assert.equal(evaluateProductionRenderGate({ ...base, reviews: [{ shot_id: 'shot-a', lock_id: 'lock-2', decision: 'approved' }] }).allowed, true);
  const newer = buildAssetLock({ characters: [{ id: 'c1', name: '角色', description: '金发' }] }).lock;
  assert.equal(evaluateProductionRenderGate({
    ...base,
    latestLock: { id: 'lock-3', snapshot: newer },
    reviews: [{ shot_id: 'shot-a', lock_id: 'lock-2', decision: 'approved' }],
  }).allowed, false);
});

test('production render gate permanently blocks references to assets deleted in target lock', () => {
  const before = buildAssetLock({ characters: [{ id: 'c1', name: '角色' }] }).lock;
  const after = buildAssetLock({ characters: [] }).lock;
  const result = evaluateProductionRenderGate({
    shots: [{ id: 'shot-a', character_ids: ['c1'] }],
    previousLock: { id: 'lock-1', snapshot: before },
    latestLock: { id: 'lock-2', snapshot: after },
    reviews: [{ shot_id: 'shot-a', lock_id: 'lock-2', decision: 'approved' }],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.blocked[0].blocking, true);
});


test('production render gate rejects an entire mixed batch when one shot is unapproved', () => {
  const before = buildAssetLock({ characters: [{ id: 'c1', name: '角色', description: '黑发' }] }).lock;
  const after = buildAssetLock({ characters: [{ id: 'c1', name: '角色', description: '银发' }] }).lock;
  const result = evaluateProductionRenderGate({
    shots: [
      { id: 'shot-approved', character_ids: ['c1'] },
      { id: 'shot-unreviewed', character_ids: ['c1'] },
    ],
    previousLock: { id: 'lock-1', snapshot: before },
    latestLock: { id: 'lock-2', snapshot: after },
    reviews: [{ shot_id: 'shot-approved', lock_id: 'lock-2', decision: 'approved' }],
  });
  assert.equal(result.allowed, false);
  assert.deepEqual(result.blocked.map((item) => item.shotId), ['shot-unreviewed']);
});


test('asset locks include costume and age variants with stable parent and state metadata', () => {
  const { lock, errors } = buildAssetLock({
    characters: [{ id: 'c1', name: '林澈' }],
    costumes: [{ id: 'co1', name: '雨衣', parent_id: 'c1', description: '深色雨衣', params: { state_profile: '雨夜湿透' } }],
    ages: [{ id: 'a1', name: '少年林澈', parent_id: 'c1', description: '少年时期' }],
  });
  assert.deepEqual(errors, []);
  assert.equal(lock.assets.costumes[0].parentId, 'c1');
  assert.equal(lock.assets.costumes[0].stateProfile, '雨夜湿透');
  assert.equal(lock.assets.ages[0].parentId, 'c1');
});

test('asset locks reject costume or age variants without a project character parent', () => {
  const { errors } = buildAssetLock({
    characters: [{ id: 'c1', name: '林澈' }],
    costumes: [{ id: 'co1', name: '无主服装', parent_id: 'missing' }],
    ages: [{ id: 'a1', name: '无主时期' }],
  });
  assert.equal(errors.filter((item) => item.code === 'ASSET_VARIANT_PARENT_INVALID').length, 2);
});

test('shot validation requires variant assets to bind a referenced character and remain unique per character', () => {
  const { lock } = buildAssetLock({
    characters: [{ id: 'c1', name: '林澈' }, { id: 'c2', name: '沈遥' }],
    costumes: [
      { id: 'co1', name: '雨衣', parent_id: 'c1' },
      { id: 'co2', name: '制服', parent_id: 'c1' },
    ],
    ages: [{ id: 'a1', name: '少年时期', parent_id: 'c2' }],
  });
  const invalid = validateShotAgainstAssetLock({
    duration: 8, visual: '林澈穿雨衣', character_ids: ['c1'],
    costume_ids: ['co1', 'co2'], age_ids: ['a1'],
  }, lock);
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.some((item) => item.code === 'P0_VARIANT_DUPLICATE_PER_CHARACTER'));
  assert.ok(invalid.errors.some((item) => item.code === 'P0_VARIANT_CHARACTER_BINDING'));
  const valid = validateShotAgainstAssetLock({
    duration: 8, visual: '林澈穿雨衣', character_ids: ['c1'],
    scene_name: '雨夜车站', costume_ids: ['co1'],
  }, lock);
  assert.equal(valid.valid, true);
});

test('asset impact graph invalidates only shots that reference changed costume or age variants', async () => {
  const { compareAssetLocks, detectAffectedShots } = await import('../lib/core/manhua-production.js');
  const before = buildAssetLock({
    characters: [{ id: 'c1', name: '林澈' }],
    costumes: [{ id: 'co1', name: '雨衣', parent_id: 'c1', description: '黑色' }],
  }).lock;
  const after = buildAssetLock({
    characters: [{ id: 'c1', name: '林澈' }],
    costumes: [{ id: 'co1', name: '雨衣', parent_id: 'c1', description: '银色' }],
  }).lock;
  const diff = compareAssetLocks({ fromLock: before, toLock: after });
  const impact = detectAffectedShots({
    diff,
    shots: [
      { id: 'shot-a', character_ids: ['c1'], costume_ids: ['co1'] },
      { id: 'shot-b', character_ids: ['c1'], costume_ids: [] },
    ],
  });
  assert.deepEqual(impact.impacts.map((item) => item.shotId), ['shot-a']);
  assert.equal(impact.impacts[0].changes[0].category, 'costume');
});

test('seven-part prompt compiler adds performance direction for drama and action scenes', () => {
  const { lock } = buildAssetLock(source);
  const drama = compileSevenPartPrompt({
    shot: { visual: '林澈沉默地看向窗外', dialogue: '林澈：我不会回去。', character_ids: ['c1'] },
    lock,
  });
  assert.match(drama.prompt, /文戏表演调度/);
  assert.match(drama.prompt, /微表情/);
  const action = compileSevenPartPrompt({
    shot: { visual: '林澈闪避后挥拳反击', sub_shots: '0-2秒闪避，2-5秒反击', character_ids: ['c1'] },
    lock,
  });
  assert.match(action.prompt, /武戏动作调度/);
  assert.match(action.prompt, /受力反馈/);
});


test('adding a new asset affects only shots that reference the newly locked asset', async () => {
  const { compareAssetLocks, detectAffectedShots } = await import('../lib/core/manhua-production.js');
  const before = buildAssetLock({ characters: [] }).lock;
  const after = buildAssetLock({ characters: [{ id: 'c-new', name: '新角色' }] }).lock;
  const diff = compareAssetLocks({ fromLock: before, toLock: after });
  const impact = detectAffectedShots({
    diff,
    shots: [
      { id: 'unrelated', character_ids: [] },
      { id: 'references-new', character_ids: ['c-new'] },
    ],
  });
  assert.deepEqual(impact.impacts.map((item) => item.shotId), ['references-new']);
  assert.equal(impact.impacts[0].blocking, false);
});
