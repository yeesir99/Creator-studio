import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterStageToolDefinitions,
  resolveConfiguredPipelineSkills,
  summarizeLlmMetrics,
} from '../lib/agent/llm-optimization.js';

const def = (name) => ({ type: 'function', function: { name } });

test('LLM-only tool registry hides render tools but keeps pure prompt rewrite', () => {
  const definitions = [def('get_project'), def('generate_asset_image'), def('generate_shot_video'), def('regenerate_shot'), def('write_shot_video_prompt')];
  const result = filterStageToolDefinitions(definitions, {
    renderDisabled: true,
    renderTools: new Set(['generate_asset_image', 'generate_shot_video', 'regenerate_shot']),
  });
  assert.deepEqual(result.map((item) => item.function.name), ['get_project', 'regenerate_shot', 'write_shot_video_prompt']);
});

test('render-enabled sessions retain the complete tool registry', () => {
  const definitions = [def('get_project'), def('generate_asset_image')];
  assert.equal(filterStageToolDefinitions(definitions, { renderDisabled: false, renderTools: new Set(['generate_asset_image']) }), definitions);
});

test('pipeline skills follow explicit config order, preserve empty nodes, and deduplicate', () => {
  const nodeMap = {
    script: { label: '剧本', defaultSkills: ['script-default', 'shared'] },
    storyboard: { label: '分镜', defaultSkills: ['storyboard-default', 'shared'] },
    video_prompt: { label: '视频提示词', defaultSkills: ['video-default'] },
  };
  const selected = resolveConfiguredPipelineSkills({
    nodes: {
      script: { skills: ['custom-script', 'shared'] },
      storyboard: { skills: [], fallback: false },
    },
  }, ['script', 'storyboard', 'video_prompt'], nodeMap);
  assert.deepEqual(selected.byNode, [
    { id: 'script', label: '剧本', names: ['custom-script', 'shared'] },
    { id: 'storyboard', label: '分镜', names: [] },
    { id: 'video_prompt', label: '视频提示词', names: [] },
  ]);
  assert.deepEqual(selected.names, ['custom-script', 'shared']);
});

test('LLM metrics separate tool time from non-tool time and sort slow tools', () => {
  const summary = summarizeLlmMetrics({
    startedAt: 1000,
    assistantMessages: 7,
    toolCalls: 3,
    toolDurationMs: 250,
    tools: {
      list_assets: { calls: 2, durationMs: 200 },
      skill: { calls: 1, durationMs: 50 },
    },
  }, 2000);
  assert.deepEqual(summary, {
    totalMs: 1000,
    assistantMessages: 7,
    toolCalls: 3,
    toolDurationMs: 250,
    nonToolMs: 750,
    tools: [
      { name: 'list_assets', calls: 2, durationMs: 200 },
      { name: 'skill', calls: 1, durationMs: 50 },
    ],
  });
});
