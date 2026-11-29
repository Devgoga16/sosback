import { Router } from 'express';
import mongoose from 'mongoose';
import { Notificacion } from '../models/Notificacion.js';
import { requireAuth } from '../middleware/auth.js';

const r = Router();
r.use(requireAuth);

// Lista de avisos del usuario + cantidad sin leer
r.get('/', async (req, res) => {
  const limit = Math.min(50, Number(req.query.limit) || 30);
  const [items, noLeidas] = await Promise.all([
    Notificacion.find({ usuario: req.user._id }).sort({ createdAt: -1 }).limit(limit),
    Notificacion.countDocuments({ usuario: req.user._id, leida: false }),
  ]);
  res.json({ items, noLeidas });
});

r.get('/conteo', async (req, res) => {
  res.json({ noLeidas: await Notificacion.countDocuments({ usuario: req.user._id, leida: false }) });
});

// Marca como leídas: { ids: [...] } o todas si no se envían ids
r.post('/leer', async (req, res) => {
  const f = { usuario: req.user._id, leida: false };
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id) => mongoose.isValidObjectId(id)) : null;
  if (ids?.length) f._id = { $in: ids };
  const r2 = await Notificacion.updateMany(f, { $set: { leida: true } });
  res.json({ marcadas: r2.modifiedCount });
});

export default r;
