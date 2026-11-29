import mongoose from 'mongoose';

// Vehículos ya atendidos: sirven para autocompletar el formulario al escribir la placa.
const vehiculoSchema = new mongoose.Schema(
  {
    placa: { type: String, required: true, unique: true, uppercase: true, trim: true },
    marca: { type: String, trim: true, default: '' },
    modelo: { type: String, trim: true, default: '' },
    color: { type: String, trim: true, default: '' },
    ultimoCliente: {
      nombre: { type: String, default: '' },
      correo: { type: String, default: '' },
      telefono: { type: String, default: '' },
    },
  },
  { timestamps: true },
);

export function normalizarPlaca(placa = '') {
  return String(placa).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export const Vehiculo = mongoose.model('Vehiculo', vehiculoSchema);
