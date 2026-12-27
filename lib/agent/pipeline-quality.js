/**
 * Deterministic quality gates for the video-production boundary.
 *
 * This module validates the machine-readable storyboard contract. It deliberately
 * does not pretend to judge story meaning or visual aesthetics; those require a
 * vision-capable reviewer and are reported separately in the agent instructions.
 */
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
} = {}) {
  const byId = new Map((assets || []).filter(Boolean).map((asset) => [asset.id, asset]));
  const issues = [];
  const pendingShots = (shots || []).filter((shot) => shot && (
    shot.status !== 'done'
    || String(shot.video_prompt_used || '') !== String(shot.video_prompt || '')
  ));

  const add = (shot, code, message) => issues.push({
    shotId: shot.id || '',
    idx: shot.idx ?? '',
    code,
    message,
  });

  for (const shot of pendingShots) {
    if (requirePrompts && !String(shot.video_prompt || '').trim()) {
      add(shot, 'missing-video-prompt', '缺少视频提示词');
    }
    if (!String(shot.visual || '').trim()) {
      add(shot, 'missing-visual', '缺少可执行的画面描述（visual）');
    }
    if (shot.duration !== undefined && shot.duration !== null && shot.duration !== '') {
      const duration = Number(shot.duration);
      if (!Number.isFinite(duration) || duration < 1 || duration > 15) {
        add(shot, 'invalid-duration', '时长必须是 1–15 秒的数字');
      }
    }

    // 纯文生视频明确不依赖图片资产；其它模式需要至少一个有效视觉锚点。
    if (String(shot.mode || 'auto') === 'text') continue;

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
        const usable = !!asset.image_path && (ignoreAssetReadiness || (
          asset.status === 'done' && hasFile(asset.image_path, asset)
        ));
        if (!usable) {
          if (!ignoreAssetReadiness) add(shot, 'asset-not-ready-' + field, label + '素材尚未生成或文件缺失：' + (asset.name || id));
          continue;
        }
        usableVisualRefs++;
      }
    }
    if (!usableVisualRefs) {
      add(shot, 'missing-visual-reference', '当前模式缺少可用的人物/场景/道具/变体参考图；若本镜确实是纯文生视频，请将 mode 设为 text');
    }
  }

  return {
    checked: pendingShots.length,
    passed: pendingShots.length > 0 && issues.length === 0,
    issues,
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
