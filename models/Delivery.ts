import mongoose from 'mongoose';

// =====================================================
// 🛵 DELIVERY ACTIVOS — pedidos delivery en curso
// Equivale al viejo: DeliveryActivos.model.js
// Colección: deliveryactivos
// =====================================================
const ActiveDeliverySchema = new mongoose.Schema({
  numero: {
    type: Number,
    required: true,
  },

  // 'creppy' | 'senor-mostaza' — cada local tiene su propio grid de delivery.
  local: {
    type: String,
    enum: ['creppy', 'senor-mostaza'],
    required: true,
    default: 'creppy',
  },

  // Pedidos del delivery. Misma estructura que mesas (filas).
  filas: {
    type: Array,
    default: [],
  },

  // Métodos de pago: [{ metodo: String, monto: Number }]
  pagos: {
    type: Array,
    default: [],
  },

  usuario: {
    type: String,
    default: '',
  },
}, {
  collection: 'deliveryactivos',
  timestamps: true,
});

ActiveDeliverySchema.index({ numero: 1, local: 1 }, { unique: true });

export const ActiveDelivery = mongoose.model('ActiveDelivery', ActiveDeliverySchema, 'deliveryactivos');


// =====================================================
// 🛵 DELIVERY (catálogo estático) — slots de delivery 1–10
// Equivale al viejo: delivery.model.js
// Colección: deliveries
// =====================================================
const DeliverySchema = new mongoose.Schema({
  numero: {
    type: Number,
    required: true,
    unique: true,
  },

  nombre: {
    type: String,
    default: '',
  },

  sector: {
    type: String,
    default: 'delivery',
  },

  capacidad: {
    type: Number,
    default: 1,
  },

  activa: {
    type: Boolean,
    default: true,
  },
}, {
  collection: 'deliveries',
  timestamps: true,
});

export const Delivery = mongoose.model('Delivery', DeliverySchema, 'deliveries');


// =====================================================
// 🏪 PEDIDOS A RETIRAR — pedidos que el cliente pasa a buscar
// Misma estructura que delivery pero canal = 'retiro'
// Colección: retirosactivos
// =====================================================
const ActiveRetiroSchema = new mongoose.Schema({
  numero: {
    type: Number,
    required: true,
  },

  // 'creppy' | 'senor-mostaza' — cada local tiene su propio grid de retiros.
  local: {
    type: String,
    enum: ['creppy', 'senor-mostaza'],
    required: true,
    default: 'creppy',
  },

  // Nombre del cliente que va a retirar
  clienteNombre: { type: String, default: '' },
  clienteTelefono: { type: String, default: '' },

  filas: { type: Array, default: [] },
  pagos: { type: Array, default: [] },
  usuario: { type: String, default: '' },

  // Timestamp para cronómetro de espera
  abiertaEn: { type: Date, default: null },
}, {
  collection: 'retirosactivos',
  timestamps: true,
});

ActiveRetiroSchema.index({ numero: 1, local: 1 }, { unique: true });

export const ActiveRetiro = mongoose.model('ActiveRetiro', ActiveRetiroSchema, 'retirosactivos');
