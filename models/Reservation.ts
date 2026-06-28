import mongoose from 'mongoose';

// =====================================================
// 📅 RESERVAS
// Equivale al viejo: Reserva (definido inline en main.js)
// Colección: reservas
// =====================================================
const ReservationSchema = new mongoose.Schema({
  nombreCliente: { type: String, required: true },

  telefono: { type: String, default: '' },

  // Monto de seña pagada al reservar
  senia: { type: Number, default: 0 },

  // Método con el que se pagó la seña
  metodoPagoSenia: { type: String, default: '' },

  // Formato: "2025-11-14 20:30"
  fecha: { type: String, required: true },

  personas: { type: Number, default: 1 },

  // true = el cliente eligió a la carta en lugar de combo/buffet
  alacarta: { type: Boolean, default: false },

  decoracion: {
    nombre: String,
    precio: Number,
  },

  combo: {
    nombre: String,
    precio: Number,
  },

  bocaditosSalados: { type: [String], default: [] },
  bocaditosDulces:  { type: [String], default: [] },

  // Items extra incluidos en el paquete (ej: "globos", "vajilla")
  incluye: { type: [String], default: [] },

  // Solo para combo 80k: sabor/tipo de torta
  torta: { type: String, default: '' },

  // Descripción libre de la consumición
  descripcionConsumicion: { type: String, default: '' },

  bufet: {
    nombre: String,
    precio: Number,
  },

  notas: { type: String, default: '' },

  // Total calculado de la reserva
  total: { type: Number, default: 0 },

  // false = pendiente de cobro | true = ya fue pagada y cobrada
  pagado: { type: Boolean, default: false },
}, {
  collection: 'reservas',
  timestamps: true,
});

export const Reservation = mongoose.model('Reservation', ReservationSchema, 'reservas');
