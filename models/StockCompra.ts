import mongoose from 'mongoose';

// =====================================================
// 📦 STOCK COMPRAS — historial de compras por insumo
// Colección: stockcompras
// =====================================================
const StockCompraSchema = new mongoose.Schema({
  insumoId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Insumo',
    required: true,
    index: true,
  },

  nombre:   { type: String, required: true },
  unidad:   { type: String, required: true },
  fecha:    { type: String, required: true },   // "YYYY-MM-DD"
  cantidad: { type: Number, required: true, min: 0 },
  precio:   { type: Number, default: 0 },        // precio pagado en esta compra
  proveedor:{ type: String, default: '' },

  // ── CPP (Costo Promedio Ponderado) ──────────────
  // Guardamos el estado ANTES y el resultado DESPUÉS
  // para trazabilidad completa de cada compra.
  precioAnterior: { type: Number, default: 0 }, // precioUnitario del insumo antes de esta compra
  stockAnterior:  { type: Number, default: 0 }, // unidades en stock antes de esta compra
  cppResultante:  { type: Number, default: 0 }, // nuevo precioUnitario después del CPP

}, {
  collection: 'stockcompras',
  timestamps: true,
});

export const StockCompra = mongoose.model('StockCompra', StockCompraSchema, 'stockcompras');
