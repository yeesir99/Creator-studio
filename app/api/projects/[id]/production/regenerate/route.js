import { NextResponse } from 'next/server';
import {
  Projects, ProductionLocks, ProductionShotReviews, Shots,
} from '@/lib/core/index.js';
import {
  compareAssetLocks, detectAffectedShots,
} from '@/lib/core/manhua-production.js';
import { startProductionRerenderJob } from '@/lib/agent/job-runner.js';
import { broadcast } from '@/lib/ws.js';

export const dynamic = 'force-dynamic';

/**
 * Start a render-only batch for the exact shots affected by an asset-lock change.
 * Every target shot must be approved against the latest immutable lock.
 */
export async function POST(req, { params }) {
  const { id } = await params;
  if (!Projects.get(id)) return NextResponse.json({ error: '项目不存在' }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || typeof body.from_lock_id !== 'string' || typeof body.lock_id !== 'string'
    || body.from_lock_id === body.lock_id
    || (body.shot_ids !== undefined && (!Array.isArray(body.shot_ids)
      || body.shot_ids.some((shotId) => typeof shotId !== 'string')))) {
    return NextResponse.json({
      error: '必须提供不同的 from_lock_id / lock_id；shot_ids 如提供必须是字符串数组',
    }, { status: 400 });
  }

  const sourceLock = ProductionLocks.get(id, body.from_lock_id);
  const targetLock = ProductionLocks.get(id, body.lock_id);
  const latestLock = ProductionLocks.latest(id);
  if (!sourceLock || !targetLock) {
    return NextResponse.json({ error: '资产锁定版本不存在或不属于当前项目' }, { status: 404 });
  }
  if (!latestLock || latestLock.id !== targetLock.id) {
    return NextResponse.json({
      error: '目标资产锁定版本已不是最新版本，请重新执行影响分析和审核',
      latest_lock_id: latestLock?.id || null,
    }, { status: 409 });
  }

  const diff = compareAssetLocks({
    fromLock: sourceLock.snapshot,
    toLock: targetLock.snapshot,
  });
  const impact = detectAffectedShots({ shots: Shots.list(id), diff });
  const impactedById = new Map(impact.impacts.map((item) => [String(item.shotId), item]));
  const selected = body.shot_ids === undefined
    ? impact.impacts.map((item) => String(item.shotId))
    : [...new Set(body.shot_ids.map(String))];

  if (!selected.length) {
    return NextResponse.json({
      ok: true, queued: false, message: '没有受资产变更影响的分镜，无需重新生成',
      summary: impact.summary, shot_ids: [],
    });
  }
  const notImpacted = selected.filter((shotId) => !impactedById.has(shotId));
  if (notImpacted.length) {
    return NextResponse.json({
      error: '只能重生成当前资产版本差异实际影响的分镜',
      not_impacted_shot_ids: notImpacted,
    }, { status: 400 });
  }

  const blocking = selected.filter((shotId) => impactedById.get(shotId)?.blocking);
  if (blocking.length) {
    return NextResponse.json({
      error: '引用已删除资产的分镜属于硬阻断项，不能重生成；请先修复资产引用',
      blocking_shot_ids: blocking,
    }, { status: 409 });
  }

  const reviews = ProductionShotReviews.list(id, targetLock.id);
  const reviewByShot = new Map(reviews.map((review) => [String(review.shot_id), review]));
  const unapproved = selected.filter((shotId) => reviewByShot.get(shotId)?.decision !== 'approved');
  if (unapproved.length) {
    return NextResponse.json({
      error: '以下分镜尚未在目标资产版本下审核通过，禁止提交重生成',
      unapproved_shot_ids: unapproved,
      lock_id: targetLock.id,
    }, { status: 409 });
  }

  try {
    const job = startProductionRerenderJob({
      projectId: id,
      shotIds: selected,
      lockId: targetLock.id,
      onProgress: (event) => broadcast(event),
    });
    return NextResponse.json({
      ok: true,
      queued: true,
      job,
      lock_id: targetLock.id,
      shot_ids: selected,
      message: '已提交精准重生成任务；只会渲染所选受影响镜头，不会改写现有提示词',
    }, { status: 202 });
  } catch (error) {
    return NextResponse.json({ error: error.message || '创建精准重生成任务失败' }, { status: 400 });
  }
}
