import { NextResponse } from 'next/server';
import { loadConfig } from '@/lib/core/index.js';
import { freeTela } from '@/lib/core/tela.js';

export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    return NextResponse.json(await freeTela(loadConfig().tela || {}));
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: error.status || 502 });
  }
}
