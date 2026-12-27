import fs from 'node:fs';

const DEFAULT_BASE_URL = 'http://127.0.0.1:8765';
const DEFAULT_TIMEOUT = 30_000;

export function normalizeTelaBaseUrl(value) {
  const raw = String(value || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
  const withoutV1 = raw.replace(/\/v1$/i, '');
  return withoutV1;
}

function authHeaders(cfg, extra = {}) {
  const key = String(cfg?.apiKey || '').trim();
  return {
    ...extra,
    ...(key ? { Authorization: 'Bearer ' + key } : {}),
  };
}

function endpoint(cfg, path) {
  return normalizeTelaBaseUrl(cfg?.baseUrl) + path;
}

async function telaFetch(cfg, path, options = {}) {
  const timeoutMs = Math.max(1000, Number(options.timeoutMs || cfg?.timeoutMs || DEFAULT_TIMEOUT));
  const { timeoutMs: _ignored, ...fetchOptions } = options;
  let response;
  try {
    response = await fetch(endpoint(cfg, path), {
      ...fetchOptions,
      headers: authHeaders(cfg, fetchOptions.headers || {}),
      signal: fetchOptions.signal || AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new Error('Tela 请求超时：' + endpoint(cfg, path));
    }
    throw new Error('无法连接 Tela 服务（' + endpoint(cfg, path) + '）：' + (error?.message || error));
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 800);
    const error = new Error('Tela API ' + response.status + (detail ? ': ' + detail : ''));
    error.status = response.status;
    throw error;
  }
  return response;
}

async function jsonRequest(cfg, path, options = {}) {
  const response = await telaFetch(cfg, path, options);
  const text = await response.text();
  if (!text) return {};
  try { return JSON.parse(text); } catch { throw new Error('Tela API 返回了无效 JSON：' + text.slice(0, 300)); }
}

export async function listTelaModels(cfg) {
  const result = await jsonRequest(cfg, '/v1/models');
  const models = Array.isArray(result?.data) ? result.data : Array.isArray(result?.models) ? result.models : [];
  return { ...result, data: models };
}

export async function checkTela(cfg = {}) {
  try {
    const health = await jsonRequest(cfg, '/health', { timeoutMs: 5000 });
    const modelResult = await listTelaModels({ ...cfg, timeoutMs: 10000 });
    return {
      ok: true,
      system: 'Tela',
      ready: health?.ready !== false,
      device: health?.gpu || health?.device || health?.gpu_name || '',
      vramFree: health?.vram_free ?? health?.free_vram ?? null,
      vramTotal: health?.vram_total ?? health?.total_vram ?? null,
      models: modelResult.data,
      modelCount: modelResult.data.length,
      health,
    };
  } catch (error) {
    return { ok: false, error: error?.message || String(error), status: error?.status || null };
  }
}

export async function generateTelaImage(cfg, payload) {
  if (!payload || typeof payload.prompt !== 'string' || !payload.prompt.trim()) {
    throw new Error('Tela 图片生成需要非空 prompt');
  }
  return jsonRequest(cfg, '/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    timeoutMs: cfg?.imageTimeoutMs || 10 * 60_000,
  });
}

export async function editTelaImage(cfg, payload) {
  if (!payload?.imagePath || !fs.existsSync(payload.imagePath)) {
    throw new Error('Tela 图像编辑需要存在的 imagePath');
  }
  const form = new FormData();
  form.append('image', new Blob([fs.readFileSync(payload.imagePath)]), payload.filename || 'input.png');
  if (payload.maskPath) {
    if (!fs.existsSync(payload.maskPath)) throw new Error('Tela maskPath 不存在');
    form.append('mask', new Blob([fs.readFileSync(payload.maskPath)]), 'mask.png');
  }
  form.append('prompt', String(payload.prompt || ''));
  for (const key of ['size', 'seed', 'model', 'output_format', 'response_format']) {
    if (payload[key] != null) form.append(key, String(payload[key]));
  }
  for (const option of payload.options || []) form.append('options', String(option));
  return jsonRequest(cfg, '/v1/images/edits', {
    method: 'POST',
    body: form,
    timeoutMs: cfg?.imageTimeoutMs || 10 * 60_000,
  });
}

export async function getTelaImageContent(cfg, id) {
  return telaFetch(cfg, '/v1/images/' + encodeURIComponent(id) + '/content', { timeoutMs: 60_000 });
}

export async function createTelaVideo(cfg, payload) {
  if (!payload || typeof payload.prompt !== 'string' || !payload.prompt.trim()) {
    throw new Error('Tela 视频生成需要非空 prompt');
  }
  return jsonRequest(cfg, '/v1/videos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    timeoutMs: cfg?.videoSubmitTimeoutMs || 30_000,
  });
}

export async function getTelaVideo(cfg, id) {
  return jsonRequest(cfg, '/v1/videos/' + encodeURIComponent(id), { timeoutMs: 10_000 });
}

export async function deleteTelaVideo(cfg, id) {
  return jsonRequest(cfg, '/v1/videos/' + encodeURIComponent(id), { method: 'DELETE', timeoutMs: 10_000 });
}

export async function getTelaVideoContent(cfg, id) {
  return telaFetch(cfg, '/v1/videos/' + encodeURIComponent(id) + '/content', { timeoutMs: cfg?.videoDownloadTimeoutMs || 5 * 60_000 });
}

export async function freeTela(cfg) {
  return jsonRequest(cfg, '/free', { method: 'POST', timeoutMs: 30_000 });
}
