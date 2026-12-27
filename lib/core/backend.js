import { generate, downloadOutput, uploadToInput, interrupt, freeComfy, checkComfyUI } from './comfyui.js';
import * as rh from './runninghub.js';
import { generateTelaImage, editTelaImage, generateTelaVideoTask as runTelaVideoTask, getTelaImageContent, getTelaVideoContent, deleteTelaVideo } from './tela.js';

// —— 渲染后端分派层 ——
// 原生 ComfyUI 逻辑（comfyui.js）保持不变；这里按 cfg.comfyui.provider 分派：
//   native     → 走 comfyui.js（传 cfg.comfyui.baseUrl）
//   runninghub → 走 runninghub.js 标准 OpenAPI（用 cfg.comfyui.apiKey / tier）
const isRunningHub = (cfg) => cfg?.comfyui?.provider === 'runninghub';

// Tela 文生图走原生 HTTP API；只接管已明确映射的 t2i，不把 ComfyUI 节点图发送给 Tela。
export async function generateTelaImageTask(cfg, spec, params = {}) {
  const payload = {
    prompt: String(params.positive_prompt || '').trim(),
    ...(cfg.tela.imageModel ? { model: cfg.tela.imageModel } : {}),
    ...(params.width && params.height ? { size: String(Number(params.width)) + 'x' + String(Number(params.height)) } : {}),
    ...(params.seed != null ? { seed: Number(params.seed) } : {}),
    response_format: 'b64_json',
  };
  const response = await generateTelaImage(cfg.tela, payload);
  const item = Array.isArray(response?.data) ? response.data[0] : response?.data;
  if (!item || (!item.b64_json && !item.url && !item.id)) {
    throw new Error('Tela 文生图响应缺少可用图片内容（需要 b64_json、url 或 id）');
  }
  return {
    prompt_id: response.id || item.id || 'tela-' + Date.now(),
    outputs: [{
      kind: 'images',
      telaBase64: item.b64_json || '',
      telaUrl: item.url || '',
      telaImageId: item.id || '',
      mimeType: item.mime_type || 'image/png',
      filename: item.filename || ('tela_' + String(item.id || response.id || 'image') + '.png'),
    }],
  };
}

export async function generateTelaImageEditTask(cfg, imagePaths, params = {}) {
  const refs = Array.isArray(imagePaths) ? imagePaths : [imagePaths];
  if (!refs.length) throw new Error('Tela 图像编辑至少需要一张参考图');
  const response = await editTelaImage(cfg.tela, {
    imagePaths: refs,
    filename: 'reference.png',
    prompt: String(params.positive_prompt || '').trim(),
    ...(cfg.tela.imageModel ? { model: cfg.tela.imageModel } : {}),
    ...(params.seed != null ? { seed: Number(params.seed) } : {}),
    ...(params.width && params.height ? { size: Number(params.width) + 'x' + Number(params.height) } : {}),
    response_format: 'b64_json',
  });
  const item = Array.isArray(response?.data) ? response.data[0] : (response?.data || response?.image || response);
  if (!item || (!item.b64_json && !item.url && !item.id)) throw new Error('Tela 图像编辑响应缺少图片内容');
  return {
    prompt_id: response.id || item.id || 'tela-edit-' + Date.now(),
    outputs: [{
      kind: 'images',
      telaBase64: item.b64_json || '',
      telaUrl: item.url || '',
      telaImageId: item.id || '',
      mimeType: item.mime_type || 'image/png',
      filename: item.filename || ('tela_edit_' + String(item.id || 'image') + '.png'),
    }],
  };
}

export function generateTelaVideoTask(telaConfig, params, opts) {
  return runTelaVideoTask(telaConfig, params, opts);
}

// 提交 + 等待完成，返回 { prompt_id, outputs, entry }（RunningHub 下 prompt_id = taskId）
export function generateTask(cfg, workflow, opts) {
  if (isRunningHub(cfg)) return rh.runninghubGenerate(cfg, workflow, opts);
  return generate(cfg.comfyui.baseUrl, workflow, { ...opts, apiKey: cfg.comfyui.apiKey });
}

// 上传参考文件，返回「上传后的文件名」：native 返回传入 filename；runninghub 返回平台 fileName
export async function uploadTaskInput(cfg, localPath, filename) {
  if (isRunningHub(cfg)) return rh.runninghubUpload(cfg, localPath);
  const uploaded = await uploadToInput(cfg.comfyui.baseUrl, localPath, filename, cfg.comfyui.apiKey);
  const name = uploaded?.name || filename;
  const subfolder = uploaded?.subfolder || '';
  return subfolder ? subfolder + '/' + name : name;
}

// 下载产物，返回 Buffer
export async function downloadTaskOutput(cfg, out) {
  if (out?.telaBase64) return Buffer.from(out.telaBase64, 'base64');
  if (out?.telaVideoId) {
    const response = await getTelaVideoContent(cfg.tela, out.telaVideoId);
    const buffer = Buffer.from(await response.arrayBuffer());
    try { await deleteTelaVideo(cfg.tela, out.telaVideoId); } catch { /* downloaded MP4 is safe; stale job is TTL-cleaned */ }
    return buffer;
  }
  if (out?.telaImageId) {
    const response = await getTelaImageContent(cfg.tela, out.telaImageId);
    return Buffer.from(await response.arrayBuffer());
  }
  if (out?.telaUrl) {
    const response = await fetch(out.telaUrl);
    if (!response.ok) throw new Error('下载 Tela 图片失败：HTTP ' + response.status);
    return Buffer.from(await response.arrayBuffer());
  }
  if (isRunningHub(cfg)) return rh.runninghubDownload(out.fileUrl);
  return downloadOutput(cfg.comfyui.baseUrl, out, cfg.comfyui.apiKey);
}

// 打断/取消任务：runninghub 需 taskId（无 taskId 时 no-op，由 generateTask 内部 isAborted 兜底）
export function interruptTask(cfg, taskId) {
  if (isRunningHub(cfg)) return taskId ? rh.runninghubCancel(cfg, taskId) : Promise.resolve();
  return interrupt(cfg.comfyui.baseUrl, cfg.comfyui.apiKey);
}

// 释放显存：runninghub 云端无需（无 /free 端点）
export function freeBackend(cfg) {
  if (isRunningHub(cfg)) return Promise.resolve();
  return freeComfy(cfg.comfyui.baseUrl, cfg.comfyui.apiKey);
}

// 就绪检查
export function checkBackend(cfg) {
  if (isRunningHub(cfg)) return rh.runninghubCheck(cfg);
  return checkComfyUI(cfg.comfyui.baseUrl, cfg.comfyui.apiKey);
}
