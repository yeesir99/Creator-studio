import { NextResponse } from 'next/server';
import { loadConfig } from '@/lib/core/index.js';
import { listTelaModels } from '@/lib/core/tela.js';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const result = await listTelaModels(loadConfig().tela || {});
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: error.status || 502 });
  }
}
