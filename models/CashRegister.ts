import mongoose from 'mongoose';

// =====================================================
// 💰 CIERRE / REGISTRO DE CAJA
// Colección: cierres
// =====================================================
const CashRegisterSchema = new mongoose.Schema({
  // Formato: "14/11/2025"
  fecha: {
    type: String,
    required: true,
  },

  // 'creppy' | 'senor-mostaza' — caja, ganancias e historial separados por local.
  local: {
    type: String,
    enum: ['creppy', 'senor-mostaza'],
    required: true,
    default: 'creppy',
  },

  // Monto inicial. null = caja NO abierta aún.
  cajaInicial: {
    type: Number,
    default: null,
  },

  // Totales por método de pago
  totalEfectivo:      { type: Number, default: 0 },
  totalQR:            { type: Number, default: 0 },
  totalTransferencia: { type: Number, default: 0 },
  totalTarjeta:       { type: Number, default: 0 },
  totalTarjetaSocio:  { type: Number, default: 0 },
  totalSinDefinir:    { type: Number, default: 0 },

  // Suma de todos los métodos
  totalGeneral: { type: Number, default: 0 },

  // Ganancias por canal — separadas para estadísticas
  gananciaDelivery: { type: Number, default: 0 },
  gananciaRetiro:   { type: Number, default: 0 },
  gananciaReserva:  { type: Number, default: 0 },

  // true = caja cerrada definitivamente
  cerrado: { type: Boolean, default: false },

  // Snapshot de mesas cerradas en el día
  mesas: {
    type: [mongoose.Schema.Types.Mixed],
    default: [],
  },

  // Snapshot de deliveries cerrados en el día
  deliveries: {
    type: [mongoose.Schema.Types.Mixed],
    default: [],
  },

  // Snapshot de retiros cerrados en el día
  retirosCerrados: {
    type: [mongoose.Schema.Types.Mixed],
    default: [],
  },

  // Snapshot de ventas de mostrador cerradas en el día (Sgt. Pepper's)
  ventas: {
    type: [mongoose.Schema.Types.Mixed],
    default: [],
  },

  // Retiros de efectivo del día
  retiros: {
    type: [
      {
        descripcion: String,
        monto: Number,
        hora: { type: String, default: '' },
      },
    ],
    default: [],
  },

  // Ingresos manuales de efectivo (ej: fondeo, préstamo, corrección)
  ingresos: {
    type: [
      {
        descripcion: String,
        monto: Number,
        hora: { type: String, default: '' },
      },
    ],
    default: [],
  },
}, {
  collection: 'cierres',
  timestamps: true,
});

// Índice de consulta (no unique — un mismo local puede tener más de un
// cierre el mismo día si se reabre la caja después de cerrarla).
CashRegisterSchema.index({ local: 1, fecha: 1 });

export const CashRegister = mongoose.model('CashRegister', CashRegisterSchema, 'cierres');
