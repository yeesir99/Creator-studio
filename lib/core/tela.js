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
      // Tela /health 实际返回 vram_free_mb / vram_total_mb（单位 MB），旧字段名仅作兼容兜底。
      vramFree: health?.vram_free_mb ?? health?.vram_free ?? health?.free_vram ?? null,
      vramTotal: health?.vram_total_mb ?? health?.vram_total ?? health?.total_vram ?? null,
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
  const imagePaths = (Array.isArray(payload?.imagePaths) ? payload.imagePaths : [payload?.imagePath]).filter(Boolean);
  if (!imagePaths.length || imagePaths.some((p) => !fs.existsSync(p))) {
    throw new Error('Tela 图像编辑需要至少一张存在的 imagePath');
  }
  const form = new FormData();
  imagePaths.forEach((imagePath, index) => {
    const blob = new Blob([fs.readFileSync(imagePath)]);
    const name = index === 0 ? (payload.filename || path.basename(imagePath)) : path.basename(imagePath);
    form.append(index === 0 ? 'image' : 'image[]', blob, name);
  });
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
function localMediaDataUrl(filePath, type) {
  if (!filePath || !fs.existsSync(filePath)) throw new Error('Tela 视频参考素材不存在：' + filePath);
  const stat = fs.statSync(filePath);
  if (stat.size > 100 * 1024 * 1024) throw new Error('Tela 单个参考素材超过 100MB：' + path.basename(filePath));
  const ext = path.extname(filePath).toLowerCase();
  const mime = type === 'image'
    ? (ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png')
    : type === 'video'
      ? (ext === '.mov' ? 'video/quicktime' : ext === '.webm' ? 'video/webm' : 'video/mp4')
      : (ext === '.mp3' ? 'audio/mpeg' : ext === '.m4a' ? 'audio/mp4' : ext === '.ogg' ? 'audio/ogg' : ext === '.flac' ? 'audio/flac' : 'audio/wav');
  return 'data:' + mime + ';base64,' + fs.readFileSync(filePath).toString('base64');
}

function videoRecord(value) {
  if (!value || typeof value !== 'object') return {};
  const data = value.data && typeof value.data === 'object' && !Array.isArray(value.data) ? value.data : value;
  return data.task && typeof data.task === 'object' ? data.task : data;
}

const VIDEO_DONE = new Set(['completed', 'complete', 'succeeded', 'success', 'done', 'finished']);
const VIDEO_FAILED = new Set(['failed', 'error', 'cancelled', 'canceled', 'rejected']);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function generateTelaVideoTask(cfg, params = {}, opts = {}) {
  const requestedMode = String(params.mode || 'text');
  if (!['text', 'image', 'first_last', 'reference'].includes(requestedMode)) {
    throw new Error('Tela 视频暂不支持该模式：' + requestedMode);
  }
  const refs = Array.isArray(params.references) ? params.references : [];
  const mode = requestedMode === 'image' && refs.filter((r) => r.type === 'image').length === 2 ? 'first_last' : requestedMode;
  if (mode === 'image' && (refs.length !== 1 || refs[0].type !== 'image')) {
    throw new Error('Tela 图生视频模式需要且仅需要一张图片参考');
  }
  if (mode === 'first_last' && (refs.length !== 2 || refs.some((r) => r.type !== 'image'))) {
    throw new Error('Tela 首尾帧模式需要两张图片参考');
  }
  if (mode === 'text' && refs.length) throw new Error('Tela 文生视频模式不能携带参考素材');

  const refsWithData = refs.map((r) => {
    const type = ['image', 'audio', 'video'].includes(r.type) ? r.type : 'image';
    return { type, data: localMediaDataUrl(r.localPath || r.filename, type) };
  });
  const totalRefBytes = refsWithData.reduce((sum, r) => sum + Buffer.byteLength(r.data), 0);
  if (totalRefBytes > 200 * 1024 * 1024) throw new Error('Tela 视频参考素材总大小超过 200MB');
  const typeIndexes = { image: 0, audio: 0, video: 0 };
  const prompt = String(params.positive_prompt || '').replace(/__MINIMAX_H3_REF_(\d+)__/g, (_match, index) => {
    const ref = refs[Number(index) - 1];
    if (!ref) return '';
    const type = ['image', 'audio', 'video'].includes(ref.type) ? ref.type : 'image';
    typeIndexes[type] += 1;
    const tag = type === 'image' ? 'Picture' : type === 'audio' ? 'Audio' : 'Video';
    return '<' + tag + ' ' + typeIndexes[type] + '>';
  }).trim();

  const resolution = String(params.telaResolution || params.resolution || '');
  const mpByResolution = { '360P': 0.25, '480P': 0.5, '540P': 0.5, '720P': 1, '768P': 1, '1080P': 2, '2K': 2, '4K': 4 };
  let size;
  if (params.width && params.height) {
    size = Number(params.width) + 'x' + Number(params.height);
  } else if (/^\d+(?:\.\d+)?x\d+$/i.test(resolution) || /^\d+(?:\.\d+)?mp$/i.test(resolution)) {
    size = resolution;
  } else {
    const mp = mpByResolution[resolution] || 0.5;
    const ratioParts = String(params.aspect_ratio || '16:9').split(':').map(Number);
    const ratioW = ratioParts[0] > 0 ? ratioParts[0] : 16;
    const ratioH = ratioParts[1] > 0 ? ratioParts[1] : 9;
    const width = Math.max(64, Math.round(Math.sqrt(mp * 1_000_000 * ratioW / ratioH) / 8) * 8);
    const height = Math.max(64, Math.round(Math.sqrt(mp * 1_000_000 * ratioH / ratioW) / 8) * 8);
    size = width + 'x' + height;
  }
  const payload = {
    prompt,
    ...(cfg?.videoModel ? { model: cfg.videoModel } : {}),
    ...(params.seconds ? { seconds: Number(params.seconds) } : {}),
    size,
    ...(params.seed != null ? { seed: Number(params.seed) } : {}),
    audio: params.audio || 'generate',
    ...(mode === 'first_last'
      ? { first_frame: refsWithData[0].data, last_frame: refsWithData[1].data }
      : { refs: refsWithData.map((r) => r.data) }),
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
        const retryable = statusCode === 408 || statusCode >= 500 || (!statusCode && /无法连接 Tela 服务|Tela 请求超时|fetch failed|ECONNRESET|ECONNREFUSED|EAI_AGAIN|network/i.test(String(error?.message || '')));
        if (!retryable || pollFailures >= 2) {
          // 状态轮询已不可恢复时主动释放远端任务，避免服务端继续占用显存/队列。
          try { await deleteTelaVideo(cfg, id); } catch {}
          throw error;
        }
        pollFailures += 1;
        if (opts.onStatus) opts.onStatus({ kind: 'progress', message: 'Tela 状态查询失败，重试 ' + pollFailures + '/2：' + error.message });
        continue;
      }
      const status = String(final.status || final.state || '').toLowerCase();
      if (opts.onStatus) opts.onStatus({ kind: 'progress', message: 'Tela 视频任务 ' + (status || 'processing') + (final.progress != null ? ' (' + final.progress + '%)' : '') });
      if (VIDEO_DONE.has(status)) break;
      if (VIDEO_FAILED.has(status)) {
        try { await deleteTelaVideo(cfg, id); } catch {}
        throw new Error('Tela 视频生成失败：' + (final.error?.message || final.error || status));
      }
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
