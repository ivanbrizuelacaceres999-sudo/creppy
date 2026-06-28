import mongoose from 'mongoose';

// =====================================================
// 🎫 TICKETS — Snapshot inmutable de cada venta
// Se crea al cerrar una mesa o delivery.
// NUNCA se modifica después de creado.
// Colección: tickets
// =====================================================

const TicketLineaSchema = new mongoose.Schema({
  producto:  { type: String, required: true },
  cantidad:  { type: Number, required: true },
  agregados: { type: [String], default: [] },
  nota:      { type: String, default: '' },

  precioVentaUnitario:   { type: Number, required: true },
  costoInsumosUnitario:  { type: Number, default: 0 },
  pctFijoAplicado:       { type: Number, default: 0 },
  pctOperativoAplicado:  { type: Number, default: 0 },
  pctManoObraAplicado:   { type: Number, default: 0 },
  costoTotalUnitario:    { type: Number, default: 0 },
  gananciaUnitaria:      { type: Number, default: 0 },
  categoria:             { type: String, default: '' },

  totalLinea:    { type: Number, required: true },
  gananciaLinea: { type: Number, default: 0 },
}, { _id: false });

const TicketSchema = new mongoose.Schema({
  canal: {
    type: String,
    enum: ['mesa', 'delivery'],
    required: true,
    index: true,
  },

  referencia: { type: Number, required: true },
  usuario:    { type: String, default: '' },

  abiertaEn: { type: Date, default: null },
  cerradaEn: { type: Date, default: Date.now },

  lineas: [TicketLineaSchema],

  pagos: [{
    metodo: { type: String },
    monto:  { type: Number },
    _id: false,
  }],

  descuento: { type: Number, default: 0 },

  subtotal:       { type: Number, required: true },
  totalCobrado:   { type: Number, required: true },
  totalCosto:     { type: Number, default: 0 },
  gananciaTotal:  { type: Number, default: 0 },

  configSnapshot: {
    pctFijo:      { type: Number, default: 0 },
    pctOperativo: { type: Number, default: 0 },
    pctManoObra:  { type: Number, default: 0 },
  },

  // ── Datos del cliente (opcionales — solo mesa y delivery) ──
  // Se completan al momento del cobro si el cliente lo solicita
  // (ej: para factura o estadísticas de clientes frecuentes).
  cliente: {
    nombre:    { type: String, default: '' },
    telefono:  { type: String, default: '' },
    direccion: { type: String, default: '' },
    ruc:       { type: String, default: '' },  // ← NUEVO: RUC para facturación
  },
}, {
  collection: 'tickets',
  timestamps: true,
});

TicketSchema.index({ canal: 1, cerradaEn: -1 });
TicketSchema.index({ cerradaEn: -1 });
// Índice para búsqueda por cliente (estadísticas)
TicketSchema.index({ 'cliente.nombre': 1 });
TicketSchema.index({ 'cliente.ruc': 1 });

export const Ticket = mongoose.model('Ticket', TicketSchema, 'tickets');
