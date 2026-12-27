import test from 'node:test';
import assert from 'node:assert/strict';
import { isShotRenderStale, shotRenderFingerprint, resolveShotInputMode } from '../lib/agent/pipeline-dependencies.js';

const project = { style: '水墨动画', video_resolution: '720P', video_aspect_ratio: '16:9', video_width: 1280, video_height: 720 };
const cfg = { comfyui: { provider: 'native', tier: 'standard' }, hardware: { mode: 'nvidia' } };
const shot = {
  id: 'shot-1',
  status: 'done',
  chapter: '第1章',
  idx: 1,
  mode: 'reference',
  duration: 5,
  visual: '主角走进房间',
  camera: '中景，缓慢推进',
  video_prompt: 'A cinematic medium shot',
  video_prompt_used: 'A cinematic medium shot',
  character_ids: ['char-1'],
  scene_ids: ['scene-1'],
  costume_ids: [],
  age_ids: [],
  prop_ids: [],
  audio_ids: [],
};
const assets = [
  { id: 'char-1', category: 'character', name: '主角', image_path: 'assets/char.png', prompt: 'portrait', prompt_used: 'portrait', status: 'done', updated_at: 10 },
  { id: 'scene-1', category: 'scene', name: '房间', image_path: 'assets/room.png', prompt: 'room', prompt_used: 'room', status: 'done', updated_at: 20 },
];

function renderedShot(source = shot, sourceAssets = assets, sourceProject = project, sourceCfg = cfg) {
  return {
    ...source,
    render_fingerprint_used: shotRenderFingerprint(source, sourceAssets, sourceProject, sourceCfg),
  };
}

test('相同输入得到稳定的 SHA-256 分镜指纹', () => {
  const a = shotRenderFingerprint(shot, assets, project, cfg);
  const b = shotRenderFingerprint(shot, [...assets].reverse(), project, cfg);
  assert.equal(a, b);
  assert.match(a, /^[a-f0-9]{64}$/);
});

test('只要本镜引用的角色/场景资产版本变化，就将已完成分镜标记为过期', () => {
  const done = renderedShot();
  assert.equal(isShotRenderStale(done, assets, project, cfg), false);

  const changedAssets = assets.map((asset) => asset.id === 'char-1'
    ? { ...asset, image_path: 'assets/char-v2.png', updated_at: 11 }
    : asset);
  assert.equal(isShotRenderStale(done, changedAssets, project, cfg), true);
});

test('不相关素材变更不会让未引用它的镜头重新生成', () => {
  const done = renderedShot();
  const changedAssets = [...assets, {
    id: 'unrelated', category: 'prop', name: '其他道具',
    image_path: 'assets/other.png', status: 'done', updated_at: 99,
  }];
  assert.equal(isShotRenderStale(done, changedAssets, project, cfg), false);
});

test('镜头提示词、时长或项目视觉规范变化会使当前渲染失效', () => {
  const done = renderedShot();
  assert.equal(isShotRenderStale(done, assets, project, cfg), false);
  assert.equal(isShotRenderStale(done, assets, { ...project, style: '赛璐璐动画' }, cfg), true);
  assert.equal(isShotRenderStale(done, assets, project, cfg), false);
  assert.equal(isShotRenderStale(done, assets, project, cfg), false);
  assert.equal(isShotRenderStale({ ...done, duration: 8 }, assets, project, cfg), true);
  assert.equal(isShotRenderStale({ ...done, video_prompt: 'Changed prompt' }, assets, project, cfg), true);
});

test('历史分镜没有指纹时保持旧版跳过行为，不触发升级后全量重渲染', () => {
  const legacy = { ...shot };
  assert.equal(isShotRenderStale(legacy, assets, project, cfg), false);
});

test('失败或未完成分镜仍然是待生成任务', () => {
  assert.equal(isShotRenderStale({ ...shot, status: 'failed' }, assets, project, cfg), true);
  assert.equal(isShotRenderStale({ ...shot, status: 'pending' }, assets, project, cfg), true);
});

test('不影响生成结果的数据库更新时间不会单独触发重渲染', () => {
  const done = renderedShot();
  const touchedAssets = assets.map((asset) => ({ ...asset, updated_at: (asset.updated_at || 0) + 1 }));
  assert.equal(isShotRenderStale(done, touchedAssets, project, cfg), false);
});

test('空 mode 且没有媒体绑定的旧分镜按文生视频处理', () => {
  assert.equal(resolveShotInputMode({ mode: '', visual: '雨夜街道', video_prompt: 'A rainy street' }), 'text');
  assert.equal(resolveShotInputMode({ visual: '雨夜街道', character_ids: ['c1'] }), 'auto');
  assert.equal(resolveShotInputMode({ visual: '雨夜街道', audio_ids: ['a1'] }), 'auto');
  assert.equal(resolveShotInputMode({ reference_image_path: 'uploads/ref.png' }), 'image');
  assert.equal(resolveShotInputMode({ first_frame_path: 'uploads/first.png', last_frame_path: 'uploads/last.png' }), 'first_last');
  assert.equal(resolveShotInputMode({ mode: 'first_last' }), 'first_last');
});

test('渲染后持久化的有效提示词与指纹一致，不会立即被判过期', () => {
  const generatedPrompt = 'A generated prompt with camera direction and motion';
  const persisted = renderedShot({
    ...shot,
    video_prompt: generatedPrompt,
    video_prompt_used: generatedPrompt,
    mode: 'reference',
    resolution: '720P',
    aspect_ratio: '16:9',
  });
  assert.equal(isShotRenderStale(persisted, assets, project, cfg), false);
});

test('渲染后端或硬件模式变化会使已完成镜头重新进入待办', () => {
  const done = renderedShot();
  assert.equal(isShotRenderStale(done, assets, project, cfg), false);
  assert.equal(isShotRenderStale(done, assets, project, {
    ...cfg,
    comfyui: { provider: 'runninghub', tier: 'standard' },
  }), true);
  assert.equal(isShotRenderStale(done, assets, project, {
    ...cfg,
    hardware: { mode: 'amd' },
  }), true);
});

test('仅修改尚未重新生成的资产图片提示词，不会误触发视频重渲', () => {
  const done = renderedShot();
  const changedPrompt = assets.map((asset) => asset.id === 'char-1' ? { ...asset, prompt: 'new prompt', prompt_used: 'old prompt' } : asset);
  assert.equal(isShotRenderStale(done, changedPrompt, project, cfg), false);
});

test('视频工作流槽位或候选数量变化会使分镜渲染指纹失效', () => {
  const done = renderedShot();
  assert.equal(isShotRenderStale(done, assets, project, cfg), false);

  const changedVideoWorkflow = {
    ...cfg,
    workflows: { r2v: { id: 'custom-video-v2' } },
  };
  assert.equal(isShotRenderStale(done, assets, project, changedVideoWorkflow), true);

  const changedImageWorkflowOnly = {
    ...cfg,
    workflows: { qwen_t2i: { id: 'custom-image-v2' } },
  };
  assert.equal(isShotRenderStale(done, assets, project, changedImageWorkflowOnly), false);

  const changedCandidates = {
    ...cfg,
    generation: { videosPerShot: 3 },
  };
  assert.equal(isShotRenderStale(done, assets, project, changedCandidates), true);
});
