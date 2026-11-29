// Crea avisos para los usuarios cuando pasa algo con un servicio.
// Punto único para agregar el envío push con Firebase más adelante (ver enviarPush).
import { Notificacion } from '../models/Notificacion.js';
import { User } from '../models/User.js';
import { numeroTexto, fechaLima } from './acta.js';

async function enviarPush(_usuarios, _aviso) {
  // TODO Firebase: enviar a los tokens de los dispositivos de estos usuarios.
}

export async function notificar(usuarios, { tipo, titulo, cuerpo = '', servicio = null }) {
  const ids = [...new Set(usuarios.filter(Boolean).map(String))];
  if (!ids.length) return;
  try {
    await Notificacion.insertMany(ids.map((usuario) => ({ usuario, tipo, titulo, cuerpo, servicio })));
    await enviarPush(ids, { tipo, titulo, cuerpo, servicio });
  } catch (err) {
    console.error('[notificaciones] no se pudo crear el aviso:', err.message);
  }
}

const admins = async () => (await User.find({ rol: 'admin', activo: true }).select('_id')).map((u) => u._id);
const idConductor = (s) => s.conductor?._id || s.conductor;
const ruta = (s) => `${s.origen} → ${s.destino}`;

// Eventos del flujo del servicio
export const avisos = {
  asignado: (s) => notificar([idConductor(s)], {
    tipo: 'asignado', servicio: s._id,
    titulo: `Nuevo servicio ${numeroTexto(s.numero)}`,
    cuerpo: `${fechaLima(s.programadoPara)} · ${ruta(s)}`,
  }),
  quitado: (s, conductorAnterior) => notificar([conductorAnterior], {
    tipo: 'reasignado', servicio: s._id,
    titulo: `Servicio ${numeroTexto(s.numero)} reasignado`,
    cuerpo: 'Este servicio ya no está a tu cargo.',
  }),
  actualizado: (s) => notificar([idConductor(s)], {
    tipo: 'actualizado', servicio: s._id,
    titulo: `Cambios en el servicio ${numeroTexto(s.numero)}`,
    cuerpo: `${fechaLima(s.programadoPara)} · ${ruta(s)}`,
  }),
  cancelado: (s) => notificar([idConductor(s)], {
    tipo: 'cancelado', servicio: s._id,
    titulo: `Servicio ${numeroTexto(s.numero)} cancelado`,
    cuerpo: s.canceladoMotivo || 'El administrador canceló este servicio.',
  }),
  iniciado: async (s) => notificar(await admins(), {
    tipo: 'iniciado', servicio: s._id,
    titulo: `${s.conductor?.nombre || 'El conductor'} inició el servicio ${numeroTexto(s.numero)}`,
    cuerpo: `${s.vehiculo.placa} · ${ruta(s)}`,
  }),
  finalizado: async (s) => notificar(await admins(), {
    tipo: 'finalizado', servicio: s._id,
    titulo: `Vehículo entregado · ${numeroTexto(s.numero)}`,
    cuerpo: `Falta la firma de ${s.cliente.nombre}.`,
  }),
  conformidad: async (s) => {
    const obs = s.estado === 'con_observaciones';
    await notificar(await admins(), {
      tipo: obs ? 'observaciones' : 'conforme', servicio: s._id,
      titulo: obs
        ? `Atención: ${s.conformidad.calificacion}/5 en el servicio ${numeroTexto(s.numero)}`
        : `Conformidad firmada · ${numeroTexto(s.numero)} (${s.conformidad.calificacion}/5)`,
      cuerpo: s.conformidad.comentarios ? `«${s.conformidad.comentarios}» — ${s.cliente.nombre}` : `${s.cliente.nombre} · ${s.conductor?.nombre || ''}`,
    });
  },
};
