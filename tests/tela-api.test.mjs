import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTelaBaseUrl, generateTelaImage, createTelaVideo } from '../lib/core/tela.js';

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
    assert.equal(result.outputs[0].kind, 'image');
    assert.equal(Buffer.from(result.outputs[0].telaBase64, 'base64').toString(), 'image-bytes');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
