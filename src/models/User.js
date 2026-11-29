import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const userSchema = new mongoose.Schema(
  {
    nombre: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    telefono: { type: String, trim: true, default: '' },
    dni: { type: String, trim: true, default: '' },
    rol: { type: String, enum: ['admin', 'conductor'], required: true },
    activo: { type: Boolean, default: true },
    passwordHash: { type: String, required: true, select: false },
  },
  { timestamps: true },
);

userSchema.methods.setPassword = async function setPassword(password) {
  this.passwordHash = await bcrypt.hash(password, 10);
};

userSchema.methods.checkPassword = function checkPassword(password) {
  return bcrypt.compare(password, this.passwordHash);
};

userSchema.methods.toPublic = function toPublic() {
  return {
    id: this._id.toString(),
    nombre: this.nombre,
    email: this.email,
    telefono: this.telefono,
    dni: this.dni,
    rol: this.rol,
    activo: this.activo,
  };
};

export const User = mongoose.model('User', userSchema);
