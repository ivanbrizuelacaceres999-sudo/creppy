import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  BarChart3, Search, ChevronDown, ChevronUp, Package,
  TrendingUp, TrendingDown, Plus, X, Check, Calendar,
  AlertTriangle, Clock, Trash2,
} from 'lucide-react';
import { api } from '../api';

// ─── Tipos ──────────────────────────────────────────────────
interface Insumo {
  _id: string;
  nombre: string;
  unidad: string;
  precioUnitario: number;
  factor: number;
  merma: number;
}

interface Producto {
  _id: string;
  nombre: string;
  tipo?: string;
  insumos: { insumoId: string; nombre: string; unidad: string; cantidad: number; costo: number }[];
  productosCombo?: { productoId: string; cantidad: number }[];
}

interface Compra {
  _id: string;
  fecha: string;
  cantidad: number;
  precio: number;
  proveedor?: string;
}

interface StockItem extends Insumo {
  compras: Compra[];
  totalComprado: number;
  consumoHistorico: number;
  consumoMesActual: number;
  stockReal: number;
  promDiario: number;
  diasRestantes: number;
  rinde: { producto: string; porciones: number }[];
  estado: 'ok' | 'cuidado' | 'bajo' | 'sindatos';
}

// ─── Helpers ────────────────────────────────────────────────
const formatGs  = (n: number) => Math.round(n).toLocaleString('es-PY');
const fmt2      = (n: number) => Number(n || 0).toFixed(2);
const hoy       = () => new Date().toISOString().split('T')[0];

function parseFecha(str: string): Date | null {
  // DD/MM/YYYY
  const m = String(str || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
  // ISO
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

function keyMes(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function keyDia(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function diasEnMes(y: number, m: number) { return new Date(y, m, 0).getDate(); }
function nombreMes(mk: string) {
  const [y, m] = mk.split('-');
  return new Date(+y, +m - 1, 1).toLocaleDateString('es-PY', { month: 'long', year: 'numeric' });
}

const fmtInput = (raw: string) => {
  const digits = raw.replace(/\D/g, '');
  const valor  = digits === '' ? 0 : parseInt(digits, 10);
  return { display: digits === '' ? '' : valor.toLocaleString('es-PY'), valor };
};

// ─── Cálculo de consumo desde cierres + recetas ─────────────
function calcularConsumo(
  insumoId: string,
  cierres: any[],
  mapaRecetas: Record<string, { insumoId: string; cantidad: number }[]>
) {
  const porDia: Record<string, number> = {};
  const porMes: Record<string, number> = {};
  let total = 0;

  cierres.forEach(cierre => {
    const f = parseFecha(cierre.fecha || cierre.createdAt);
    if (!f) return;
    const kD = keyDia(f);
    const kM = keyMes(f);

    // Incluir items de mesas, deliveries y retiros cerrados
    const fuentes = [
      ...(cierre.mesas           || []),
      ...(cierre.deliveries      || []),
      ...(cierre.retirosCerrados || []),
    ];
    fuentes.forEach((fuente: any) => {
      const items = fuente.items || fuente.filas || [];
      items.forEach((item: any) => {
        const nombreProd = String(item?.consumicion || item?.producto || '').toLowerCase().trim();
        const cant = Number(item?.cantidad) || 0;
        if (!nombreProd || !cant) return;

        const receta = mapaRecetas[nombreProd];
        if (!Array.isArray(receta)) return;

        const ins = receta.find(r => String(r.insumoId) === String(insumoId));
        if (!ins || !ins.cantidad) return;

        const usado = ins.cantidad * cant;
        total += usado;
        porDia[kD] = (porDia[kD] || 0) + usado;
        porMes[kM] = (porMes[kM] || 0) + usado;
      });
    });
  });

  return { porDia, porMes, total };
}

// Elige el mes base para proyección (último mes completo con datos)
function elegirMesBase(porMes: Record<string, number>): string {
  const hoyD = new Date();
  const mkActual = keyMes(hoyD);
  const meses = Object.keys(porMes).sort().reverse();
  for (const mk of meses) {
    if (mk < mkActual && (porMes[mk] || 0) > 0) return mk;
  }
  // fallback: mes anterior
  const mp = new Date(hoyD.getFullYear(), hoyD.getMonth(), 0);
  return keyMes(mp);
}

function promedioDiario(mesBase: string, porDia: Record<string, number>): number {
  const [yS, mS] = mesBase.split('-');
  const y = +yS; const m = +mS;
  const dias = diasEnMes(y, m);
  let total = 0;
  for (let d = 1; d <= dias; d++) {
    const k = `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    total += porDia[k] || 0;
  }
  return dias ? total / dias : 0;
}


// ─── Frecuencia de compra ────────────────────────────────────
function calcularFrecuencia(compras: Compra[]): {
  promDias: number | null;
  ultimaCompra: string | null;
  diasDesdeUltima: number | null;
} {
  if (compras.length === 0) return { promDias: null, ultimaCompra: null, diasDesdeUltima: null };

  // Ordenar por fecha ascendente
  const sorted = [...compras]
    .map(c => ({ ...c, fecha: parseFecha(c.fecha) }))
    .filter(c => c.fecha)
    .sort((a, b) => a.fecha!.getTime() - b.fecha!.getTime());

  if (sorted.length === 0) return { promDias: null, ultimaCompra: null, diasDesdeUltima: null };

  const ultima = sorted[sorted.length - 1].fecha!;
  const ultimaStr = compras.find(c => parseFecha(c.fecha)?.getTime() === ultima.getTime())?.fecha || null;
  const diasDesdeUltima = Math.floor((Date.now() - ultima.getTime()) / 86400000);

  if (sorted.length === 1) return { promDias: null, ultimaCompra: ultimaStr, diasDesdeUltima };

  // Calcular gaps entre compras consecutivas
  let totalDias = 0;
  for (let i = 1; i < sorted.length; i++) {
    totalDias += Math.floor((sorted[i].fecha!.getTime() - sorted[i - 1].fecha!.getTime()) / 86400000);
  }
  const promDias = Math.round(totalDias / (sorted.length - 1));

  return { promDias, ultimaCompra: ultimaStr, diasDesdeUltima };
}

// ─── Mapa de recetas: expande combos a través de sus sub-productos ────────────
// Para un producto simple: { nombreLower → [{ insumoId, cantidad }] }
// Para un combo:           suma los insumos de cada sub-producto × su cantidad
function buildMapaRecetas(
  prod: Producto[]
): Record<string, { insumoId: string; cantidad: number }[]> {
  const mapa: Record<string, { insumoId: string; cantidad: number }[]> = {};

  // Índice rápido por _id para resolver sub-productos
  const porId: Record<string, Producto> = {};
  prod.forEach(p => { porId[p._id] = p; });

  prod.forEach(p => {
    const k = p.nombre.toLowerCase().trim();

    if (p.tipo === 'combo' && p.productosCombo?.length) {
      // Acumular insumos de todos los sub-productos × cantidad en el combo
      const receta: Record<string, number> = {};
      p.productosCombo.forEach(sp => {
        const sub = porId[String(sp.productoId)];
        if (!sub) return;
        (sub.insumos || []).forEach(ins => {
          const id = String(ins.insumoId);
          receta[id] = (receta[id] || 0) + Number(ins.cantidad) * (sp.cantidad || 1);
        });
      });
      mapa[k] = Object.entries(receta).map(([insumoId, cantidad]) => ({ insumoId, cantidad }));
    } else {
      mapa[k] = (p.insumos || []).map(i => ({
        insumoId: String(i.insumoId),
        cantidad: Number(i.cantidad) || 0,
      }));
    }
  });

  return mapa;
}

// ─── COMPONENTE ──────────────────────────────────────────────
export default function Stock() {
  const [insumos, setInsumos]       = useState<Insumo[]>([]);
  const [productos, setProductos]   = useState<Producto[]>([]);
  const [cierres, setCierres]       = useState<any[]>([]);
  const [comprasMap, setComprasMap] = useState<Record<string, Compra[]>>({});
  const [stockItems, setStockItems] = useState<StockItem[]>([]);
  const [busqueda, setBusqueda]     = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading]       = useState(true);
  const [toast, setToast]           = useState('');

  // Formulario compra
  const [comprando, setComprando]           = useState<string | null>(null);
  const [cFecha, setCFecha]                 = useState(hoy());
  const [cCantDisplay, setCCantDisplay]     = useState('');
  const [cCantValor, setCCantValor]         = useState(0);
  const [cPrecioDisplay, setCPrecioDisplay] = useState('');
  const [cPrecioValor, setCPrecioValor]     = useState(0);
  const [cProveedor, setCProveedor]         = useState('');
  const [saving, setSaving]                 = useState(false);
  // Modo ajuste de inventario inicial
  const [isAjuste, setIsAjuste]             = useState(false);

  // Mes seleccionado por insumo para el detalle
  const [mesSelec, setMesSelec] = useState<Record<string, string>>({});

  useEffect(() => { cargar(); }, []);

  const cargar = async () => {
    setLoading(true);
    try {
      const [iData, pData, cData, sData] = await Promise.all([
        api.getInsumos(),
        api.getProductos(),
        api.getCierresTodos(),
        api.getStockCompras(),
      ]);

      const ins: Insumo[]   = Array.isArray(iData) ? iData : [];
      const prod: Producto[] = Array.isArray(pData) ? pData : [];
      const cierresArr      = cData?.ok ? cData.cierres : [];
      const compras         = sData?.ok ? sData.compras : {};

      setInsumos(ins);
      setProductos(prod);
      setCierres(cierresArr);
      setComprasMap(compras);

      calcularStock(ins, prod, cierresArr, compras);
    } finally { setLoading(false); }
  };

  const calcularStock = useCallback((
    ins: Insumo[], prod: Producto[],
    cierresArr: any[], compras: Record<string, Compra[]>
  ) => {
    // Armar mapa de recetas (expande combos a través de sus sub-productos)
    const mapaRecetas = buildMapaRecetas(prod);

    const hoyD = new Date();
    const mesActual = keyMes(hoyD);

    const items: StockItem[] = ins.map(insumo => {
      const comprasInsumo: Compra[] = compras[insumo._id] || [];

      // Si existe un ajuste de inventario inicial, solo contar compras
      // desde esa fecha en adelante e ignorar ventas anteriores.
      const ajusteIdx = [...comprasInsumo]
        .sort((a, b) => (parseFecha(a.fecha)?.getTime() || 0) - (parseFecha(b.fecha)?.getTime() || 0))
        .findLastIndex(c => c.proveedor === '__inventario_inicial__');

      const comprasEfectivas = ajusteIdx >= 0
        ? comprasInsumo.filter(c => {
            const fechaC = parseFecha(c.fecha)?.getTime() || 0;
            const fechaAj = parseFecha(comprasInsumo.filter(x => x.proveedor === '__inventario_inicial__').slice(-1)[0]?.fecha || '')?.getTime() || 0;
            return fechaC >= fechaAj;
          })
        : comprasInsumo;

      const totalComprado = comprasEfectivas.reduce((a, c) => a + c.cantidad, 0);

      // Si hay ajuste, el consumo histórico se cuenta solo desde esa fecha
      const fechaAjuste = ajusteIdx >= 0
        ? parseFecha(comprasInsumo.filter(c => c.proveedor === '__inventario_inicial__').slice(-1)[0]?.fecha || '')
        : null;

      const cierresFiltrados = fechaAjuste
        ? cierresArr.filter(c => {
            const f = parseFecha(c.fecha || c.createdAt);
            return f && f >= fechaAjuste;
          })
        : cierresArr;

      const { porDia, porMes, total: consumoTotal } = calcularConsumo(insumo._id, cierresFiltrados, mapaRecetas);
      const consumoMesActual = porMes[mesActual] || 0;
      const stockReal = totalComprado - consumoTotal;

      const mesBase   = elegirMesBase(porMes);
      const promD     = promedioDiario(mesBase, porDia);
      const diasRest  = promD > 0 ? stockReal / promD : Infinity;

      // Rinde: cuántas porciones de cada producto puede hacer con el stock actual
      const rinde: { producto: string; porciones: number }[] = [];
      Object.entries(mapaRecetas).forEach(([nombreProd, receta]) => {
        const rec = receta.find(r => String(r.insumoId) === String(insumo._id));
        if (!rec || !rec.cantidad) return;
        const porciones = Math.floor(stockReal / rec.cantidad);
        if (porciones > 0) rinde.push({ producto: nombreProd, porciones });
      });
      rinde.sort((a, b) => b.porciones - a.porciones);

      // Estado
      let estado: StockItem['estado'] = 'sindatos';
      if (isFinite(diasRest)) {
        if (diasRest <= 7)       estado = 'bajo';
        else if (diasRest <= 14) estado = 'cuidado';
        else                     estado = 'ok';
      }

      return {
        ...insumo,
        compras: comprasInsumo,
        totalComprado,
        consumoHistorico: consumoTotal,
        consumoMesActual,
        stockReal,
        promDiario: promD,
        diasRestantes: diasRest,
        rinde,
        estado,
      };
    });

    setStockItems(items);
  }, []);

  const showToast = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 2500); };

  const handleAgregarCompra = async () => {
    if (!comprando || !cCantValor) return;
    setSaving(true);
    try {
      const res = await api.crearCompraStock({
        insumoId:  comprando,
        fecha:     cFecha,
        cantidad:  cCantValor,
        precio:    cPrecioValor,
        // Proveedor especial para ajuste de inventario:
        // el stock se calcula desde esta fecha en adelante,
        // ignorando todo el consumo histórico anterior.
        proveedor: isAjuste ? '__inventario_inicial__' : (cProveedor.trim() || undefined),
      });
      if (res?.ok) {
        showToast(isAjuste ? 'Inventario inicial cargado ✓' : 'Compra registrada ✓');
        setComprando(null);
        setCCantDisplay(''); setCCantValor(0);
        setCPrecioDisplay(''); setCPrecioValor(0);
        setCProveedor(''); setIsAjuste(false);
        await cargar();
      }
    } finally { setSaving(false); }
  };

  const handleEliminarCompra = async (id: string) => {
    if (!confirm('¿Eliminar esta compra?')) return;
    await api.eliminarCompraStock(id);
    showToast('Compra eliminada');
    await cargar();
  };

  // Detalle de un mes seleccionado
  const getDetallesMes = (item: StockItem, mesKey: string) => {
    const { porDia } = calcularConsumo(item._id, cierres, buildMapaRecetas(productos));
    const [yS, mS] = mesKey.split('-');
    const y = +yS; const m = +mS;
    const diasMes = diasEnMes(y, m);
    let totalMes = 0; let diasConConsumo = 0;
    for (let d = 1; d <= diasMes; d++) {
      const k = `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
      const v = porDia[k] || 0;
      totalMes += v;
      if (v > 0) diasConConsumo++;
    }
    const semanas: { label: string; total: number }[] = [];
    let sN = 1;
    for (let start = 1; start <= diasMes; start += 7) {
      const end = Math.min(start + 6, diasMes);
      let sum = 0;
      for (let d = start; d <= end; d++) {
        const k = `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
        sum += porDia[k] || 0;
      }
      semanas.push({ label: `Sem ${sN} (${String(start).padStart(2,'0')}-${String(end).padStart(2,'0')})`, total: sum });
      sN++;
    }
    return { totalMes, diasConConsumo, diasMes, promedio: diasMes ? totalMes / diasMes : 0, semanas };
  };

  const filtrados = stockItems.filter(i =>
    i.nombre.toLowerCase().includes(busqueda.toLowerCase())
  );

  const estadoConfig = {
    ok:       { color: 'bg-green-100 text-green-700',  label: '🟢 OK',          bar: 'bg-green-400'  },
    cuidado:  { color: 'bg-amber-100 text-amber-700',  label: '🟡 Cuidado',     bar: 'bg-amber-400'  },
    bajo:     { color: 'bg-red-100 text-red-600',      label: '🔴 Bajo',        bar: 'bg-red-400'    },
    sindatos: { color: 'bg-gray-100 text-gray-500',    label: '⚪ Sin datos',   bar: 'bg-gray-300'   },
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center space-y-4">
          <div className="w-12 h-12 border-4 border-lila border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-gray-400 font-bold text-sm">Calculando stock...</p>
        </div>
      </div>
    );
  }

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
          <div className="p-2 bg-lila-suave rounded-xl text-lila"><BarChart3 size={26} /></div>
          <div>
            <h1 className="text-2xl font-black text-gray-900">Stock Real</h1>
            <p className="text-xs text-gray-400 font-bold uppercase tracking-widest">
              Comprado − Consumido · {insumos.length} insumos
            </p>
          </div>
        </div>
        <div className="relative">
          <Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
          <input type="text" placeholder="Buscar insumo..." value={busqueda}
            onChange={e => setBusqueda(e.target.value)}
            className="pl-11 pr-4 py-3 border-2 border-gray-100 rounded-2xl font-medium focus:ring-2 focus:ring-lila outline-none bg-white w-64" />
        </div>
      </div>

      {/* KPIs rápidos */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Insumos',   value: filtrados.length,                                      color: 'text-gray-900',  bg: 'bg-gray-50'    },
          { label: '🟢 OK',    value: filtrados.filter(i => i.estado === 'ok').length,        color: 'text-green-600', bg: 'bg-green-50'   },
          { label: '🟡 Cuidado',value: filtrados.filter(i => i.estado === 'cuidado').length,  color: 'text-amber-600', bg: 'bg-amber-50'   },
          { label: '🔴 Bajo',  value: filtrados.filter(i => i.estado === 'bajo').length,      color: 'text-red-500',   bg: 'bg-red-50'     },
        ].map(k => (
          <div key={k.label} className={`${k.bg} rounded-2xl p-4 space-y-1`}>
            <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{k.label}</p>
            <p className={`text-2xl font-black ${k.color}`}>{k.value}</p>
          </div>
        ))}
      </div>

      {/* Modal agregar compra */}
      <AnimatePresence>
        {comprando && (() => {
          const ins = insumos.find(i => i._id === comprando);
          return (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
              onClick={() => setComprando(null)}>
              <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} exit={{ scale: 0.9 }}
                onClick={e => e.stopPropagation()}
                className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-7 space-y-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xl font-black text-gray-900 flex items-center gap-2">
                    <Plus size={22} className="text-lila" /> Registrar Compra
                  </h2>
                  <button onClick={() => setComprando(null)} className="p-2 hover:bg-gray-100 rounded-xl"><X size={20} /></button>
                </div>
                <div className="bg-lila-suave rounded-2xl px-4 py-3">
                  <p className="font-black text-lila-oscuro">{ins?.nombre}</p>
                  <p className="text-xs text-gray-500 font-bold">{ins?.unidad} · Ref: Gs. {formatGs(ins?.precioUnitario ?? 0)}</p>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Fecha</label>
                  <input type="date" value={cFecha} onChange={e => setCFecha(e.target.value)}
                    className="w-full border-2 border-gray-100 rounded-2xl px-4 py-3 font-bold focus:ring-2 focus:ring-lila outline-none" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Cantidad ({ins?.unidad})</label>
                    <input type="text" inputMode="numeric" value={cCantDisplay} placeholder="0"
                      onChange={e => { const r = fmtInput(e.target.value); setCCantDisplay(r.display); setCCantValor(r.valor); }}
                      className="w-full border-2 border-gray-100 rounded-2xl px-4 py-3 font-bold text-right focus:ring-2 focus:ring-lila outline-none" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Precio (Gs.)</label>
                    <input type="text" inputMode="numeric" value={cPrecioDisplay} placeholder="0"
                      onChange={e => { const r = fmtInput(e.target.value); setCPrecioDisplay(r.display); setCPrecioValor(r.valor); }}
                      className="w-full border-2 border-gray-100 rounded-2xl px-4 py-3 font-bold text-right focus:ring-2 focus:ring-lila outline-none" />
                  </div>
                </div>
                {/* Toggle: compra normal vs ajuste de inventario */}
                <div className="flex gap-2">
                  <button onClick={() => setIsAjuste(false)}
                    className={`flex-1 py-2 text-sm font-bold rounded-xl border-2 transition-all ${!isAjuste ? 'bg-lila text-white border-lila' : 'bg-white border-gray-200 text-gray-400'}`}>
                    Compra normal
                  </button>
                  <button onClick={() => setIsAjuste(true)}
                    className={`flex-1 py-2 text-sm font-bold rounded-xl border-2 transition-all ${isAjuste ? 'bg-amber-500 text-white border-amber-500' : 'bg-white border-gray-200 text-gray-400'}`}>
                    Inventario inicial
                  </button>
                </div>
                {isAjuste && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs font-semibold text-amber-800">
                    📦 Modo inventario inicial: cargá la cantidad real que tenés hoy.
                    El sistema ignorará ventas anteriores y calculará el stock desde esta fecha.
                  </div>
                )}
                {!isAjuste && (
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Proveedor (opcional)</label>
                    <input type="text" value={cProveedor} placeholder="Ej: Mercado Central" onChange={e => setCProveedor(e.target.value)}
                      className="w-full border-2 border-gray-100 rounded-2xl px-4 py-3 font-bold focus:ring-2 focus:ring-lila outline-none" />
                  </div>
                )}
                <div className="flex gap-3 pt-2">
                  <button onClick={() => { setComprando(null); setIsAjuste(false); }} className="btn-secondary flex-1 py-3 font-black">Cancelar</button>
                  <button onClick={handleAgregarCompra} disabled={saving || !cCantValor}
                    className={`flex-1 py-3 font-black disabled:opacity-50 flex items-center justify-center gap-2 rounded-2xl text-white transition-all ${isAjuste ? 'bg-amber-500 hover:bg-amber-600' : 'btn-primary'}`}>
                    {saving ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <Check size={18} />}
                    {isAjuste ? 'Cargar inventario' : 'Registrar compra'}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          );
        })()}
      </AnimatePresence>

      {/* Lista de insumos */}
      <div className="space-y-3">
        {filtrados.length === 0 ? (
          <div className="card py-20 text-center space-y-3">
            <Package size={48} className="mx-auto text-gray-200" />
            <p className="text-gray-400 font-bold">No hay insumos cargados</p>
          </div>
        ) : (
          <AnimatePresence>
            {filtrados.map((item, i) => {
              const expanded = expandedId === item._id;
              const cfg      = estadoConfig[item.estado];
              const mesKey   = mesSelec[item._id] || '';
              const mesesDisponibles = (() => {
                const { porMes } = calcularConsumo(item._id, cierres, buildMapaRecetas(productos));
                return Object.keys(porMes).sort().reverse();
              })();

              return (
                <motion.div key={item._id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }} transition={{ delay: i * 0.015 }}
                  className="card overflow-hidden">

                  {/* ── Header ──────────────────────────── */}
                  <div className="flex items-center gap-4 px-5 py-4">
                    {/* Barra de estado */}
                    <div className={`w-1.5 h-14 rounded-full shrink-0 ${cfg.bar}`} />

                    {/* Info principal */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-black text-gray-900">{item.nombre}</p>
                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${cfg.color}`}>
                          {cfg.label}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-1 text-xs font-bold text-gray-500">
                        <span>📦 Stock: <b className="text-gray-900">{fmt2(item.stockReal)} {item.unidad}</b></span>
                        <span>📉 Prom/día: <b className="text-gray-700">{fmt2(item.promDiario)} {item.unidad}</b></span>
                        <span>⏳ Proyección: <b className={item.estado === 'bajo' ? 'text-red-500' : 'text-gray-700'}>
                          {isFinite(item.diasRestantes) ? `${Math.max(0, Math.round(item.diasRestantes))} días` : 'Sin datos'}
                        </b></span>
                        {item.rinde.length > 0 && (
                          <span>🍽️ Rinde: <b className="text-lila-oscuro">
                            {item.rinde[0].porciones} × {item.rinde[0].producto}
                          </b></span>
                        )}
                      </div>
                      <p className="text-[10px] text-gray-400 mt-0.5">
                        Comprado: {fmt2(item.totalComprado)} · Consumido total: {fmt2(item.consumoHistorico)} · Este mes: {fmt2(item.consumoMesActual)} {item.unidad}
                      </p>
                    </div>

                    {/* Acciones */}
                    <div className="flex items-center gap-2 shrink-0">
                      <button onClick={() => { setComprando(item._id); setCFecha(hoy()); }}
                        className="bg-lila text-white p-2 rounded-xl hover:bg-lila-oscuro transition-colors">
                        <Plus size={18} />
                      </button>
                      <button onClick={() => setExpandedId(expanded ? null : item._id)}
                        className="p-2 hover:bg-gray-100 rounded-xl transition-colors">
                        {expanded ? <ChevronUp size={18} className="text-gray-400" /> : <ChevronDown size={18} className="text-gray-400" />}
                      </button>
                    </div>
                  </div>

                  {/* ── Detalle expandido ────────────────── */}
                  <AnimatePresence>
                    {expanded && (
                      <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-t border-gray-100">
                        <div className="p-5 space-y-6">

                          {/* Rinde todos los productos */}
                          {item.rinde.length > 0 && (
                            <div className="space-y-2">
                              <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">🍽️ Porciones posibles con el stock actual</p>
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                {item.rinde.slice(0, 6).map((r, idx) => (
                                  <div key={idx} className="bg-lila-suave rounded-xl px-3 py-2">
                                    <p className="text-xs font-bold text-gray-700 truncate capitalize">{r.producto}</p>
                                    <p className="font-black text-lila-oscuro">{r.porciones} uds</p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Consumo por mes */}
                          {mesesDisponibles.length > 0 && (
                            <div className="space-y-3">
                              <div className="flex items-center gap-3 flex-wrap">
                                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-1.5">
                                  <Calendar size={12} /> Detalle por mes
                                </p>
                                <select value={mesKey}
                                  onChange={e => setMesSelec(prev => ({ ...prev, [item._id]: e.target.value }))}
                                  className="border-2 border-gray-100 rounded-xl px-3 py-1.5 text-sm font-bold focus:ring-2 focus:ring-lila outline-none bg-white text-gray-700">
                                  <option value="">Seleccionar mes...</option>
                                  {mesesDisponibles.map(mk => (
                                    <option key={mk} value={mk}>{nombreMes(mk)}</option>
                                  ))}
                                </select>
                              </div>

                              {mesKey && (() => {
                                const det = getDetallesMes(item, mesKey);
                                return (
                                  <div className="bg-gray-50 rounded-2xl p-4 space-y-3">
                                    <p className="text-xs font-black text-gray-500 capitalize">{nombreMes(mesKey)}</p>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
                                      <div>
                                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Total consumido</p>
                                        <p className="font-black text-gray-900">{fmt2(det.totalMes)} {item.unidad}</p>
                                      </div>
                                      <div>
                                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Prom/día calendario</p>
                                        <p className="font-black text-gray-900">{fmt2(det.promedio)} {item.unidad}</p>
                                      </div>
                                      <div>
                                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Días con consumo</p>
                                        <p className="font-black text-gray-900">{det.diasConConsumo} / {det.diasMes}</p>
                                      </div>
                                    </div>
                                    {/* Semanas */}
                                    <div className="space-y-1.5 pt-1 border-t border-gray-200">
                                      <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Desglose semanal</p>
                                      {det.semanas.map((s, idx) => (
                                        <div key={idx} className="flex justify-between text-sm font-bold text-gray-600">
                                          <span>{s.label}</span>
                                          <span className={s.total > 0 ? 'text-gray-900' : 'text-gray-300'}>
                                            {fmt2(s.total)} {item.unidad}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                );
                              })()}
                            </div>
                          )}

                          {/* Frecuencia de compra */}
                          {item.compras.length > 0 && (() => {
                            const freq = calcularFrecuencia(item.compras);
                            return (
                              <div className="bg-blue-50 rounded-2xl p-4 space-y-2">
                                <p className="text-[10px] font-black text-blue-400 uppercase tracking-widest">🔄 Frecuencia de compra</p>
                                <div className="grid grid-cols-3 gap-3 text-sm">
                                  <div>
                                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Cada</p>
                                    <p className="font-black text-gray-900">
                                      {freq.promDias !== null ? `~${freq.promDias} días` : 'Solo 1 compra'}
                                    </p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Última compra</p>
                                    <p className="font-black text-gray-900">{freq.ultimaCompra || '—'}</p>
                                  </div>
                                  <div>
                                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Hace</p>
                                    <p className={`font-black ${
                                      freq.diasDesdeUltima !== null && freq.promDias !== null && freq.diasDesdeUltima > freq.promDias
                                        ? 'text-red-500' : 'text-gray-900'
                                    }`}>
                                      {freq.diasDesdeUltima !== null ? `${freq.diasDesdeUltima} días` : '—'}
                                    </p>
                                  </div>
                                </div>
                                {freq.promDias !== null && freq.diasDesdeUltima !== null && freq.diasDesdeUltima > freq.promDias && (
                                  <p className="text-xs font-bold text-red-500 flex items-center gap-1">
                                    <AlertTriangle size={12}/> Hace más de {freq.promDias} días que no comprás este insumo
                                  </p>
                                )}
                              </div>
                            );
                          })()}

                          {/* Historial de compras */}
                          <div className="space-y-2">
                            <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">📜 Historial de compras</p>
                            {item.compras.length === 0 ? (
                              <p className="text-sm text-gray-400 italic text-center py-4">Sin compras registradas</p>
                            ) : (
                              <div className="space-y-2 max-h-48 overflow-y-auto pr-1 custom-scrollbar">
                                {[...item.compras].reverse().map((c, idx) => (
                                  <div key={c._id ?? idx} className="flex items-center justify-between gap-3 p-3 bg-gray-50 rounded-xl">
                                    <div className="flex items-center gap-3 min-w-0">
                                      <Calendar size={14} className="text-gray-300 shrink-0" />
                                      <div className="min-w-0">
                                        <p className="text-sm font-bold text-gray-700">{c.fecha}</p>
                                        {c.proveedor && <p className="text-[10px] text-gray-400 truncate">{c.proveedor}</p>}
                                      </div>
                                    </div>
                                    <div className="text-right shrink-0">
                                      <p className="font-black text-gray-900">+{fmt2(c.cantidad)} {item.unidad}</p>
                                      {c.precio > 0 && <p className="text-[10px] text-gray-400">Gs. {formatGs(c.precio)}</p>}
                                    </div>
                                    {c._id && (
                                      <button onClick={() => handleEliminarCompra(c._id)}
                                        className="p-1.5 hover:bg-red-50 text-red-400 rounded-lg transition-colors shrink-0">
                                        <Trash2 size={14} />
                                      </button>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}
      </div>
    </div>
  );
}
