import mongoose from 'mongoose';

export const ESTADOS = ['programado', 'asignado', 'en_curso', 'finalizado', 'conforme', 'con_observaciones', 'cancelado'];
// Estados en los que el servicio ocupa la agenda del conductor
export const ESTADOS_ACTIVOS = ['asignado', 'en_curso'];

const danoSchema = new mongoose.Schema(
  {
    x: { type: Number, min: 0, max: 1, required: true }, // posición relativa en el diagrama (0–1)
    y: { type: Number, min: 0, max: 1, required: true },
    nota: { type: String, trim: true, default: '' },
  },
  { _id: false },
);

// Inspección del vehículo: al recoger y al entregar (mismos campos que la hoja de papel)
const inspeccionSchema = new mongoose.Schema(
  {
    fecha: { type: Date, default: Date.now },
    combustible: { type: String, enum: ['bajo', 'medio', 'alto'], required: true },
    danos: { type: [danoSchema], default: [] },
    fotos: { type: [String], default: [] },
    lunasPolarizadas: { type: Boolean, default: false },
    observaciones: { type: String, trim: true, default: '' },
  },
  { _id: false },
);

const ubicacionSchema = new mongoose.Schema(
  {
    lat: { type: Number, min: -90, max: 90, required: true },
    lng: { type: Number, min: -180, max: 180, required: true },
    placeId: { type: String, default: '' },
  },
  { _id: false },
);

const conformidadSchema = new mongoose.Schema(
  {
    fecha: { type: Date, default: Date.now },
    calificacion: { type: Number, min: 1, max: 5, required: true },
    recomienda: { type: Boolean, required: true },
    comentarios: { type: String, trim: true, default: '' },
    nombre: { type: String, trim: true, required: true },
    dni: { type: String, trim: true, required: true },
    firmaUrl: { type: String, required: true },
  },
  { _id: false },
);

const servicioSchema = new mongoose.Schema(
  {
    numero: { type: Number, unique: true, index: true },
    cliente: {
      nombre: { type: String, required: true, trim: true },
      correo: { type: String, trim: true, lowercase: true, default: '' },
      telefono: { type: String, trim: true, default: '' },
    },
    vehiculo: {
      placa: { type: String, required: true, uppercase: true, trim: true },
      marca: { type: String, trim: true, default: '' },
      modelo: { type: String, trim: true, default: '' },
      color: { type: String, trim: true, default: '' },
    },
    programadoPara: { type: Date, required: true },
    duracionMin: { type: Number, default: 120, min: 15 },
    origen: { type: String, required: true, trim: true },
    destino: { type: String, required: true, trim: true },
    // Coordenadas elegidas en el buscador de direcciones (para el mapa y la navegación)
    origenUbicacion: { type: ubicacionSchema, default: null },
    destinoUbicacion: { type: ubicacionSchema, default: null },
    notas: { type: String, trim: true, default: '' },
    conductor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    estado: { type: String, enum: ESTADOS, default: 'programado', index: true },
    asignadoEn: { type: Date, default: null },
    inicio: {
      fecha: { type: Date, default: null },
      inspeccion: { type: inspeccionSchema, default: null },
    },
    fin: {
      fecha: { type: Date, default: null },
      inspeccion: { type: inspeccionSchema, default: null },
    },
    conformidad: { type: conformidadSchema, default: null },
    acta: {
      url: { type: String, default: '' },
      enviadaA: { type: String, default: '' },
      enviadaEn: { type: Date, default: null },
      error: { type: String, default: '' },
    },
    creadoPor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    canceladoMotivo: { type: String, default: '' },
  },
  { timestamps: true },
);

servicioSchema.index({ conductor: 1, programadoPara: 1 });

export const Servicio = mongoose.model('Servicio', servicioSchema);
