import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeTelaBaseUrl, generateTelaImage, createTelaVideo, generateTelaVideoTask } from '../lib/core/tela.js';

test('normalizeTelaBaseUrl removes trailing slash and optional /v1 suffix', () => {
  assert.equal(normalizeTelaBaseUrl('http://localhost:8765/'), 'http://localhost:8765');
  assert.equal(normalizeTelaBaseUrl('http://localhost:8765/v1/'), 'http://localhost:8765');
});

test('Tela image generation rejects empty prompts before network access', async () => {
  await assert.rejects(() => generateTelaImage({}, { prompt: '  ' }), /非空 prompt/);
});

test('Tela video generation rejects empty prompts before network access', async () => {
  await assert.rejects(() => createTelaVideo({}, { prompt: '' }), /非空 prompt/);
});


test('Tela pipeline provider configuration defaults to ComfyUI', async () => {
  const { resolveHardwareConfig } = await import('../lib/core/config.js');
  assert.equal(resolveHardwareConfig({}).tela.provider, 'comfyui');
});

test('Tela image task maps prompt, dimensions and base64 output', async () => {
  const { generateTelaImageTask } = await import('../lib/core/backend.js');
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.match(String(url), /\/v1\/images\/generations$/);
    const body = JSON.parse(init.body);
    assert.equal(body.prompt, 'a red fox');
    assert.equal(body.size, '1024x768');
    assert.equal(body.seed, 42);
    return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from('image-bytes').toString('base64') }] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  };
  try {
    const result = await generateTelaImageTask({
      tela: { baseUrl: 'http://localhost:8765', imageTimeoutMs: 5000, imageModel: 'test-model' },
    }, { kind: 't2i' }, { positive_prompt: 'a red fox', width: 1024, height: 768, seed: 42 });
    assert.equal(result.outputs[0].kind, 'images');
    assert.equal(Buffer.from(result.outputs[0].telaBase64, 'base64').toString(), 'image-bytes');
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('Tela image edit adapter sends a local reference image as multipart and normalizes output', async () => {
  const { generateTelaImageEditTask } = await import('../lib/core/backend.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tela-edit-test-'));
  const imagePath = path.join(dir, 'reference.png');
  fs.writeFileSync(imagePath, Buffer.from('fake-png'));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.match(String(url), /\/v1\/images\/edits$/);
    assert.ok(init.body instanceof FormData);
    assert.equal(init.body.get('prompt'), 'keep the face, change the coat');
    assert.equal(init.body.get('image').name, 'reference.png');
    return new Response(JSON.stringify({ data: [{ b64_json: Buffer.from('edited-image').toString('base64') }] }), { status: 200 });
  };
  try {
    const result = await generateTelaImageEditTask({ tela: { baseUrl: 'http://localhost:8765', imageTimeoutMs: 5000, imageModel: 'edit-model' } },
      [imagePath], { positive_prompt: 'keep the face, change the coat', seed: 7 });
    assert.equal(result.outputs[0].kind, 'images');
    assert.equal(Buffer.from(result.outputs[0].telaBase64, 'base64').toString(), 'edited-image');
  } finally {
    globalThis.fetch = originalFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Tela video adapter submits image refs, polls async task and returns downloadable video ID', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tela-video-test-'));
  const imagePath = path.join(dir, 'first.png');
  fs.writeFileSync(imagePath, Buffer.from('fake-image'));
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET' });
    if (String(url).endsWith('/v1/videos') && init.method === 'POST') {
      const body = JSON.parse(init.body);
      assert.equal(body.prompt, 'A cinematic tracking shot');
      assert.equal(body.mode, undefined);
      assert.equal(body.size, '1064x1888');
      assert.equal(body.refs.length, 1);
      assert.match(body.refs[0], /^data:image\/png;base64,/);
      return new Response(JSON.stringify({ id: 'video-123', status: 'queued' }), { status: 202 });
    }
    if (String(url).endsWith('/v1/videos/video-123')) {
      return new Response(JSON.stringify({ id: 'video-123', status: 'completed', video_url: 'https://media.invalid/video.mp4' }), { status: 200 });
    }
    throw new Error('unexpected mock URL: ' + url);
  };
  try {
    const result = await generateTelaVideoTask({ baseUrl: 'http://localhost:8765', videoTimeoutMs: 2000, videoPollIntervalMs: 250 },
      { mode: 'image', positive_prompt: 'A cinematic tracking shot', seconds: 5, resolution: '768P', telaResolution: '1080P', aspect_ratio: '9:16',
        references: [{ type: 'image', localPath: imagePath, label: 'opening frame' }] }, { isAborted: () => false });
    assert.equal(result.outputs[0].kind, 'videos');
    assert.equal(result.outputs[0].telaVideoId, 'video-123');
    assert.equal(result.outputs[0].telaUrl, 'https://media.invalid/video.mp4');
    assert.equal(calls.filter((c) => c.method === 'GET').length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Tela video adapter cancels remote task when caller aborts', async () => {
  let aborted = false;
  let deleted = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).endsWith('/v1/videos') && init.method === 'POST') {
      aborted = true;
      return new Response(JSON.stringify({ id: 'cancel-me', status: 'queued' }), { status: 202 });
    }
    if (String(url).endsWith('/v1/videos/cancel-me') && init.method === 'DELETE') {
      deleted = true;
      return new Response('{}', { status: 200 });
    }
    throw new Error('unexpected mock URL: ' + url);
  };
  try {
    await assert.rejects(() => generateTelaVideoTask({ baseUrl: 'http://localhost:8765', videoTimeoutMs: 2000, videoPollIntervalMs: 250 },
      { mode: 'text', positive_prompt: 'A slow pan' }, { isAborted: () => aborted }), /已取消/);
    assert.equal(deleted, true);
  } finally { globalThis.fetch = originalFetch; }
});

test('Tela video adapter rejects audio/video refs rather than silently dropping them', async () => {
  await assert.rejects(() => generateTelaVideoTask({}, {
    mode: 'reference', positive_prompt: 'scene', references: [{ type: 'audio', filename: '/tmp/voice.wav' }],
  }), /参考素材不存在/);
});


test('Tela first-last mode maps two local images to ordered frames', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tela-frames-test-'));
  const first = path.join(dir, 'first.png');
  const last = path.join(dir, 'last.png');
  fs.writeFileSync(first, Buffer.from('first'));
  fs.writeFileSync(last, Buffer.from('last'));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    assert.match(String(url), /\/v1\/videos$/);
    const body = JSON.parse(init.body);
    assert.equal(body.mode, undefined);
    assert.equal(body.refs, undefined);
    assert.equal(body.frames, undefined);
    assert.match(body.first_frame, /^data:image\/png;base64,/);
    assert.match(body.last_frame, /^data:image\/png;base64,/);
    return new Response(JSON.stringify({ id: 'frames-job', status: 'completed', video_url: 'https://media.invalid/frames.mp4' }), { status: 202 });
  };
  try {
    const result = await generateTelaVideoTask({ baseUrl: 'http://localhost:8765' }, {
      mode: 'image', positive_prompt: 'transition from dawn to night',
      references: [{ type: 'image', localPath: first }, { type: 'image', localPath: last }],
    });
    assert.equal(result.outputs[0].telaVideoId, 'frames-job');
  } finally {
    globalThis.fetch = originalFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Tela video artifact downloader fetches completed task content by task ID', async () => {
  const { downloadTaskOutput } = await import('../lib/core/backend.js');
  const originalFetch = globalThis.fetch;
  const methods = [];
  globalThis.fetch = async (url, init = {}) => {
    methods.push(init.method || 'GET');
    if (String(url).endsWith('/v1/videos/download-me/content')) return new Response(Buffer.from('mock-mp4-bytes'), { status: 200, headers: { 'content-type': 'video/mp4' } });
    if (String(url).endsWith('/v1/videos/download-me') && init.method === 'DELETE') return new Response('{}', { status: 200 });
    throw new Error('unexpected mock URL: ' + url);
  };
  try {
    const buf = await downloadTaskOutput({ tela: { baseUrl: 'http://localhost:8765' } }, { kind: 'videos', telaVideoId: 'download-me' });
    assert.equal(buf.toString(), 'mock-mp4-bytes');
    assert.deepEqual(methods, ['GET', 'DELETE']);
  } finally { globalThis.fetch = originalFetch; }
});


test('Tela reference video serializes image, video and audio data URIs and rewrites H3 placeholders', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tela-multiref-test-'));
  const image = path.join(dir, 'sheet.png');
  const video = path.join(dir, 'guide.mp4');
  const audio = path.join(dir, 'voice.wav');
  fs.writeFileSync(image, Buffer.from('image-ref'));
  fs.writeFileSync(video, Buffer.from('video-ref'));
  fs.writeFileSync(audio, Buffer.from('audio-ref'));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    assert.match(String(url), /\/v1\/videos$/);
    const body = JSON.parse(init.body);
    assert.equal(body.mode, undefined);
    assert.equal(body.refs.length, 3);
    assert.match(body.refs[0], /^data:image\/png;base64,/);
    assert.match(body.refs[1], /^data:video\/mp4;base64,/);
    assert.match(body.refs[2], /^data:audio\/wav;base64,/);
    assert.match(body.prompt, /<Picture 1>/);
    assert.match(body.prompt, /<Video 1>/);
    assert.match(body.prompt, /<Audio 1>/);
    assert.equal(body.audio, 'generate');
    return new Response(JSON.stringify({ id: 'multi-ref-job', status: 'completed' }), { status: 202 });
  };
  try {
    const result = await generateTelaVideoTask({ baseUrl: 'http://localhost:8765' }, {
      mode: 'reference',
      positive_prompt: 'Use __MINIMAX_H3_REF_1__ for identity, __MINIMAX_H3_REF_2__ for motion and __MINIMAX_H3_REF_3__ for voice.',
      references: [
        { type: 'image', localPath: image },
        { type: 'video', localPath: video },
        { type: 'audio', localPath: audio },
      ],
    });
    assert.equal(result.outputs[0].telaVideoId, 'multi-ref-job');
  } finally {
    globalThis.fetch = originalFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('Tela video adapter deletes remote job after an unrecoverable polling error', async () => {
  let deleted = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    if (target.endsWith('/v1/videos') && init.method === 'POST') {
      return new Response(JSON.stringify({ id: 'poll-error-job', status: 'queued' }), { status: 202 });
    }
    if (target.endsWith('/v1/videos/poll-error-job') && (init.method || 'GET') === 'GET') {
      return new Response('unauthorized', { status: 401 });
    }
    if (target.endsWith('/v1/videos/poll-error-job') && init.method === 'DELETE') {
      deleted = true;
      return new Response('{}', { status: 200 });
    }
    throw new Error('unexpected mock URL: ' + target);
  };
  try {
    await assert.rejects(() => generateTelaVideoTask({
      baseUrl: 'http://localhost:8765', videoTimeoutMs: 2000, videoPollIntervalMs: 250,
    }, { mode: 'text', positive_prompt: 'A slow dolly shot' }), /Tela API 401/);
    assert.equal(deleted, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
