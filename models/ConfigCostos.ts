import mongoose from 'mongoose';

// =====================================================
// ⚙️ CONFIGURACIÓN DE MÁRGENES
// Guarda los 3 porcentajes que el usuario define.
// Solo existe UN documento (se sobreescribe siempre).
// Colección: configcostos
// =====================================================
const ConfigCostosSchema = new mongoose.Schema({
  // Porcentajes objetivos (los que setea el usuario)
  pctFijo:      { type: Number, default: 17 }, // ej: 17 = 17%
  pctOperativo: { type: Number, default: 13 },
  pctManoObra:  { type: Number, default: 20 },
}, {
  collection: 'configcostos',
  timestamps: true,
});

export const ConfigCostos = mongoose.model('ConfigCostos', ConfigCostosSchema, 'configcostos');

// =====================================================
// 🧾 COSTOS REALES (solo auditoría)
// El usuario carga facturas reales para comparar
// contra los % objetivo configurados.
// Colección: costosreales
// =====================================================
const CostoRealSchema = new mongoose.Schema({
  descripcion: { type: String, required: true },
  tipo:        { type: String, enum: ['fijo', 'operativo', 'mano_obra'], required: true },
  monto:       { type: Number, required: true, min: 0 },
  mes:         { type: String, required: true }, // "YYYY-MM"
}, {
  collection: 'costosreales',
  timestamps: true,
});

export const CostoReal = mongoose.model('CostoReal', CostoRealSchema, 'costosreales');
