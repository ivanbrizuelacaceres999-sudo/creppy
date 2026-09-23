import mongoose from 'mongoose';

// =====================================================
// 📦 PRODUCTOS DE VENTA
// Equivale al viejo: Producto (producto.model.js)
// Colección: productos
// =====================================================
const ProductSchema = new mongoose.Schema({
  nombre:     { type: String, required: true },
  precioVenta:{ type: Number, required: true },

  // true = visible en el menú de venta | false = dado de baja
  activo:     { type: Boolean, default: true },

  categoria:  { type: String, default: 'Otros' },

  // ── Local de origen ────────────────────────────────
  // El catálogo y el stock son compartidos entre ambos locales —
  // cualquiera puede vender cualquier producto. Este campo es solo
  // metadata: de qué local es "originario" el producto, para poder
  // reportar venta cruzada entre locales en Estadísticas.
  localOrigen: {
    type: String,
    enum: ['creppy', 'senor-mostaza'],
    default: 'creppy',
  },

  // ── Tipo de producto ──────────────────────────────
  // 'simple'  = producto normal con insumos
  // 'combo'   = conjunto de otros productos simples
  // default 'simple' → todos los productos existentes
  // quedan igual sin ninguna migración.
  tipo: {
    type: String,
    enum: ['simple', 'combo'],
    default: 'simple',
  },

  // Costos (para análisis de rentabilidad — solo tipo 'simple')
  costoInsumos:         { type: Number, default: 0 },
  costoFijo:            { type: Number, default: 0 },
  costoManoObra:        { type: Number, default: 0 },
  costoOperativo:       { type: Number, default: 0 },
  costoTotalProduccion: { type: Number, default: 0 },

  // Lista de insumos usados (solo tipo 'simple')
  // Estructura: [{ insumoId, nombre, cantidad, unidad, costo }]
  insumos: { type: Array, default: [] },

  // ── Sub-productos componentes ─────────────────────
  // Cualquier producto (simple o combo) puede contener otros productos.
  // - tipo 'simple': sub-productos se SUMAN a los insumos como componentes.
  // - tipo 'combo' : el producto está formado SOLO por sub-productos.
  //
  // Snapshot del nombre, precioVenta y costo al momento de configurar.
  // Si el precio/costo de un sub-producto cambia después, este producto
  // conserva los valores con los que fue configurado (igual que Ticket).
  productosCombo: {
    type: [
      {
        productoId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Product',
          required: true,
        },
        nombre:     { type: String, required: true },
        cantidad:   { type: Number, default: 1, min: 1 },
        precioUnit: { type: Number, default: 0 },  // snapshot precioVenta del sub-producto
        costoUnit:  { type: Number, default: 0 },  // snapshot costoTotalProduccion del sub-producto
        _id: false,
      },
    ],
    default: [],
  },
}, {
  collection: 'productos',
  timestamps: true,
});

export const Product = mongoose.model('Product', ProductSchema, 'productos');
