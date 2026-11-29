// Genera datos de demostración (servicios en todos los estados, calificaciones y comentarios).
// Por seguridad solo corre contra una base local. Uso: npm run demo
// ⚠ Borra los servicios y vehículos existentes de ESA base local antes de crear los de ejemplo.
import fs from 'node:fs';
import mongoose from 'mongoose';
import { config } from '../src/config.js';
import { User } from '../src/models/User.js';
import { Servicio } from '../src/models/Servicio.js';
import { Vehiculo } from '../src/models/Vehiculo.js';
import { storage } from '../src/services/storage.js';

if (!/127\.0\.0\.1|localhost/.test(config.mongoUri)) {
  console.error('Por seguridad, `npm run demo` solo funciona con una base local (MONGODB_URI con localhost o 127.0.0.1).');
  process.exit(1);
}

await mongoose.connect(config.mongoUri);
const pass = process.env.SEED_CONDUCTOR_PASSWORD || 'Conductor2026!';

async function conductor(nombre, email, telefono) {
  let u = await User.findOne({ email });
  if (!u) { u = new User({ nombre, email, telefono, rol: 'conductor' }); await u.setPassword(pass); await u.save(); }
  return u;
}
const admin = await User.findOne({ rol: 'admin' });
const cs = [
  await conductor('Luis Pérez', 'luis@sos.local', '900000001'),
  await conductor('Jorge Mendoza', 'jorge@sos.local', '900000002'),
  await conductor('Carla Ríos', 'carla@sos.local', '900000003'),
  await conductor('Miguel Torres', 'miguel@sos.local', '900000004'),
];

await Servicio.deleteMany({});
await Vehiculo.deleteMany({});
await mongoose.connection.db.collection('counters').deleteMany({ _id: 'servicio' });

const firmaUrl = await storage.save(fs.readFileSync(new URL('../assets/logo.png', import.meta.url)), { folder: 'firmas', ext: 'png', contentType: 'image/png' });

const clientes = [
  ['Ana Torres', 'BCD456', 'Kia', 'Rio', 'Blanco'], ['Carlos Ramírez', 'ABC123', 'Toyota', 'Yaris', 'Gris'],
  ['María Quispe', 'XYZ321', 'Hyundai', 'Accent', 'Rojo'], ['Pedro Salas', 'QWE654', 'Mazda', '3', 'Azul'],
  ['Lucía Fernández', 'DEF202', 'Nissan', 'Sentra', 'Negro'], ['Diego Huamán', 'GHJ808', 'Chevrolet', 'Onix', 'Plata'],
  ['Valeria Campos', 'KLM909', 'Suzuki', 'Swift', 'Blanco'], ['Renzo Gutiérrez', 'NOP111', 'Volkswagen', 'Golf', 'Gris'],
  ['Sofía Paredes', 'RST222', 'Honda', 'Civic', 'Negro'], ['Andrés Vega', 'UVW333', 'Toyota', 'Corolla', 'Plata'],
];
const lugares = ['Miraflores', 'San Isidro', 'Santiago de Surco', 'Barranco', 'La Molina', 'San Borja', 'Jesús María', 'Magdalena', 'Lince', 'San Miguel'];
const comentarios = [
  [5, true, 'Muy puntual y amable. Llegué tranquilo a casa.'], [5, true, 'Excelente servicio, el conductor muy profesional.'],
  [4, true, 'Todo bien, solo demoró unos minutos en llegar.'], [5, true, ''], [3, false, 'Llegó 25 minutos tarde.'],
  [5, true, 'Lo recomiendo, muy seguro.'], [4, true, ''], [2, false, 'No respetó la ruta que le indiqué.'], [5, true, 'Gracias por cuidar mi auto.'],
];

const H = 3600000;
const hoyLima = (() => { const n = new Date(Date.now() - 5 * H); return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate(), 5); })();
const at = (dias, hora) => new Date(hoyLima + dias * 24 * H + hora * H);
const insp = (fecha, combustible, danos = []) => ({ fecha, combustible, danos, fotos: [], lunasPolarizadas: Math.random() > 0.5, observaciones: '' });

let numero = 0;
async function crear(dias, hora, estado, ci, cliIdx, extra = {}) {
  const [nombre, placa, marca, modelo, color] = clientes[cliIdx % clientes.length];
  const prog = at(dias, hora);
  const doc = {
    numero: ++numero,
    cliente: { nombre, correo: '', telefono: `9${String(10000000 + cliIdx * 1234567).slice(0, 8)}` },
    vehiculo: { placa, marca, modelo, color },
    programadoPara: prog, duracionMin: 120,
    origen: lugares[cliIdx % lugares.length], destino: lugares[(cliIdx + 3) % lugares.length],
    conductor: ci === null ? null : cs[ci]._id, estado, creadoPor: admin?._id,
    asignadoEn: ci === null ? null : new Date(prog.getTime() - 20 * H),
    createdAt: new Date(prog.getTime() - 24 * H),
  };
  if (['en_curso', 'finalizado', 'conforme', 'con_observaciones'].includes(estado)) {
    doc.inicio = { fecha: new Date(prog.getTime() + 5 * 60000), inspeccion: insp(prog, 'alto', cliIdx % 3 === 0 ? [{ x: 0.3, y: 0.1, nota: 'Rayón en parachoques' }] : []) };
  }
  if (['finalizado', 'conforme', 'con_observaciones'].includes(estado)) {
    doc.fin = { fecha: new Date(prog.getTime() + 75 * 60000), inspeccion: insp(prog, 'medio', doc.inicio.inspeccion.danos) };
  }
  if (['conforme', 'con_observaciones'].includes(estado)) {
    const [c, r, t] = extra.comentario || comentarios[cliIdx % comentarios.length];
    doc.conformidad = { fecha: new Date(prog.getTime() + 80 * 60000), calificacion: c, recomienda: r, comentarios: t, nombre, dni: '12345678', firmaUrl };
    doc.estado = c <= 3 || !r ? 'con_observaciones' : 'conforme';
  }
  return Servicio.create(doc);
}

// Últimos 6 días: servicios cerrados con calificaciones
let k = 0;
for (let d = -6; d <= -1; d++) {
  for (let i = 0; i < 2 + (k % 3); i++, k++) await crear(d, 9 + i * 3, 'conforme', k % 4, k, { comentario: comentarios[k % comentarios.length] });
}
// Hoy: un servicio en cada etapa
await crear(0, 7, 'conforme', 0, 1, { comentario: comentarios[0] });
await crear(0, 9, 'con_observaciones', 1, 3, { comentario: comentarios[4] });
await crear(0, 10.5, 'finalizado', 2, 4);
await crear(0, 11, 'en_curso', 0, 5);
await crear(0, 12, 'en_curso', 3, 6);
await crear(0, 15, 'asignado', 1, 7);
await crear(0, 18, 'asignado', 2, 8);
await crear(0, 21, 'programado', null, 9);
// Próximos días
await crear(1, 10, 'asignado', 3, 2);
await crear(1, 20, 'programado', null, 0);
await crear(2, 9, 'asignado', 0, 4);

await mongoose.connection.db.collection('counters').updateOne({ _id: 'servicio' }, { $set: { seq: numero } }, { upsert: true });
for (const [nombre, placa, marca, modelo, color] of clientes) {
  await Vehiculo.updateOne({ placa }, { $set: { placa, marca, modelo, color, ultimoCliente: { nombre, correo: '', telefono: '' } } }, { upsert: true });
}
console.log(`Datos de demostración creados: ${numero} servicios y ${cs.length} conductores.`);
await mongoose.disconnect();
