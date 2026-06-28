import mongoose from 'mongoose';

// =====================================================
// 🍳 PEDIDOS DE COCINA
// Colección: kitchenorders
// =====================================================
const KitchenOrderSchema = new mongoose.Schema({
  // 'mesa' = pedido de salón | 'delivery' = a domicilio | 'retiro' = pasa a buscar
  tipo: {
    type: String,
    enum: ['mesa', 'delivery', 'retiro'],
    default: 'mesa',
  },

  // Número de mesa, delivery o retiro (como string)
  referencia: {
    type: String,
    required: true,
    index: true,
  },

  items: [{
    // ID del ítem en la mesa/delivery/retiro (para sincronizar bidireccional)
    itemId:      { type: String, default: '' },
    consumicion: { type: String, required: true },
    cantidad:    { type: Number, required: true },
    agregados:   { type: [String], default: [] },
    nota:        { type: String, default: '' },
    // Estado individual del ítem
    estado:      { type: String, enum: ['pendiente', 'listo', 'entregado'], default: 'pendiente' },
    // Compatibilidad con código viejo
    entregado:   { type: Boolean, default: false },
  }],

  comentarios: [{
    usuario:    { type: String, default: 'Cocina' },
    comentario: { type: String, required: true },
    fecha:      { type: Date, default: Date.now },
  }],

  // true cuando todos los items están listos
  listo: { type: Boolean, default: false },
}, {
  timestamps: true,
});

export const KitchenOrder = mongoose.model('KitchenOrder', KitchenOrderSchema);
