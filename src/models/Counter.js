import mongoose from 'mongoose';

// Contador atómico para el número de servicio (N° 0001, 0002…)
const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
});

const Counter = mongoose.model('Counter', counterSchema);

export async function siguienteNumero(nombre = 'servicio') {
  const doc = await Counter.findByIdAndUpdate(
    nombre,
    { $inc: { seq: 1 } },
    { returnDocument: 'after', upsert: true },
  );
  return doc.seq;
}
