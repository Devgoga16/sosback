// Crea los usuarios iniciales para desarrollo local: 1 administrador y 2 conductores.
// Las contraseñas se leen de .env (SEED_*). Ejecuta: npm run seed
import mongoose from 'mongoose';
import { connectDb } from '../src/db.js';
import { User } from '../src/models/User.js';

const env = process.env;
const adminEmail = env.SEED_ADMIN_EMAIL || 'admin@sos.local';
const adminPass = env.SEED_ADMIN_PASSWORD;
const condPass = env.SEED_CONDUCTOR_PASSWORD;

if (!adminPass || !condPass) {
  console.error('Define SEED_ADMIN_PASSWORD y SEED_CONDUCTOR_PASSWORD en .env');
  process.exit(1);
}

await connectDb();

async function crear({ nombre, email, rol, password, telefono = '' }) {
  if (await User.exists({ email })) {
    console.log(`= ya existe: ${email}`);
    return;
  }
  const u = new User({ nombre, email, rol, telefono });
  await u.setPassword(password);
  await u.save();
  console.log(`+ creado ${rol}: ${email}`);
}

await crear({ nombre: 'Administrador SOS', email: adminEmail, rol: 'admin', password: adminPass });
await crear({ nombre: 'Luis Pérez', email: 'luis@sos.local', rol: 'conductor', password: condPass, telefono: '900000001' });
await crear({ nombre: 'Jorge Mendoza', email: 'jorge@sos.local', rol: 'conductor', password: condPass, telefono: '900000002' });

await mongoose.disconnect();
