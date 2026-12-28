import { NextResponse } from 'next/server';
import { loadConfig } from '@/lib/core/index.js';
import { createTelaVideo } from '@/lib/core/tela.js';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: '请求体必须是 JSON 对象' }, { status: 400 });
  }
  try {
    const result = await createTelaVideo(loadConfig().tela || {}, body);
    return NextResponse.json(result, { status: 202 });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: error.status || 502 });
  }
}
