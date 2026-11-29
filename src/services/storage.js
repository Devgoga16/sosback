// Almacenamiento de archivos (fotos, firmas y actas).
// Drivers disponibles (STORAGE_DRIVER):
//   - "local": guarda en la carpeta UPLOAD_DIR y los sirve en /uploads (desarrollo)
//   - "r2":    Cloudflare R2 (compatible con S3), servido desde R2_PUBLIC_BASE_URL
// Interfaz común:
//   save(buffer, { folder, ext, contentType }) -> URL pública
//   read(url) -> Buffer | null   (para incrustar la firma en el PDF)
//   remove(url) -> void
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { config } from '../config.js';

const uploadRoot = path.resolve(config.uploadDir);

// Nombre de archivo impredecible (128 bits): las URLs no se pueden adivinar
function nuevoNombre(folder, ext) {
  const safeFolder = String(folder || 'misc').replace(/[^a-z0-9/_-]/gi, '');
  const fecha = new Date().toISOString().slice(0, 7); // AAAA-MM
  return `${safeFolder}/${fecha}/${crypto.randomBytes(16).toString('hex')}.${ext || 'bin'}`;
}

const localDriver = {
  nombre: 'local',
  async save(buffer, { folder, ext } = {}) {
    const key = nuevoNombre(folder, ext);
    const file = path.join(uploadRoot, key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, buffer);
    return `${config.publicUrl}/uploads/${key}`;
  },
  keyFromUrl(url) {
    const prefix = `${config.publicUrl}/uploads/`;
    return url?.startsWith(prefix) ? url.slice(prefix.length) : null;
  },
  async read(url) {
    const key = this.keyFromUrl(url);
    if (!key) return null;
    const p = path.resolve(uploadRoot, key);
    if (!p.startsWith(uploadRoot)) return null;
    try { return await fs.readFile(p); } catch { return null; }
  },
  async remove(url) {
    const key = this.keyFromUrl(url);
    if (!key) return;
    const p = path.resolve(uploadRoot, key);
    if (p.startsWith(uploadRoot)) await fs.rm(p, { force: true });
  },
};

function crearR2Driver() {
  const { accountId, accessKeyId, secretAccessKey, bucket, publicBaseUrl } = config.r2;
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicBaseUrl) {
    throw new Error('Faltan variables de Cloudflare R2 (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_BASE_URL)');
  }
  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });
  return {
    nombre: 'r2',
    client,
    async save(buffer, { folder, ext, contentType } = {}) {
      const key = nuevoNombre(folder, ext);
      await client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: buffer,
        ContentType: contentType || 'application/octet-stream',
        CacheControl: 'public, max-age=31536000, immutable',
      }));
      return `${publicBaseUrl}/${key}`;
    },
    keyFromUrl(url) {
      return url?.startsWith(`${publicBaseUrl}/`) ? url.slice(publicBaseUrl.length + 1) : null;
    },
    async read(url) {
      const key = this.keyFromUrl(url);
      if (!key) return null;
      try {
        const r = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        return Buffer.from(await r.Body.transformToByteArray());
      } catch { return null; }
    },
    async remove(url) {
      const key = this.keyFromUrl(url);
      if (key) await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}

export const storage = config.storageDriver === 'r2' ? crearR2Driver() : localDriver;
export const UPLOAD_ROOT = uploadRoot;

// Convierte una imagen data:URL (p. ej. la firma dibujada) en buffer
export function dataUrlToBuffer(dataUrl) {
  const m = /^data:(image\/(png|jpeg|webp));base64,(.+)$/.exec(dataUrl || '');
  if (!m) return null;
  return { buffer: Buffer.from(m[3], 'base64'), ext: m[2] === 'jpeg' ? 'jpg' : m[2], contentType: m[1] };
}
