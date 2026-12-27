import fs from 'node:fs';
import path from 'node:path';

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


// Convert project-local image references into data URLs. Tela's video endpoint accepts
// JSON refs/frames, so no ComfyUI upload filename is ever sent to Tela.
function localImageDataUrl(filePath) {
  if (!filePath || !fs.existsSync(filePath)) throw new Error('Tela 视频参考图片不存在：' + filePath);
  const stat = fs.statSync(filePath);
  if (stat.size > 20 * 1024 * 1024) throw new Error('Tela 视频参考图片超过 20MB：' + path.basename(filePath));
  const ext = path.extname(filePath).toLowerCase();
  const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg'
    : ext === '.webp' ? 'image/webp' : ext === '.avif' ? 'image/avif' : 'image/png';
  return 'data:' + mime + ';base64,' + fs.readFileSync(filePath).toString('base64');
}

function videoRecord(value) {
  if (!value || typeof value !== 'object') return {};
  return value.data && typeof value.data === 'object' && !Array.isArray(value.data) ? value.data : value;
}

const VIDEO_DONE = new Set(['completed', 'complete', 'succeeded', 'success', 'done', 'finished']);
const VIDEO_FAILED = new Set(['failed', 'error', 'cancelled', 'canceled', 'rejected']);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function generateTelaVideoTask(cfg, params = {}, opts = {}) {
  const requestedMode = String(params.mode || 'text');
  if (!['text', 'image', 'first_last', 'reference'].includes(requestedMode)) {
    throw new Error('Tela 视频暂不支持该模式：' + mode);
  }
  const refs = Array.isArray(params.references) ? params.references : [];
  if (refs.some((r) => r.type !== 'image')) {
    throw new Error('Tela 视频适配当前仅支持图片参考；音频/视频参考请继续使用 ComfyUI / RunningHub');
  }
  const mode = requestedMode === 'image' && refs.length === 2 ? 'first_last' : requestedMode;
  const imageRefs = refs.map((r) => ({
    type: 'image',
    data: localImageDataUrl(r.localPath || r.filename),
    name: path.basename(r.localPath || r.filename || 'reference.png'),
    label: String(r.label || 'reference'),
  }));
  if (mode === 'image' && imageRefs.length !== 1) throw new Error('Tela 图生视频模式需要且仅需要一张图片参考');
  if (mode === 'first_last' && imageRefs.length !== 2) throw new Error('Tela 首尾帧模式需要两张图片参考');
  if (mode === 'text' && imageRefs.length) throw new Error('Tela 文生视频模式不能携带参考图片');

  const payload = {
    prompt: String(params.positive_prompt || '').trim(),
    mode,
    ...(cfg?.videoModel ? { model: cfg.videoModel } : {}),
    ...(params.seconds ? { seconds: Number(params.seconds) } : {}),
    ...(params.aspect_ratio ? { aspect_ratio: String(params.aspect_ratio) } : {}),
    ...(params.resolution ? { size: String(params.resolution) } : {}),
    ...(params.width && params.height ? { size: Number(params.width) + 'x' + Number(params.height) } : {}),
    ...(params.seed != null ? { seed: Number(params.seed) } : {}),
    refs: mode === 'first_last' ? [] : imageRefs,
    ...(mode === 'first_last' ? { frames: imageRefs.map((r) => r.data) } : {}),
  };
  if (!payload.prompt) throw new Error('Tela 视频生成需要非空 prompt');
  if (opts.isAborted?.()) {
    const e = new Error('Tela 视频任务已取消'); e.interrupted = true; throw e;
  }

  const created = videoRecord(await createTelaVideo(cfg, payload));
  const id = created.id || created.task_id || created.video_id;
  if (!id && !(created.video_url || created.url)) {
    throw new Error('Tela 视频创建响应缺少任务 ID 或视频 URL');
  }
  if (id && opts.onSubmitted) opts.onSubmitted(String(id));

  let final = created;
  let pollFailures = 0;
  if (id && !VIDEO_DONE.has(String(created.status || created.state || '').toLowerCase())) {
    const timeoutMs = Math.max(1000, Number(cfg?.videoTimeoutMs) || 30 * 60_000);
    const pollMs = Math.max(250, Number(cfg?.videoPollIntervalMs) || 3000);
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (opts.isAborted?.()) {
        try { await deleteTelaVideo(cfg, id); } catch {}
        const e = new Error('Tela 视频任务已取消'); e.interrupted = true; throw e;
      }
      await sleep(Math.min(pollMs, Math.max(50, timeoutMs - (Date.now() - started))));
      if (opts.isAborted?.()) {
        try { await deleteTelaVideo(cfg, id); } catch {}
        const e = new Error('Tela 视频任务已取消'); e.interrupted = true; throw e;
      }
      try {
        final = videoRecord(await getTelaVideo(cfg, id));
        pollFailures = 0;
      } catch (error) {
        const statusCode = Number(error?.status) || 0;
        if ((statusCode && statusCode < 500 && statusCode !== 408) || pollFailures >= 2) throw error;
        pollFailures += 1;
        if (opts.onStatus) opts.onStatus({ kind: 'progress', message: 'Tela 状态查询失败，重试 ' + pollFailures + '/2：' + error.message });
        continue;
      }
      const status = String(final.status || final.state || '').toLowerCase();
      if (opts.onStatus) opts.onStatus({ kind: 'progress', message: 'Tela 视频任务 ' + (status || 'processing') });
      if (VIDEO_DONE.has(status)) break;
      if (VIDEO_FAILED.has(status)) throw new Error('Tela 视频生成失败：' + (final.error?.message || final.error || status));
    }
    const status = String(final.status || final.state || '').toLowerCase();
    if (!VIDEO_DONE.has(status) && !(final.video_url || final.url)) {
      try { await deleteTelaVideo(cfg, id); } catch {}
      const e = new Error('Tela 视频任务等待超时（' + timeoutMs + 'ms）');
      e.code = 'TELA_VIDEO_TIMEOUT';
      throw e;
    }
  }

  const videoUrl = final.video_url || final.url || final.output?.url || created.video_url || created.url || '';
  const videoId = id || final.id || final.video_id || '';
  return {
    prompt_id: String(videoId || 'tela-video-' + Date.now()),
    outputs: [{
      kind: 'videos',
      filename: 'tela_' + String(videoId || Date.now()) + '.mp4',
      telaVideoId: videoId,
      telaUrl: videoUrl,
      mimeType: final.mime_type || 'video/mp4',
    }],
  };
}
