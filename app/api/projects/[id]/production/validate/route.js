import { NextResponse } from 'next/server';
import { Assets, Projects, Shots } from '@/lib/core/index.js';
import { buildAssetLock, validateAndCompileShots } from '@/lib/core/manhua-production.js';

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

  const { lock, errors: assetLockErrors } = buildAssetLock({
    characters: Assets.list(id, 'character'),
    scenes: Assets.list(id, 'scene'),
    props: Assets.list(id, 'prop'),
  });
  const report = validateAndCompileShots({
    shots,
    lock,
    style: project.style || '',
    model: body.model || '',
    options: { requireScene: body.require_scene !== false },
    assetLockErrors,
  });

  return NextResponse.json({
    ...report,
    asset_lock: lock,
    asset_lock_errors: assetLockErrors,
  });
}
