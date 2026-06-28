import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Settings, Plus, Trash2, Check, RefreshCw,
  Building2, FileText, Info, TrendingUp,
} from 'lucide-react';
import { api } from '../api';

// ─── Tipos ──────────────────────────────────────────────────
interface ConfigMargenes {
  pctFijo: number;
  pctOperativo: number;
  pctManoObra: number;
}

interface CostoReal {
  _id: string;
  descripcion: string;
  tipo: 'fijo' | 'operativo' | 'mano_obra';
  monto: number;
  mes: string;
}

const formatGs = (n: number) => Math.round(n || 0).toLocaleString('es-PY');
const fmtInput = (raw: string) => {
  const digits = raw.replace(/\D/g, '');
  const valor  = digits === '' ? 0 : parseInt(digits, 10);
  return { display: digits === '' ? '' : valor.toLocaleString('es-PY'), valor };
};
const mesActual = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
};

const TIPOS = [
  {
    value: 'fijo',
    label: 'Costo Fijo',
    color: 'bg-blue-100 text-blue-700',
    dot: 'bg-blue-500',
    ayuda: 'Porcentaje de cada venta destinado a gastos constantes como alquiler y sueldos.',
  },
  {
    value: 'operativo',
    label: 'Costo Operativo',
    color: 'bg-amber-100 text-amber-700',
    dot: 'bg-amber-500',
    ayuda: 'Porcentaje destinado a gastos variables como gas, limpieza y mantenimiento.',
  },
  {
    value: 'mano_obra',
    label: 'Mano de Obra',
    color: 'bg-green-100 text-green-700',
    dot: 'bg-green-500',
    ayuda: 'Porcentaje correspondiente al costo de mano de obra directa en producción.',
  },
];

// ─── COMPONENTE ──────────────────────────────────────────────
export default function Costos() {
  const [tab, setTab] = useState<'config' | 'auditoria'>('config');

  // Config márgenes
  const [config, setConfig]       = useState<ConfigMargenes>({ pctFijo: 17, pctOperativo: 13, pctManoObra: 20 });
  const [editFijo, setEditFijo]   = useState('17');
  const [editOp, setEditOp]       = useState('13');
  const [editMo, setEditMo]       = useState('20');
  const [savingConfig, setSavingConfig] = useState(false);
  const [toastConfig, setToastConfig]  = useState('');

  // Costos reales (auditoría)
  const [costosReales, setCostosReales] = useState<CostoReal[]>([]);
  const [mesAudit, setMesAudit]         = useState(mesActual());
  const [desc, setDesc]                 = useState('');
  const [tipo, setTipo]                 = useState<'fijo'|'operativo'|'mano_obra'>('fijo');
  const [montoDisplay, setMontoDisplay] = useState('');
  const [montoValor, setMontoValor]     = useState(0);
  const [mes, setMes]                   = useState(mesActual());
  const [savingReal, setSavingReal]     = useState(false);
  const [toastReal, setToastReal]       = useState('');

  useEffect(() => { cargar(); }, []);

  const cargar = async () => {
    try {
      const [cfg, reales] = await Promise.all([
        api.getConfigCostos(),
        api.getCostosReales(),
      ]);
      if (cfg) {
        setConfig(cfg);
        setEditFijo(String(cfg.pctFijo   ?? 17));
        setEditOp(String(cfg.pctOperativo ?? 13));
        setEditMo(String(cfg.pctManoObra  ?? 20));
      }
      if (Array.isArray(reales)) setCostosReales(reales);
    } catch (err) { console.error(err); }
  };

  const showToast = (set: (s: string) => void, msg: string) => {
    set(msg); setTimeout(() => set(''), 2500);
  };

  // ── Guardar configuración de márgenes ─────────────────────
  const handleGuardarConfig = async () => {
    const pctFijo      = Math.max(0, Math.min(100, parseFloat(editFijo)  || 0));
    const pctOperativo = Math.max(0, Math.min(100, parseFloat(editOp)    || 0));
    const pctManoObra  = Math.max(0, Math.min(100, parseFloat(editMo)    || 0));
    setSavingConfig(true);
    try {
      await api.guardarConfigCostos({ pctFijo, pctOperativo, pctManoObra });
      setConfig({ pctFijo, pctOperativo, pctManoObra });
      showToast(setToastConfig, 'Márgenes guardados ✓');
    } finally { setSavingConfig(false); }
  };

  // ── Agregar costo real ────────────────────────────────────
  const handleAgregarReal = async () => {
    if (!desc.trim() || !montoValor || !mes) return;
    setSavingReal(true);
    try {
      await api.crearCostoReal({ descripcion: desc.trim(), tipo, monto: montoValor, mes });
      setDesc(''); setMontoDisplay(''); setMontoValor(0);
      showToast(setToastReal, 'Costo registrado ✓');
      const reales = await api.getCostosReales();
      if (Array.isArray(reales)) setCostosReales(reales);
    } finally { setSavingReal(false); }
  };

  const handleEliminarReal = async (id: string) => {
    if (!confirm('¿Eliminar este costo?')) return;
    await api.eliminarCostoReal(id);
    const reales = await api.getCostosReales();
    if (Array.isArray(reales)) setCostosReales(reales);
  };

  // ── Auditoría: costos reales vs objetivo ──────────────────
  const realesDelMes = costosReales.filter(c => c.mes === mesAudit);
  const totalRealFijo  = realesDelMes.filter(c => c.tipo === 'fijo').reduce((a,c) => a + c.monto, 0);
  const totalRealOp    = realesDelMes.filter(c => c.tipo === 'operativo').reduce((a,c) => a + c.monto, 0);
  const totalRealMo    = realesDelMes.filter(c => c.tipo === 'mano_obra').reduce((a,c) => a + c.monto, 0);
  const totalReal      = totalRealFijo + totalRealOp + totalRealMo;

  const mesesDisponibles = Array.from(new Set(costosReales.map(c => c.mes))).sort().reverse();

  const totalPct = (config.pctFijo || 0) + (config.pctOperativo || 0) + (config.pctManoObra || 0);

  return (
    <div className="space-y-6">

      {/* Toasts */}
      <AnimatePresence>
        {toastConfig && (
          <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}
            className="fixed top-4 right-4 z-50 bg-green-500 text-white px-5 py-3 rounded-2xl shadow-xl font-bold flex items-center gap-2">
            <Check size={18}/> {toastConfig}
          </motion.div>
        )}
        {toastReal && (
          <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}
            className="fixed top-4 right-4 z-50 bg-green-500 text-white px-5 py-3 rounded-2xl shadow-xl font-bold flex items-center gap-2">
            <Check size={18}/> {toastReal}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="p-2 bg-lila-suave rounded-xl text-lila"><Building2 size={26}/></div>
        <div>
          <h1 className="text-2xl font-black text-gray-900">Costos</h1>
          <p className="text-xs text-gray-400 font-bold uppercase tracking-widest">
            Configuración de márgenes y auditoría de costos reales
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 bg-gray-100 rounded-2xl p-1 w-fit">
        {[
          { id: 'config',    label: 'Configuración de Márgenes', icon: Settings  },
          { id: 'auditoria', label: 'Costos Reales (Auditoría)', icon: FileText  },
        ].map(t => (
          <button key={t.id} onClick={() => setTab(t.id as any)}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-black transition-all ${
              tab === t.id ? 'bg-lila text-white shadow' : 'text-gray-500 hover:text-gray-700'
            }`}>
            <t.icon size={16}/> {t.label}
          </button>
        ))}
      </div>

      {/* ── TAB: CONFIGURACIÓN ────────────────────────────── */}
      {tab === 'config' && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">

          {/* Info */}
          <div className="bg-blue-50 border border-blue-100 rounded-2xl p-4 flex gap-3">
            <Info size={18} className="text-blue-500 shrink-0 mt-0.5"/>
            <div className="text-sm text-blue-700">
              <p className="font-black mb-1">¿Cómo funciona?</p>
              <p>Estos porcentajes se aplican automáticamente sobre el <b>costo de insumos</b> de cada producto al crearlo o editarlo. Son valores objetivo que vos definís según la estructura de costos de tu negocio.</p>
            </div>
          </div>

          {/* Formulario de márgenes */}
          <div className="card p-6 space-y-6">
            <h2 className="font-black text-gray-900 flex items-center gap-2">
              <Settings size={20} className="text-lila"/> Porcentajes Objetivo
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              {[
                { label: 'Costo Fijo',      value: editFijo, set: setEditFijo, color: 'text-blue-600',  bg: 'bg-blue-50',  ayuda: 'Porcentaje de cada venta destinado a gastos constantes como alquiler y sueldos.' },
                { label: 'Costo Operativo', value: editOp,   set: setEditOp,   color: 'text-amber-600', bg: 'bg-amber-50', ayuda: 'Porcentaje destinado a gastos variables como gas, limpieza y mantenimiento.' },
                { label: 'Mano de Obra',    value: editMo,   set: setEditMo,   color: 'text-green-600', bg: 'bg-green-50', ayuda: 'Porcentaje correspondiente al costo de mano de obra directa en producción.' },
              ].map(f => (
                <div key={f.label} className={`${f.bg} rounded-2xl p-5 space-y-3`}>
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">{f.label}</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number" min="0" max="100" step="0.5"
                      value={f.value}
                      onChange={e => f.set(e.target.value)}
                      className="w-24 border-2 border-white rounded-2xl px-3 py-3 font-black text-center text-2xl focus:ring-2 focus:ring-lila outline-none bg-white"
                    />
                    <span className={`text-3xl font-black ${f.color}`}>%</span>
                  </div>
                  <p className="text-xs text-gray-500 leading-relaxed">{f.ayuda}</p>
                </div>
              ))}
            </div>

            {/* Resumen total */}
            <div className="flex items-center justify-between bg-lila-suave rounded-2xl px-5 py-4">
              <div>
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Total sobre costo insumos</p>
                <p className="font-black text-lila-oscuro text-xl mt-0.5">
                  {((parseFloat(editFijo)||0) + (parseFloat(editOp)||0) + (parseFloat(editMo)||0)).toFixed(1)}%
                </p>
              </div>
              <div className="text-right text-sm text-gray-500">
                <p className="font-bold">Ejemplo con Gs. 10.000 de insumos:</p>
                <p>Costo total = Gs. {formatGs(10000 * (1 + (parseFloat(editFijo)||0)/100 + (parseFloat(editOp)||0)/100 + (parseFloat(editMo)||0)/100))}</p>
              </div>
            </div>

            <button onClick={handleGuardarConfig} disabled={savingConfig}
              className="btn-primary w-full py-4 font-black text-lg disabled:opacity-50 flex items-center justify-center gap-2">
              {savingConfig
                ? <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"/>
                : <Check size={20}/>}
              Guardar Configuración
            </button>
          </div>

          {/* Preview: cómo afecta a un producto */}
          <div className="card p-6 space-y-4">
            <h3 className="font-black text-gray-900 flex items-center gap-2">
              <TrendingUp size={18} className="text-lila"/> Ejemplo de aplicación
            </h3>
            <p className="text-sm text-gray-500">Con los márgenes configurados, así quedaría el costo de un producto con <b>Gs. 10.000</b> en insumos:</p>
            <div className="space-y-2">
              {[
                { label: 'Costo insumos',                                             value: 10000,                                                   color: 'text-gray-900' },
                { label: `Costo fijo (${parseFloat(editFijo)||0}%)`,                  value: 10000 * (parseFloat(editFijo)||0) / 100,                 color: 'text-blue-600' },
                { label: `Costo operativo (${parseFloat(editOp)||0}%)`,               value: 10000 * (parseFloat(editOp)||0) / 100,                   color: 'text-amber-600'},
                { label: `Mano de obra (${parseFloat(editMo)||0}%)`,                  value: 10000 * (parseFloat(editMo)||0) / 100,                   color: 'text-green-600'},
              ].map(r => (
                <div key={r.label} className="flex justify-between text-sm font-bold py-1.5 border-b border-gray-50 last:border-0">
                  <span className="text-gray-600">{r.label}</span>
                  <span className={r.color}>Gs. {formatGs(r.value)}</span>
                </div>
              ))}
              <div className="flex justify-between font-black text-base pt-2 border-t border-gray-200">
                <span>Costo total producción</span>
                <span className="text-lila-oscuro">
                  Gs. {formatGs(10000 * (1 + (parseFloat(editFijo)||0)/100 + (parseFloat(editOp)||0)/100 + (parseFloat(editMo)||0)/100))}
                </span>
              </div>
            </div>
          </div>
        </motion.div>
      )}

      {/* ── TAB: AUDITORÍA ────────────────────────────────── */}
      {tab === 'auditoria' && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">

          {/* Info */}
          <div className="bg-amber-50 border border-amber-100 rounded-2xl p-4 flex gap-3">
            <Info size={18} className="text-amber-500 shrink-0 mt-0.5"/>
            <div className="text-sm text-amber-700">
              <p className="font-black mb-1">Solo para auditoría</p>
              <p>Acá registrás los costos reales del negocio (facturas de luz, sueldos pagados, etc.) para comparar contra los % objetivo configurados. <b>No afecta al cálculo de productos.</b></p>
            </div>
          </div>

          {/* Agregar costo real */}
          <div className="card p-6 space-y-5">
            <h2 className="font-black text-gray-900 flex items-center gap-2">
              <Plus size={20} className="text-lila"/> Registrar Costo Real
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Descripción</label>
                <input type="text" value={desc} placeholder="Ej: Factura de luz marzo"
                  onChange={e => setDesc(e.target.value)}
                  className="w-full border-2 border-gray-100 rounded-2xl px-4 py-3 font-bold focus:ring-2 focus:ring-lila outline-none"/>
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Monto</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-black text-sm pointer-events-none">Gs.</span>
                  <input type="text" inputMode="numeric" value={montoDisplay} placeholder="0"
                    onChange={e => { const r = fmtInput(e.target.value); setMontoDisplay(r.display); setMontoValor(r.valor); }}
                    className="w-full pl-12 pr-4 py-3 border-2 border-gray-100 rounded-2xl font-bold text-right focus:ring-2 focus:ring-lila outline-none"/>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Tipo */}
              <div className="space-y-1">
                <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Tipo</label>
                <div className="grid grid-cols-3 gap-2">
                  {TIPOS.map(t => (
                    <button key={t.value} onClick={() => setTipo(t.value as any)}
                      className={`py-2.5 rounded-xl text-xs font-black transition-all ${
                        tipo === t.value ? t.color + ' ring-2 ring-offset-1 ring-current' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                      }`}>
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              {/* Mes */}
              <div className="space-y-1">
                <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Mes</label>
                <input type="month" value={mes} onChange={e => setMes(e.target.value)}
                  className="w-full border-2 border-gray-100 rounded-2xl px-4 py-3 font-bold focus:ring-2 focus:ring-lila outline-none"/>
              </div>
            </div>

            <button onClick={handleAgregarReal} disabled={savingReal || !desc.trim() || !montoValor}
              className="btn-primary w-full py-3 font-black disabled:opacity-50 flex items-center justify-center gap-2">
              {savingReal ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"/> : <Check size={18}/>}
              Registrar
            </button>
          </div>

          {/* Comparación objetivo vs real */}
          <div className="card p-6 space-y-5">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <h3 className="font-black text-gray-900 flex items-center gap-2">
                <TrendingUp size={18} className="text-lila"/> Objetivo vs Real
              </h3>
              <select value={mesAudit} onChange={e => setMesAudit(e.target.value)}
                className="border-2 border-gray-100 rounded-xl px-3 py-2 font-bold text-sm focus:ring-2 focus:ring-lila outline-none bg-white">
                {mesesDisponibles.length === 0 && <option value={mesActual()}>{mesActual()}</option>}
                {mesesDisponibles.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>

            {totalReal === 0 ? (
              <p className="text-center text-gray-400 italic py-8 text-sm">Sin costos reales registrados para este mes</p>
            ) : (
              <div className="space-y-4">
                {[
                  { label: 'Costo Fijo',      pctObj: config.pctFijo,      real: totalRealFijo, color: 'bg-blue-400',   tipo: 'fijo'      },
                  { label: 'Costo Operativo', pctObj: config.pctOperativo, real: totalRealOp,   color: 'bg-amber-400',  tipo: 'operativo' },
                  { label: 'Mano de Obra',    pctObj: config.pctManoObra,  real: totalRealMo,   color: 'bg-green-400',  tipo: 'mano_obra' },
                ].map(r => {
                  const pctReal = totalReal > 0 ? (r.real / totalReal) * 100 : 0;
                  const diff = pctReal - r.pctObj;
                  return (
                    <div key={r.label} className="space-y-1.5">
                      <div className="flex justify-between text-sm font-bold text-gray-700">
                        <span>{r.label}</span>
                        <div className="flex items-center gap-3">
                          <span className="text-gray-400">Objetivo: {r.pctObj}%</span>
                          <span>Real: {pctReal.toFixed(1)}%</span>
                          <span className={diff > 2 ? 'text-red-500' : diff < -2 ? 'text-green-600' : 'text-gray-500'}>
                            {diff > 0 ? `+${diff.toFixed(1)}%` : `${diff.toFixed(1)}%`}
                          </span>
                        </div>
                      </div>
                      {/* Barra: objetivo vs real */}
                      <div className="h-3 bg-gray-100 rounded-full overflow-hidden relative">
                        <div className={`h-full ${r.color} opacity-30 rounded-full`}
                          style={{ width: `${Math.min(100, r.pctObj)}%` }}/>
                        <div className={`h-full ${r.color} rounded-full absolute top-0 left-0 opacity-90`}
                          style={{ width: `${Math.min(100, pctReal)}%` }}/>
                      </div>
                    </div>
                  );
                })}

                <div className="border-t border-gray-100 pt-3 flex justify-between font-black">
                  <span className="text-gray-700">Total costos reales del mes</span>
                  <span className="text-gray-900">Gs. {formatGs(totalReal)}</span>
                </div>
              </div>
            )}

            {/* Lista de costos del mes */}
            {realesDelMes.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-gray-100">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Detalle del mes</p>
                {realesDelMes.map(c => (
                  <div key={c._id} className="flex items-center justify-between gap-3 p-3 bg-gray-50 rounded-xl">
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-sm text-gray-800 truncate">{c.descripcion}</p>
                      <p className="text-[10px] text-gray-400 font-bold uppercase">
                        {TIPOS.find(t => t.value === c.tipo)?.label}
                      </p>
                    </div>
                    <span className="font-black text-gray-900 shrink-0">Gs. {formatGs(c.monto)}</span>
                    <button onClick={() => handleEliminarReal(c._id)}
                      className="p-1.5 hover:bg-red-50 text-red-400 rounded-lg transition-colors shrink-0">
                      <Trash2 size={14}/>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </motion.div>
      )}
    </div>
  );
}
