import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { loadConfig } from '@/lib/core/index.js';
import { editTelaImage } from '@/lib/core/tela.js';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req) {
  let tempDir = '';
  try {
    const form = await req.formData();
    const image = form.get('image');
    if (!image || typeof image.arrayBuffer !== 'function') {
      return NextResponse.json({ error: 'multipart/form-data 缺少 image 文件' }, { status: 400 });
    }
    tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ic-tela-edit-'));
    const imagePath = path.join(tempDir, 'input' + (path.extname(image.name || '') || '.png'));
    await fs.promises.writeFile(imagePath, Buffer.from(await image.arrayBuffer()));
    let maskPath = '';
    const mask = form.get('mask');
    if (mask && typeof mask.arrayBuffer === 'function') {
      maskPath = path.join(tempDir, 'mask' + (path.extname(mask.name || '') || '.png'));
      await fs.promises.writeFile(maskPath, Buffer.from(await mask.arrayBuffer()));
    }
    const options = form.getAll('options').map(String);
    const payload = {
      imagePath,
      maskPath,
      filename: path.basename(imagePath),
      prompt: String(form.get('prompt') || ''),
      size: form.get('size') || undefined,
      seed: form.get('seed') || undefined,
      model: form.get('model') || undefined,
      output_format: form.get('output_format') || undefined,
      response_format: form.get('response_format') || undefined,
      options,
    };
    return NextResponse.json(await editTelaImage(loadConfig().tela || {}, payload));
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: error.status || 502 });
  } finally {
    if (tempDir) await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}
