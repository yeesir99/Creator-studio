import { NextResponse } from 'next/server';
import { Assets, Projects, ProductionLocks, Shots } from '@/lib/core/index.js';
import { buildAssetLock, validateAndCompileShots } from '@/lib/core/manhua-production.js';
import { inspectStoryboardContinuity } from '@/lib/agent/continuity-quality.js';

export const dynamic = 'force-dynamic';

export async function POST(req, { params }) {
  const { id } = await params;
  const project = Projects.get(id);
  if (!project) return NextResponse.json({ error: '项目不存在' }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: '请求体必须是 JSON 对象' }, { status: 400 });
  }
  if (body.shot_ids !== undefined && (!Array.isArray(body.shot_ids) || body.shot_ids.some((item) => typeof item !== 'string'))) {
    return NextResponse.json({ error: 'shot_ids 必须是字符串数组' }, { status: 400 });
  }
  if (body.lock_id !== undefined && typeof body.lock_id !== 'string') {
    return NextResponse.json({ error: 'lock_id 必须是字符串' }, { status: 400 });
  }
  if (body.model !== undefined && typeof body.model !== 'string') {
    return NextResponse.json({ error: 'model 必须是字符串' }, { status: 400 });
  }

  const allShots = Shots.list(id);
  const selectedIds = body.shot_ids ? new Set(body.shot_ids) : null;
  const shots = selectedIds ? allShots.filter((shot) => selectedIds.has(String(shot.id))) : allShots;
  if (selectedIds && shots.length !== selectedIds.size) {
    const found = new Set(shots.map((shot) => String(shot.id)));
    const missing = [...selectedIds].filter((shotId) => !found.has(shotId));
    return NextResponse.json({ error: '分镜不存在：' + missing.join('、') }, { status: 404 });
  }

  let lockRecord = null;
  let lock = null;
  let assetLockErrors = [];
  if (body.lock_id) {
    lockRecord = ProductionLocks.get(id, body.lock_id);
    if (!lockRecord) return NextResponse.json({ error: '资产锁定版本不存在或不属于当前项目' }, { status: 404 });
    lock = lockRecord.snapshot;
  } else {
    const built = buildAssetLock({
      characters: Assets.list(id, 'character'),
      scenes: Assets.list(id, 'scene'),
      props: Assets.list(id, 'prop'),
      costumes: Assets.list(id, 'costume'),
      ages: Assets.list(id, 'age'),
    });
    lock = built.lock;
    assetLockErrors = built.errors;
  }
  const report = validateAndCompileShots({
    shots,
    lock,
    style: project.style || '',
    model: body.model || '',
    options: { requireScene: body.require_scene !== false },
    assetLockErrors,
  });
  const continuity = inspectStoryboardContinuity(shots);
  const continuityIssuesByShot = new Map();
  for (const issue of continuity.issues) {
    const key = String(issue.shotId || '');
    if (!continuityIssuesByShot.has(key)) continuityIssuesByShot.set(key, []);
    continuityIssuesByShot.get(key).push(issue);
  }
  for (const result of report.results) {
    const issues = continuityIssuesByShot.get(String(result.shotId)) || [];
    if (issues.length) {
      result.validation.errors.push(...issues.map((issue) => ({
        code: 'P0_' + String(issue.code || 'CONTINUITY').toUpperCase().replace(/[^A-Z0-9]+/g, '_'),
        message: issue.message,
      })));
      result.validation.valid = false;
    }
  }
  report.summary.continuityChecked = continuity.checked;
  report.summary.continuityComparisons = continuity.comparisons;
  report.summary.continuityIssues = continuity.issues.length;
  report.summary.continuityWarnings = continuity.warnings.length;
  report.summary.failed = report.results.filter((item) => !item.validation.valid).length;
  report.summary.passed = report.summary.total - report.summary.failed;
  report.summary.readyForProduction = report.summary.failed === 0
    && report.summary.assetLockErrors === 0;
  return NextResponse.json({
    ...report,
    continuity,
    asset_lock: lock,
    asset_lock_id: lockRecord?.id || null,
    asset_lock_version: lockRecord?.version || null,
    asset_lock_errors: assetLockErrors,
  });
}
