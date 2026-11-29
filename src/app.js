import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { config } from './config.js';
import { HttpError } from './lib/http.js';
import { UPLOAD_ROOT } from './services/storage.js';
import authRoutes from './routes/auth.js';
import conductoresRoutes from './routes/conductores.js';
import serviciosRoutes from './routes/servicios.js';
import otrosRoutes from './routes/otros.js';
import notificacionesRoutes from './routes/notificaciones.js';

export function crearApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: config.corsOrigin }));
  // La firma llega como imagen base64: se permite un body algo mayor
  app.use(express.json({ limit: '3mb' }));

  app.get('/api/salud', (_req, res) => res.json({ ok: true }));
  app.use('/uploads', express.static(UPLOAD_ROOT, { maxAge: '7d', fallthrough: false }));

  app.use('/api/auth', authRoutes);
  app.use('/api/conductores', conductoresRoutes);
  app.use('/api/servicios', serviciosRoutes);
  app.use('/api/notificaciones', notificacionesRoutes);
  app.use('/api', otrosRoutes);

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));

  // Manejador central de errores
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, details: err.details });
    if (err instanceof multer.MulterError) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'La imagen supera 8 MB' : err.message });
    if (err?.name === 'ValidationError') return res.status(400).json({ error: 'Datos inválidos', details: err.message });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Archivo demasiado grande' });
    if (err?.status === 404 && err?.expose) return res.status(404).json({ error: 'Archivo no encontrado' });
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor' });
  });
  return app;
}
