import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORYBOARD_CONTRACT_VERSION,
  STORYBOARD_SHOT_FIELDS,
  validateStoryboardBatch,
  resolveStoryboardAssetRefs,
} from '../lib/agent/storyboard-contract.js';

const validModes = ['text', 'image', 'first_last', 'reference'];
const validShot = {
  idx: 1,
  chapter: '第1章',
  scene_name: '内景·客厅',
  duration: 5,
  characters: ['主角'],
  scenes: ['scene-1'],
  props: [],
  costumes: [],
  ages: [],
  audios: ['voice-1'],
  sub_shots: '',
  dialogue: '主角：你好',
  narration: '',
  camera: '中景，缓慢推进',
  visual: '主角走进客厅',
  mode: 'reference',
};

test('统一分镜契约明确版本与字段集合', () => {
  assert.equal(STORYBOARD_CONTRACT_VERSION, 1);
  assert.ok(STORYBOARD_SHOT_FIELDS.includes('visual'));
  assert.ok(STORYBOARD_SHOT_FIELDS.includes('characters'));
});

test('合法分镜通过契约校验', () => {
  assert.deepEqual(validateStoryboardBatch([validShot], { validModes }), []);
});

test('拒绝非数组、空数组、未知字段和非对象镜头', () => {
  assert.match(validateStoryboardBatch(null, { validModes })[0], /必须是数组/);
  assert.match(validateStoryboardBatch([], { validModes })[0], /不能为空/);
  assert.ok(validateStoryboardBatch([null], { validModes }).some((x) => /必须是对象/.test(x)));
  assert.ok(validateStoryboardBatch([{ ...validShot, surprise: true }], { validModes }).some((x) => /未声明字段/.test(x)));
});

test('拒绝错误字段类型、非数组资产引用、非法镜号和非法模式', () => {
  const issues = validateStoryboardBatch([{
    ...validShot,
    idx: 0,
    visual: { text: 'not a string' },
    characters: '主角',
    duration: '五秒',
    mode: 'mystery',
  }], { validModes });
  assert.ok(issues.some((x) => /idx 必须是/.test(x)));
  assert.deepEqual(validateStoryboardBatch([{ ...validShot, idx: 4.7 }], { validModes }), [], '小数镜号由写入层截断兼容');
  assert.ok(issues.some((x) => /visual 必须是字符串/.test(x)));
  assert.ok(issues.some((x) => /characters 必须是字符串数组/.test(x)));
  assert.ok(issues.some((x) => /duration 必须是数字/.test(x)));
  assert.ok(issues.some((x) => /mode 不合法/.test(x)));
});

test('可用资产名称或稳定 ID 绑定正确分类的项目资产', () => {
  const assets = [
    { id: 'c1', category: 'character', name: '主角' },
    { id: 's1', category: 'scene', name: '客厅' },
    { id: 'v1', category: 'voice', name: '主角音色' },
    { id: 'p1', category: 'prop', name: '信件' },
  ];
  assert.deepEqual(
    resolveStoryboardAssetRefs(['主角', 'c1'], { assets, category: 'character', field: '人物' }),
    { ids: ['c1'], issues: [] },
  );
  assert.deepEqual(
    resolveStoryboardAssetRefs(['主角音色', 'v1'], { assets, category: ['voice', 'music', 'sfx'], field: '音频' }),
    { ids: ['v1'], issues: [] },
  );
});

test('错分类、悬空 ID/名称和同名歧义均返回明确错误，不静默丢失', () => {
  const assets = [
    { id: 'c1', category: 'character', name: '主角' },
    { id: 's1', category: 'scene', name: '客厅' },
    { id: 'c2', category: 'character', name: '主角' },
  ];
  const result = resolveStoryboardAssetRefs(['s1', 'missing-id', '不存在的角色', '主角'], {
    assets,
    category: 'character',
    field: '人物',
  });
  assert.equal(result.ids.length, 0);
  assert.ok(result.issues.some((x) => /分类不匹配/.test(x)));
  assert.ok(result.issues.some((x) => /未找到同名资产/.test(x)));
  assert.ok(result.issues.some((x) => /不唯一/.test(x)));
});

test('digital_human reserved mode is not accepted by the current production storyboard contract', () => {
  const issues = validateStoryboardBatch([{
    ...validShot,
    mode: 'digital_human',
  }], { validModes: validModes.filter((mode) => mode !== 'digital_human') });
  assert.ok(issues.some((x) => /mode 不合法/.test(x)));
});
