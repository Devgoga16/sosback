import { Router } from 'express';
import mongoose from 'mongoose';
import { Servicio, ESTADOS, ESTADOS_ACTIVOS } from '../models/Servicio.js';
import { User } from '../models/User.js';
import { siguienteNumero } from '../models/Counter.js';
import { normalizarPlaca } from '../models/Vehiculo.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { badRequest, conflict, forbidden, notFound, req as campo } from '../lib/http.js';
import { recordarVehiculo } from '../services/placa.js';
import { storage, dataUrlToBuffer } from '../services/storage.js';
import { generarActa, numeroTexto } from '../services/acta.js';
import { enviarCorreo } from '../services/mailer.js';

const r = Router();
r.use(requireAuth);

const POPULATE = { path: 'conductor', select: 'nombre telefono email' };

// ---------- helpers ----------
async function cargar(id) {
  if (!mongoose.isValidObjectId(id)) throw notFound('Servicio no encontrado');
  const s = await Servicio.findById(id).populate(POPULATE);
  if (!s) throw notFound('Servicio no encontrado');
  return s;
}

function puedeVer(user, s) {
  if (user.rol === 'admin') return true;
  return s.conductor && String(s.conductor._id || s.conductor) === String(user._id);
}

// ¿El conductor ya tiene otro servicio activo que se cruce con este horario?
export async function buscarCruce({ conductorId, inicio, duracionMin, excluirId }) {
  const ini = new Date(inicio);
  const fin = new Date(ini.getTime() + duracionMin * 60000);
  const candidatos = await Servicio.find({
    conductor: conductorId,
    estado: { $in: ESTADOS_ACTIVOS },
    _id: excluirId ? { $ne: excluirId } : { $exists: true },
    programadoPara: { $lt: fin, $gt: new Date(ini.getTime() - 24 * 3600000) },
  }).select('numero programadoPara duracionMin');
  return candidatos.find((s) => {
    const sIni = s.programadoPara.getTime();
    const sFin = sIni + (s.duracionMin || 120) * 60000;
    return sIni < fin.getTime() && sFin > ini.getTime();
  }) || null;
}

async function validarConductor(conductorId) {
  if (!conductorId) return null;
  if (!mongoose.isValidObjectId(conductorId)) throw badRequest('Conductor inválido');
  const c = await User.findOne({ _id: conductorId, rol: 'conductor', activo: true });
  if (!c) throw badRequest('El conductor no existe o está inactivo');
  return c;
}

function leerInspeccion(body) {
  const i = body?.inspeccion || body || {};
  if (!['bajo', 'medio', 'alto'].includes(i.combustible)) throw badRequest('Indica el nivel de combustible');
  const danos = Array.isArray(i.danos) ? i.danos.slice(0, 30).map((d) => ({
    x: Math.min(1, Math.max(0, Number(d.x) || 0)),
    y: Math.min(1, Math.max(0, Number(d.y) || 0)),
    nota: String(d.nota || '').slice(0, 200),
  })) : [];
  const fotos = Array.isArray(i.fotos) ? i.fotos.filter((u) => typeof u === 'string').slice(0, 20) : [];
  return {
    fecha: new Date(),
    combustible: i.combustible,
    danos,
    fotos,
    lunasPolarizadas: Boolean(i.lunasPolarizadas),
    observaciones: String(i.observaciones || '').slice(0, 1000),
  };
}

// Genera el acta, la guarda y la envía al correo del cliente (si tiene)
async function emitirActa(s) {
  try {
    const pdf = await generarActa(s);
    s.acta.url = await storage.save(pdf, { folder: 'actas', ext: 'pdf', contentType: 'application/pdf' });
    s.acta.error = '';
    if (s.cliente.correo) {
      const r2 = await enviarCorreo({
        to: s.cliente.correo,
        subject: `Conformidad de servicio ${numeroTexto(s.numero)} · SOS Conductores`,
        text: `Hola ${s.cliente.nombre},\n\nGracias por confiar en SOS Conductores. Adjuntamos el acta de conformidad de tu servicio ${numeroTexto(s.numero)}.\n\nSOS Conductores`,
        attachments: [{ filename: `acta-${String(s.numero).padStart(4, '0')}.pdf`, content: pdf }],
      });
      if (r2.enviado) { s.acta.enviadaA = s.cliente.correo; s.acta.enviadaEn = new Date(); }
      else s.acta.error = r2.motivo || '';
    }
  } catch (err) {
    console.error('[acta] error:', err);
    s.acta.error = err.message;
  }
  await s.save();
}

// ---------- conductor ----------
r.get('/mios', requireRole('conductor'), async (req, res) => {
  const filtro = { conductor: req.user._id };
  if (req.query.historial === '1') filtro.estado = { $in: ['finalizado', 'conforme', 'con_observaciones'] };
  else filtro.estado = { $in: ['asignado', 'en_curso', 'finalizado'] };
  const list = await Servicio.find(filtro).sort({ programadoPara: req.query.historial === '1' ? -1 : 1 }).limit(100).populate(POPULATE);
  res.json(list);
});

r.post('/:id/iniciar', requireRole('conductor'), async (req, res) => {
  const s = await cargar(req.params.id);
  if (!puedeVer(req.user, s)) throw forbidden();
  if (s.estado !== 'asignado') throw conflict('Este servicio no se puede iniciar en su estado actual');
  s.inicio = { fecha: new Date(), inspeccion: leerInspeccion(req.body) };
  s.estado = 'en_curso';
  await s.save();
  res.json(s);
});

r.post('/:id/finalizar', requireRole('conductor'), async (req, res) => {
  const s = await cargar(req.params.id);
  if (!puedeVer(req.user, s)) throw forbidden();
  if (s.estado !== 'en_curso') throw conflict('Solo se puede finalizar un servicio en curso');
  s.fin = { fecha: new Date(), inspeccion: leerInspeccion(req.body) };
  s.estado = 'finalizado';
  await s.save();
  res.json(s);
});

r.post('/:id/conformidad', requireRole('conductor'), async (req, res) => {
  const s = await cargar(req.params.id);
  if (!puedeVer(req.user, s)) throw forbidden();
  if (s.estado !== 'finalizado') throw conflict('La conformidad se registra al finalizar el servicio');
  const b = req.body || {};
  const calificacion = Number(b.calificacion);
  if (!(calificacion >= 1 && calificacion <= 5)) throw badRequest('La calificación debe ser de 1 a 5');
  if (typeof b.recomienda !== 'boolean') throw badRequest('Indica si recomendaría el servicio');
  const nombre = campo(b, 'nombre', 'nombre del cliente');
  const dni = campo(b, 'dni', 'DNI');
  if (!/^\d{8}$/.test(dni) && !/^[A-Z0-9]{8,12}$/i.test(dni)) throw badRequest('DNI inválido');
  const img = dataUrlToBuffer(b.firma);
  if (!img || img.buffer.length < 200) throw badRequest('Falta la firma del cliente');
  if (img.buffer.length > 2_000_000) throw badRequest('La firma es demasiado grande');
  const firmaUrl = await storage.save(img.buffer, { folder: 'firmas', ext: img.ext, contentType: img.contentType });

  s.conformidad = { fecha: new Date(), calificacion, recomienda: b.recomienda, comentarios: String(b.comentarios || '').slice(0, 1000), nombre, dni, firmaUrl };
  // «Con observaciones» si la nota es baja o no lo recomendaría
  s.estado = calificacion <= 3 || !b.recomienda ? 'con_observaciones' : 'conforme';
  await s.save();
  await emitirActa(s);
  res.json(s);
});

// ---------- compartido ----------
r.get('/:id/acta', async (req, res) => {
  const s = await cargar(req.params.id);
  if (!puedeVer(req.user, s)) throw forbidden();
  const pdf = await generarActa(s);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="acta-${String(s.numero).padStart(4, '0')}.pdf"`);
  res.send(pdf);
});

r.get('/:id', async (req, res) => {
  const s = await cargar(req.params.id);
  if (!puedeVer(req.user, s)) throw forbidden();
  res.json(s);
});

// ---------- administrador ----------
r.get('/', requireRole('admin'), async (req, res) => {
  const f = {};
  if (req.query.estado && ESTADOS.includes(req.query.estado)) f.estado = req.query.estado;
  if (req.query.conductor && mongoose.isValidObjectId(req.query.conductor)) f.conductor = req.query.conductor;
  if (req.query.desde || req.query.hasta) {
    f.programadoPara = {};
    if (req.query.desde) f.programadoPara.$gte = new Date(req.query.desde);
    if (req.query.hasta) f.programadoPara.$lte = new Date(req.query.hasta);
  }
  const q = String(req.query.q || '').trim();
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const or = [{ 'cliente.nombre': rx }, { 'vehiculo.placa': new RegExp(normalizarPlaca(q) || rx.source, 'i') }];
    if (/^\d+$/.test(q)) or.push({ numero: Number(q) });
    f.$or = or;
  }
  const list = await Servicio.find(f).sort({ programadoPara: -1 }).limit(200).populate(POPULATE);
  const conteo = await Servicio.aggregate([{ $group: { _id: '$estado', n: { $sum: 1 } } }]);
  res.json({ items: list, conteo: Object.fromEntries(conteo.map((c) => [c._id, c.n])) });
});

r.get('/agenda/disponibilidad', requireRole('admin'), async (req, res) => {
  const { conductor, fecha } = req.query;
  if (!conductor || !fecha) throw badRequest('Indica conductor y fecha');
  const cruce = await buscarCruce({ conductorId: conductor, inicio: fecha, duracionMin: Number(req.query.duracion) || 120, excluirId: req.query.excluir });
  res.json({ libre: !cruce, cruce: cruce ? { id: cruce._id, numero: cruce.numero, programadoPara: cruce.programadoPara } : null });
});

r.post('/', requireRole('admin'), async (req, res) => {
  const b = req.body || {};
  const placa = normalizarPlaca(campo(b.vehiculo || {}, 'placa', 'placa'));
  if (placa.length < 5) throw badRequest('Placa inválida');
  const programadoPara = new Date(campo(b, 'programadoPara', 'fecha y hora programada'));
  if (Number.isNaN(programadoPara.getTime())) throw badRequest('Fecha y hora inválidas');
  const duracionMin = Math.max(15, Number(b.duracionMin) || 120);
  const conductor = await validarConductor(b.conductor);
  if (conductor) {
    const cruce = await buscarCruce({ conductorId: conductor._id, inicio: programadoPara, duracionMin });
    if (cruce) throw conflict(`El conductor ya tiene el servicio ${numeroTexto(cruce.numero)} en ese horario`);
  }
  const cliente = {
    nombre: campo(b.cliente || {}, 'nombre', 'nombre del cliente'),
    correo: String(b.cliente?.correo || '').trim(),
    telefono: String(b.cliente?.telefono || '').trim(),
  };
  if (cliente.correo && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cliente.correo)) throw badRequest('Correo del cliente inválido');
  const vehiculo = { placa, marca: b.vehiculo?.marca || '', modelo: b.vehiculo?.modelo || '', color: b.vehiculo?.color || '' };

  const s = await Servicio.create({
    numero: await siguienteNumero('servicio'),
    cliente,
    vehiculo,
    programadoPara,
    duracionMin,
    origen: campo(b, 'origen', 'lugar de origen'),
    destino: campo(b, 'destino', 'lugar de destino'),
    notas: String(b.notas || ''),
    conductor: conductor?._id || null,
    estado: conductor ? 'asignado' : 'programado',
    creadoPor: req.user._id,
  });
  await recordarVehiculo(vehiculo, cliente);
  res.status(201).json(await s.populate(POPULATE));
});

r.patch('/:id', requireRole('admin'), async (req, res) => {
  const s = await cargar(req.params.id);
  if (!['programado', 'asignado'].includes(s.estado)) throw conflict('Solo se pueden editar servicios que aún no inician');
  const b = req.body || {};
  if (b.cliente) for (const k of ['nombre', 'correo', 'telefono']) if (typeof b.cliente[k] === 'string') s.cliente[k] = b.cliente[k].trim();
  if (b.vehiculo) {
    for (const k of ['marca', 'modelo', 'color']) if (typeof b.vehiculo[k] === 'string') s.vehiculo[k] = b.vehiculo[k].trim();
    if (b.vehiculo.placa) s.vehiculo.placa = normalizarPlaca(b.vehiculo.placa);
  }
  for (const k of ['origen', 'destino', 'notas']) if (typeof b[k] === 'string') s[k] = b[k].trim();
  if (b.programadoPara) s.programadoPara = new Date(b.programadoPara);
  if (b.duracionMin) s.duracionMin = Math.max(15, Number(b.duracionMin));
  if ('conductor' in b) {
    const c = await validarConductor(b.conductor);
    s.conductor = c?._id || null;
    s.estado = c ? 'asignado' : 'programado';
  }
  if (s.conductor) {
    const cruce = await buscarCruce({ conductorId: s.conductor._id || s.conductor, inicio: s.programadoPara, duracionMin: s.duracionMin, excluirId: s._id });
    if (cruce) throw conflict(`El conductor ya tiene el servicio ${numeroTexto(cruce.numero)} en ese horario`);
  }
  await s.save();
  await recordarVehiculo(s.vehiculo, s.cliente);
  res.json(await s.populate(POPULATE));
});

r.post('/:id/cancelar', requireRole('admin'), async (req, res) => {
  const s = await cargar(req.params.id);
  if (!['programado', 'asignado'].includes(s.estado)) throw conflict('Solo se pueden cancelar servicios que aún no inician');
  s.estado = 'cancelado';
  s.canceladoMotivo = String(req.body?.motivo || '');
  await s.save();
  res.json(s);
});

r.post('/:id/acta/enviar', requireRole('admin'), async (req, res) => {
  const s = await cargar(req.params.id);
  if (!s.conformidad) throw conflict('El servicio aún no tiene conformidad');
  if (req.body?.correo) s.cliente.correo = String(req.body.correo).trim();
  if (!s.cliente.correo) throw badRequest('El cliente no tiene correo');
  await emitirActa(s);
  res.json(s);
});

export default r;
