import { loadConfig } from '@/lib/core/index.js';
import { getTelaVideoContent } from '@/lib/core/tela.js';

export const dynamic = 'force-dynamic';

export async function GET(_req, { params }) {
  try {
    const { id } = await params;
    const upstream = await getTelaVideoContent(loadConfig().tela || {}, id);
    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': upstream.headers.get('content-type') || 'video/mp4',
        'Content-Length': upstream.headers.get('content-length') || '',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: error.status || 502 });
  }
}
