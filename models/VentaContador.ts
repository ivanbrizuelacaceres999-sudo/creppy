import mongoose from 'mongoose';

// =====================================================
// 🔢 CONTADOR DE VENTAS — numeración "Pedido N" del mostrador
// Colección: venta_contadores
//
// Antes el contador vivía en el localStorage de cada navegador, así que
// dos dispositivos vendiendo en paralelo contaban 1,2,3... cada uno por su
// lado y repetían el mismo número en pedidos distintos. Con esto el número
// sale del servidor: un documento por (local, fecha) que se incrementa con
// findOneAndUpdate + $inc, que es atómico en Mongo — dos pedidos
// simultáneos nunca reciben el mismo valor.
//
// La fecha se guarda como texto y la calcula el backend (hora local del
// equipo donde corre, que en este deployment ya es la de Paraguay).
// =====================================================
const VentaContadorSchema = new mongoose.Schema({
  local: {
    type: String,
    required: true,
  },

  fecha: {
    type: String,
    required: true,
  },

  ultimo: {
    type: Number,
    default: 0,
  },
}, { timestamps: true });

// Un solo contador por local y día.
VentaContadorSchema.index({ local: 1, fecha: 1 }, { unique: true });

export const VentaContador = mongoose.model('VentaContador', VentaContadorSchema, 'venta_contadores');
