import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('get_llm_context returns complete chapter text and consolidated project assets/shots', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-llm-context-'));
  const script = `
    import assert from 'node:assert/strict';
    import { Projects, Assets, Shots } from './lib/core/index.js';
    import { createToolRuntime, runTool } from './lib/agent/tools.js';

    const novel = '完整章节正文'.repeat(1500);
    const chapterScript = ['第1场', '主角：你好。'].join(String.fromCharCode(10));
    const project = Projects.create({
      name: 'LLM context integration',
      idea: 'project premise',
      style: 'cinematic',
      enable_bgm: false,
      chapters: [{ title: '第1章', novel, script: chapterScript }],
    });
    const asset = Assets.create(project.id, {
      category: 'character',
      name: '主角',
      description: '黑发青年',
      prompt: 'locked canonical prompt',
      prompt_locked: 1,
    });
    const shot = Shots.create(project.id, {
      chapter: '第1章',
      idx: 1,
      scene_name: '室内',
      visual: '主角站在窗边',
      video_prompt: 'A cinematic shot',
      continuity: { scene_key: 'room', transition: 'new_scene', entry_state: {}, exit_state: {}, changes: [] },
    });

    const ctx = createToolRuntime({ projectId: project.id, chapter: '第1章', renderDisabled: true });
    const result = JSON.parse(await runTool(ctx, 'get_llm_context', { chapter: '第1章' }));
    assert.equal(result.currentChapter.title, '第1章');
    assert.equal(result.currentChapter.novel, novel, 'consolidated context must not truncate long chapters');
    assert.equal(result.currentChapter.script, chapterScript);
    assert.equal(result.project.auto_script, true);
    assert.equal(result.project.enable_bgm, false);
    assert.equal(result.assets.find((item) => item.id === asset.id).prompt, 'locked canonical prompt');
    assert.equal(result.assets.find((item) => item.id === asset.id).prompt_locked, 1);
    assert.equal(result.shots.find((item) => item.id === shot.id).has_prompt, true);
    assert.deepEqual(result.shots.find((item) => item.id === shot.id).continuity, shot.continuity);

    // The skill loader must honor exactly the selected node configuration and keep its order.
    ctx.cfg.skillPipeline = {
      nodes: {
        storyboard: { skills: ['sd-storyboard-engine', 'scene-blocking-consistency'] },
        script: { skills: [] },
      },
    };
    const batch = await runTool(ctx, 'load_pipeline_skills', { nodes: ['storyboard', 'script'] });
    const storyboardPos = batch.indexOf('sd-storyboard-engine');
    const blockingPos = batch.indexOf('scene-blocking-consistency');
    assert.ok(storyboardPos >= 0, 'configured storyboard skill should be loaded');
    assert.ok(blockingPos > storyboardPos, 'configured skill order should be preserved');
    assert.equal(batch.includes('<skill_content name="sd-script-engine">'), false, 'empty script node must not silently use defaults');
    assert.equal(batch.includes('<skill_content name="short-drama-scriptwriting">'), false, 'unselected script skill must not be preloaded');
    console.log('LLM context and batch skill integration passed');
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
    assert.match(result.stdout, /LLM context and batch skill integration passed/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
