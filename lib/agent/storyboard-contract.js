/**
 * Canonical input contract for agent-authored storyboards.
 *
 * The persisted shot schema uses asset IDs; this boundary accepts stable IDs
 * or human-readable names and resolves them before writing.
 */
export const STORYBOARD_CONTRACT_VERSION = 1;

export const STORYBOARD_SHOT_FIELDS = Object.freeze([
  'idx', 'chapter', 'scene_name', 'duration',
  'characters', 'scenes', 'props', 'costumes', 'ages', 'audios',
  'sub_shots', 'dialogue', 'narration', 'camera', 'visual', 'mode',
]);

export const STORYBOARD_ASSET_FIELDS = Object.freeze({
  characters: 'character',
  scenes: 'scene',
  props: 'prop',
  costumes: 'costume',
  ages: 'age',
  audios: ['voice', 'music', 'sfx'],
});

const ARRAY_FIELDS = Object.keys(STORYBOARD_ASSET_FIELDS);
const STRING_FIELDS = ['chapter', 'scene_name', 'dialogue', 'narration', 'camera', 'visual', 'mode'];

export function validateStoryboardBatch(shots, { validModes = [] } = {}) {
  const issues = [];
  if (!Array.isArray(shots)) return ['shots 必须是数组'];
  if (!shots.length) return ['shots 不能为空：至少提交一条分镜'];

  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i];
    const prefix = '第' + (i + 1) + '条分镜';
    if (!shot || typeof shot !== 'object' || Array.isArray(shot)) {
      issues.push(prefix + '必须是对象');
      continue;
    }

    for (const key of Object.keys(shot)) {
      if (!STORYBOARD_SHOT_FIELDS.includes(key)) issues.push(prefix + '包含未声明字段「' + key + '」');
    }

    for (const field of STRING_FIELDS) {
      if (shot[field] != null && typeof shot[field] !== 'string') {
        issues.push(prefix + '.' + field + ' 必须是字符串');
      }
    }

    for (const field of ARRAY_FIELDS) {
      if (shot[field] == null) continue;
      if (!Array.isArray(shot[field])) {
        issues.push(prefix + '.' + field + ' 必须是字符串数组（元素可为资产名称或资产 ID）');
        continue;
      }
      for (let j = 0; j < shot[field].length; j++) {
        if (typeof shot[field][j] !== 'string' || !shot[field][j].trim()) {
          issues.push(prefix + '.' + field + '[' + j + '] 必须是非空字符串');
        }
      }
    }

    if (shot.idx != null) {
      const idx = Number(shot.idx);
      // 保持既有 set_storyboard 兼容：小数镜号在写入层 Math.trunc 后归一化为整数。
      if (!Number.isFinite(idx) || idx < 1) issues.push(prefix + '.idx 必须是大于等于 1 的有限数字（小数会截断为整数）');
    }
    if (shot.duration != null && shot.duration !== '') {
      const duration = Number(shot.duration);
      if (!Number.isFinite(duration)) issues.push(prefix + '.duration 必须是数字（秒）');
    }
    if (shot.sub_shots != null && typeof shot.sub_shots !== 'string' && !Array.isArray(shot.sub_shots)) {
      issues.push(prefix + '.sub_shots 必须是 JSON 字符串或数组');
    }
    if (shot.mode != null && String(shot.mode).trim() && !validModes.includes(String(shot.mode).trim())) {
      issues.push(prefix + '.mode 不合法，可选值：' + validModes.join(' / '));
    }
  }
  return issues;
}

/**
 * Resolve one incoming asset name or ID to a project-local, category-safe ID.
 * Duplicate names are treated as ambiguous; callers must use a stable ID.
 */
export function resolveStoryboardAssetRefs(values, { assets = [], category, field = '资产' } = {}) {
  const accepted = Array.isArray(category) ? category : [category];
  const byId = new Map((assets || []).filter(Boolean).map((asset) => [String(asset.id), asset]));
  const byName = new Map();
  for (const asset of assets || []) {
    if (!asset || !accepted.includes(asset.category)) continue;
    const name = String(asset.name || '');
    if (!name) continue;
    if (byName.has(name)) byName.set(name, null);
    else byName.set(name, asset.id);
  }

  const ids = [];
  const seen = new Set();
  const issues = [];
  for (const raw of Array.isArray(values) ? values : []) {
    const ref = String(raw).trim();
    const direct = byId.get(ref);
    if (direct) {
      if (!accepted.includes(direct.category)) {
        issues.push(field + '「' + ref + '」分类不匹配，应为：' + accepted.join('/'));
      } else if (!seen.has(direct.id)) { ids.push(direct.id); seen.add(direct.id); }
      continue;
    }
    if (byName.has(ref)) {
      const id = byName.get(ref);
      if (id == null) issues.push(field + '「' + ref + '」名称不唯一，请改用资产 ID');
      else if (!seen.has(id)) { ids.push(id); seen.add(id); }
      continue;
    }
    issues.push(field + '「' + ref + '」未找到同名资产或资产 ID');
  }
  return { ids, issues };
}
