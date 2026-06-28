import mongoose from 'mongoose';

// =====================================================
// 🧪 INSUMOS — Materia prima / ingredientes
// Colección: insumos
// =====================================================
const InsumoSchema = new mongoose.Schema({
  nombre: {
    type: String,
    required: true,
    trim: true,
  },

  // kg | g | l | ml | u
  unidad: {
    type: String,
    enum: ['kg', 'g', 'l', 'ml', 'u'],
    required: true,
  },

  // Precio por unidad (Gs.)
  precioUnitario: {
    type: Number,
    required: true,
    default: 0,
  },

  // Factor de conversión (ej: 1000 si el precio es por kg pero se usa en g)
  factor: {
    type: Number,
    default: 1,
  },

  // % de merma estimada (0-100)
  merma: {
    type: Number,
    default: 0,
    min: 0,
    max: 100,
  },

  activo: {
    type: Boolean,
    default: true,
  },
}, {
  collection: 'insumos',
  timestamps: true,
});

export const Insumo = mongoose.model('Insumo', InsumoSchema, 'insumos');
