import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectVideoReadiness, assertVideoReadiness, assertRenderedVideoInfo } from '../lib/agent/pipeline-quality.js';

const assets = [
  { id: 'c1', category: 'character', name: '主角', image_path: 'assets/c1.png', status: 'done' },
  { id: 's1', category: 'scene', name: '客厅', image_path: 'assets/s1.png', status: 'done' },
];

test('参考图模式需要画面描述、提示词和有效视觉资产', () => {
  const result = inspectVideoReadiness({
    shots: [{ id: 'x1', idx: 1, status: 'pending', mode: 'reference', visual: '主角走进客厅', video_prompt: 'A cinematic shot', duration: 5, character_ids: ['c1'], scene_ids: ['s1'] }],
    assets,
    hasFile: () => true,
  });
  assert.equal(result.issues.length, 0);
  assert.equal(result.checked, 1);
  assert.equal(result.passed, true);
});

test('纯文生视频不强制绑定图片资产', () => {
  const result = inspectVideoReadiness({
    shots: [{ id: 'x2', idx: 2, status: 'pending', mode: 'text', visual: '雨夜街道', video_prompt: 'Rainy street at night', duration: 5 }],
    assets: [],
  });
  assert.equal(result.issues.length, 0);
});

test('悬空素材 ID 和不存在的素材文件会阻止开跑', () => {
  const result = inspectVideoReadiness({
    shots: [{ id: 'x3', idx: 3, status: 'pending', mode: 'reference', visual: '主角', video_prompt: 'A shot', character_ids: ['missing'] }],
    assets,
    hasFile: () => false,
  });
  assert.ok(result.issues.some((x) => x.code === 'unresolved-character_ids'));
  assert.ok(result.issues.some((x) => x.code === 'missing-visual-reference'));
});

test('缺失提示词、visual 和非法时长会汇总为可读门禁错误', () => {
  assert.throws(() => assertVideoReadiness({
    shots: [{ id: 'x4', idx: 4, status: 'pending', mode: 'text', visual: '', video_prompt: '', duration: 30 }],
  }), (error) => error.code === 'PIPELINE_QC_FAILED' && error.issues.length === 3);
});

test('已完成且提示词未变化的镜头不重复进入质检待办', () => {
  const result = inspectVideoReadiness({
    shots: [{ id: 'x5', idx: 5, status: 'done', video_prompt: 'same', video_prompt_used: 'same' }],
  });
  assert.equal(result.checked, 0);
  assert.equal(result.issues.length, 0);
});

test('图生视频直接上传参考图时不要求资产 ID', () => {
  const result = inspectVideoReadiness({
    shots: [{ id: 'x6', idx: 6, status: 'pending', mode: 'image', reference_image_path: 'shots/ref.png', visual: '参考图中的人物转身', video_prompt: 'A person turns around' }],
    assets: [],
    hasFile: (rel) => rel === 'shots/ref.png',
  });
  assert.equal(result.issues.length, 0);
});

test('首尾帧模式必须同时具有首帧与尾帧文件', () => {
  const result = inspectVideoReadiness({
    shots: [{ id: 'x7', idx: 7, status: 'pending', mode: 'first_last', first_frame_path: 'frames/first.png', last_frame_path: '', visual: '镜头从室内推进到室外', video_prompt: 'A continuous camera move' }],
    assets: [],
    hasFile: (rel) => rel === 'frames/first.png',
  });
  assert.ok(result.issues.some((x) => x.code === 'missing-尾帧'));
});

test('渲染产物必须具备有效视频流、尺寸与时长', () => {
  assert.deepEqual(assertRenderedVideoInfo({ width: 1920, height: 1080, duration: 5.2, fps: 24, hasAudio: true }), {
    width: 1920, height: 1080, duration: 5.2, fps: 24, hasAudio: true,
  });
  assert.throws(() => assertRenderedVideoInfo({ width: 0, height: 1080, duration: 0 }), (error) => error.code === 'RENDER_OUTPUT_INVALID' && error.issues.length === 2);
});

test('首尾帧模式允许提示词和文字画面描述为空，但需要两张可读图片', () => {
  const result = inspectVideoReadiness({
    shots: [{ id: 'x8', idx: 8, status: 'pending', mode: 'first_last', first_frame_path: 'frames/first.png', last_frame_path: 'frames/last.png', visual: '', video_prompt: '' }],
    assets: [],
    hasFile: (rel) => rel === 'frames/first.png' || rel === 'frames/last.png',
  });
  assert.equal(result.issues.length, 0);
});

test('旧分镜未指定 mode 且不绑定媒体时兼容自动文生视频', () => {
  const result = inspectVideoReadiness({
    shots: [{ id: 'x9', idx: 9, status: 'pending', visual: '主角站在雨中', video_prompt: 'A cinematic shot of a person in the rain' }],
    assets: [],
  });
  assert.equal(result.issues.length, 0);
});

test('已有视频提示词时画面 visual 可为空，引用图片仍需有效', () => {
  const result = inspectVideoReadiness({
    shots: [{ id: 'x10', idx: 10, status: 'pending', mode: 'image', reference_image_path: 'ref/img.png', visual: '', video_prompt: 'A person slowly turns toward camera' }],
    assets: [],
    hasFile: (rel) => rel === 'ref/img.png',
  });
  assert.equal(result.issues.length, 0);
});

test('未指定 mode 且没有媒体绑定时兼容文生视频，但音频单独绑定不能伪装成文生', () => {
  const textShot = inspectVideoReadiness({
    shots: [{ id: 'x11', idx: 11, status: 'pending', mode: '', visual: '空旷街道', video_prompt: 'A quiet empty street' }],
    assets: [],
  });
  assert.equal(textShot.issues.length, 0);

  const audioOnly = inspectVideoReadiness({
    shots: [{ id: 'x12', idx: 12, status: 'pending', mode: '', audio_ids: ['a1'], visual: '角色说话', video_prompt: 'A person speaks' }],
    assets: [{ id: 'a1', category: 'voice', name: '旁白', audio_path: 'audio/voice.wav', status: 'done' }],
  });
  assert.ok(audioOnly.issues.some((x) => x.code === 'missing-visual-reference'));
});

test('空 mode 的直接上传参考图和首尾帧路径会按相应模式验收', () => {
  const image = inspectVideoReadiness({
    shots: [{ id: 'x13', idx: 13, status: 'pending', mode: '', reference_image_path: 'uploads/ref.png', video_prompt: 'A close-up shot' }],
    assets: [],
    hasFile: (rel) => rel === 'uploads/ref.png',
  });
  assert.equal(image.issues.length, 0);

  const firstLast = inspectVideoReadiness({
    shots: [{ id: 'x14', idx: 14, status: 'pending', mode: '', first_frame_path: 'uploads/first.png', last_frame_path: 'uploads/last.png', visual: '', video_prompt: '' }],
    assets: [],
    hasFile: (rel) => rel === 'uploads/first.png' || rel === 'uploads/last.png',
  });
  assert.equal(firstLast.issues.length, 0);
});

test('digital_human 与未知模式都不能通过视频生产质量门禁', () => {
  for (const mode of ['digital_human', 'mystery-mode']) {
    const result = inspectVideoReadiness({
      shots: [{ id: 'unsupported-' + mode, idx: 20, status: 'pending', mode, visual: '数字人说话', video_prompt: 'A digital human speaks' }],
      assets: [],
    });
    assert.ok(result.issues.some((x) => x.code === 'unsupported-mode'), mode);
  }
});

test('视频预检阻止连续镜头人物或道具起幅与上一镜落幅漂移', () => {
  const state = (screenPos, propAnchor) => ({
    characters: {
      c1: { world_pos: 'west side of table', screen_pos: screenPos, facing: 'screen-right', view_target: 'c2', held_props: ['p1'], presence: 'in-frame' },
      c2: { world_pos: 'east side of table', screen_pos: 'screen-right', facing: 'screen-left', view_target: 'c1', held_props: [], presence: 'in-frame' },
    },
    props: { p1: { anchor: propAnchor, holder: 'c1', hand: 'right', state: 'held' } },
    axis: { line: 'c1-c2', camera_side: 'south' },
    lighting: { direction: 'camera-left', color: 'warm', quality: 'soft' },
  });
  const first = state('screen-left', 'center of table');
  const drifted = state('screen-right', 'near the window');
  const continuity = (transition, entry, exit) => ({
    scene_key: 'tea-house',
    transition,
    entry_state: entry,
    exit_state: exit,
    changes: [],
  });
  const result = inspectVideoReadiness({
    shots: [
      { id: 's1', idx: 1, chapter: '第1章', scene_name: '茶馆', mode: 'text', visual: 'Two people talk', video_prompt: 'A dialogue scene', duration: 5, continuity: continuity('new_scene', first, first) },
      { id: 's2', idx: 2, chapter: '第1章', scene_name: '茶馆', mode: 'text', visual: 'Two people continue talking', video_prompt: 'A continuous dialogue scene', duration: 5, continuity: continuity('continuous', drifted, drifted) },
    ],
  });
  assert.equal(result.continuity.comparisons, 1);
  assert.ok(result.issues.some((issue) => issue.code === 'continuity-drift' && issue.message.includes('c1')));
  assert.ok(result.issues.some((issue) => issue.code === 'continuity-drift' && issue.message.includes('p1')));
});

test('旧分镜无 continuity 状态时只给未验证警告，不误判通过覆盖率', () => {
  const result = inspectVideoReadiness({
    shots: [{ id: 'legacy', idx: 1, chapter: '第1章', status: 'pending', mode: 'text', visual: 'A room', video_prompt: 'A room', duration: 5 }],
  });
  assert.equal(result.passed, true);
  assert.equal(result.continuity.declaredShots, 0);
  assert.equal(result.warnings[0].code, 'continuity-not-declared');
});
