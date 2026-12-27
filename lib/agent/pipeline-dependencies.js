import { createHash } from 'node:crypto';

const ASSET_FIELDS = [
  'character_ids',
  'scene_ids',
  'prop_ids',
  'costume_ids',
  'age_ids',
  'audio_ids',
];

export function resolveShotInputMode(shot) {
  const explicit = String(shot?.mode || '').trim();
  if (explicit) return explicit;
  const hasAssetBindings = ASSET_FIELDS.some((field) => asArray(shot?.[field]).length > 0);
  const hasFirstLast = !!(shot?.first_frame_path || shot?.last_frame_path);
  const hasDirectImage = !!shot?.reference_image_path;
  const hasLegacyRefs = asArray(shot?.refs).length > 0;
  if (hasFirstLast) return 'first_last';
  if (hasDirectImage) return 'image';
  // 未指定 mode 且没有任何媒体绑定的旧分镜，按文生视频处理；仅音频/未知 refs 不应伪装成文生。
  return !hasAssetBindings && !hasLegacyRefs ? 'text' : 'auto';
}

const SHOT_FIELDS = [
  'chapter', 'scene_name', 'camera', 'visual', 'dialogue', 'narration',
  'sub_shots', 'continuity', 'duration', 'resolution', 'aspect_ratio', 'mode',
  'video_prompt', 'first_frame_path', 'last_frame_path', 'reference_image_path',
  'refs',
];

const ASSET_VERSION_FIELDS = [
  'id', 'category', 'parent_id', 'name', 'description',
  'image_path', 'voice_desc', 'voice_ref', 'audio_path',
  'status',
];

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  }
  return [];
}

function assetSnapshot(asset) {
  if (!asset) return null;
  const result = {};
  for (const key of ASSET_VERSION_FIELDS) {
    if (asset[key] !== undefined) result[key] = asset[key];
  }
  return result;
}

/**
 * Fingerprint the exact shot inputs that can affect a rendered result.
 * Asset order is retained because reference placeholders are order-sensitive.
 */
export function shotRenderFingerprint(shot, assets = [], project = null, cfg = null) {
  if (!shot) return '';
  const byId = new Map((assets || []).filter(Boolean).map((asset) => [asset.id, asset]));
  const assetInputs = ASSET_FIELDS.map((field) => {
    const ids = asArray(shot[field]);
    return [field, ids.map((id) => ({ id, asset: assetSnapshot(byId.get(id)) }))];
  });
  const payload = {
    shot: Object.fromEntries(SHOT_FIELDS
      .filter((key) => shot[key] !== undefined)
      .map((key) => [key, shot[key]])),
    assets: assetInputs,
    project: {
      style: project?.style || '',
      video_resolution: project?.video_resolution || '',
      video_aspect_ratio: project?.video_aspect_ratio || '',
      video_width: Number(project?.video_width) || 0,
      video_height: Number(project?.video_height) || 0,
    },
    renderer: {
      provider: cfg?.comfyui?.provider || 'native',
      tier: cfg?.comfyui?.tier || 'standard',
      hardwareMode: cfg?.hardware?.mode || '',
      // Only fingerprint video workflow slots; changing an unrelated image workflow must not rerender clips.
      videoWorkflows: Object.fromEntries(Object.entries(cfg?.workflows || {})
        .filter(([key]) => /(video|r2v|t2v|i2v|fl2v|first.?last)/i.test(key))),
      videosPerShot: Math.max(1, Math.min(10, Math.floor(Number(cfg?.generation?.videosPerShot) || 1))),
    },
  };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

/**
 * True when a shot must be rendered again.
 * Empty fingerprints are legacy rows: preserve their old prompt-based behavior
 * rather than forcing a one-time full-project re-render during migration.
 */
export function isShotRenderStale(shot, assets = [], project = null, cfg = null) {
  if (!shot || shot.status !== 'done') return true;
  // Legacy rows have no fingerprint: preserve their pre-V2 prompt-based idempotency.
  if (!shot.render_fingerprint_used) {
    return String(shot.video_prompt_used || '') !== String(shot.video_prompt || '');
  }
  return shot.render_fingerprint_used !== shotRenderFingerprint(shot, assets, project, cfg);
}
