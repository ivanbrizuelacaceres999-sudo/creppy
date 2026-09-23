import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Package, Plus, Pencil, Trash2, Search, X, Check, FlaskConical } from 'lucide-react';
import { api, socket, invalidarCacheCatalogo } from '../api';

interface Insumo {
  _id: string;
  nombre: string;
  unidad: string;
  precioUnitario: number;
  factor: number;
  merma: number;
}

const UNIDADES = [
  { value: 'kg', label: 'Kg' },
  { value: 'g',  label: 'Gr' },
  { value: 'l',  label: 'Litro' },
  { value: 'ml', label: 'Ml' },
  { value: 'u',  label: 'Unidad' },
];

const formatGs = (n: number) => Math.round(n).toLocaleString('es-PY');
// Ignora mayúsculas/minúsculas y acentos ("jamon" encuentra "Jamón").
const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

const fmtInput = (raw: string) => {
  const digits = raw.replace(/\D/g, '');
  const valor  = digits === '' ? 0 : parseInt(digits, 10);
  return { display: digits === '' ? '' : valor.toLocaleString('es-PY'), valor };
};

const emptyForm = () => ({
  nombre: '', unidad: 'kg',
  precioDisplay: '', precioValor: 0,
  factor: '1', merma: '0',
});

export default function Insumos() {
  const [insumos, setInsumos]     = useState<Insumo[]>([]);
  const [busqueda, setBusqueda]   = useState('');
  const [showForm, setShowForm]   = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm]           = useState(emptyForm());
  const [saving, setSaving]       = useState(false);
  const [toast, setToast]         = useState('');

  // ── FIX: confirmar eliminación sin window.confirm ────────
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null);

  useEffect(() => { cargarInsumos(); }, []);

  // Si otro dispositivo edita insumos, se refleja acá sin recargar.
  useEffect(() => {
    const handler = () => { invalidarCacheCatalogo(); cargarInsumos(); };
    socket.on('insumos-cambiados', handler);
    return () => { socket.off('insumos-cambiados', handler); };
  }, []);

  const cargarInsumos = async () => {
    try {
      const data = await api.getInsumos();
      if (Array.isArray(data)) setInsumos(data);
    } catch (err) { console.error('Error cargando insumos:', err); }
  };

  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 2500); };

  const abrirCrear = () => { setForm(emptyForm()); setEditingId(null); setShowForm(true); };

  const abrirEditar = (ins: Insumo) => {
    setForm({
      nombre:        ins.nombre,
      unidad:        ins.unidad,
      precioDisplay: formatGs(ins.precioUnitario),
      precioValor:   ins.precioUnitario,
      factor:        String(ins.factor ?? 1),
      merma:         String(ins.merma  ?? 0),
    });
    setEditingId(ins._id);
    setShowForm(true);
  };

  const cerrarForm = () => { setShowForm(false); setEditingId(null); setForm(emptyForm()); };

  const handleGuardar = async () => {
    if (!form.nombre.trim() || !form.precioValor) return;
    setSaving(true);
    const data = {
      nombre:         form.nombre.trim(),
      unidad:         form.unidad,
      precioUnitario: form.precioValor,
      factor:         parseFloat(form.factor) || 1,
      merma:          parseFloat(form.merma)  || 0,
    };
    try {
      if (editingId) {
        await api.editarInsumo(editingId, data);
        showToast('Insumo actualizado ✓');
      } else {
        await api.crearInsumo(data);
        showToast('Insumo creado ✓');
      }
      cerrarForm();
      cargarInsumos();
    } finally { setSaving(false); }
  };

  // ── FIX: eliminar sin window.confirm ────────────────────
  // Primer click → pide confirmación (3 seg), segundo click → elimina
  const handleEliminar = async (id: string) => {
    if (confirmandoId !== id) {
      setConfirmandoId(id);
      setTimeout(() => setConfirmandoId(prev => prev === id ? null : prev), 3000);
      return;
    }
    setConfirmandoId(null);
    await api.eliminarInsumo(id);
    showToast('Insumo eliminado');
    cargarInsumos();
  };

  // ── FIX velocidad: useMemo evita recalcular en cada render ──
  const filtrados = useMemo(() =>
    insumos.filter(i => normalizar(i.nombre).includes(normalizar(busqueda))),
    [insumos, busqueda]
  );

  return (
    <div className="space-y-6">
      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}
            className="fixed top-4 right-4 z-50 bg-green-500 text-white px-5 py-3 rounded-2xl shadow-xl font-bold flex items-center gap-2">
            <Check size={18} /> {toast}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-lila-suave rounded-xl text-lila"><Package size={26} /></div>
          <div>
            <h1 className="text-2xl font-black text-gray-900">Insumos</h1>
            <p className="text-xs text-gray-400 font-bold uppercase tracking-widest">{insumos.length} insumos cargados</p>
          </div>
        </div>
        <button onClick={abrirCrear} className="btn-primary flex items-center gap-2 px-5 py-3 font-black">
          <Plus size={18} /> Nuevo Insumo
        </button>
      </div>

      {/* Buscador */}
      <div className="relative">
        <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
        <input type="text" placeholder="Buscar insumo..." value={busqueda}
          onChange={e => setBusqueda(e.target.value)}
          className="w-full pl-11 pr-4 py-3 border-2 border-gray-100 rounded-2xl font-medium focus:ring-2 focus:ring-lila outline-none bg-white" />
        {busqueda && (
          <button onClick={() => setBusqueda('')} className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400">
            <X size={16} />
          </button>
        )}
      </div>

      {/* Modal Formulario */}
      <AnimatePresence>
        {showForm && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
            onClick={cerrarForm}>
            <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-7 space-y-5">

              <div className="flex items-center justify-between">
                <h2 className="text-xl font-black text-gray-900 flex items-center gap-2">
                  <FlaskConical size={22} className="text-lila" />
                  {editingId ? 'Editar Insumo' : 'Nuevo Insumo'}
                </h2>
                <button onClick={cerrarForm} className="p-2 hover:bg-gray-100 rounded-xl"><X size={20} /></button>
              </div>

              {/* Nombre */}
              <div className="space-y-1">
                <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Nombre</label>
                <input type="text" value={form.nombre} placeholder="Ej: Harina 0000"
                  onChange={e => setForm(f => ({ ...f, nombre: e.target.value }))}
                  className="w-full border-2 border-gray-100 rounded-2xl px-4 py-3 font-bold focus:ring-2 focus:ring-lila outline-none" />
              </div>

              {/* Unidad */}
              <div className="space-y-1">
                <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Unidad</label>
                <div className="grid grid-cols-5 gap-2">
                  {UNIDADES.map(u => (
                    <button key={u.value} onClick={() => setForm(f => ({ ...f, unidad: u.value }))}
                      className={`py-2 rounded-xl text-xs font-black transition-all ${
                        form.unidad === u.value ? 'bg-lila text-white shadow-md' : 'bg-gray-100 text-gray-500 hover:bg-lila-suave'
                      }`}>
                      {u.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Precio */}
              <div className="space-y-1">
                <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Precio Unitario</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-black text-sm pointer-events-none">Gs.</span>
                  <input type="text" inputMode="numeric" value={form.precioDisplay} placeholder="0"
                    onChange={e => { const r = fmtInput(e.target.value); setForm(f => ({ ...f, precioDisplay: r.display, precioValor: r.valor })); }}
                    className="w-full pl-12 pr-4 py-3 border-2 border-gray-100 rounded-2xl font-bold text-right focus:ring-2 focus:ring-lila outline-none" />
                </div>
              </div>

              {/* Factor y Merma */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Factor</label>
                  <input type="number" value={form.factor} step="0.01"
                    onChange={e => setForm(f => ({ ...f, factor: e.target.value }))}
                    className="w-full border-2 border-gray-100 rounded-2xl px-4 py-3 font-bold focus:ring-2 focus:ring-lila outline-none" />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Merma (%)</label>
                  <input type="number" value={form.merma} step="0.1" min="0" max="100"
                    onChange={e => setForm(f => ({ ...f, merma: e.target.value }))}
                    className="w-full border-2 border-gray-100 rounded-2xl px-4 py-3 font-bold focus:ring-2 focus:ring-lila outline-none" />
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button onClick={cerrarForm} className="btn-secondary flex-1 py-3 font-black">Cancelar</button>
                <button onClick={handleGuardar} disabled={saving || !form.nombre.trim() || !form.precioValor}
                  className="btn-primary flex-1 py-3 font-black disabled:opacity-50 flex items-center justify-center gap-2">
                  {saving
                    ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    : <Check size={18} />}
                  {editingId ? 'Actualizar' : 'Guardar'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Lista */}
      {filtrados.length === 0 ? (
        <div className="card py-20 text-center space-y-3">
          <Package size={48} className="mx-auto text-gray-200" />
          <p className="text-gray-400 font-bold">
            {busqueda ? 'No se encontraron insumos' : 'No hay insumos cargados aún'}
          </p>
          {!busqueda && (
            <button onClick={abrirCrear} className="btn-primary mx-auto px-6 py-2">
              Agregar el primero
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          <AnimatePresence>
            {filtrados.map((ins) => (
              // ── FIX velocidad: sin delay ni animación de entrada pesada ──
              <motion.div key={ins._id}
                initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                exit={{ opacity: 0 }} transition={{ duration: 0.1 }}
                className="card p-5 space-y-3 hover:shadow-lg transition-shadow">

                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="font-black text-gray-900 break-words" title={ins.nombre}>{ins.nombre}</p>
                    <p className="text-xs text-gray-400 font-bold uppercase tracking-widest mt-0.5">
                      {UNIDADES.find(u => u.value === ins.unidad)?.label ?? ins.unidad}
                    </p>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <button onClick={() => abrirEditar(ins)}
                      className="p-2 hover:bg-lila-suave text-lila rounded-xl transition-colors">
                      <Pencil size={15} />
                    </button>

                    {/* ── FIX: doble click para confirmar, sin window.confirm ── */}
                    {confirmandoId === ins._id ? (
                      <button
                        onClick={() => handleEliminar(ins._id)}
                        className="px-2 py-1 bg-red-500 text-white rounded-xl text-[10px] font-black animate-pulse"
                      >
                        ¿Seguro?
                      </button>
                    ) : (
                      <button
                        onClick={() => handleEliminar(ins._id)}
                        className="p-2 hover:bg-red-50 text-red-400 rounded-xl transition-colors"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-lila-suave rounded-xl p-2 text-center">
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Precio</p>
                    <p className="font-black text-lila-oscuro text-sm">Gs. {formatGs(ins.precioUnitario)}</p>
                  </div>
                  <div className="bg-gray-50 rounded-xl p-2 text-center">
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Factor</p>
                    <p className="font-black text-gray-700 text-sm">{ins.factor ?? 1}</p>
                  </div>
                  <div className="bg-gray-50 rounded-xl p-2 text-center">
                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Merma</p>
                    <p className="font-black text-gray-700 text-sm">{ins.merma ?? 0}%</p>
                  </div>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
