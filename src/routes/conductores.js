import { Router } from 'express';
import { User } from '../models/User.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { badRequest, conflict, notFound, req as campo } from '../lib/http.js';

const r = Router();
r.use(requireAuth, requireRole('admin'));

r.get('/', async (_req, res) => {
  const list = await User.find({ rol: 'conductor' }).sort({ nombre: 1 });
  res.json(list.map((u) => u.toPublic()));
});

r.post('/', async (req, res) => {
  const nombre = campo(req.body, 'nombre', 'nombre');
  const email = campo(req.body, 'email', 'correo').toLowerCase();
  const password = String(req.body.password || '');
  if (password.length < 8) throw badRequest('La contraseña debe tener al menos 8 caracteres');
  if (await User.exists({ email })) throw conflict('Ya existe un usuario con ese correo');
  const u = new User({ nombre, email, telefono: req.body.telefono || '', dni: req.body.dni || '', rol: 'conductor' });
  await u.setPassword(password);
  await u.save();
  res.status(201).json(u.toPublic());
});

r.patch('/:id', async (req, res) => {
  const u = await User.findOne({ _id: req.params.id, rol: 'conductor' });
  if (!u) throw notFound('Conductor no encontrado');
  for (const k of ['nombre', 'telefono', 'dni']) if (typeof req.body[k] === 'string') u[k] = req.body[k].trim();
  if (typeof req.body.activo === 'boolean') u.activo = req.body.activo;
  if (req.body.password) {
    if (String(req.body.password).length < 8) throw badRequest('La contraseña debe tener al menos 8 caracteres');
    await u.setPassword(String(req.body.password));
  }
  await u.save();
  res.json(u.toPublic());
});

export default r;
