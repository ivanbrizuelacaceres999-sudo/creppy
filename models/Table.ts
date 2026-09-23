import mongoose from 'mongoose';

// =====================================================
// 🍽️ MESAS ACTIVAS
// Colección: mesas_activas
// =====================================================
const ActiveTableSchema = new mongoose.Schema({
  numero: {
    type: Number,
    required: true,
  },

  // 'creppy' | 'senor-mostaza' — cada local tiene su propio grid de mesas.
  local: {
    type: String,
    enum: ['creppy', 'senor-mostaza'],
    required: true,
    default: 'creppy',
  },

  nombre: {
    type: String,
    default: '',
  },

  estado: {
    type: String,
    enum: ['abierta', 'cerrada'],
    default: 'cerrada',
    index: true,
  },

  filas: {
    type: Array,
    default: [],
  },

  pagos: {
    type: Array,
    default: [],
  },

  descuento: {
    type: Number,
    default: 0,
  },

  clientes: {
    type: Array,
    default: [],
  },

  cliente: {
    type: {
      nombre: { type: String, default: '' },
      telefono: { type: String, default: '' },
      ruc: { type: String, default: '' },
    },
    default: () => ({ nombre: '', telefono: '', ruc: '' }),
  },

  usuario: {
    type: String,
    default: '',
  },

  ultimaActualizacion: {
    type: Date,
    default: Date.now,
  },

  // ── NUEVO: timestamps del ciclo de vida real ────
  // default: null → retrocompatible, las mesas viejas
  // simplemente no tienen este dato y no rompen nada.
  // Se setea cuando se agrega el primer item a la mesa.
  abiertaEn: {
    type: Date,
    default: null,
  },

  // Se setea justo antes de crear el Ticket al cerrar.
  cerradaEn: {
    type: Date,
    default: null,
  },

}, {
  collection: 'mesas_activas',
  timestamps: true,
});

// Numeración propia por local: la misma "Mesa 5" existe una vez por local.
ActiveTableSchema.index({ numero: 1, local: 1 }, { unique: true });

export const ActiveTable = mongoose.model('ActiveTable', ActiveTableSchema, 'mesas_activas');
