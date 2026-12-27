/**
 * Structured cross-shot continuity and MiniMax H3 prompt-format checks.
 *
 * Text-only checks can verify declared state transitions and prompt syntax.
 * They cannot prove that a generated frame visually obeys those declarations.
 */

const TRANSITIONS = new Set(['continuous', 'new_scene', 'time_jump', 'montage', 'cutaway']);
const CHARACTER_FIELDS = ['world_pos', 'screen_pos', 'facing', 'view_target', 'pose', 'held_props', 'costume_id', 'age_id', 'presence'];
const PROP_FIELDS = ['world_pos', 'screen_pos', 'anchor', 'holder', 'hand', 'state', 'presence'];
const AXIS_FIELDS = ['line', 'camera_side'];
const LIGHT_FIELDS = ['direction', 'color', 'quality'];

function isRecord(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function normalize(value) {
  if (Array.isArray(value)) return value.map(normalize).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  if (typeof value === 'string') return value.trim().replace(/\s+/g, ' ').toLowerCase();
  if (isRecord(value)) {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, normalize(value[key])]));
  }
  return value;
}

function equalState(a, b) {
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}

function sceneKey(shot) {
  return String(shot?.continuity?.scene_key || shot?.scene_name || (shot?.scene_ids || []).join('|') || '').trim();
}

function addIssue(list, shot, code, message, level = 'error') {
  list.push({
    shotId: shot?.id || '',
    idx: shot?.idx ?? '',
    chapter: shot?.chapter || '',
    code,
    message,
    level,
  });
}

function compareEntityGroup(previous, current, fields, section, shot, issues, warnings) {
  const left = isRecord(previous?.[section]) ? previous[section] : {};
  const right = isRecord(current?.[section]) ? current[section] : {};
  const ids = new Set([...Object.keys(left), ...Object.keys(right)]);

  for (const id of ids) {
    if (!Object.hasOwn(left, id) || !Object.hasOwn(right, id)) {
      addIssue(
        issues,
        shot,
        'continuity-entity-missing',
        section === 'characters'
          ? '连续镜头的人物「' + id + '」缺少起幅/落幅状态；离画人物也要显式标记 presence=offscreen。'
          : '连续镜头的道具「' + id + '」缺少起幅/落幅状态；不可静默消失。',
      );
      continue;
    }

    const a = left[id];
    const b = right[id];
    if (!isRecord(a) || !isRecord(b)) {
      addIssue(issues, shot, 'continuity-state-invalid', section + '「' + id + '」状态必须是对象。');
      continue;
    }
    for (const field of fields) {
      if (a[field] === undefined && b[field] === undefined) continue;
      if (a[field] === undefined || b[field] === undefined || !equalState(a[field], b[field])) {
        addIssue(
          issues,
          shot,
          'continuity-drift',
          (section === 'characters' ? '人物「' : '道具「') + id + '」跨镜字段 ' + field + ' 不一致：上一镜落幅='
            + JSON.stringify(a[field]) + '，本镜起幅=' + JSON.stringify(b[field]) + '。',
        );
      }
    }
  }
}

function validateContinuitySnapshot(shot, snapshotName, snapshot, issues) {
  if (!isRecord(snapshot)) {
    addIssue(issues, shot, 'continuity-snapshot-missing', snapshotName + ' 必须是对象。');
    return false;
  }
  let valid = true;
  for (const group of ['characters', 'props']) {
    if (!isRecord(snapshot[group])) {
      addIssue(issues, shot, 'continuity-state-invalid', snapshotName + '.' + group + ' 必须是对象（无实体时传空对象）。');
      valid = false;
    }
  }
  if (isRecord(snapshot.characters)) {
    for (const [id, character] of Object.entries(snapshot.characters)) {
      if (!isRecord(character) || !String(character.screen_pos || '').trim() || !String(character.facing || '').trim()) {
        addIssue(issues, shot, 'continuity-state-invalid',
          snapshotName + '.characters.' + id + ' 必须提供非空 screen_pos 与 facing。');
        valid = false;
      }
    }
  }
  if (isRecord(snapshot.props)) {
    for (const [id, prop] of Object.entries(snapshot.props)) {
      if (!isRecord(prop) || !String(prop.anchor || '').trim()) {
        addIssue(issues, shot, 'continuity-state-invalid',
          snapshotName + '.props.' + id + ' 必须提供非空 anchor。');
        valid = false;
      }
    }
  }
  for (const [group, fields] of [
    ['axis', ['line', 'camera_side']],
    ['lighting', ['direction', 'color', 'quality']],
  ]) {
    if (!isRecord(snapshot[group])) {
      addIssue(issues, shot, 'continuity-anchor-missing', snapshotName + '.' + group + ' 必须提供对象。');
      valid = false;
      continue;
    }
    for (const field of fields) {
      if (!String(snapshot[group][field] || '').trim()) {
        addIssue(issues, shot, 'continuity-anchor-missing',
          snapshotName + '.' + group + '.' + field + ' 必须是非空字符串。');
        valid = false;
      }
    }
  }
  return valid;
}

function checkBoundEntityCoverage(shot, issues) {
  const state = shot?.continuity;
  if (!isRecord(state)) return;
  for (const [assetField, stateField, label] of [
    ['character_ids', 'characters', '人物'],
    ['prop_ids', 'props', '道具'],
  ]) {
    const ids = Array.isArray(shot[assetField]) ? shot[assetField] : [];
    for (const snapshotName of ['entry_state', 'exit_state']) {
      const snapshot = state[snapshotName];
      const entities = isRecord(snapshot?.[stateField]) ? snapshot[stateField] : {};
      for (const id of ids) {
        if (!Object.hasOwn(entities, id)) {
          addIssue(issues, shot, 'continuity-binding-missing',
            '本镜引用了' + label + '资产 ' + id + '，但 ' + snapshotName + '.' + stateField + ' 缺少该资产的状态锚点。');
        }
      }
    }
  }
}

function changedFields(entry, exit, fields) {
  const changes = [];
  const a = isRecord(entry) ? entry : {};
  const b = isRecord(exit) ? exit : {};
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!isRecord(a[id]) || !isRecord(b[id])) {
      if (Object.hasOwn(a, id) !== Object.hasOwn(b, id)) changes.push(id);
      continue;
    }
    if (fields.some((field) => (a[id][field] === undefined) !== (b[id][field] === undefined)
        || (a[id][field] !== undefined && b[id][field] !== undefined && !equalState(a[id][field], b[id][field])))) {
      changes.push(id);
    }
  }
  return changes;
}

function checkDeclaredMoves(shot, issues) {
  const state = shot?.continuity;
  if (!state || !isRecord(state.entry_state) || !isRecord(state.exit_state)) return;
  const declared = new Set((Array.isArray(state.changes) ? state.changes : [])
    .filter((item) => isRecord(item) && String(item.reason || '').trim())
    .map((item) => String(item.entity) + ':' + String(item.id || '')));

  for (const [section, entity, fields] of [
    ['characters', 'character', CHARACTER_FIELDS],
    ['props', 'prop', PROP_FIELDS],
  ]) {
    for (const id of changedFields(state.entry_state[section], state.exit_state[section], fields)) {
      if (!declared.has(entity + ':' + id)) {
        addIssue(issues, shot, 'continuity-change-unexplained',
          (entity === 'character' ? '人物「' : '道具「') + id + '」在本镜起幅与落幅状态不同，但 changes 未记录变化原因/动作路径。');
      }
    }
  }

  for (const [section, entity, fields] of [
    ['axis', 'axis', AXIS_FIELDS],
    ['lighting', 'lighting', LIGHT_FIELDS],
  ]) {
    const a = state.entry_state[section];
    const b = state.exit_state[section];
    if (isRecord(a) && isRecord(b) && fields.some((field) =>
      (a[field] === undefined) !== (b[field] === undefined)
      || (a[field] !== undefined && b[field] !== undefined && !equalState(a[field], b[field])))) {
      if (!declared.has(entity + ':')) {
        addIssue(issues, shot, 'continuity-change-unexplained', section + '在本镜起幅与落幅发生变化，但 changes 未记录原因。');
      }
    }
  }
}

/**
 * Compare each continuous shot's entry snapshot against the previous shot's
 * exit snapshot. Missing legacy metadata is a warning (not a breaking gate);
 * a declared but contradictory state is a blocking issue.
 */
export function inspectStoryboardContinuity(shots = []) {
  const issues = [];
  const warnings = [];
  const groups = new Map();
  for (const shot of Array.isArray(shots) ? shots : []) {
    if (!shot) continue;
    const chapter = String(shot.chapter || '');
    if (!groups.has(chapter)) groups.set(chapter, []);
    groups.get(chapter).push(shot);
  }

  let comparisons = 0;
  let declaredShots = 0;
  for (const group of groups.values()) {
    group.sort((a, b) => (Number(a.idx) || 0) - (Number(b.idx) || 0));
    for (let i = 0; i < group.length; i++) {
      const currentShot = group[i];
      const current = currentShot.continuity;
      if (!isRecord(current) || Object.keys(current).length === 0) {
        addIssue(warnings, currentShot, 'continuity-not-declared',
          '该镜未提供结构化 continuity 状态，人物/道具跨镜漂移无法自动核验。', 'warning');
        continue;
      }
      declaredShots++;
      if (!TRANSITIONS.has(current.transition)) {
        addIssue(issues, currentShot, 'continuity-transition-invalid',
          'continuity.transition 必须是 ' + [...TRANSITIONS].join(' / ') + ' 之一。');
        continue;
      }
      const entryValid = validateContinuitySnapshot(currentShot, 'entry_state', current.entry_state, issues);
      const exitValid = validateContinuitySnapshot(currentShot, 'exit_state', current.exit_state, issues);
      if (!entryValid || !exitValid) continue;
      checkBoundEntityCoverage(currentShot, issues);
      checkDeclaredMoves(currentShot, issues);

      if (current.transition !== 'continuous') continue;
      const previousShot = group[i - 1];
      if (!previousShot) {
        addIssue(issues, currentShot, 'continuity-first-shot',
          '本章第一镜不能声明 transition=continuous；应以 new_scene 开场。');
        continue;
      }
      const previous = previousShot.continuity;
      if (!isRecord(previous) || !isRecord(previous.exit_state)) {
        addIssue(warnings, currentShot, 'continuity-previous-missing',
          '上一镜没有可用的 exit_state，本镜起幅暂时无法自动对账。', 'warning');
        continue;
      }
      if (sceneKey(previousShot) !== sceneKey(currentShot)) {
        addIssue(issues, currentShot, 'continuity-scene-key-mismatch',
          'transition=continuous 但 scene_key 与上一镜不同；场景/时间变化请标记 new_scene 或 time_jump。');
        continue;
      }
      comparisons++;
      compareEntityGroup(previous.exit_state, current.entry_state, CHARACTER_FIELDS, 'characters', currentShot, issues, warnings);
      compareEntityGroup(previous.exit_state, current.entry_state, PROP_FIELDS, 'props', currentShot, issues, warnings);

      for (const [section, fields] of [['axis', AXIS_FIELDS], ['lighting', LIGHT_FIELDS]]) {
        const a = previous.exit_state[section];
        const b = current.entry_state[section];
        if (!isRecord(a) || !isRecord(b)) {
          addIssue(warnings, currentShot, 'continuity-anchor-missing',
            '跨镜对账缺少 ' + section + ' 锚点；该项未验证。', 'warning');
          continue;
        }
        for (const field of fields) {
          if (a[field] !== undefined && b[field] !== undefined && !equalState(a[field], b[field])) {
            addIssue(issues, currentShot, 'continuity-drift',
              section + '.' + field + ' 跨镜不一致：上一镜落幅=' + JSON.stringify(a[field]) + '，本镜起幅=' + JSON.stringify(b[field]) + '。');
          }
        }
      }
    }
  }

  return {
    checked: Array.isArray(shots) ? shots.length : 0,
    declaredShots,
    comparisons,
    passed: issues.length === 0,
    issues,
    warnings,
  };
}

/**
 * Syntax audit for official H3 prompt sections or the repository's
 * MiniMaxH3Easy adapter. Warnings are advisory so existing user prompts remain
 * renderable while users migrate.
 */
export function inspectH3PromptFormat(prompt, {
  profile = 'official',
  mode = 't2va',
  referenceCount = 0,
} = {}) {
  const text = String(prompt || '').trim();
  const issues = [];
  const add = (code, message) => issues.push({ code, message, level: 'warning' });
  if (!text) {
    add('empty-prompt', '视频提示词为空。');
    return { passed: false, profile, issues };
  }

  if (profile === 'minimax-h3-easy') {
    const markers = [...text.matchAll(/__MINIMAX_H3_REF_(\d+)__/g)].map((m) => Number(m[1]));
    const unique = [...new Set(markers)].sort((a, b) => a - b);
    const expected = Math.max(0, Math.trunc(Number(referenceCount) || 0));
    if (/<(?:Subject|Picture|Video|Audio)\s+\d+>/i.test(text)) {
      add('mixed-reference-syntax', 'MiniMaxH3Easy 适配模式使用 __MINIMAX_H3_REF_N__；不要混用官方 <Subject>/<Picture>/<Audio>/<Video> 标签。');
    }
    const required = Array.from({ length: expected }, (_, i) => i + 1);
    if (JSON.stringify(unique) !== JSON.stringify(required)) {
      add('reference-index-mismatch', '参考标签应按实际输入顺序连续覆盖 1..' + expected + '；当前发现：' + (unique.join(', ') || '无') + '。');
    }
    if (unique.some((n) => n < 1 || n > expected)) {
      add('reference-index-out-of-range', '提示词引用了不存在的参考输入序号。');
    }
    return { passed: issues.length === 0, profile, issues };
  }

  const core = ['integrated_multimodal_description', 'overall_soundscape', 'non_diegetic_music'];
  const ref = ['subject_definitions', 'summary', 'retention_analysis', 'detailed_description', 'overall_soundscape', 'non_diegetic_music'];
  const sectionOrder = mode === 'ref2va' ? ref : core;
  const positions = sectionOrder.map((name) => {
    const match = new RegExp('(?:^|\\n)\\s*' + name + '\\s*:', 'i').exec(text);
    return match ? match.index : -1;
  });
  for (let i = 0; i < sectionOrder.length; i++) {
    if (positions[i] < 0) add('missing-section', '缺少官方字段 ' + sectionOrder[i] + '。');
    else if (i > 0 && positions[i - 1] >= 0 && positions[i] <= positions[i - 1]) {
      add('section-order', '官方字段顺序错误：' + sectionOrder.join(' → ') + '。');
      break;
    }
  }
  if (mode === 'ref2va') {
    for (const tag of ['Subject', 'Picture', 'Video', 'Audio']) {
      const matches = [...text.matchAll(new RegExp('<' + tag + '\\\\s+(\\\\d+)>', 'gi'))].map((match) => Number(match[1]));
      const unique = [...new Set(matches)].sort((a, b) => a - b);
      if (unique.some((number, i) => number !== i + 1)) {
        add('reference-label-sequence', '原生 Ref2VA 的 <' + tag + ' N> 标签必须从 1 连续编号；当前发现：' + unique.join(', ') + '。');
      }
    }
  }
  if (mode === 'i2va') {
    if (!/^For the target video, at 0\.00 seconds into the target video, <Picture 1> \(from \[Shot 1\]\) is fully referenced\./i.test(text)) {
      add('missing-i2va-alignment', 'I2VA 首行缺少官方首帧对齐指令。');
    }
  } else if (mode === 'fl2va') {
    if (!/^How the reference pictures align with the target video/i.test(text) || !/Picture 1[\s\S]*0\.00-second mark[\s\S]*Picture 2[\s\S]*second mark/i.test(text)) {
      add('missing-fl2va-alignment', 'FL2VA 首行缺少 Picture 1/2 与时间点对齐指令。');
    }
  } else if (mode === 'l2va') {
    if (!/^How the reference pictures align with the target video/i.test(text) || !/<Picture 1>[\s\S]*second mark/i.test(text)) {
      add('missing-l2va-alignment', 'L2VA 首行缺少尾帧 Picture 1 对齐指令。');
    }
  }
  if (/__MINIMAX_H3_REF_\d+__/.test(text)) {
    add('adapter-marker-in-official-prompt', '官方原生格式不应使用本地 MiniMaxH3Easy 的适配占位符。');
  }
  return { passed: issues.length === 0, profile, issues };
}
