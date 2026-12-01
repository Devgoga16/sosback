import { Router } from 'express';
import multer from 'multer';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { badRequest } from '../lib/http.js';
import { storage } from '../services/storage.js';
import { buscarPorPlaca } from '../services/placa.js';
import { buscarLugares, detalleLugar, proveedorLugares } from '../services/lugares.js';

const r = Router();

// Subida de fotos (inspección). Máx. 8 MB por imagen.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(jpeg|png|webp|heic|heif)$/.test(file.mimetype)),
});

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif' };

r.post('/uploads', requireAuth, upload.single('archivo'), async (req, res) => {
  if (!req.file) throw badRequest('Sube una imagen (JPG, PNG o WEBP)');
  const url = await storage.save(req.file.buffer, { folder: 'fotos', ext: EXT[req.file.mimetype] || 'jpg', contentType: req.file.mimetype });
  res.status(201).json({ url });
});

// Buscador de direcciones (Google Places, Geoapify u OpenStreetMap según la clave configurada)
r.get('/lugares/buscar', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    res.json({ proveedor: proveedorLugares(), items: await buscarLugares(req.query.q, req.query.sesion) });
  } catch (err) {
    console.warn('[lugares]', err.message);
    res.json({ proveedor: proveedorLugares(), items: [], error: 'No se pudo buscar la dirección' });
  }
});

r.get('/lugares/detalle/:id', requireAuth, requireRole('admin'), async (req, res) => {
  const d = await detalleLugar(req.params.id, req.query.sesion);
  if (!d) throw badRequest('Lugar no encontrado');
  res.json(d);
});

// Autocompletar por placa (historial interno y, si se configura, proveedor externo)
r.get('/vehiculos/placa/:placa', requireAuth, requireRole('admin'), async (req, res) => {
  const data = await buscarPorPlaca(req.params.placa);
  res.json({ encontrado: Boolean(data), ...(data || {}) });
});

export default r;
