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
import { avisos } from '../services/notificaciones.js';

// Lee { lat, lng, placeId } enviado por el buscador de direcciones (o null)
function leerUbicacion(u) {
  if (!u || typeof u !== 'object') return null;
  const lat = Number(u.lat), lng = Number(u.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng, placeId: String(u.placeId || '').slice(0, 300) };
}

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
  avisos.iniciado(s);
  res.json(s);
});

r.post('/:id/finalizar', requireRole('conductor'), async (req, res) => {
  const s = await cargar(req.params.id);
  if (!puedeVer(req.user, s)) throw forbidden();
  if (s.estado !== 'en_curso') throw conflict('Solo se puede finalizar un servicio en curso');
  s.fin = { fecha: new Date(), inspeccion: leerInspeccion(req.body) };
  s.estado = 'finalizado';
  await s.save();
  avisos.finalizado(s);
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
  avisos.conformidad(s);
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

// Límites del día en hora de Lima (UTC-5, sin horario de verano)
function diaLima(offsetDias = 0) {
  const ahoraLima = new Date(Date.now() - 5 * 3600000);
  const inicio = new Date(Date.UTC(ahoraLima.getUTCFullYear(), ahoraLima.getUTCMonth(), ahoraLima.getUTCDate() + offsetDias, 5, 0, 0));
  return { inicio, fin: new Date(inicio.getTime() + 24 * 3600000) };
}

// Resumen para el panel de inicio del administrador
r.get('/agenda/resumen', requireRole('admin'), async (_req, res) => {
  const hoy = diaLima(0);
  const hace30 = new Date(Date.now() - 30 * 24 * 3600000);
  const hace7 = diaLima(-6).inicio;

  const [porEstadoHoy, agendaHoy, sinAsignar, enCursoAhora, satisf, distrib, comentarios, serie] = await Promise.all([
    Servicio.aggregate([
      { $match: { programadoPara: { $gte: hoy.inicio, $lt: hoy.fin }, estado: { $ne: 'cancelado' } } },
      { $group: { _id: '$estado', n: { $sum: 1 } } },
    ]),
    Servicio.find({ programadoPara: { $gte: hoy.inicio, $lt: hoy.fin }, estado: { $ne: 'cancelado' } })
      .sort({ programadoPara: 1 }).limit(30).populate(POPULATE),
    Servicio.countDocuments({ estado: 'programado' }),
    Servicio.find({ estado: 'en_curso' }).sort({ 'inicio.fecha': 1 }).limit(10).populate(POPULATE),
    Servicio.aggregate([
      { $match: { 'conformidad.fecha': { $gte: hace30 } } },
      { $group: {
        _id: null,
        total: { $sum: 1 },
        promedio: { $avg: '$conformidad.calificacion' },
        recomiendan: { $sum: { $cond: ['$conformidad.recomienda', 1, 0] } },
        conObservaciones: { $sum: { $cond: [{ $eq: ['$estado', 'con_observaciones'] }, 1, 0] } },
      } },
    ]),
    Servicio.aggregate([
      { $match: { 'conformidad.fecha': { $gte: hace30 } } },
      { $group: { _id: '$conformidad.calificacion', n: { $sum: 1 } } },
    ]),
    Servicio.find({ 'conformidad.comentarios': { $nin: ['', null] } })
      .sort({ 'conformidad.fecha': -1 }).limit(5).populate(POPULATE)
      .select('numero cliente.nombre conformidad estado conductor'),
    Servicio.aggregate([
      { $match: { programadoPara: { $gte: hace7, $lt: hoy.fin }, estado: { $ne: 'cancelado' } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$programadoPara', timezone: '-05:00' } }, n: { $sum: 1 } } },
    ]),
  ]);

  const conteoHoy = Object.fromEntries(porEstadoHoy.map((e) => [e._id, e.n]));
  const s = satisf[0] || { total: 0, promedio: null, recomiendan: 0, conObservaciones: 0 };
  const dias = [];
  for (let i = 6; i >= 0; i--) {
    const d = diaLima(-i).inicio;
    const key = new Date(d.getTime() - 5 * 3600000).toISOString().slice(0, 10);
    dias.push({ fecha: key, n: serie.find((x) => x._id === key)?.n || 0 });
  }

  res.json({
    hoy: {
      total: Object.values(conteoHoy).reduce((a, b) => a + b, 0),
      porEstado: conteoHoy,
    },
    sinAsignar,
    enCurso: enCursoAhora,
    agendaHoy,
    satisfaccion: {
      total: s.total,
      promedio: s.promedio ? Math.round(s.promedio * 10) / 10 : null,
      recomiendanPct: s.total ? Math.round((s.recomiendan / s.total) * 100) : null,
      conObservaciones: s.conObservaciones,
      distribucion: [1, 2, 3, 4, 5].map((n) => ({ nota: n, n: distrib.find((d) => d._id === n)?.n || 0 })),
    },
    comentarios,
    ultimos7Dias: dias,
  });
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
    origenUbicacion: leerUbicacion(b.origenUbicacion),
    destinoUbicacion: leerUbicacion(b.destinoUbicacion),
    notas: String(b.notas || ''),
    conductor: conductor?._id || null,
    estado: conductor ? 'asignado' : 'programado',
    asignadoEn: conductor ? new Date() : null,
    creadoPor: req.user._id,
  });
  await recordarVehiculo(vehiculo, cliente);
  if (s.conductor) avisos.asignado(s);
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
  const antes = { prog: s.programadoPara?.getTime(), origen: s.origen, destino: s.destino };
  for (const k of ['origen', 'destino', 'notas']) if (typeof b[k] === 'string') s[k] = b[k].trim();
  if ('origenUbicacion' in b) s.origenUbicacion = leerUbicacion(b.origenUbicacion);
  if ('destinoUbicacion' in b) s.destinoUbicacion = leerUbicacion(b.destinoUbicacion);
  if (b.programadoPara) s.programadoPara = new Date(b.programadoPara);
  if (b.duracionMin) s.duracionMin = Math.max(15, Number(b.duracionMin));
  const conductorAnterior = s.conductor?._id || s.conductor || null;
  let cambioConductor = false;
  if ('conductor' in b) {
    const c = await validarConductor(b.conductor);
    cambioConductor = String(c?._id || '') !== String(conductorAnterior || '');
    s.conductor = c?._id || null;
    s.estado = c ? 'asignado' : 'programado';
    if (cambioConductor) s.asignadoEn = c ? new Date() : null;
  }
  if (s.conductor) {
    const cruce = await buscarCruce({ conductorId: s.conductor._id || s.conductor, inicio: s.programadoPara, duracionMin: s.duracionMin, excluirId: s._id });
    if (cruce) throw conflict(`El conductor ya tiene el servicio ${numeroTexto(cruce.numero)} en ese horario`);
  }
  await s.save();
  await recordarVehiculo(s.vehiculo, s.cliente);
  await s.populate(POPULATE);
  if (cambioConductor) {
    if (conductorAnterior) avisos.quitado(s, conductorAnterior);
    if (s.conductor) avisos.asignado(s);
  } else if (s.conductor && (antes.prog !== s.programadoPara?.getTime() || antes.origen !== s.origen || antes.destino !== s.destino)) {
    avisos.actualizado(s);
  }
  res.json(s);
});

r.post('/:id/cancelar', requireRole('admin'), async (req, res) => {
  const s = await cargar(req.params.id);
  if (!['programado', 'asignado'].includes(s.estado)) throw conflict('Solo se pueden cancelar servicios que aún no inician');
  s.estado = 'cancelado';
  s.canceladoMotivo = String(req.body?.motivo || '');
  await s.save();
  if (s.conductor) avisos.cancelado(s);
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
