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
