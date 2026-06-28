import mongoose from 'mongoose';

const ItemMenuSchema = new mongoose.Schema({
  producto: { type: String, required: true },
  cantidad: { type: Number, default: 1 },
}, { _id: false });

const MenuEventoSchema = new mongoose.Schema({
  nombre:     { type: String, default: 'Menú' },
  items:      { type: [ItemMenuSchema], default: [] },
  personas:   { type: Number, default: 1 },
  precioTipo: { type: String, enum: ['por-persona', 'por-evento'], default: 'por-persona' },
  precio:     { type: Number, default: 0 },
});

const EventoSchema = new mongoose.Schema({
  nombre:          { type: String, required: true },
  clienteNombre:   { type: String, default: '' },
  clienteTelefono: { type: String, default: '' },
  fecha:           { type: String, default: '' },
  hora:            { type: String, default: '' },
  decoracion:      { type: Boolean, default: false },
  precioDecoracion:{ type: Number, default: 0 },
  menus:           { type: [MenuEventoSchema], default: [] },
  confirmado:      { type: Boolean, default: false },
  notas:           { type: String, default: '' },
  senia:           { type: Number, default: 0 },
  metodoPagoSenia: { type: String, default: '' },
  pagado:          { type: Boolean, default: false },
  metodoPago:      { type: String, default: '' },
  total:           { type: Number, default: 0 },
}, {
  collection: 'eventos',
  timestamps: true,
});

export const Evento = mongoose.model('Evento', EventoSchema, 'eventos');
