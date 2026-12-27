import { createHash } from 'node:crypto';

const ASSET_FIELDS = [
  'character_ids',
  'scene_ids',
  'prop_ids',
  'costume_ids',
  'age_ids',
  'audio_ids',
];

const SHOT_FIELDS = [
  'chapter', 'scene_name', 'camera', 'visual', 'dialogue', 'narration',
  'sub_shots', 'duration', 'resolution', 'aspect_ratio', 'mode',
  'video_prompt', 'first_frame_path', 'last_frame_path', 'reference_image_path',
  'refs',
];

const ASSET_VERSION_FIELDS = [
  'id', 'category', 'parent_id', 'name', 'description',
  'prompt', 'prompt_used', 'image_path',
  'voice_desc', 'voice_desc_used', 'voice_ref', 'audio_path',
  'status', 'updated_at', 'updatedAt',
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
export function shotRenderFingerprint(shot, assets = [], project = null) {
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
  };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

/**
 * True when a shot must be rendered again.
 * Empty fingerprints are legacy rows: preserve their old prompt-based behavior
 * rather than forcing a one-time full-project re-render during migration.
 */
export function isShotRenderStale(shot, assets = [], project = null) {
  if (!shot || shot.status !== 'done') return true;
  if (String(shot.video_prompt_used || '') !== String(shot.video_prompt || '')) return true;
  if (!shot.render_fingerprint_used) return false;
  return shot.render_fingerprint_used !== shotRenderFingerprint(shot, assets, project);
}
