// Almacenamiento de archivos (fotos, firmas y actas).
// Hoy guarda en disco ("local"). Para Cloudflare R2 se agrega otro driver con la misma interfaz:
//   save(buffer, { folder, ext, contentType }) -> url pública
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';

const uploadRoot = path.resolve(config.uploadDir);

const localDriver = {
  async save(buffer, { folder = 'misc', ext = 'bin' } = {}) {
    const safeFolder = folder.replace(/[^a-z0-9/_-]/gi, '');
    const dir = path.join(uploadRoot, safeFolder);
    await fs.mkdir(dir, { recursive: true });
    const name = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
    await fs.writeFile(path.join(dir, name), buffer);
    return `${config.publicUrl}/uploads/${safeFolder}/${name}`;
  },
  // Devuelve la ruta local de una URL guardada por este driver (para incrustar imágenes en el PDF)
  localPath(url) {
    const prefix = `${config.publicUrl}/uploads/`;
    if (!url?.startsWith(prefix)) return null;
    const p = path.resolve(uploadRoot, url.slice(prefix.length));
    return p.startsWith(uploadRoot) ? p : null;
  },
};

const drivers = { local: localDriver };

export const storage = drivers[config.storageDriver] || localDriver;
export const UPLOAD_ROOT = uploadRoot;

// Convierte una imagen data:URL (p. ej. la firma dibujada) en buffer
export function dataUrlToBuffer(dataUrl) {
  const m = /^data:(image\/(png|jpeg|webp));base64,(.+)$/.exec(dataUrl || '');
  if (!m) return null;
  return { buffer: Buffer.from(m[3], 'base64'), ext: m[2] === 'jpeg' ? 'jpg' : m[2], contentType: m[1] };
}
