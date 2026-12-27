/**
 * Deterministic quality gates for the video-production boundary.
 *
 * This module validates the machine-readable storyboard contract. It deliberately
 * does not pretend to judge story meaning or visual aesthetics; those require a
 * vision-capable reviewer and are reported separately in the agent instructions.
 */
import { resolveShotInputMode } from './pipeline-dependencies.js';
import { VIDEO_MODES } from '../shared/index.js';
import { inspectStoryboardContinuity } from './continuity-quality.js';

const REFERENCES = [
  ['character_ids', 'character', '角色'],
  ['scene_ids', 'scene', '场景'],
  ['prop_ids', 'prop', '道具'],
  ['costume_ids', 'costume', '服装'],
  ['age_ids', 'age', '年龄变体'],
];

export function inspectVideoReadiness({
  shots = [],
  assets = [],
  hasFile = () => true,
  requirePrompts = true,
  ignoreAssetReadiness = false,
  isShotDirty = () => false,
} = {}) {
  const byId = new Map((assets || []).filter(Boolean).map((asset) => [asset.id, asset]));
  const issues = [];
  const continuity = inspectStoryboardContinuity(shots);
  issues.push(...continuity.issues);
  const pendingShots = (shots || []).filter((shot) => shot && (
    shot.status !== 'done'
    || String(shot.video_prompt_used || '') !== String(shot.video_prompt || '')
    || (typeof isShotDirty === 'function' && isShotDirty(shot))
  ));

  const add = (shot, code, message) => issues.push({
    shotId: shot.id || '',
    idx: shot.idx ?? '',
    code,
    message,
  });

  for (const shot of pendingShots) {
    const mode = resolveShotInputMode(shot);
    if (!VIDEO_MODES.includes(mode) && mode !== 'auto') {
      add(shot, 'unsupported-mode', '不支持的视频生成模式：' + mode);
      continue;
    }
    if (mode === 'digital_human') {
      add(shot, 'unsupported-mode', 'digital_human 当前仅为预留模式，尚未接入视频生产工作流');
      continue;
    }
    // 首尾帧模式由两张图片本身定义视觉起止状态，H3 提示词/文字画面描述可为空。
    if (requirePrompts && mode !== 'first_last' && !String(shot.video_prompt || '').trim()) {
      add(shot, 'missing-video-prompt', '缺少视频提示词');
    }
    if (mode !== 'first_last' && !String(shot.visual || '').trim() && !String(shot.video_prompt || '').trim()) {
      add(shot, 'missing-visual', '缺少可执行的画面描述（visual）');
    }
    if (shot.duration !== undefined && shot.duration !== null && shot.duration !== '') {
      const duration = Number(shot.duration);
      if (!Number.isFinite(duration) || duration < 1 || duration > 15) {
        add(shot, 'invalid-duration', '时长必须是 1–15 秒的数字');
      }
    }

    // 特殊输入模式不通过资产 ID 绑定视觉参考：首尾帧需要两张独立上传图，
    // 图生视频可直接使用 reference_image_path。必须检查路径真实存在，不能让后续才报错。
    const hasVisualBindings = REFERENCES.some(([field]) => Array.isArray(shot[field]) && shot[field].length > 0);
    if (mode === 'text') continue;
    if (mode === 'auto' && !hasVisualBindings) {
      add(shot, 'missing-visual-reference', '当前模式没有可用的人物/场景/道具视觉锚点；纯文生视频请清空媒体绑定或设置 mode=text');
      continue;
    }
    if (mode === 'first_last') {
      for (const [label, rel] of [['首帧', shot.first_frame_path], ['尾帧', shot.last_frame_path]]) {
        if (!rel || !hasFile(rel, shot)) add(shot, 'missing-' + label, '首尾帧模式缺少有效的' + label + '图片');
      }
      continue;
    }
    if (mode === 'image' && shot.reference_image_path) {
      if (!hasFile(shot.reference_image_path, shot)) add(shot, 'missing-reference-image', '图生视频参考图不存在：' + shot.reference_image_path);
      else continue;
    }

    let usableVisualRefs = 0;
    for (const [field, category, label] of REFERENCES) {
      const ids = Array.isArray(shot[field]) ? shot[field] : [];
      for (const id of ids) {
        const asset = byId.get(id);
        if (!asset) {
          add(shot, 'unresolved-' + field, label + '引用不存在：' + id);
          continue;
        }
        if (asset.category !== category) {
          add(shot, 'wrong-category-' + field, label + '引用分类不匹配：' + (asset.name || id));
          continue;
        }
        const visualAnchor = field === 'character_ids' || field === 'scene_ids' || field === 'prop_ids';
        const usable = ignoreAssetReadiness
          ? !!visualAnchor
          : !!asset.image_path && asset.status === 'done' && hasFile(asset.image_path, asset);
        if ((field === 'costume_ids' || field === 'age_ids') && asset.parent_id
            && !(Array.isArray(shot.character_ids) && shot.character_ids.includes(asset.parent_id))) {
          add(shot, 'unbound-variant-' + field, label + '没有绑定到本镜对应角色：' + (asset.name || id));
          continue;
        }
        if (!usable) {
          if (!ignoreAssetReadiness) add(shot, 'asset-not-ready-' + field, label + '素材尚未生成或文件缺失：' + (asset.name || id));
          continue;
        }
        if (visualAnchor) usableVisualRefs++;
      }
    }
    if (!usableVisualRefs) {
      add(shot, 'missing-visual-reference', '当前模式缺少可用的人物/场景/道具参考图；纯文生视频请使用 text 模式，或保持旧分镜的空 mode 且不绑定媒体');
    }
  }

  return {
    checked: pendingShots.length,
    passed: issues.length === 0,
    issues,
    warnings: continuity.warnings,
    continuity: {
      declaredShots: continuity.declaredShots,
      comparisons: continuity.comparisons,
    },
  };
}

export function formatVideoReadinessIssues(issues = [], limit = 8) {
  return (issues || []).slice(0, limit).map((issue) => {
    const shot = issue.idx === '' ? (issue.shotId || '未知分镜') : '第' + issue.idx + '镜';
    return shot + '：' + issue.message;
  }).join('；') + ((issues || []).length > limit ? '；另有 ' + ((issues || []).length - limit) + ' 项' : '');
}

export function assertVideoReadiness(options) {
  const result = inspectVideoReadiness(options);
  if (!result.issues.length) return result;
  const error = new Error('视频生产前质量门禁未通过：' + formatVideoReadinessIssues(result.issues));
  error.code = 'PIPELINE_QC_FAILED';
  error.issues = result.issues;
  throw error;
}

export function assertRenderedVideoInfo(info) {
  const width = Number(info?.width) || 0;
  const height = Number(info?.height) || 0;
  const duration = Number(info?.duration) || 0;
  const issues = [];
  if (width <= 0 || height <= 0) issues.push('视频文件没有有效的视频宽高信息');
  if (!Number.isFinite(duration) || duration <= 0) issues.push('视频文件时长无效或没有媒体流');
  if (issues.length) {
    const error = new Error('渲染产物技术质检失败：' + issues.join('；'));
    error.code = 'RENDER_OUTPUT_INVALID';
    error.issues = issues;
    throw error;
  }
  return { width, height, duration, fps: Number(info?.fps) || 0, hasAudio: !!info?.hasAudio };
}
