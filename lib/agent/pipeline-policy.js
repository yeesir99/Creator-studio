/**
 * Pipeline dependency policy.
 *
 * H3 can synthesize speech without a separately designed Qwen3-TTS voice_ref.
 * Keep voice design visible as an optional quality enhancement; projects that
 * require a curated voice library may opt into a hard dependency.
 */
export function requiresTtsBeforeVideo(config = {}) {
  return config?.generation?.requireVoiceReference === true;
}

/** Canonical dependency order; caller order and duplicate IDs are never trusted. */
export const STAGE_ORDER = Object.freeze(['llm', 'image', 'tts', 'video']);

export function normalizeStageSelection(stages = []) {
  const selected = new Set(Array.isArray(stages) ? stages.map((value) => String(value)) : []);
  return STAGE_ORDER.filter((id) => selected.has(id));
}
