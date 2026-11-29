import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { User } from '../models/User.js';
import { forbidden, unauthorized } from '../lib/http.js';

export function firmarToken(user) {
  return jwt.sign({ sub: user._id.toString(), rol: user.rol }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });
}

export async function requireAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw unauthorized();
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    throw unauthorized('Sesión vencida o inválida');
  }
  const user = await User.findById(payload.sub);
  if (!user || !user.activo) throw unauthorized('Usuario no disponible');
  req.user = user;
  next();
}

export const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user || !roles.includes(req.user.rol)) throw forbidden();
  next();
};
