import { NextResponse } from 'next/server';
import { loadConfig } from '@/lib/core/index.js';
import { deleteTelaVideo, getTelaVideo } from '@/lib/core/tela.js';

export const dynamic = 'force-dynamic';

export async function GET(_req, { params }) {
  try {
    const { id } = await params;
    return NextResponse.json(await getTelaVideo(loadConfig().tela || {}, id));
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: error.status || 502 });
  }
}

export async function DELETE(_req, { params }) {
  try {
    const { id } = await params;
    return NextResponse.json(await deleteTelaVideo(loadConfig().tela || {}, id));
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: error.status || 502 });
  }
}
