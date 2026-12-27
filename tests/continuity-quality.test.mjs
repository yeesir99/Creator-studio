import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectStoryboardContinuity, inspectH3PromptFormat } from '../lib/agent/continuity-quality.js';

function snapshot({ actorPosition = 'screen-left', propAnchor = 'center of the table' } = {}) {
  return {
    characters: {
      c1: {
        world_pos: 'beside the west side of the table',
        screen_pos: actorPosition,
        facing: 'screen-right',
        view_target: 'c2',
        held_props: ['p1'],
        presence: 'in-frame',
      },
      c2: {
        world_pos: 'beside the east side of the table',
        screen_pos: 'screen-right',
        facing: 'screen-left',
        view_target: 'c1',
        held_props: [],
        presence: 'in-frame',
      },
    },
    props: {
      p1: { anchor: propAnchor, holder: 'c1', hand: 'right', state: 'held' },
    },
    axis: { line: 'c1-c2', camera_side: 'south' },
    lighting: { direction: 'window from camera-left', color: 'warm', quality: 'soft' },
  };
}

function shot(idx, continuity) {
  return { id: 's' + idx, idx, chapter: '第1章', scene_name: '茶馆', continuity };
}

function continuity({ transition = 'new_scene', entry = snapshot(), exit = snapshot(), changes = [] } = {}) {
  return { scene_key: 'tea-house-afternoon', transition, entry_state: entry, exit_state: exit, changes };
}

test('相邻连续镜头人物和道具的起幅必须等于上一镜落幅', () => {
  const first = shot(1, continuity());
  const secondEntry = snapshot({ actorPosition: 'screen-right', propAnchor: 'window sill' });
  const second = shot(2, continuity({ transition: 'continuous', entry: secondEntry }));
  const result = inspectStoryboardContinuity([first, second]);
  assert.equal(result.comparisons, 1);
  assert.ok(result.issues.some((issue) => issue.code === 'continuity-drift' && issue.message.includes('c1')));
  assert.ok(result.issues.some((issue) => issue.code === 'continuity-drift' && issue.message.includes('p1')));
});

test('一致的跨镜位置、视线、持有关系和空间锚点通过', () => {
  const state = snapshot();
  const result = inspectStoryboardContinuity([
    shot(1, continuity({ entry: state, exit: state })),
    shot(2, continuity({ transition: 'continuous', entry: state, exit: state })),
  ]);
  assert.equal(result.comparisons, 1);
  assert.equal(result.issues.length, 0);
});

test('镜头内明确交代的角色走位可更新落幅，并由下一镜承接', () => {
  const before = snapshot({ actorPosition: 'screen-left' });
  const after = snapshot({ actorPosition: 'screen-right' });
  const move = continuity({
    entry: before,
    exit: after,
    changes: [{ entity: 'character', id: 'c1', reason: '角色从桌子左侧绕行至桌子右侧，镜头内完整展示路径。' }],
  });
  const next = continuity({ transition: 'continuous', entry: after, exit: after });
  const result = inspectStoryboardContinuity([shot(1, move), shot(2, next)]);
  assert.equal(result.issues.length, 0);
});

test('没有 changes 记录的镜头内人物/道具位置变化被拦截', () => {
  const result = inspectStoryboardContinuity([
    shot(1, continuity({
      entry: snapshot(),
      exit: snapshot({ actorPosition: 'screen-right', propAnchor: 'floor beside the door' }),
    })),
  ]);
  assert.ok(result.issues.filter((issue) => issue.code === 'continuity-change-unexplained').length >= 2);
});

test('新场景/时间跳跃不与上一场景错误比较', () => {
  const first = shot(1, continuity());
  const nextState = snapshot({ actorPosition: 'screen-right', propAnchor: 'desk' });
  const second = shot(2, continuity({ transition: 'time_jump', entry: nextState, exit: nextState }));
  const result = inspectStoryboardContinuity([first, second]);
  assert.equal(result.comparisons, 0);
  assert.equal(result.issues.length, 0);
});

test('旧分镜缺少 continuity 时明确报告未验证，不伪报通过覆盖率', () => {
  const result = inspectStoryboardContinuity([{ id: 'legacy', idx: 1, chapter: '第1章', scene_name: '茶馆' }]);
  assert.equal(result.passed, true);
  assert.equal(result.declaredShots, 0);
  assert.equal(result.warnings[0].code, 'continuity-not-declared');
});

test('官方 T2VA 三字段名和顺序通过，错误顺序会被提示', () => {
  const valid = [
    'integrated_multimodal_description: [Shot 1] A cinematic scene.',
    'overall_soundscape: Quiet room tone and footsteps.',
    'non_diegetic_music: N/A',
  ].join('\n\n');
  assert.equal(inspectH3PromptFormat(valid, { profile: 'official', mode: 't2va' }).issues.length, 0);
  const invalid = [
    'overall_soundscape: Quiet room tone.',
    'integrated_multimodal_description: [Shot 1] A scene.',
    'non_diegetic_music: N/A',
  ].join('\n\n');
  assert.ok(inspectH3PromptFormat(invalid, { profile: 'official', mode: 't2va' }).issues.some((issue) => issue.code === 'section-order'));
});

test('官方 I2VA/FL2VA 需要对应的首行关键帧对齐语句', () => {
  const body = [
    'integrated_multimodal_description: [Shot 1] A woman turns toward the window.',
    'overall_soundscape: Wind and fabric rustle.',
    'non_diegetic_music: N/A',
  ].join('\n\n');
  const i2va = 'For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.\n\n' + body;
  assert.equal(inspectH3PromptFormat(i2va, { profile: 'official', mode: 'i2va' }).issues.length, 0);
  assert.ok(inspectH3PromptFormat(body, { profile: 'official', mode: 'i2va' }).issues.some((issue) => issue.code === 'missing-i2va-alignment'));
});

test('官方 Ref2VA 六个部分必须齐全且按规定排序', () => {
  const prompt = [
    'subject_definitions: <Subject 1> is the woman.',
    'summary: [reference generation] A short scene.',
    'retention_analysis: <Subject 1> is fully preserved.',
    'detailed_description: [Shot 1] The woman walks.',
    'overall_soundscape: Footsteps and room tone.',
    'non_diegetic_music: N/A',
  ].join('\n\n');
  assert.equal(inspectH3PromptFormat(prompt, { profile: 'official', mode: 'ref2va' }).issues.length, 0);
  assert.ok(inspectH3PromptFormat(prompt.replace('retention_analysis:', 'extra:'), { profile: 'official', mode: 'ref2va' }).issues.some((issue) => issue.code === 'missing-section'));
});

test('MiniMaxH3Easy 只接受连续占位符，不允许混用官方引用标签', () => {
  const valid = 'Character __MINIMAX_H3_REF_1__ stays beside prop __MINIMAX_H3_REF_2__.';
  assert.equal(inspectH3PromptFormat(valid, { profile: 'minimax-h3-easy', mode: 'reference', referenceCount: 2 }).issues.length, 0);
  const invalid = '<Subject 1> is the character; __MINIMAX_H3_REF_2__ is the room.';
  const issues = inspectH3PromptFormat(invalid, { profile: 'minimax-h3-easy', mode: 'reference', referenceCount: 2 }).issues;
  assert.ok(issues.some((issue) => issue.code === 'mixed-reference-syntax'));
  assert.ok(issues.some((issue) => issue.code === 'reference-index-mismatch'));
});

test('官方 FL2VA 必须按 Picture 1 起点、Picture 2 终点顺序声明对齐时间', () => {
  const prompt = [
    'How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 3) aligns with the 5.13-second mark of the target video.',
    'integrated_multimodal_description: [Shot 1] A continuous action connects the first frame to the last.',
    'overall_soundscape: Wind and footsteps.',
    'non_diegetic_music: N/A',
  ].join('\n\n');
  assert.equal(inspectH3PromptFormat(prompt, { profile: 'official', mode: 'fl2va' }).issues.length, 0);
  const bad = prompt.replace('Picture 1 (from Shot 1) aligns with the 0.00-second mark', 'Picture 1 (from Shot 1) aligns with the 2.00-second mark');
  assert.ok(inspectH3PromptFormat(bad, { profile: 'official', mode: 'fl2va' }).issues.some((issue) => issue.code === 'missing-fl2va-alignment'));
});

test('官方格式不能夹带本地 Easy 工作流占位符', () => {
  const prompt = [
    'integrated_multimodal_description: A scene using __MINIMAX_H3_REF_1__.',
    'overall_soundscape: Room tone.',
    'non_diegetic_music: N/A',
  ].join('\n\n');
  assert.ok(inspectH3PromptFormat(prompt, { profile: 'official', mode: 't2va' }).issues.some((issue) => issue.code === 'adapter-marker-in-official-prompt'));
});

test('原生 Ref2VA 引用标签按类型分别从 1 连续编号', () => {
  const prompt = [
    'subject_definitions: <Subject 1> is the woman; <Subject 2> is the man.',
    'summary: A woman and a man meet.',
    'retention_analysis: Preserve <Subject 1> from <Picture 1> and <Subject 2> from <Picture 2>.',
    'detailed_description: [Shot 1] <Subject 1> turns to <Subject 2>.',
    'overall_soundscape: Room tone.',
    'non_diegetic_music: N/A',
  ].join('\n\n');
  assert.equal(inspectH3PromptFormat(prompt, { profile: 'official', mode: 'ref2va' }).issues.length, 0);
  const gap = prompt.replace('<Picture 2>', '<Picture 3>');
  assert.ok(inspectH3PromptFormat(gap, { profile: 'official', mode: 'ref2va' }).issues.some((issue) => issue.code === 'reference-label-sequence'));
});

test('已声明 continuity 却遗漏引用人物/道具状态锚点时报告无法验证', () => {
  const state = snapshot();
  const result = inspectStoryboardContinuity([
    { ...shot(1, continuity({ entry: state, exit: state })), character_ids: ['c1', 'c-missing'], prop_ids: ['p1', 'p-missing'] },
  ]);
  assert.ok(result.issues.some((issue) => issue.code === 'continuity-binding-missing' && issue.message.includes('c-missing')));
  assert.ok(result.issues.some((issue) => issue.code === 'continuity-binding-missing' && issue.message.includes('p-missing')));
});
