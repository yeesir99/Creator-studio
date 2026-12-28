import { NextResponse } from 'next/server';
import { Projects, ProductionLocks, Shots } from '@/lib/core/index.js';
import { compareAssetLocks, detectAffectedShots } from '@/lib/core/manhua-production.js';

export const dynamic = 'force-dynamic';

export async function POST(req, { params }) {
  const { id } = await params;
  if (!Projects.get(id)) return NextResponse.json({ error: '项目不存在' }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || typeof body.from_lock_id !== 'string' || typeof body.to_lock_id !== 'string') {
    return NextResponse.json({ error: '必须提供 from_lock_id 和 to_lock_id' }, { status: 400 });
  }
  if (body.from_lock_id === body.to_lock_id) {
    return NextResponse.json({ error: '请选择两个不同的资产锁定版本' }, { status: 400 });
  }

  const fromRecord = ProductionLocks.get(id, body.from_lock_id);
  const toRecord = ProductionLocks.get(id, body.to_lock_id);
  if (!fromRecord || !toRecord) {
    return NextResponse.json({ error: '资产锁定版本不存在或不属于当前项目' }, { status: 404 });
  }

  const diff = compareAssetLocks({ fromLock: fromRecord.snapshot, toLock: toRecord.snapshot });
  const impacts = detectAffectedShots({ shots: Shots.list(id), diff });
  return NextResponse.json({
    from: { id: fromRecord.id, version: fromRecord.version, checksum: fromRecord.checksum },
    to: { id: toRecord.id, version: toRecord.version, checksum: toRecord.checksum },
    diff,
    ...impacts,
  });
}
