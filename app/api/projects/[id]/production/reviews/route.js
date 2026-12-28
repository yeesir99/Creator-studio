import { NextResponse } from 'next/server';
import { Projects, ProductionLocks, ProductionShotReviews, Shots, withWriteContext } from '@/lib/core/index.js';
export const dynamic = 'force-dynamic';
export async function GET(req, { params }) {
  const { id } = await params;
  if (!Projects.get(id)) return NextResponse.json({ error: '项目不存在' }, { status: 404 });
  const lockId = new URL(req.url).searchParams.get('lock_id');
  if (!lockId) return NextResponse.json({ error: '必须提供 lock_id' }, { status: 400 });
  if (!ProductionLocks.get(id, lockId)) return NextResponse.json({ error: '资产锁定版本不存在或不属于当前项目' }, { status: 404 });
  return NextResponse.json({ lock_id: lockId, reviews: ProductionShotReviews.list(id, lockId) });
}
export async function POST(req, { params }) {
  const { id } = await params;
  if (!Projects.get(id)) return NextResponse.json({ error: '项目不存在' }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.shot_id !== 'string' || typeof body.lock_id !== 'string' || !['approved', 'needs_changes'].includes(body.decision) || (body.note !== undefined && typeof body.note !== 'string')) return NextResponse.json({ error: '必须提供 shot_id、lock_id 和有效 decision（approved/needs_changes）' }, { status: 400 });
  if (!ProductionLocks.get(id, body.lock_id)) return NextResponse.json({ error: '资产锁定版本不存在或不属于当前项目' }, { status: 404 });
  const shot = Shots.get(body.shot_id);
  if (!shot || String(shot.project_id) !== String(id)) return NextResponse.json({ error: '分镜不存在或不属于当前项目' }, { status: 404 });
  return withWriteContext('POST /api/projects/:id/production/reviews', async () => {
    const review = ProductionShotReviews.append({ projectId: id, shotId: body.shot_id, lockId: body.lock_id, decision: body.decision, note: body.note || '' });
    return NextResponse.json({ review }, { status: 201 });
  });
}
