import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { Assets, ProductionLocks, Projects, withWriteContext } from '@/lib/core/index.js';
import { buildAssetLock } from '@/lib/core/manhua-production.js';

export const dynamic = 'force-dynamic';

export async function GET(_req, { params }) {
  const { id } = await params;
  if (!Projects.get(id)) return NextResponse.json({ error: '项目不存在' }, { status: 404 });
  return NextResponse.json({
    latest: ProductionLocks.latest(id),
    versions: ProductionLocks.list(id),
  });
}

export async function POST(_req, { params }) {
  const { id } = await params;
  if (!Projects.get(id)) return NextResponse.json({ error: '项目不存在' }, { status: 404 });

  const { lock, errors } = buildAssetLock({
    characters: Assets.list(id, 'character'),
    scenes: Assets.list(id, 'scene'),
    props: Assets.list(id, 'prop'),
    costumes: Assets.list(id, 'costume'),
    ages: Assets.list(id, 'age'),
  });
  if (errors.length) {
    return NextResponse.json({
      error: '资产数据存在问题，修复后才能建立锁定版本',
      asset_lock_errors: errors,
    }, { status: 400 });
  }

  const checksum = createHash('sha256').update(JSON.stringify(lock)).digest('hex');
  return withWriteContext('POST /api/projects/:id/production/locks', async () => {
    const saved = ProductionLocks.create(id, lock, checksum);
    return NextResponse.json(saved, { status: 201 });
  });
}
