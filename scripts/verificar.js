// Verifica las integraciones configuradas en .env sin mostrar claves:
//   MongoDB · correo (SMTP) · almacenamiento (local o Cloudflare R2)
// Ejecuta: npm run verificar
import mongoose from 'mongoose';
import { config } from '../src/config.js';

const ok = (m) => console.log(`  ✔ ${m}`);
const fail = (m, e) => console.log(`  ✘ ${m}: ${e?.message || e}`);
let errores = 0;

console.log('MongoDB');
try {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 });
  const db = mongoose.connection.db;
  const cols = await db.listCollections().toArray();
  ok(`conectado a la base «${db.databaseName}» (${cols.length} colecciones${cols.length ? ': ' + cols.map((c) => c.name).join(', ') : ''})`);
} catch (e) { errores++; fail('no se pudo conectar', e); }

console.log('Correo');
try {
  const { verificarCorreo } = await import('../src/services/mailer.js');
  const r = await verificarCorreo();
  if (r.ok) ok(`servidor SMTP ${config.smtp.host}:${config.smtp.port} aceptó las credenciales (remitente: ${config.smtp.from})`);
  else { errores++; fail('no configurado', r.motivo); }
} catch (e) { errores++; fail('el servidor rechazó la conexión', e); }

console.log(`Almacenamiento (${config.storageDriver})`);
try {
  const { storage } = await import('../src/services/storage.js');
  const contenido = Buffer.from(`prueba ${new Date().toISOString()}`);
  const url = await storage.save(contenido, { folder: 'pruebas', ext: 'txt', contentType: 'text/plain' });
  ok('archivo de prueba subido');
  const leido = await storage.read(url);
  if (leido?.equals(contenido)) ok('archivo leído desde el almacenamiento');
  else { errores++; fail('lectura', 'el contenido no coincide'); }
  const pub = await fetch(url);
  if (pub.ok && Buffer.from(await pub.arrayBuffer()).equals(contenido)) ok('archivo visible en la URL pública');
  else { errores++; fail('URL pública', `respuesta HTTP ${pub.status}`); }
  await storage.remove(url);
  ok('archivo de prueba eliminado');
} catch (e) { errores++; fail('error de almacenamiento', e); }

await mongoose.disconnect().catch(() => {});
console.log(errores ? `\n${errores} problema(s) encontrado(s).` : '\nTodo funciona.');
process.exit(errores ? 1 : 0);
