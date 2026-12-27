import { NextResponse } from 'next/server';
import { loadConfig } from '@/lib/core/index.js';
import { checkTela } from '@/lib/core/tela.js';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  const body = await req.json().catch(() => ({}));
  const cfg = body?.tela ? body.tela : loadConfig().tela;
  return NextResponse.json(await checkTela(cfg || {}));
}
