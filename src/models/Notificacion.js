import mongoose from 'mongoose';

// Avisos dentro de la app (campana). Más adelante también se enviarán como push con Firebase.
const notificacionSchema = new mongoose.Schema(
  {
    usuario: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tipo: { type: String, required: true }, // asignado, reasignado, actualizado, cancelado, iniciado, finalizado, conforme, observaciones
    titulo: { type: String, required: true },
    cuerpo: { type: String, default: '' },
    servicio: { type: mongoose.Schema.Types.ObjectId, ref: 'Servicio', default: null },
    leida: { type: Boolean, default: false, index: true },
  },
  { timestamps: true },
);

notificacionSchema.index({ usuario: 1, createdAt: -1 });

export const Notificacion = mongoose.model('Notificacion', notificacionSchema);
