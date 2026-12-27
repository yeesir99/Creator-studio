/**
 * Pure helpers for reducing avoidable LLM agent round trips.
 * These helpers preserve configured skill order and original render-stage safety.
 */
export function resolveConfiguredPipelineSkills(skillPipeline, nodeIds, nodeMap) {
  const byNode = [];
  const names = [];
  const seen = new Set();
  for (const rawId of Array.isArray(nodeIds) ? nodeIds : []) {
    const id = String(rawId || '').trim();
    const meta = nodeMap && nodeMap[id];
    if (!id || !meta) continue;
    const configured = skillPipeline?.nodes?.[id] || {};
    // Match renderPipelineSkillMap exactly: an absent/empty skills list means no explicit
    // skill is configured for this node; do not silently inject built-in defaults.
    const configuredSkills = Array.isArray(configured.skills) ? configured.skills : [];
    const nodeNames = configuredSkills
      .map((name) => String(name || '').trim())
      .filter(Boolean);
    byNode.push({ id, label: meta.label || id, names: nodeNames });
    for (const name of nodeNames) {
      if (seen.has(name)) continue;
      seen.add(name);
      names.push(name);
    }
  }
  return { byNode, names };
}

export function filterStageToolDefinitions(definitions, {
  renderDisabled = false,
  renderTools = new Set(),
  keepWhenRenderDisabled = ['regenerate_shot'],
} = {}) {
  if (!renderDisabled) return definitions;
  const blocked = renderTools instanceof Set ? renderTools : new Set(renderTools || []);
  const keep = new Set(keepWhenRenderDisabled || []);
  return definitions.filter((definition) => {
    const name = definition?.function?.name;
    return !blocked.has(name) || keep.has(name);
  });
}

export function summarizeLlmMetrics(metrics = {}, endedAt = Date.now()) {
  const startedAt = Number(metrics.startedAt) || endedAt;
  const totalMs = Math.max(0, endedAt - startedAt);
  const toolMs = Math.max(0, Number(metrics.toolDurationMs) || 0);
  const tools = Object.entries(metrics.tools || {})
    .map(([name, value]) => ({ name, calls: Number(value.calls) || 0, durationMs: Number(value.durationMs) || 0 }))
    .sort((a, b) => b.durationMs - a.durationMs);
  return {
    totalMs,
    assistantMessages: Number(metrics.assistantMessages) || 0,
    toolCalls: Number(metrics.toolCalls) || 0,
    toolDurationMs: toolMs,
    nonToolMs: Math.max(0, totalMs - toolMs),
    tools,
  };
}
