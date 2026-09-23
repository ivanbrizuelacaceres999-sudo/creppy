import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ShoppingBag, Plus, Pencil, Trash2, Search, X, Check, ChevronDown, ChevronUp, Package, Layers, Store } from 'lucide-react';
import { api, socket, invalidarCacheCatalogo } from '../api';
import { Local, LOCAL_LABELS } from '../types';

interface InsumoItem {
  insumoId: string;
  nombre: string;
  unidad: string;
  cantidad: number;
  costo: number;
  _id?: string;
}

interface SubproductoItem {
  productoId: string;
  nombre: string;
  cantidad: number;
  precioUnit: number;
  costoUnit: number;
}

interface Producto {
  _id: string;
  nombre: string;
  categoria: string;
  // El catálogo es compartido — este campo es solo metadata de "qué local
  // lo dio de alta", para estadísticas de venta cruzada entre locales.
  localOrigen?: Local;
  precioVenta: number;
  tipo: 'simple' | 'combo';
  insumos: InsumoItem[];
  productosCombo: SubproductoItem[];
  costoInsumos: number;
  costoOperativo: number;
  costoFijo: number;
  costoManoObra: number;
  costoTotalProduccion: number;
  activo: boolean;
}

interface InsumoDB {
  _id: string;
  nombre: string;
  unidad: string;
  precioUnitario: number;
}

const CATEGORIAS = [
  'Baby Shower Dulce','Combos Baby Shower','Baby Shower Salado',
  'Creppes Dulces','Creppes Salados','Waffles Dulces','Waffles Salados',
  'Sándwiches (Día)','Sándwiches (Noche)','Tostadas','Tortas',
  'Entradas','Picadas','Burgers','Pizzas','Tartas / Postres',
  'Especialidades','Bebidas','Jugos','Cafés','Tragos','Cervezas',
  'Rayas','Agregados','Postres','Otros',
];

const formatGs = (n: number) => Math.round(n).toLocaleString('es-PY');
// Ignora mayúsculas/minúsculas y acentos ("jamon" encuentra "Jamón").
const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
const fmtInput = (raw: string) => {
  const digits = raw.replace(/\D/g, '');
  const valor  = digits === '' ? 0 : parseInt(digits, 10);
  return { display: digits === '' ? '' : valor.toLocaleString('es-PY'), valor };
};

export default function Productos({ localActivo = 'creppy' }: { localActivo?: Local }) {
  const [productos, setProductos]         = useState<Producto[]>([]);
  const [insumosDB, setInsumosDB]         = useState<InsumoDB[]>([]);
  const [busqueda, setBusqueda]           = useState('');
  const [busquedaFiltro, setBusquedaFiltro] = useState('');
  const [catFiltro, setCatFiltro]         = useState('');
  const [localFiltro, setLocalFiltro]     = useState<'' | Local>('');
  const [showForm, setShowForm]           = useState(false);
  const [editingId, setEditingId]         = useState<string | null>(null);

  // Form fields
  const [nombre, setNombre]               = useState('');
  const [categoria, setCategoria]         = useState('');
  const [localOrigen, setLocalOrigen]     = useState<Local>('creppy');
  const [tipo, setTipo]                   = useState<'simple' | 'combo'>('simple');
  const [precioDisplay, setPrecioDisplay] = useState('');
  const [precioValor, setPrecioValor]     = useState(0);

  // Insumos del producto
  const [insumosProducto, setInsumosProducto] = useState<InsumoItem[]>([]);
  const [selInsumoId, setSelInsumoId]     = useState('');
  const [selCantidad, setSelCantidad]     = useState('');

  // Sub-productos (productos dentro de productos)
  const [subproductos, setSubproductos]   = useState<SubproductoItem[]>([]);
  const [selSubProdId, setSelSubProdId]   = useState('');
  const [selSubProdCant, setSelSubProdCant] = useState('');

  const [saving, setSaving]               = useState(false);
  const [toast, setToast]                 = useState('');
  const [expandedId, setExpandedId]       = useState<string | null>(null);

  // ── FIX: confirmar eliminación sin window.confirm ────────
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null);

  // Porcentajes dinámicos desde la DB de costos globales
  const [pctFijo,      setPctFijo]      = useState(0.17);
  const [pctOperativo, setPctOperativo] = useState(0.13);
  const [pctManoObra,  setPctManoObra]  = useState(0.20);
  const [usingDefaults, setUsingDefaults] = useState(true);

  useEffect(() => { cargar(); }, []);

  // Si otro dispositivo edita el catálogo, se refleja acá sin recargar.
  useEffect(() => {
    const handler = () => { invalidarCacheCatalogo(); cargar(); };
    socket.on('productos-cambiados', handler);
    socket.on('insumos-cambiados', handler);
    return () => {
      socket.off('productos-cambiados', handler);
      socket.off('insumos-cambiados', handler);
    };
  }, []);

  // Debounce búsqueda
  useEffect(() => {
    const t = setTimeout(() => setBusquedaFiltro(busqueda), 200);
    return () => clearTimeout(t);
  }, [busqueda]);

  const cargar = async () => {
    try {
      const [pData, iData, pctData] = await Promise.all([
        api.getProductos(),
        api.getInsumos(),
        api.getConfigCostos(),
      ]);
      if (Array.isArray(pData)) setProductos(pData);
      if (Array.isArray(iData)) setInsumosDB(iData);
      if (pctData) {
        setPctFijo(     (pctData.pctFijo      ?? 17) / 100);
        setPctOperativo((pctData.pctOperativo ?? 13) / 100);
        setPctManoObra( (pctData.pctManoObra  ?? 20) / 100);
        setUsingDefaults(!pctData._id);
      }
    } catch (err) { console.error('Error cargando datos:', err); }
  };

  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 2500); };

  // ── Cálculo de costos ────────────────────────────────────
  // Simple : insumos + % (op/fijo/m.obra sobre insumos) + sub-productos
  // Combo  : solo suma de sub-productos (sin %, porque los componentes ya los traen)
  const calcCostos = useCallback(() => {
    const ciInsumos = insumosProducto.reduce((a, i) => a + i.costo, 0);
    const cSub      = subproductos.reduce((a, p) => a + (p.costoUnit * p.cantidad), 0);

    if (tipo === 'combo') {
      // costoInsumos del combo = suma del costoTotalProduccion de cada sub-producto × cantidad
      // Los porcentajes (op/fijo/m.obra) también aplican sobre el combo como producto final
      const co = cSub * pctOperativo;
      const cf = cSub * pctFijo;
      const cm = cSub * pctManoObra;
      return { ci: cSub, co, cf, cm, cSub, total: cSub + co + cf + cm };
    }
    const co = ciInsumos * pctOperativo;
    const cf = ciInsumos * pctFijo;
    const cm = ciInsumos * pctManoObra;
    return { ci: ciInsumos, co, cf, cm, cSub, total: ciInsumos + co + cf + cm + cSub };
  }, [insumosProducto, subproductos, tipo, pctFijo, pctOperativo, pctManoObra]);

  const abrirCrear = () => {
    setNombre(''); setCategoria(''); setTipo('simple');
    setLocalOrigen(localActivo);
    setPrecioDisplay(''); setPrecioValor(0);
    setInsumosProducto([]); setSubproductos([]);
    setSelInsumoId(''); setSelCantidad('');
    setSelSubProdId(''); setSelSubProdCant('');
    setEditingId(null); setShowForm(true);
  };

  const abrirEditar = (p: Producto) => {
    setNombre(p.nombre);
    setCategoria(p.categoria ?? '');
    setLocalOrigen(p.localOrigen ?? 'creppy');
    setTipo(p.tipo ?? 'simple');
    setPrecioDisplay(formatGs(p.precioVenta));
    setPrecioValor(p.precioVenta);
    setInsumosProducto((p.insumos ?? []).map(i => ({
      insumoId: String(i.insumoId), nombre: i.nombre,
      unidad: i.unidad, cantidad: i.cantidad, costo: i.costo,
    })));
    setSubproductos((p.productosCombo ?? []).map(s => ({
      productoId: String(s.productoId),
      nombre:     s.nombre,
      cantidad:   s.cantidad,
      precioUnit: s.precioUnit ?? 0,
      costoUnit:  s.costoUnit  ?? 0,
    })));
    setEditingId(p._id);
    setShowForm(true);
  };

  const cerrarForm = () => {
    setShowForm(false); setEditingId(null);
    setSelInsumoId(''); setSelCantidad('');
    setSelSubProdId(''); setSelSubProdCant('');
  };

  const agregarInsumo = () => {
    const ins = insumosDB.find(i => i._id === selInsumoId);
    const cant = parseFloat(selCantidad);
    if (!ins || !cant || cant <= 0) return;
    setInsumosProducto(prev => [...prev, {
      insumoId: ins._id, nombre: ins.nombre,
      unidad: ins.unidad, cantidad: cant,
      costo: cant * ins.precioUnitario,
    }]);
    setSelInsumoId(''); setSelCantidad('');
  };

  const agregarSubproducto = () => {
    const prod = productos.find(p => p._id === selSubProdId);
    const cant = parseInt(selSubProdCant, 10);
    if (!prod || !cant || cant <= 0) return;
    // Evitar auto-referencia
    if (editingId && prod._id === editingId) {
      showToast('No podés agregar el mismo producto como sub-producto');
      return;
    }
    setSubproductos(prev => [...prev, {
      productoId: prod._id,
      nombre:     prod.nombre,
      cantidad:   cant,
      precioUnit: prod.precioVenta ?? 0,
      costoUnit:  prod.costoTotalProduccion ?? 0,
    }]);
    setSelSubProdId(''); setSelSubProdCant('');
  };

  // Productos disponibles para agregar como sub-producto:
  // - excluye el producto que se está editando (no auto-referencia)
  // - excluye los ya agregados
  // - solo activos
  const productosDisponibles = useMemo(() => {
    const yaAgregados = new Set(subproductos.map(s => s.productoId));
    return productos.filter(p =>
      p.activo !== false &&
      p._id !== editingId &&
      !yaAgregados.has(p._id)
    );
  }, [productos, subproductos, editingId]);

  const handleGuardar = async () => {
    if (!nombre.trim() || !categoria || !precioValor) return;
    // Combo necesita al menos 1 sub-producto
    if (tipo === 'combo' && subproductos.length === 0) {
      showToast('Un combo necesita al menos 1 sub-producto');
      return;
    }

    setSaving(true);
    const { ci, co, cf, cm, total } = calcCostos();

    const data = {
      nombre: nombre.trim(),
      categoria,
      localOrigen,
      tipo,
      precioVenta: precioValor,
      // Insumos: solo aplican a tipo 'simple'
      insumos: tipo === 'simple'
        ? insumosProducto.map(i => ({
            insumoId: i.insumoId, nombre: i.nombre,
            unidad: i.unidad, cantidad: i.cantidad, costo: i.costo,
          }))
        : [],
      // Sub-productos: aplican a ambos tipos
      productosCombo: subproductos.map(s => ({
        productoId: s.productoId,
        nombre:     s.nombre,
        cantidad:   s.cantidad,
        precioUnit: s.precioUnit,
        costoUnit:  s.costoUnit,
      })),
      costoInsumos: ci,
      costoOperativo: co,
      costoFijo: cf,
      costoManoObra: cm,
      costoTotalProduccion: total,
    };
    try {
      if (editingId) { await api.editarProducto(editingId, data); showToast('Producto actualizado ✓'); }
      else           { await api.crearProducto(data);             showToast('Producto creado ✓'); }
      cerrarForm(); cargar();
    } finally { setSaving(false); }
  };

  // ── FIX: eliminar sin window.confirm ────────────────────
  const handleEliminar = async (id: string) => {
    if (confirmandoId !== id) {
      setConfirmandoId(id);
      setTimeout(() => setConfirmandoId(prev => prev === id ? null : prev), 3000);
      return;
    }
    setConfirmandoId(null);
    await api.eliminarProducto(id);
    showToast('Producto eliminado');
    cargar();
  };

  const busquedaNorm = normalizar(busquedaFiltro);
  const filtrados = useMemo(() =>
    productos.filter(p => {
      const matchN = normalizar(p.nombre).includes(busquedaNorm);
      const matchC = !catFiltro || p.categoria === catFiltro;
      const matchL = !localFiltro || (p.localOrigen ?? 'creppy') === localFiltro;
      return matchN && matchC && matchL;
    }),
    [productos, busquedaNorm, catFiltro, localFiltro]
  );

  const cats = Array.from(new Set(productos.map(p => p.categoria).filter(Boolean)));
  const { ci, co, cf, cm, cSub, total } = calcCostos();
  const utilidad = precioValor - total;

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
          <div className="p-2 bg-lila-suave rounded-xl text-lila"><ShoppingBag size={26} /></div>
          <div>
            <h1 className="text-2xl font-black text-gray-900">Productos</h1>
            <p className="text-xs text-gray-400 font-bold uppercase tracking-widest">{productos.length} productos</p>
          </div>
        </div>
        <button onClick={abrirCrear} className="btn-primary flex items-center gap-2 px-5 py-3 font-black">
          <Plus size={18} /> Nuevo Producto
        </button>
      </div>

      {/* Filtros */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
          <input type="text" placeholder="Buscar producto..." value={busqueda}
            onChange={e => setBusqueda(e.target.value)}
            className="w-full pl-11 pr-4 py-3 border-2 border-gray-100 rounded-2xl font-medium focus:ring-2 focus:ring-lila outline-none bg-white" />
        </div>
        <select value={catFiltro} onChange={e => setCatFiltro(e.target.value)}
          className="border-2 border-gray-100 rounded-2xl px-4 py-3 font-bold focus:ring-2 focus:ring-lila outline-none bg-white text-gray-700 min-w-[180px]">
          <option value="">Todas las categorías</option>
          {cats.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={localFiltro} onChange={e => setLocalFiltro(e.target.value as '' | Local)}
          className="border-2 border-gray-100 rounded-2xl px-4 py-3 font-bold focus:ring-2 focus:ring-lila outline-none bg-white text-gray-700 min-w-[160px]">
          <option value="">Todos los locales</option>
          <option value="creppy">{LOCAL_LABELS.creppy}</option>
          <option value="senor-mostaza">{LOCAL_LABELS['senor-mostaza']}</option>
        </select>
      </div>

      {/* Modal Formulario */}
      <AnimatePresence>
        {showForm && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-8 bg-black/40 backdrop-blur-sm overflow-y-auto"
            onClick={cerrarForm}>
            <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl p-7 space-y-5 mb-8">

              <div className="flex items-center justify-between">
                <h2 className="text-xl font-black text-gray-900 flex items-center gap-2">
                  <ShoppingBag size={22} className="text-lila" />
                  {editingId ? 'Editar Producto' : 'Nuevo Producto'}
                </h2>
                <button onClick={cerrarForm} className="p-2 hover:bg-gray-100 rounded-xl"><X size={20} /></button>
              </div>

              {/* ── Selector de TIPO ─────────────────────────── */}
              <div className="space-y-1">
                <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Tipo de producto</label>
                <div className="grid grid-cols-2 gap-2 p-1 bg-gray-100 rounded-2xl">
                  <button
                    type="button"
                    onClick={() => setTipo('simple')}
                    className={`py-2.5 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all ${
                      tipo === 'simple'
                        ? 'bg-white text-lila-oscuro shadow-sm'
                        : 'text-gray-500 hover:text-gray-700'
                    }`}>
                    <Package size={16} />
                    Normal
                  </button>
                  <button
                    type="button"
                    onClick={() => setTipo('combo')}
                    className={`py-2.5 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all ${
                      tipo === 'combo'
                        ? 'bg-white text-lila-oscuro shadow-sm'
                        : 'text-gray-500 hover:text-gray-700'
                    }`}>
                    <Layers size={16} />
                    Combo
                  </button>
                </div>
                <p className="text-[10px] text-gray-400 font-medium pt-1">
                  {tipo === 'simple'
                    ? 'Producto normal: puede contener insumos y/o sub-productos.'
                    : 'Combo: conjunto de otros productos, sin insumos propios.'}
                </p>
              </div>

              {/* ── Selector de LOCAL DE ORIGEN ──────────────── */}
              <div className="space-y-1">
                <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Local de origen</label>
                <div className="grid grid-cols-2 gap-2 p-1 bg-gray-100 rounded-2xl">
                  {(['creppy', 'senor-mostaza'] as Local[]).map(l => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => setLocalOrigen(l)}
                      className={`py-2.5 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all ${
                        localOrigen === l
                          ? 'bg-white text-lila-oscuro shadow-sm'
                          : 'text-gray-500 hover:text-gray-700'
                      }`}>
                      <Store size={16} />
                      {LOCAL_LABELS[l]}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-gray-400 font-medium pt-1">
                  El menú y el stock son compartidos — esto es solo para saber de qué local es el producto en las estadísticas.
                </p>
              </div>

              {/* Nombre + Categoría */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Nombre</label>
                  <input type="text" value={nombre} placeholder="Ej: Crepe Chocolatoso"
                    onChange={e => setNombre(e.target.value)}
                    className="w-full border-2 border-gray-100 rounded-2xl px-4 py-3 font-bold focus:ring-2 focus:ring-lila outline-none" />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Categoría</label>
                  <select value={categoria} onChange={e => setCategoria(e.target.value)}
                    className="w-full border-2 border-gray-100 rounded-2xl px-4 py-3 font-bold focus:ring-2 focus:ring-lila outline-none bg-white text-gray-700">
                    <option value="">Seleccionar...</option>
                    {CATEGORIAS.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>

              {/* Precio */}
              <div className="space-y-1">
                <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Precio de Venta</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-black text-sm pointer-events-none">Gs.</span>
                  <input type="text" inputMode="numeric" value={precioDisplay} placeholder="0"
                    onChange={e => { const r = fmtInput(e.target.value); setPrecioDisplay(r.display); setPrecioValor(r.valor); }}
                    className="w-full pl-12 pr-4 py-3 border-2 border-gray-100 rounded-2xl font-bold text-right focus:ring-2 focus:ring-lila outline-none" />
                </div>
              </div>

              {/* ── Insumos: solo tipo 'simple' ────────────────── */}
              {tipo === 'simple' && (
                <div className="space-y-3">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
                    <Package size={13} /> Insumos del producto
                  </label>

                  <div className="flex gap-2">
                    <select value={selInsumoId} onChange={e => setSelInsumoId(e.target.value)}
                      className="flex-1 border-2 border-gray-100 rounded-2xl px-3 py-2.5 font-bold focus:ring-2 focus:ring-lila outline-none bg-white text-gray-700 text-sm">
                      <option value="">Seleccionar insumo...</option>
                      {insumosDB.map(i => <option key={i._id} value={i._id}>{i.nombre} ({i.unidad})</option>)}
                    </select>
                    <input type="number" step="0.001" value={selCantidad} placeholder="Cant."
                      onChange={e => setSelCantidad(e.target.value)}
                      className="w-24 border-2 border-gray-100 rounded-2xl px-3 py-2.5 font-bold focus:ring-2 focus:ring-lila outline-none text-center" />
                    <button onClick={agregarInsumo}
                      className="bg-lila-suave text-lila p-2.5 rounded-2xl hover:bg-lila hover:text-white transition-all font-black">
                      <Plus size={18} />
                    </button>
                  </div>

                  {insumosProducto.length > 0 && (
                    <div className="border border-gray-100 rounded-2xl overflow-hidden">
                      <table className="w-full text-sm">
                        <thead className="bg-gray-50">
                          <tr>
                            {['Insumo','Cant.','Unidad','Precio','Costo',''].map(h => (
                              <th key={h} className="px-3 py-2 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                          {insumosProducto.map((i, idx) => {
                            const ins = insumosDB.find(d => d._id === i.insumoId);
                            return (
                              <tr key={idx} className="hover:bg-gray-50">
                                <td className="px-3 py-2 font-bold text-gray-800">{i.nombre}</td>
                                <td className="px-3 py-2 text-gray-600">{i.cantidad}</td>
                                <td className="px-3 py-2 text-gray-500">{i.unidad}</td>
                                <td className="px-3 py-2 text-gray-600">Gs. {formatGs(ins?.precioUnitario ?? 0)}</td>
                                <td className="px-3 py-2 font-bold text-lila-oscuro">Gs. {formatGs(i.costo)}</td>
                                <td className="px-3 py-2 text-center">
                                  <button onClick={() => setInsumosProducto(prev => prev.filter((_, j) => j !== idx))}
                                    className="text-red-400 hover:bg-red-50 p-1 rounded-lg"><X size={14} /></button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* ── Sub-productos: ambos tipos ─────────────────── */}
              <div className="space-y-3">
                <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
                  <Layers size={13} /> Sub-productos {tipo === 'combo' && <span className="text-red-400 normal-case font-bold">(obligatorio)</span>}
                </label>

                <div className="flex gap-2">
                  <select value={selSubProdId} onChange={e => setSelSubProdId(e.target.value)}
                    className="flex-1 border-2 border-gray-100 rounded-2xl px-3 py-2.5 font-bold focus:ring-2 focus:ring-lila outline-none bg-white text-gray-700 text-sm">
                    <option value="">Seleccionar producto...</option>
                    {productosDisponibles.map(p => (
                      <option key={p._id} value={p._id}>
                        {p.nombre} — Gs. {formatGs(p.precioVenta)}
                      </option>
                    ))}
                  </select>
                  <input type="number" min="1" step="1" value={selSubProdCant} placeholder="Cant."
                    onChange={e => setSelSubProdCant(e.target.value)}
                    className="w-24 border-2 border-gray-100 rounded-2xl px-3 py-2.5 font-bold focus:ring-2 focus:ring-lila outline-none text-center" />
                  <button onClick={agregarSubproducto}
                    className="bg-lila-suave text-lila p-2.5 rounded-2xl hover:bg-lila hover:text-white transition-all font-black">
                    <Plus size={18} />
                  </button>
                </div>

                {subproductos.length > 0 && (
                  <div className="border border-gray-100 rounded-2xl overflow-hidden">
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50">
                        <tr>
                          {['Producto','Cant.','Precio Unit.','Costo Unit.','Subtotal',''].map(h => (
                            <th key={h} className="px-3 py-2 text-left text-[10px] font-black text-gray-400 uppercase tracking-widest">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-50">
                        {subproductos.map((s, idx) => (
                          <tr key={idx} className="hover:bg-gray-50">
                            <td className="px-3 py-2 font-bold text-gray-800">{s.nombre}</td>
                            <td className="px-3 py-2 text-gray-600">{s.cantidad}</td>
                            <td className="px-3 py-2 text-gray-600">Gs. {formatGs(s.precioUnit)}</td>
                            <td className="px-3 py-2 text-gray-600">Gs. {formatGs(s.costoUnit)}</td>
                            <td className="px-3 py-2 font-bold text-lila-oscuro">Gs. {formatGs(s.costoUnit * s.cantidad)}</td>
                            <td className="px-3 py-2 text-center">
                              <button onClick={() => setSubproductos(prev => prev.filter((_, j) => j !== idx))}
                                className="text-red-400 hover:bg-red-50 p-1 rounded-lg"><X size={14} /></button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Costos calculados */}
              <div className="bg-gray-50 rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between mb-3">
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Desglose de Costos</p>
                  {tipo === 'simple' && usingDefaults && (
                    <span className="text-[10px] text-amber-600 font-bold bg-amber-50 px-2 py-0.5 rounded-full">
                      % por defecto — configurá costos globales
                    </span>
                  )}
                </div>

                {tipo === 'simple' && (
                  <>
                    {[
                      { label: `Costo insumos`,                                         value: ci },
                      { label: `Costo operativo (${Math.round(pctOperativo*100)}%)`,    value: co },
                      { label: `Costo fijo (${Math.round(pctFijo*100)}%)`,              value: cf },
                      { label: `Mano de obra (${Math.round(pctManoObra*100)}%)`,        value: cm },
                    ].map(r => (
                      <div key={r.label} className="flex justify-between text-sm font-medium text-gray-600">
                        <span>{r.label}</span>
                        <span>Gs. {formatGs(r.value)}</span>
                      </div>
                    ))}
                  </>
                )}

                {subproductos.length > 0 && (
                  <div className="flex justify-between text-sm font-medium text-gray-600">
                    <span>Costo sub-productos</span>
                    <span>Gs. {formatGs(cSub)}</span>
                  </div>
                )}

                <div className="border-t border-gray-200 pt-2 flex justify-between font-black">
                  <span>Costo total producción</span>
                  <span>Gs. {formatGs(total)}</span>
                </div>
                {precioValor > 0 && (
                  <div className={`flex justify-between font-black text-base pt-1 ${utilidad >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                    <span>{utilidad >= 0 ? '📈 Ganancia' : '📉 Pérdida'}</span>
                    <span>Gs. {formatGs(Math.abs(utilidad))}</span>
                  </div>
                )}
              </div>

              <div className="flex gap-3 pt-2">
                <button onClick={cerrarForm} className="btn-secondary flex-1 py-3 font-black">Cancelar</button>
                <button onClick={handleGuardar} disabled={saving || !nombre.trim() || !categoria || !precioValor}
                  className="btn-primary flex-1 py-3 font-black disabled:opacity-50 flex items-center justify-center gap-2">
                  {saving ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <Check size={18} />}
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
          <ShoppingBag size={48} className="mx-auto text-gray-200" />
          <p className="text-gray-400 font-bold">
            {busqueda || catFiltro ? 'No se encontraron productos' : 'No hay productos cargados aún'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtrados.map((p) => {
            const expanded   = expandedId === p._id;
            const utilP      = p.precioVenta - (p.costoTotalProduccion || 0);
            const esRentable = utilP > 0;
            const esCombo    = p.tipo === 'combo';
            return (
              <div key={p._id} className="card overflow-hidden hover:shadow-lg transition-shadow">

                <div className="p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="font-black text-gray-900 truncate">{p.nombre}</p>
                        {esCombo && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-black bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full">
                            <Layers size={10} /> COMBO
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 flex-wrap mt-1">
                        <span className="inline-block text-[10px] font-black bg-lila-suave text-lila px-2 py-0.5 rounded-full">
                          {p.categoria || 'Sin categoría'}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-black bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full">
                          <Store size={9} /> {LOCAL_LABELS[p.localOrigen ?? 'creppy']}
                        </span>
                      </div>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <button onClick={() => abrirEditar(p)}
                        className="p-2 hover:bg-lila-suave text-lila rounded-xl transition-colors">
                        <Pencil size={15} />
                      </button>
                      {confirmandoId === p._id ? (
                        <button onClick={() => handleEliminar(p._id)}
                          className="px-2 py-1 bg-red-500 text-white rounded-xl text-[10px] font-black animate-pulse">
                          ¿Seguro?
                        </button>
                      ) : (
                        <button onClick={() => handleEliminar(p._id)}
                          className="p-2 hover:bg-red-50 text-red-400 rounded-xl transition-colors">
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-lila-suave rounded-xl p-2 text-center">
                      <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Precio Venta</p>
                      <p className="font-black text-lila-oscuro">Gs. {formatGs(p.precioVenta)}</p>
                    </div>
                    <div className={`rounded-xl p-2 text-center ${esRentable ? 'bg-green-50' : 'bg-red-50'}`}>
                      <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Utilidad</p>
                      <p className={`font-black ${esRentable ? 'text-green-600' : 'text-red-500'}`}>
                        Gs. {formatGs(Math.abs(utilP))}
                      </p>
                    </div>
                  </div>

                  <button onClick={() => setExpandedId(expanded ? null : p._id)}
                    className="w-full flex items-center justify-between text-xs font-black text-gray-400 hover:text-lila transition-colors pt-1">
                    <span>Ver detalle de costos</span>
                    {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>
                </div>

                {/* Expand */}
                <div
                  className="overflow-hidden border-t border-gray-100 transition-all duration-200"
                  style={{ maxHeight: expanded ? '500px' : '0px', opacity: expanded ? 1 : 0 }}
                >
                  <div className="p-4 space-y-1.5 bg-gray-50 overflow-y-auto" style={{ maxHeight: '500px' }}>
                    {!esCombo && (
                      <>
                        {[
                          { l: 'Costo insumos',    v: p.costoInsumos },
                          { l: 'Op. 13%',          v: p.costoOperativo },
                          { l: 'Fijo 17%',         v: p.costoFijo },
                          { l: 'M. obra 20%',      v: p.costoManoObra },
                        ].map(r => (
                          <div key={r.l} className="flex justify-between text-xs font-bold text-gray-500">
                            <span>{r.l}</span>
                            <span>Gs. {formatGs(r.v || 0)}</span>
                          </div>
                        ))}
                      </>
                    )}
                    {(p.productosCombo?.length ?? 0) > 0 && (
                      <div className="flex justify-between text-xs font-bold text-gray-500">
                        <span>Costo sub-productos</span>
                        <span>Gs. {formatGs((p.productosCombo ?? []).reduce((a, s) => a + (s.costoUnit ?? 0) * s.cantidad, 0))}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-xs font-bold text-gray-900 border-t border-gray-200 pt-1.5 mt-1">
                      <span>Total producción</span>
                      <span>Gs. {formatGs(p.costoTotalProduccion || 0)}</span>
                    </div>

                    {(p.insumos?.length ?? 0) > 0 && (
                      <div className="pt-2 border-t border-gray-200 space-y-1">
                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Insumos</p>
                        {p.insumos.map((ins, idx) => (
                          <div key={idx} className="flex justify-between text-xs text-gray-500 font-medium">
                            <span>{ins.nombre} × {ins.cantidad} {ins.unidad}</span>
                            <span>Gs. {formatGs(ins.costo)}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {(p.productosCombo?.length ?? 0) > 0 && (
                      <div className="pt-2 border-t border-gray-200 space-y-1">
                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Sub-productos</p>
                        {p.productosCombo.map((s, idx) => (
                          <div key={idx} className="flex justify-between text-xs text-gray-500 font-medium">
                            <span>{s.nombre} × {s.cantidad}</span>
                            <span>Gs. {formatGs((s.costoUnit ?? 0) * s.cantidad)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
