/**
 * 漫剧生产引擎：资产锁定、分镜门禁与七段式提示词编译。
 *
 * 该模块是独立实现的通用生产数据层，不包含第三方 Skill 的规则文本或脚本。
 * 纯函数设计，供 API、Agent 与测试复用。
 */

const text = (value) => String(value ?? '').trim();
const list = (value) => Array.isArray(value) ? value.map(text).filter(Boolean) : [];

const ASSET_GROUPS = Object.freeze([
  { key: 'characters', category: 'character', shotField: 'character_ids', label: '角色' },
  { key: 'scenes', category: 'scene', shotField: 'scene_ids', label: '场景' },
  { key: 'props', category: 'prop', shotField: 'prop_ids', label: '道具' },
  { key: 'costumes', category: 'costume', shotField: 'costume_ids', label: '服装' },
  { key: 'ages', category: 'age', shotField: 'age_ids', label: '年龄/时期变体' },
]);

function normalizeAsset(asset, category) {
  const id = text(asset?.id);
  const name = text(asset?.name);
  return {
    id,
    category,
    name,
    description: text(asset?.description),
    visualIdentity: text(asset?.visual_identity || asset?.appearance || asset?.description),
    continuityRules: list(asset?.continuity_rules || asset?.continuityRules),
    referencePath: text(asset?.image_path || asset?.reference_path || asset?.path),
    parentId: text(asset?.parent_id || asset?.parentId),
    stateProfile: asset?.params?.state_profile ?? asset?.params?.visual_state ?? asset?.params?.state ?? '',
    consistencyKey: text(asset?.consistency_key || asset?.consistencyKey),
    status: text(asset?.status),
  };
}

/** Build a deterministic snapshot of the production assets. */
export function buildAssetLock({ characters = [], scenes = [], props = [], costumes = [], ages = [] } = {}) {
  const lock = { version: 1, assets: { characters: [], scenes: [], props: [], costumes: [], ages: [] } };
  const errors = [];
  const input = { characters, scenes, props, costumes, ages };
  for (const group of ASSET_GROUPS) {
    const seenIds = new Set();
    const seenNames = new Set();
    const assets = Array.isArray(input[group.key]) ? input[group.key] : [];
    for (const raw of assets) {
      const asset = normalizeAsset(raw, group.category);
      if (!asset.id) {
        errors.push({ code: 'ASSET_ID_REQUIRED', category: group.category, message: group.label + '素材缺少 id' });
        continue;
      }
      if (!asset.name) {
        errors.push({ code: 'ASSET_NAME_REQUIRED', category: group.category, assetId: asset.id, message: group.label + '素材缺少名称' });
        continue;
      }
      if (seenIds.has(asset.id)) {
        errors.push({ code: 'ASSET_ID_DUPLICATE', category: group.category, assetId: asset.id, message: group.label + '素材 id 重复：' + asset.id });
        continue;
      }
      const nameKey = asset.name.toLocaleLowerCase();
      if (seenNames.has(nameKey)) {
        errors.push({ code: 'ASSET_NAME_AMBIGUOUS', category: group.category, assetId: asset.id, message: group.label + '素材名称重复：' + asset.name });
      }
      seenIds.add(asset.id);
      seenNames.add(nameKey);
      lock.assets[group.key].push(asset);
    }
  }
  const characterIds = new Set(lock.assets.characters.map((asset) => asset.id));
  for (const groupKey of ['costumes', 'ages']) {
    for (const asset of lock.assets[groupKey]) {
      if (!asset.parentId || !characterIds.has(asset.parentId)) {
        errors.push({
          code: 'ASSET_VARIANT_PARENT_INVALID',
          category: asset.category,
          assetId: asset.id,
          message: (asset.category === 'costume' ? '服装' : '年龄/时期变体') + '「' + asset.name + '」必须绑定本项目中存在的角色资产',
        });
      }
    }
  }
  return { lock, errors };
}

function indexAssets(lock, key) {
  return new Map((lock?.assets?.[key] || []).map((asset) => [String(asset.id), asset]));
}

/** Validate a shot against a lock snapshot without changing the existing shot schema. */
export function validateShotAgainstAssetLock(shot = {}, lock, options = {}) {
  const errors = [];
  const warnings = [];
  const duration = Number(shot.duration);
  if (!Number.isFinite(duration) || duration < 1 || duration > 15) {
    errors.push({ code: 'P0_DURATION_RANGE', message: '分镜时长必须在 1–15 秒之间' });
  }
  if (!text(shot.visual) && !text(shot.sub_shots)) {
    errors.push({ code: 'P0_VISUAL_REQUIRED', message: '分镜必须提供画面描述或子镜头时间轴' });
  }
  if (options.requireScene !== false && !list(shot.scene_ids).length && !text(shot.scene_name)) {
    errors.push({ code: 'P0_SCENE_REQUIRED', message: '分镜必须绑定场景素材或填写场景名称' });
  }

  for (const group of ASSET_GROUPS) {
    const refs = list(shot[group.shotField]);
    const index = indexAssets(lock, group.key);
    for (const id of refs) {
      if (!index.has(id)) {
        errors.push({
          code: 'P0_ASSET_REFERENCE_UNKNOWN',
          category: group.category,
          assetId: id,
          message: group.label + '引用不存在或未进入资产锁定快照：' + id,
        });
      }
    }
  }

  const characterRefs = new Set(list(shot.character_ids));
  for (const groupKey of ['costumes', 'ages']) {
    const field = groupKey === 'costumes' ? 'costume_ids' : 'age_ids';
    const seenParents = new Set();
    for (const id of list(shot[field])) {
      const asset = indexAssets(lock, groupKey).get(id);
      if (!asset) continue;
      if (!asset.parentId || !characterRefs.has(asset.parentId)) {
        errors.push({
          code: 'P0_VARIANT_CHARACTER_BINDING',
          category: asset.category,
          assetId: id,
          message: (groupKey === 'costumes' ? '服装' : '年龄/时期变体') + '「' + asset.name + '」没有绑定到本镜已引用的角色',
        });
      } else if (seenParents.has(asset.parentId)) {
        errors.push({
          code: 'P0_VARIANT_DUPLICATE_PER_CHARACTER',
          category: asset.category,
          assetId: id,
          message: '同一角色在一个分镜中只能引用一件' + (groupKey === 'costumes' ? '服装' : '年龄/时期变体'),
        });
      }
      if (asset.parentId) seenParents.add(asset.parentId);
    }
  }
  const spokenChars = text(shot.dialogue).length + text(shot.narration).length;
  if (spokenChars && duration > 0 && spokenChars / duration > 5.5) {
    errors.push({ code: 'P0_DIALOGUE_RATE', message: '台词/旁白超过约 5.5 字每秒，应缩短内容或拆分镜头' });
  }
  if (!text(shot.camera)) {
    warnings.push({ code: 'CAMERA_DIRECTION_MISSING', message: '尚未明确景别、机位或运镜；建议补充可执行的镜头调度' });
  }
  if (!lock) warnings.push({ code: 'ASSET_LOCK_NOT_SUPPLIED', message: '未提供资产锁定快照；仅完成基础分镜检查' });
  return { valid: errors.length === 0, errors, warnings };
}

function describeLockedAssets(shot, lock, field, key, label) {
  const index = indexAssets(lock, key);
  return list(shot[field]).map((id) => {
    const asset = index.get(id);
    if (!asset) return '';
    const details = [asset.name, asset.visualIdentity, ...asset.continuityRules].filter(Boolean);
    return label + '：' + details.join('；');
  }).filter(Boolean);
}

function performanceDirection(shot = {}) {
  const explicit = text(shot.performance_type || shot.performanceType || shot.story_type).toLowerCase();
  const source = [text(shot.sub_shots), text(shot.visual)].join('\n');
  const action = /(出拳|挥拳|踢|格挡|闪避|躲闪|追逐|冲刺|翻滚|跳跃|坠落|拔刀|挥刀|刺击|搏斗|打斗|撞击|推开|拉扯|摔倒|爆炸|追车|冲锋|劈砍|擒拿|反击)/.test(source);
  if (['action', 'fight', 'stunt', '武戏', '动作'].includes(explicit) || action) {
    return '武戏动作调度：严格按既定起势、动作路径、接触/闪避、受力反馈、落点与收势组织动作；每个动作有明确因果和可见结果；保持人物方位、攻防方向、道具手别与镜头轴线连续；运镜跟随动作节拍但不得遮挡关键动作；不新增分镜未写明的招式或攻击。';
  }
  if (['drama', 'dialogue', 'performance', '文戏', '表演'].includes(explicit)
    || text(shot.dialogue) || text(shot.narration)) {
    return '文戏表演调度：先明确说话者的情绪目标与潜台词，再安排停顿、呼吸、眼神、微表情和听者反应；台词逐句按原文表达，口型与实际语音节奏同步；避免持续夸张表情，情绪变化必须由台词与情境推动。';
  }
  return '叙事表演调度：人物动作有起因、过程和结果；表情与情境一致，动作幅度符合角色状态；镜头节奏服务信息重点，不添加剧本之外的动作。';
}

/** Compile a deterministic seven-part prompt from the existing shot model and lock snapshot. */
export function compileSevenPartPrompt({ shot = {}, lock, style = '', model = '' } = {}) {
  const lockedCharacters = describeLockedAssets(shot, lock, 'character_ids', 'characters', '角色');
  const lockedScenes = describeLockedAssets(shot, lock, 'scene_ids', 'scenes', '场景');
  const lockedProps = describeLockedAssets(shot, lock, 'prop_ids', 'props', '道具');
  const lockedCostumes = describeLockedAssets(shot, lock, 'costume_ids', 'costumes', '服装');
  const lockedAges = describeLockedAssets(shot, lock, 'age_ids', 'ages', '时期形象');
  const continuity = shot.continuity && typeof shot.continuity === 'object' ? shot.continuity : {};
  const stateText = [continuity.entry_state, continuity.exit_state]
    .filter((value) => value && typeof value === 'object')
    .map((value, index) => (index === 0 ? '起幅状态' : '落幅状态') + '：' + JSON.stringify(value));
  const sections = [
    { key: 'identity', title: '主体与资产身份', content: [...lockedCharacters, ...lockedProps, ...lockedCostumes, ...lockedAges].join('；') || text(shot.visual) },
    { key: 'action', title: '动作与叙事节拍', content: [text(shot.sub_shots) || text(shot.visual), performanceDirection(shot)].filter(Boolean).join('；') },
    { key: 'environment', title: '场景与空间', content: lockedScenes.join('；') || text(shot.scene_name) },
    { key: 'composition', title: '构图与画面关系', content: text(shot.composition) || '主体关系清晰，前中后景层次明确，画面重点突出' },
    { key: 'camera', title: '景别、机位与运动', content: text(shot.camera) || '根据动作节拍选择稳定且连续的机位与运镜' },
    { key: 'lighting_style', title: '光线与风格', content: [text(style), text(shot.lighting)].filter(Boolean).join('；') || '保持全片统一的视觉风格与光线逻辑' },
    { key: 'continuity', title: '连续性与生成约束', content: [
      '角色外观、服装与体态遵循已锁定资产，不自行改造',
      '场景空间、道具形态及其相对位置保持连续',
      '动作方向、视线方向与镜头轴线前后连贯',
      ...stateText,
      continuity.changes?.length ? '本镜状态变化原因：' + JSON.stringify(continuity.changes) : '',
      text(shot.negative_prompt),
      text(model) ? '目标模型：' + text(model) : '',
    ].filter(Boolean).join('；') },
  ];
  const prompt = sections.filter((section) => section.content)
    .map((section, index) => (index + 1) + '. ' + section.title + '：' + section.content)
    .join('\n');
  return { version: 1, sections, prompt };
}

export function validateAndCompileShots({
  shots = [], lock, style = '', model = '', options = {}, assetLockErrors = [],
} = {}) {
  const results = (Array.isArray(shots) ? shots : []).map((shot) => ({
    shotId: text(shot.id),
    idx: shot.idx ?? null,
    validation: validateShotAgainstAssetLock(shot, lock, options),
    compiled: compileSevenPartPrompt({ shot, lock, style, model }),
  }));
  const failed = results.filter((item) => !item.validation.valid).length;
  const lockErrorCount = Array.isArray(assetLockErrors) ? assetLockErrors.length : 0;
  return {
    version: 1,
    summary: {
      total: results.length,
      passed: results.length - failed,
      failed,
      assetLockErrors: lockErrorCount,
      readyForProduction: failed === 0 && lockErrorCount === 0,
    },
    results,
  };
}


const ASSET_FIELDS = Object.freeze([
  'name', 'description', 'visualIdentity', 'continuityRules', 'referencePath',
  'parentId', 'stateProfile', 'consistencyKey', 'status',
]);

function stableFieldValue(asset, key) {
  const value = asset?.[key];
  if (key === 'continuityRules') return [...(Array.isArray(value) ? value : [])];
  if (value && typeof value === 'object') return value;
  return text(value);
}

function stableAssetValue(asset) {
  return JSON.stringify(Object.fromEntries(ASSET_FIELDS.map((key) => [
    key, stableFieldValue(asset, key),
  ])));
}

/**
 * Compare two immutable asset-lock snapshots.
 * Existing asset IDs are the identity boundary: a rename or visual change is
 * a modification, while a new/deleted ID is an addition/removal.
 */
export function compareAssetLocks({ fromLock, toLock } = {}) {
  const changes = [];
  const summary = { added: 0, removed: 0, modified: 0, unchanged: 0 };
  for (const group of ASSET_GROUPS) {
    const before = indexAssets(fromLock, group.key);
    const after = indexAssets(toLock, group.key);
    const ids = new Set([...before.keys(), ...after.keys()]);
    for (const id of [...ids].sort()) {
      const oldAsset = before.get(id);
      const newAsset = after.get(id);
      let type = 'unchanged';
      let changedFields = [];
      if (!oldAsset) type = 'added';
      else if (!newAsset) type = 'removed';
      else if (stableAssetValue(oldAsset) !== stableAssetValue(newAsset)) {
        type = 'modified';
        changedFields = ASSET_FIELDS.filter((field) => {
          const oldValue = JSON.stringify(stableFieldValue(oldAsset, field));
          const newValue = JSON.stringify(stableFieldValue(newAsset, field));
          return oldValue !== newValue;
        });
      }
      summary[type] += 1;
      if (type !== 'unchanged') {
        changes.push({
          category: group.category,
          group: group.key,
          assetId: id,
          type,
          nameBefore: oldAsset?.name || null,
          nameAfter: newAsset?.name || null,
          changedFields,
        });
      }
    }
  }
  return { version: 1, summary, changes };
}

/**
 * Map changed/removed locked assets back to shots referencing their IDs.
 * Added assets are intentionally non-impacting until a shot references them.
 */
export function detectAffectedShots({ shots = [], diff } = {}) {
  const changed = new Map();
  for (const change of diff?.changes || []) {
    if (change.type === 'added') continue;
    const group = ASSET_GROUPS.find((item) => item.key === change.group);
    if (!group) continue;
    changed.set(change.group + ':' + change.assetId, { ...change, field: group.shotField });
  }
  const impacts = [];
  for (const shot of Array.isArray(shots) ? shots : []) {
    const matched = [];
    for (const [key, change] of changed) {
      if (list(shot[change.field]).includes(change.assetId)) {
        matched.push({
          category: change.category,
          assetId: change.assetId,
          type: change.type,
          nameBefore: change.nameBefore,
          nameAfter: change.nameAfter,
          changedFields: change.changedFields,
        });
      }
    }
    if (matched.length) {
      impacts.push({
        shotId: text(shot.id),
        idx: shot.idx ?? null,
        changes: matched,
        requiresReview: true,
        blocking: matched.some((item) => item.type === 'removed'),
      });
    }
  }
  return {
    version: 1,
    summary: {
      affectedShots: impacts.length,
      reviewRequired: impacts.length,
      blockingShots: impacts.filter((item) => item.blocking).length,
    },
    impacts,
  };
}


/**
 * Evaluate the production render gate for a batch of shots.
 * A project without a saved lock (or with only its initial lock) retains the
 * legacy render path. Once a later lock changes referenced assets, every
 * impacted shot must have an approved review bound to that exact target lock.
 */
export function evaluateProductionRenderGate({
  shots = [], latestLock = null, previousLock = null, reviews = [],
} = {}) {
  if (!latestLock) {
    return { enabled: false, allowed: true, lockId: null, blocked: [] };
  }
  if (!previousLock) {
    return { enabled: true, allowed: true, lockId: latestLock.id, blocked: [] };
  }

  const diff = compareAssetLocks({
    fromLock: previousLock.snapshot,
    toLock: latestLock.snapshot,
  });
  const impact = detectAffectedShots({ shots, diff });
  const reviewByShot = new Map();
  for (const review of Array.isArray(reviews) ? reviews : []) {
    const shotId = String(review.shot_id ?? review.shotId ?? '');
    // A decision is valid only for the exact immutable target lock being rendered.
    const reviewLockId = String(review.lock_id ?? review.lockId ?? '');
    if (shotId && reviewLockId === String(latestLock.id)) {
      reviewByShot.set(shotId, review.decision);
    }
  }

  const blocked = impact.impacts.map((item) => {
    if (item.blocking) {
      return { shotId: item.shotId, reason: '引用资产已从目标锁定版本删除，禁止渲染', blocking: true };
    }
    if (reviewByShot.get(item.shotId) !== 'approved') {
      return {
        shotId: item.shotId,
        reason: reviewByShot.get(item.shotId) === 'needs_changes'
          ? '该分镜在目标资产版本下审核为需修改'
          : '该分镜尚未在当前目标资产版本下审核通过',
        blocking: false,
      };
    }
    return null;
  }).filter(Boolean);

  return {
    enabled: true,
    allowed: blocked.length === 0,
    lockId: latestLock.id,
    diff,
    impact,
    blocked,
  };
}
