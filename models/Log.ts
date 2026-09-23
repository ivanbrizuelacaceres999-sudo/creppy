import mongoose from 'mongoose';

// =====================================================
// 📋 LOGS — errores y auditoría
// Colección: logs
// - tipo 'auditoria': quién hizo qué (login, cobros, caja, precios,
//   usuarios, ítems eliminados). No vencen.
// - tipo 'error': errores del servidor y de la app. Vencen solos a los
//   180 días (expiraEn + índice TTL) para que la colección no crezca sin fin.
// Nunca se guardan contraseñas.
// =====================================================
const LogSchema = new mongoose.Schema({
  tipo:       { type: String, enum: ['auditoria', 'error'], required: true },
  accion:     { type: String, required: true },
  nivel:      { type: String, enum: ['info', 'warn', 'error'], default: 'info' },
  mensaje:    { type: String, default: '' },
  usuario:    { type: String, default: '' },
  rol:        { type: String, default: '' },
  local:      { type: String, default: '' },
  referencia: { type: String, default: '' },
  detalle:    { type: mongoose.Schema.Types.Mixed, default: {} },
  origen:     { type: String, enum: ['servidor', 'cliente'], default: 'servidor' },
  metodo:     { type: String, default: '' },
  ruta:       { type: String, default: '' },
  status:     { type: Number, default: null },
  ip:         { type: String, default: '' },
  userAgent:  { type: String, default: '' },
  expiraEn:   { type: Date, default: null },
}, {
  collection: 'logs',
  timestamps: { createdAt: true, updatedAt: false },
});

LogSchema.index({ createdAt: -1 });
LogSchema.index({ tipo: 1, accion: 1, createdAt: -1 });
LogSchema.index({ usuario: 1, createdAt: -1 });
// Documentos sin expiraEn (auditoría) nunca vencen.
LogSchema.index({ expiraEn: 1 }, { expireAfterSeconds: 0 });

export const Log = mongoose.model('Log', LogSchema, 'logs');
