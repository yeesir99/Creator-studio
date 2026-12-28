import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAssetLock, validateAndCompileShots, compareAssetLocks, detectAffectedShots } from '../lib/core/manhua-production.js';
// Synthetic fixtures only: no ComfyUI, MiniMax H3, TTS, music, or FFmpeg calls.
const { lock, errors } = buildAssetLock({
 characters: [{ id: 'hero', name: '沈砚', description: '黑发，右眼下方有泪痣' }, { id: 'rival', name: '顾临', description: '银灰长发' }],
 scenes: [{ id: 'inn', name: '雨夜客栈' }, { id: 'yard', name: '月下庭院' }, { id: 'palace', name: '宫殿' }],
 props: [{ id: 'sword', name: '旧剑' }],
 costumes: [{ id: 'cloak', name: '黑斗篷', parent_id: 'hero' }, { id: 'uniform', name: '校服', parent_id: 'hero' }],
 ages: [{ id: 'young', name: '少年形象', parent_id: 'hero' }],
});
assert.deepEqual(errors, []);
const validate = (shots) => validateAndCompileShots({ shots, lock, style: '电影感国漫', model: 'MiniMax H3' });
test('script simulation 1: dialogue drama and emotional performance', () => {
 const r = validate([{ id: 'd1', duration: 8, visual: '沈砚眼眶微红地看着顾临', dialogue: '沈砚：我等了你十年。', character_ids: ['hero','rival'], scene_ids: ['inn'], costume_ids: ['cloak'], camera: '双人中近景推近' }]);
 assert.equal(r.summary.readyForProduction, true); assert.match(r.results[0].compiled.prompt, /文戏表演调度/); assert.match(r.results[0].compiled.prompt, /微表情/);
});
test('script simulation 2: action/fight choreography', () => {
 const r = validate([{ id: 'f1', duration: 8, visual: '沈砚闪避攻击，拔剑格挡并反击', sub_shots: '0-2秒闪避；2-5秒格挡；5-8秒反击', character_ids: ['hero','rival'], scene_ids: ['yard'], prop_ids: ['sword'], camera: '中景跟拍' }]);
 assert.equal(r.summary.readyForProduction, true); assert.match(r.results[0].compiled.prompt, /武戏动作调度/); assert.match(r.results[0].compiled.prompt, /受力反馈/);
});
test('script simulation 3: costume and age transformation bindings', () => {
 const r = validate([{ id: 't1', duration: 7, visual: '少年沈砚身穿校服站在宫殿前', character_ids: ['hero'], scene_ids: ['palace'], age_ids: ['young'], costume_ids: ['uniform'], camera: '全景推进' }, { id: 't2', duration: 7, visual: '成年沈砚披上黑斗篷', character_ids: ['hero'], scene_ids: ['palace'], costume_ids: ['cloak'], camera: '中近景' }]);
 assert.equal(r.summary.readyForProduction, true); assert.match(r.results[0].compiled.prompt, /少年形象/); assert.match(r.results[1].compiled.prompt, /黑斗篷/);
});
test('script simulation 4: continuity entry/exit states survive prompt compilation', () => {
 const r = validate([{ id: 'c1', duration: 9, visual: '沈砚从客栈走入庭院，右手握剑', character_ids: ['hero'], scene_ids: ['inn','yard'], prop_ids: ['sword'], camera: '背后跟拍', continuity: { entry_state: { coat: 'wet' }, exit_state: { coat: 'wet', location: 'yard' }, changes: [{ field: 'location', reason: '走出客栈' }] } }]);
 assert.equal(r.summary.readyForProduction, true); assert.match(r.results[0].compiled.prompt, /起幅状态/); assert.match(r.results[0].compiled.prompt, /落幅状态/); assert.match(r.results[0].compiled.prompt, /走出客栈/);
});
test('script simulation 5: long multi-character script catches excessive dialogue only', () => {
 const shots = Array.from({ length: 12 }, (_, i) => ({ id: 's'+i, idx: i+1, duration: 8, visual: i%2 ? '顾临站在宫殿中' : '沈砚停在庭院', dialogue: i===0 ? '沈砚：'+'故意设置的超长台词'.repeat(8) : '', character_ids: [i%2 ? 'rival' : 'hero'], scene_ids: [i%2 ? 'palace' : 'yard'], camera: '稳定中景' }));
 const r = validate(shots); assert.equal(r.summary.total, 12); assert.equal(r.summary.failed, 1); assert.ok(r.results[0].validation.errors.some(e => e.code === 'P0_DIALOGUE_RATE')); assert.ok(r.results.slice(1).every(s => s.validation.valid));
});
test('script simulation 6: changed asset rerenders only shots that reference it', () => {
 const before = buildAssetLock({ characters: [{ id: 'hero', name: '沈砚' }], costumes: [{ id: 'cloak', name: '斗篷', parent_id: 'hero', description: '黑色' }] }).lock;
 const after = buildAssetLock({ characters: [{ id: 'hero', name: '沈砚' }], costumes: [{ id: 'cloak', name: '斗篷', parent_id: 'hero', description: '银色' }] }).lock;
 const diff = compareAssetLocks({ fromLock: before, toLock: after });
 const impact = detectAffectedShots({ diff, shots: [{ id: 'affected', costume_ids: ['cloak'] }, { id: 'unaffected', costume_ids: [] }] });
 assert.deepEqual(impact.impacts.map(x => x.shotId), ['affected']);
});
