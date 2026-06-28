import mongoose from 'mongoose';

// =====================================================
// 💼 COSTOS GLOBALES DEL NEGOCIO
// Ej: Alquiler, Sueldos, Luz, Gas, Empaques, Limpieza
// Colección: costosglobales
//
// Flujo:
//  1. El usuario carga costos con tipo: 'fijo' | 'operativo' | 'mano_obra'
//  2. El sistema suma los montos por tipo
//  3. Calcula qué % representa cada tipo sobre los ingresos totales
//  4. Ese % se aplica automáticamente a TODOS los productos
// =====================================================
const CostoGlobalSchema = new mongoose.Schema({
  descripcion: {
    type: String,
    required: true,
    trim: true,
  },

  // 'fijo'      = Alquiler, Sueldos base (% fijo sobre costo insumos)
  // 'operativo' = Gas, Empaques, Limpieza (% operativo)
  // 'mano_obra' = Mano de obra directa (% mano de obra)
  tipo: {
    type: String,
    enum: ['fijo', 'operativo', 'mano_obra'],
    required: true,
  },

  monto: {
    type: Number,
    required: true,
    min: 0,
  },

  // Mes al que corresponde este costo: "YYYY-MM"
  // Si es null, se considera un costo permanente/recurrente
  mes: {
    type: String,
    default: null,
  },

  activo: {
    type: Boolean,
    default: true,
  },
}, {
  collection: 'costosglobales',
  timestamps: true,
});

export const CostoGlobal = mongoose.model('CostoGlobal', CostoGlobalSchema, 'costosglobales');
