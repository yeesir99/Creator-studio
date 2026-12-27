import { NextResponse } from 'next/server';
import { loadConfig } from '@/lib/core/index.js';
import { generateTelaImage } from '@/lib/core/tela.js';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: '请求体必须是 JSON 对象' }, { status: 400 });
  }
  try {
    return NextResponse.json(await generateTelaImage(loadConfig().tela || {}, body));
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: error.status || 502 });
  }
}
