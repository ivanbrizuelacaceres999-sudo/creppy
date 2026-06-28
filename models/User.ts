import mongoose from 'mongoose';

// =====================================================
// 👤 USUARIOS DEL SISTEMA
// Equivale al viejo: Usuario (definido inline en main.js)
// Colección: usuarios
// =====================================================
const UserSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  password: { type: String, required: true },

  // 'admin' | 'mozo' | 'cocina' (se puede extender)
  rol: { type: String, default: 'mozo' },

  // true = sesión activa. Se resetea a false al iniciar la app.
  activo: { type: Boolean, default: false },
}, {
  collection: 'usuarios',
  timestamps: true,
});

export const User = mongoose.model('User', UserSchema, 'usuarios');
