import { Router } from 'express';
import { User } from '../models/User.js';
import { firmarToken, requireAuth } from '../middleware/auth.js';
import { badRequest, unauthorized } from '../lib/http.js';

const r = Router();

r.post('/login', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!email || !password) throw badRequest('Ingresa tu correo y contraseña');
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user || !user.activo || !(await user.checkPassword(password))) {
    throw unauthorized('Correo o contraseña incorrectos');
  }
  res.json({ token: firmarToken(user), user: user.toPublic() });
});

r.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user.toPublic() });
});

export default r;
