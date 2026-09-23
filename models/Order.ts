import mongoose from 'mongoose';

// =====================================================
// 🍳 PEDIDOS DE COCINA
// Colección: kitchenorders
// =====================================================
const KitchenOrderSchema = new mongoose.Schema({
  // 'mesa' = pedido de salón | 'delivery' = a domicilio | 'retiro' = pasa a buscar
  // 'venta' = mostrador rápido (Sgt. Pepper's) — sin documento activo asociado,
  // se cobra y cierra al toque (ver POST /api/cierres/venta)
  tipo: {
    type: String,
    enum: ['mesa', 'delivery', 'retiro', 'venta'],
    default: 'mesa',
  },

  // Número de mesa, delivery o retiro (como string)
  referencia: {
    type: String,
    required: true,
    index: true,
  },

  // 'creppy' | 'senor-mostaza' — de qué local vino el pedido. Cocina es
  // compartida (no se filtra), pero hace falta para no confundir "Mesa 5"
  // de un local con "Mesa 5" del otro, y para el badge en pantalla.
  local: {
    type: String,
    enum: ['creppy', 'senor-mostaza'],
    required: true,
    default: 'creppy',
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
