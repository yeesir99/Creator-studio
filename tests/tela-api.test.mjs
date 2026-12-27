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
