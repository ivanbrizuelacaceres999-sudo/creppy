import React, { useState, useEffect, useRef } from 'react';
import {
  Wallet, TrendingUp, ArrowDownCircle, ArrowUpCircle, History,
  DollarSign, CheckCircle, CreditCard, Smartphone, Receipt,
  Calendar, Search, Loader2, FileDown, ChevronDown,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { api, socket } from '../api';
import { exportarCajaAExcel, exportarResumenPeriodo } from './exportarCaja';
import * as XLSX from 'xlsx';

// ─── Helpers de fecha ───────────────────────────────────────
const isoHoy     = () => new Date().toISOString().split('T')[0];
const isoToLocal = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};
const localToIso = (loc: string) => {
  const [d, m, y] = loc.split('/');
  return `${y}-${m}-${d}`;
};

// ─── Formateo numérico estilo Guaraní (85.000) ──────────────
const formatGs = (n: number): string =>
  Math.round(n || 0).toLocaleString('es-PY').replace(/,/g, '.');

// ─────────────────────────────────────────────────────────────
// NORMALIZAR MESA — compatibiliza formato viejo y nuevo
// ─────────────────────────────────────────────────────────────
function normalizeMesa(m: any) {
  const filas: any[] = (m.filas ?? m.items ?? []).map((it: any) => ({
    producto:   it.producto   ?? it.consumicion ?? '—',
    cantidad:   it.cantidad   ?? 1,
    agregados:  it.agregados  ?? [],
    precioUnit: it.precioUnit ?? it.precioUnitario ?? 0,
    total:      it.total      ?? (it.precioUnit ?? it.precioUnitario ?? 0) * (it.cantidad ?? 1),
    nota:       it.nota       ?? '',
  }));

  let pagos: { metodo: string; monto: number }[] = [];
  if (Array.isArray(m.pagos) && m.pagos.length > 0) {
    pagos = m.pagos;
  } else if (m.metodoPagoTotal && m.total) {
    pagos = [{ metodo: m.metodoPagoTotal, monto: m.total }];
  }

  const totalFinal =
    pagos.reduce((s, p) => s + p.monto, 0) ||
    m.total ||
    filas.reduce((s: number, f: any) => s + f.total, 0);

  return { ...m, filas, pagos, totalFinal };
}

// ─── Input con puntos de miles en tiempo real ────────────────
function MontoInput({
  value, onChange, onEnter, placeholder = '0', className = '', autoFocus = false,
}: {
  value: string;
  onChange: (digits: string) => void;
  onEnter?: () => void;
  placeholder?: string;
  className?: string;
  autoFocus?: boolean;
}) {
  const digits    = value.replace(/\D/g, '');
  const displayed = digits === '' ? '' : Number(digits).toLocaleString('es-PY').replace(/,/g, '.');
  return (
    <input
      type="text"
      inputMode="numeric"
      autoFocus={autoFocus}
      value={displayed}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
      onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
      placeholder={placeholder}
      className={className}
    />
  );
}

// ────────────────────────────────────────────────────────────
export default function Caja() {
  const [viewingHistory, setViewingHistory]   = useState(false);
  const [selectedDate, setSelectedDate]       = useState(isoToLocal(isoHoy()));

  const [montoInicial, setMontoInicial]   = useState('');
  const [fechaApertura, setFechaApertura] = useState(isoHoy());
  const [abriendo, setAbriendo]           = useState(false);

  const [history, setHistory]             = useState<any[]>([]);
  const [expandedMonth, setExpandedMonth] = useState<string | null>(null);
  const [searchTerm, setSearchTerm]       = useState('');
  const [currentCaja, setCurrentCaja]     = useState<any>(null);
  const [selectedMesa, setSelectedMesa]   = useState<any>(null);
  const [tickets, setTickets]             = useState<any[]>([]);

  // ── Export dropdown ──────────────────────────────────────
  const [showExportMenu, setShowExportMenu] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  // Cerrar dropdown al hacer click afuera
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Retiro / Ingreso de efectivo
  const [tipoMovimiento, setTipoMovimiento] = useState<'retiro' | 'ingreso'>('retiro');
  const [nuevoRetiro, setNuevoRetiro] = useState({
    monto: '', motivo: '', insumoId: '', insumoNombre: '', insumoUnidad: '', insumoCantidad: '', insumoNuevoPrecio: ''
  });
  const [nuevoIngreso, setNuevoIngreso] = useState({ monto: '', descripcion: '' });
  const [insumos, setInsumos] = useState<any[]>([]);
  const [showInsumoPanel, setShowInsumoPanel] = useState(false);
  const [showConfirmCerrar, setShowConfirmCerrar] = useState(false);

  useEffect(() => {
    fetchCurrentCaja();
    fetchHistory();
    api.getInsumos().then(data => setInsumos(Array.isArray(data) ? data : [])).catch(() => {});
    api.getTickets().then((res: any) => setTickets(res?.ok ? res.tickets : (Array.isArray(res) ? res : []))).catch(() => {});
    socket.on('caja-actualizada', () => { fetchCurrentCaja(); fetchHistory(); });
    socket.on('ticket-creado', () => { api.getTickets().then((res: any) => setTickets(res?.ok ? res.tickets : (Array.isArray(res) ? res : []))).catch(() => {}); });
    return () => { socket.off('caja-actualizada'); socket.off('ticket-creado'); };
  }, []);

  const fetchCurrentCaja = async () => {
    try { setCurrentCaja(await api.getCashRegister()); }
    catch (err) { console.error(err); }
  };

  const fetchHistory = async () => {
    try { setHistory(await api.getCashRegisterHistory()); }
    catch (err) { console.error(err); }
  };

  const handleAbrirCaja = async () => {
    const monto = parseInt(montoInicial, 10);
    if (isNaN(monto) || monto < 0) return;
    setAbriendo(true);
    try {
      const resp = await api.setInitialCash(monto, '');
      if (resp && resp.success === false) {
        alert('No se pudo abrir la caja: ' + (resp.message || 'Error desconocido'));
        return;
      }
      setMontoInicial('');
      await Promise.all([fetchCurrentCaja(), fetchHistory()]);
    } catch (err: any) {
      console.error(err);
      alert('Error de conexión: ' + (err?.message || ''));
    }
    finally { setAbriendo(false); }
  };

  const handleAddRetiro = async () => {
    const monto = parseInt(nuevoRetiro.monto, 10);
    if (isNaN(monto) || monto <= 0 || !nuevoRetiro.motivo.trim()) return;
    const hora = new Date().toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });
    try {
      await api.addWithdrawal({ monto, descripcion: nuevoRetiro.motivo });
      setCurrentCaja((prev: any) => prev ? { ...prev, retiros: [...(prev.retiros || []), { monto, descripcion: nuevoRetiro.motivo, hora }] } : prev);
      await fetchCurrentCaja();

      if (nuevoRetiro.insumoId) {
        const cantNum   = parseFloat(nuevoRetiro.insumoCantidad) || 0;
        const precioNum = parseInt(nuevoRetiro.insumoNuevoPrecio) || 0;
        if (cantNum > 0) {
          await api.crearCompraStock({
            insumoId:  nuevoRetiro.insumoId,
            fecha:     new Date().toISOString().split('T')[0],
            cantidad:  cantNum,
            precio:    precioNum || Math.round(monto / cantNum),
            proveedor: 'Retiro de caja',
          });
        }
      }

      setNuevoRetiro({ monto: '', motivo: '', insumoId: '', insumoNombre: '', insumoUnidad: '', insumoCantidad: '', insumoNuevoPrecio: '' });
      setShowInsumoPanel(false);
    } catch (err) { console.error(err); }
  };

  const handleAddIngreso = async () => {
    const monto = parseInt(nuevoIngreso.monto, 10);
    if (isNaN(monto) || monto <= 0 || !nuevoIngreso.descripcion.trim()) return;
    const hora = new Date().toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });
    try {
      await api.addIngreso({ monto, descripcion: nuevoIngreso.descripcion });
      setCurrentCaja((prev: any) => prev ? { ...prev, ingresos: [...(prev.ingresos || []), { monto, descripcion: nuevoIngreso.descripcion, hora }] } : prev);
      await fetchCurrentCaja();
      setNuevoIngreso({ monto: '', descripcion: '' });
    } catch (err) { console.error(err); }
  };

  const handleCerrarCaja = async () => {
    try {
      await api.closeCashRegister();
      setShowConfirmCerrar(false);
      setCurrentCaja(null);
      await fetchHistory();
    } catch (err) { console.error(err); }
  };

  const todayLocal = isoToLocal(isoHoy());
  const isToday    = selectedDate === todayLocal;

  const cajaNoAbierta =
    isToday &&
    (
      !currentCaja ||
      currentCaja.cajaInicial === null ||
      currentCaja.cajaInicial === undefined ||
      (currentCaja.cerradaEn !== null && currentCaja.cerradaEn !== undefined) ||
      currentCaja.estado === 'cerrada' ||
      currentCaja.estado === 'closed'  ||
      currentCaja.isClosed === true
    );

  // ─── Helpers para obtener datos del período ─────────────────
  /**
   * Parsea la fecha de un registro de caja de forma robusta.
   * Soporta: "DD/MM/YYYY", "YYYY-MM-DD", ISO completo "YYYY-MM-DDTHH:..."
   */
  const parseFechaRegistro = (h: any): Date | null => {
    const raw = h.fecha || h.createdAt;
    if (!raw) return null;
    const s = String(raw);
    // Formato DD/MM/YYYY
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
      const [d, m, y] = s.split('/');
      return new Date(Number(y), Number(m) - 1, Number(d));
    }
    // ISO o YYYY-MM-DD (con o sin hora)
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  };

  /** Retorna los registros del historial correspondientes a la semana
   *  (lunes–domingo) que contiene la fecha seleccionada. */
  const getDatosSemana = (): any[] => {
    const base   = new Date(selectedISO + 'T00:00:00');
    const dow    = base.getDay();
    const lunes  = new Date(base);
    lunes.setDate(base.getDate() - ((dow + 6) % 7));
    lunes.setHours(0, 0, 0, 0);
    const domingo = new Date(lunes);
    domingo.setDate(lunes.getDate() + 6);
    domingo.setHours(23, 59, 59, 999);

    const all = [...history];
    if (currentCaja) all.push(currentCaja);

    return all.filter(h => {
      const d = parseFechaRegistro(h);
      return d !== null && d >= lunes && d <= domingo;
    });
  };

  /** Retorna todos los registros del mes y año de la fecha seleccionada. */
  const getDatosMes = (): any[] => {
    const [y, m] = selectedISO.split('-').map(Number);
    const desde  = new Date(y, m - 1, 1, 0, 0, 0, 0);
    const hasta  = new Date(y, m, 0, 23, 59, 59, 999);

    const all = [...history];
    if (currentCaja) all.push(currentCaja);

    return all.filter(h => {
      const d = parseFechaRegistro(h);
      return d !== null && d >= desde && d <= hasta;
    });
  };

  /** Etiqueta amigable del mes de la fecha seleccionada. */
  const labelMes = (): string => {
    const isoSel = selectedDate.includes('/') ? localToIso(selectedDate) : selectedDate;
    const [y, m] = isoSel.split('-');
    const d = new Date(Number(y), Number(m) - 1);
    return new Intl.DateTimeFormat('es-PY', { month: 'long', year: 'numeric' }).format(d);
  };

  // ─── PANTALLA APERTURA ───────────────────────────────────
  if (cajaNoAbierta) {
    const montoNum    = parseInt(montoInicial, 10);
    const showPreview = montoInicial !== '' && !isNaN(montoNum);
    const canOpen     = !abriendo && montoInicial.length > 0;

    return (
      <div className="flex items-center justify-center min-h-[70vh] p-4">
        <motion.div
          initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 260, damping: 22 }}
          className="card w-full max-w-md p-8 shadow-2xl"
        >
          <div className="flex flex-col items-center gap-2 mb-8">
            <div className="w-20 h-20 bg-lila-suave rounded-full flex items-center justify-center text-lila">
              <Wallet size={40} />
            </div>
            <h2 className="text-2xl font-black text-gray-900">Apertura de Caja</h2>
            <p className="text-gray-400 font-medium text-sm text-center">
              Completá la fecha y el monto inicial para comenzar el día operativo.
            </p>
          </div>

          <div className="space-y-5">
            <div className="space-y-1">
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">
                Fecha de apertura
              </label>
              <div className="relative">
                <Calendar size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                <input type="date" value={fechaApertura} onChange={(e) => setFechaApertura(e.target.value)}
                  className="w-full pl-11 pr-4 py-3 border-2 border-gray-100 rounded-2xl font-bold text-gray-700 focus:ring-2 focus:ring-lila outline-none" />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">
                Monto inicial en caja
              </label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-black text-sm pointer-events-none select-none">Gs</span>
                <MontoInput value={montoInicial} onChange={setMontoInicial} onEnter={handleAbrirCaja}
                  placeholder="0" autoFocus
                  className="w-full pl-12 pr-4 py-4 border-2 border-gray-100 rounded-2xl text-center text-2xl font-black focus:ring-2 focus:ring-lila outline-none" />
              </div>
            </div>

            {showPreview && (
              <div className="bg-lila-suave rounded-2xl p-4 text-sm space-y-1.5 border border-lila/20">
                <p className="text-lila font-black text-[10px] uppercase tracking-widest">Resumen de apertura</p>
                <div className="flex justify-between text-gray-700 font-bold">
                  <span>Fecha</span><span>{isoToLocal(fechaApertura)}</span>
                </div>
                <div className="flex justify-between text-gray-700 font-bold">
                  <span>Caja inicial</span><span>Gs {formatGs(montoNum)}</span>
                </div>
              </div>
            )}

            <button onClick={handleAbrirCaja} disabled={!canOpen}
              className="btn-primary w-full py-4 text-lg font-black shadow-lg disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2">
              {abriendo ? <Loader2 size={22} className="animate-spin" /> : <CheckCircle size={22} />}
              {abriendo ? 'Abriendo...' : 'Abrir Caja'}
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  // ─── VISTA PRINCIPAL ─────────────────────────────────────
  const groupedHistory = history.reduce((acc: any, item: any) => {
    if (!item.fecha?.includes('/')) return acc;
    const [, month, year] = item.fecha.split('/');
    const y = parseInt(year), m = parseInt(month);
    if (isNaN(y) || isNaN(m) || m < 1 || m > 12) return acc;
    const d = new Date(y, m - 1);
    if (isNaN(d.getTime())) return acc;
    const key = new Intl.DateTimeFormat('es-PY', { month: 'long', year: 'numeric' }).format(d);
    if (!acc[key]) acc[key] = [];
    acc[key].push(item);
    return acc;
  }, {});

  // Normaliza cualquier fecha a YYYY-MM-DD para comparar
  const normFechaISO = (raw: any): string => {
    if (!raw) return '';
    const s = String(raw);
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
      const [d, m, y] = s.split('/');
      return `${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
    }
    // ISO completo o YYYY-MM-DD
    return s.substring(0, 10);
  };
  const selectedISO  = normFechaISO(selectedDate);
  const displayData  = isToday
    ? currentCaja
    : history.find(h => normFechaISO(h.fecha || h.createdAt) === selectedISO);
  const currentCajaInicial = displayData?.cajaInicial || 0;
  const currentRetiros     = displayData?.retiros?.reduce((s: number, r: any) => s + r.monto, 0) || 0;
  const currentIngresos    = displayData?.ingresos?.reduce((s: number, r: any) => s + r.monto, 0) || 0;
  const totalVentas        = displayData?.totalGeneral || 0;

  // ─── Helpers tickets — ganancia real ────────────────────
  const ticketsDeDia = (iso: string) =>
    tickets.filter(t => t.cerradaEn && new Date(t.cerradaEn).toISOString().startsWith(iso));

  const ticketsDeRango = (desde: Date, hasta: Date) =>
    tickets.filter(t => { if (!t.cerradaEn) return false; const d = new Date(t.cerradaEn); return d >= desde && d <= hasta; });

  const sumarGanancia    = (ts: any[]) => ts.reduce((s, t) => s + (t.gananciaTotal  || 0), 0);
  const sumarFacturacion = (ts: any[]) => ts.reduce((s, t) => s + (t.totalCobrado   || 0), 0);

  const ticketsHoy          = ticketsDeDia(selectedISO);
  const gananciaHoy         = sumarGanancia(ticketsHoy);
  const gananciaLocalHoy    = sumarGanancia(ticketsHoy.filter((t: any) => t.canal === 'mesa'));
  const gananciaDeliveryHoy = sumarGanancia(ticketsHoy.filter((t: any) => t.canal === 'delivery'));

  const ticketsSemana = (() => {
    const base = new Date(selectedISO + 'T00:00:00');
    const dow  = base.getDay();
    const lun  = new Date(base); lun.setDate(base.getDate() - ((dow + 6) % 7)); lun.setHours(0,0,0,0);
    const dom  = new Date(lun);  dom.setDate(lun.getDate() + 6);                dom.setHours(23,59,59,999);
    return ticketsDeRango(lun, dom);
  })();
  const gananciaSemana    = sumarGanancia(ticketsSemana);
  const facturacionSemana = sumarFacturacion(ticketsSemana);

  const ticketsMes = (() => {
    const [y, m] = selectedISO.split('-').map(Number);
    return ticketsDeRango(new Date(y, m-1, 1, 0,0,0,0), new Date(y, m, 0, 23,59,59,999));
  })();
  const gananciaMes    = sumarGanancia(ticketsMes);
  const facturacionMes = sumarFacturacion(ticketsMes);

  const getMesaTotal = (m: any) => {
    if (Array.isArray(m.pagos) && m.pagos.length > 0)
      return m.pagos.reduce((s: number, p: any) => s + p.monto, 0);
    return m.total || 0;
  };

  const getMesaItemCount = (m: any) =>
    (m.filas ?? m.items ?? []).length;

  // Lista unificada de ventas cerradas: mesas + deliveries + pedidos a retirar.
  // Los tres se guardan en buckets distintos en el servidor; acá se combinan
  // para mostrarlos juntos con su detalle clickeable.
  const cerradasHoy: any[] = [
    ...(displayData?.mesas || []).map((m: any) => ({ ...m, _tipo: m.numero === 'delivery' ? 'delivery' : 'mesa' })),
    ...(displayData?.deliveries || []).map((d: any) => ({ ...d, _tipo: 'delivery' })),
    ...(displayData?.retirosCerrados || []).map((r: any) => ({ ...r, _tipo: 'retiro' })),
  ];

  const labelCerrada = (item: any) =>
    item._tipo === 'delivery' ? `🛵 Delivery${item.numero && item.numero !== 'delivery' ? ' ' + item.numero : ''}`
    : item._tipo === 'retiro' ? `🛍 A Retirar${item.numero ? ' ' + item.numero : ''}`
    : `Mesa ${item.numero}`;

  const stats: any[] = [
    { label: 'Caja Inicial',    value: currentCajaInicial,                                                        icon: Wallet,          color: 'text-blue-500'   },
    { label: 'Ventas Efectivo', value: displayData?.totalEfectivo      || 0,                                      icon: DollarSign,      color: 'text-green-500'  },
    { label: 'Ventas Tarjeta',  value: displayData?.totalTarjeta       || 0,                                      icon: CreditCard,      color: 'text-purple-500' },
    { label: 'Ventas Transf.',  value: displayData?.totalTransferencia || 0,                                      icon: Smartphone,      color: 'text-orange-500' },
    { label: 'Ventas QR',       value: displayData?.totalQR            || 0,                                      icon: Smartphone,      color: 'text-cyan-500'   },
    { label: 'Delivery',        value: displayData?.gananciaDelivery   || 0,                                      icon: TrendingUp,      color: 'text-blue-600'   },
    { label: 'A Retirar',       value: displayData?.gananciaRetiro     || 0,                                      icon: TrendingUp,      color: 'text-yellow-600' },
    { label: 'Reservas',        value: displayData?.gananciaReserva    || 0,                                      icon: TrendingUp,      color: 'text-pink-500'   },
    { label: 'Total Ventas',    value: totalVentas,                                                               icon: TrendingUp,      color: 'text-green-600'  },
    { label: 'Total Retiros',   value: currentRetiros,                                                                          icon: ArrowDownCircle, color: 'text-red-500'    },
    { label: 'Ingresos Caja',  value: currentIngresos,                                                                          icon: ArrowUpCircle,   color: 'text-blue-500'   },
    { label: 'Efectivo Actual', value: (displayData?.totalEfectivo||0) + currentCajaInicial - currentRetiros + currentIngresos, icon: ArrowUpCircle,   color: 'text-lila'       },
    { label: '★ Ganancia Real',   value: gananciaHoy,                                                               icon: TrendingUp,      color: 'text-emerald-600', highlight: true },
    { label: '↑ Mesa',            value: gananciaLocalHoy,                                                          icon: TrendingUp,      color: 'text-emerald-500', highlight: true },
    { label: '🛵 Delivery',       value: gananciaDeliveryHoy,                                                       icon: TrendingUp,      color: 'text-emerald-500', highlight: true },
  ];

  const exportarTicketsXLSX = (ts: any[], nombrePeriodo: string) => {
    if (ts.length === 0) { alert('No hay tickets para este período'); return; }
    const resumen = ts.map((t: any, i: number) => ({
      '#':                   i + 1,
      'Fecha':               t.cerradaEn ? new Date(t.cerradaEn).toLocaleDateString('es-PY') : '—',
      'Hora':                t.cerradaEn ? new Date(t.cerradaEn).toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' }) : '—',
      'Canal':               t.canal === 'delivery' ? 'Delivery' : 'Mesa',
      'Referencia':          t.referencia,
      'Usuario':             t.usuario || '—',
      'Facturación (Gs)':    formatGs(t.totalCobrado  || 0),
      'Costo Total (Gs)':    formatGs(t.totalCosto    || 0),
      'Ganancia Real (Gs)':  formatGs(t.gananciaTotal || 0),
      'Descuento (Gs)':      formatGs(t.descuento     || 0),
      'Método de Pago':      (t.pagos || []).map((p: any) => `${p.metodo} Gs${formatGs(p.monto)}`).join(' + ') || '—',
    }));
    const lineas: any[] = [];
    ts.forEach((t: any) => {
      (t.lineas || []).forEach((l: any) => {
        lineas.push({
          'Fecha':               t.cerradaEn ? new Date(t.cerradaEn).toLocaleDateString('es-PY') : '—',
          'Canal':               t.canal === 'delivery' ? 'Delivery' : 'Mesa',
          'Ref.':                t.referencia,
          'Producto':            l.producto,
          'Categoría':           l.categoria || '—',
          'Cantidad':            l.cantidad,
          'Precio Venta (Gs)':   formatGs(l.precioVentaUnitario || 0),
          'Costo Unit. (Gs)':    formatGs(l.costoTotalUnitario  || 0),
          'Ganancia Unit. (Gs)': formatGs(l.gananciaUnitaria    || 0),
          'Total Línea (Gs)':    formatGs(l.totalLinea          || 0),
          'Ganancia Línea (Gs)': formatGs(l.gananciaLinea       || 0),
        });
      });
    });
    const totalFact = sumarFacturacion(ts);
    const totalGan  = sumarGanancia(ts);
    const totalCost = ts.reduce((s: number, t: any) => s + (t.totalCosto || 0), 0);
    const totales = [
      { 'Concepto': 'Tickets totales',          'Valor': ts.length },
      { 'Concepto': 'Facturación total (Gs)',    'Valor': formatGs(totalFact) },
      { 'Concepto': 'Costo total (Gs)',          'Valor': formatGs(totalCost) },
      { 'Concepto': 'Ganancia real total (Gs)',  'Valor': formatGs(totalGan)  },
      { 'Concepto': 'Margen promedio (%)',       'Valor': totalFact > 0 ? `${(totalGan / totalFact * 100).toFixed(1)}%` : '0%' },
      { 'Concepto': '',                          'Valor': '' },
      { 'Concepto': 'Ganancia — Mesa (Gs)',      'Valor': formatGs(sumarGanancia(ts.filter((t: any) => t.canal === 'mesa'))) },
      { 'Concepto': 'Ganancia — Delivery (Gs)',  'Valor': formatGs(sumarGanancia(ts.filter((t: any) => t.canal === 'delivery'))) },
      { 'Concepto': 'Tickets — Mesa',            'Valor': ts.filter((t: any) => t.canal === 'mesa').length },
      { 'Concepto': 'Tickets — Delivery',        'Valor': ts.filter((t: any) => t.canal === 'delivery').length },
    ];
    const wb  = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(totales);
    const ws2 = XLSX.utils.json_to_sheet(resumen);
    const ws3 = XLSX.utils.json_to_sheet(lineas.length ? lineas : [{ 'Sin datos': '' }]);
    ws1['!cols'] = [{wch:30},{wch:20}];
    ws2['!cols'] = [{wch:4},{wch:12},{wch:8},{wch:10},{wch:10},{wch:14},{wch:18},{wch:18},{wch:20},{wch:14},{wch:35}];
    ws3['!cols'] = [{wch:12},{wch:10},{wch:6},{wch:28},{wch:14},{wch:9},{wch:18},{wch:18},{wch:20},{wch:18},{wch:20}];
    XLSX.utils.book_append_sheet(wb, ws1, 'Resumen');
    XLSX.utils.book_append_sheet(wb, ws2, 'Tickets');
    XLSX.utils.book_append_sheet(wb, ws3, 'Detalle Productos');
    XLSX.writeFile(wb, `ganancia_real_${nombrePeriodo.replace(/[^a-zA-Z0-9]/g,'_')}.xlsx`);
  };

  // ─── Datos para exportar por período ─────────────────────
  const datosSemana = getDatosSemana();
  const datosMes    = getDatosMes();

  return (
    <div className="space-y-6 sm:space-y-8">

      {/* ── Modal Detalle Mesa ── */}
      <AnimatePresence>
        {selectedMesa && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
            onClick={() => setSelectedMesa(null)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[85vh] overflow-hidden flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="bg-lila-oscuro text-white px-5 py-4 flex items-center justify-between shrink-0">
                <div>
                  <h3 className="text-xl font-black">
                    {(selectedMesa._tipo === 'delivery' || selectedMesa.numero === 'delivery')
                      ? `🛵 Delivery${selectedMesa.numero && selectedMesa.numero !== 'delivery' ? ' ' + selectedMesa.numero : ''}`
                      : selectedMesa._tipo === 'retiro'
                        ? `🛍 A Retirar${selectedMesa.numero ? ' ' + selectedMesa.numero : ''}`
                        : `Mesa ${selectedMesa.numero}`}
                  </h3>
                  <div className="flex items-center gap-3 mt-0.5">
                    {selectedMesa.usuario && (
                      <span className="text-xs text-white/70 font-medium">{selectedMesa.usuario}</span>
                    )}
                    {selectedMesa.fecha && (
                      <span className="text-xs text-white/50 font-medium">{selectedMesa.fecha}</span>
                    )}
                  </div>
                </div>
                <button onClick={() => setSelectedMesa(null)}
                  className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center hover:bg-white/30 transition-colors font-black text-lg shrink-0">
                  ×
                </button>
              </div>

              <div className="overflow-y-auto flex-1">
                {/* Productos consumidos */}
                <div className="p-5 space-y-3">
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
                    <Receipt size={13} /> Productos Consumidos
                  </p>
                  {selectedMesa.filas?.length > 0 ? (
                    <div className="space-y-2">
                      {selectedMesa.filas.map((item: any, i: number) => (
                        <div key={i} className="flex justify-between items-start p-3 bg-gray-50 rounded-xl gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              {item.cantidad > 1 && (
                                <span className="bg-lila-suave text-lila-oscuro text-xs font-black px-2 py-0.5 rounded-full shrink-0">
                                  {item.cantidad}×
                                </span>
                              )}
                              <span className="font-bold text-sm text-gray-900">{item.producto}</span>
                            </div>
                            {item.agregados?.length > 0 && (
                              <p className="text-[11px] text-gray-400 font-medium mt-0.5 ml-1">
                                + {item.agregados.join(', ')}
                              </p>
                            )}
                            {item.nota && (
                              <p className="text-[11px] text-orange-500 font-semibold mt-0.5 ml-1 italic">
                                📝 {item.nota}
                              </p>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            {item.cantidad > 1 && (
                              <p className="text-[10px] text-gray-400 font-medium">
                                Gs {formatGs(item.precioUnit)} c/u
                              </p>
                            )}
                            <p className="font-black text-sm text-gray-800">
                              Gs {formatGs(item.total || item.precioUnit * item.cantidad)}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-400 italic text-center py-4">Sin productos registrados</p>
                  )}
                  {selectedMesa.filas?.length > 0 && (
                    <div className="flex justify-between items-center pt-2 border-t border-gray-100">
                      <span className="text-xs text-gray-400 font-bold uppercase tracking-widest">
                        {selectedMesa.cantidadTotalProductos
                          ? `${selectedMesa.cantidadTotalProductos} productos`
                          : `${selectedMesa.filas.length} items`}
                      </span>
                      <span className="text-sm font-black text-gray-700">
                        Gs {formatGs(selectedMesa.filas.reduce((s: number, f: any) => s + (f.total || f.precioUnit * f.cantidad), 0))}
                      </span>
                    </div>
                  )}
                </div>

                {/* Métodos de pago */}
                <div className="px-5 pb-5 space-y-3 border-t border-gray-100 pt-4">
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
                    <CreditCard size={13} /> Método de Pago
                  </p>
                  {selectedMesa.pagos?.length > 0 ? (
                    <div className="space-y-2">
                      {selectedMesa.pagos.map((pago: any, i: number) => (
                        <div key={i} className="flex justify-between items-center p-3 bg-lila-suave rounded-xl">
                          <div className="flex items-center gap-2">
                            {pago.metodo === 'Efectivo'      && <DollarSign size={15} className="text-green-600" />}
                            {(pago.metodo === 'Tarjeta' || pago.metodo === 'Tarjeta Débito' || pago.metodo === 'Tarjeta Crédito') && <CreditCard size={15} className="text-purple-600" />}
                            {pago.metodo === 'QR'            && <Smartphone size={15} className="text-cyan-600" />}
                            {pago.metodo === 'Transferencia' && <Smartphone size={15} className="text-orange-500" />}
                            {pago.metodo === 'Sin definir'   && <Wallet     size={15} className="text-gray-400" />}
                            <span className="font-bold text-sm text-gray-700">{pago.metodo}</span>
                          </div>
                          <span className="font-black text-lila-oscuro">Gs {formatGs(pago.monto)}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-400 italic text-center py-2">Sin pagos registrados</p>
                  )}
                  <div className="flex justify-between items-center pt-3 border-t border-gray-200">
                    <span className="text-xs font-black text-gray-500 uppercase tracking-widest">Total</span>
                    <span className="text-2xl font-black text-lila-oscuro">
                      Gs {formatGs(selectedMesa.totalFinal)}
                    </span>
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Header ─────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-4 rounded-2xl border-2 border-gray-100 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-lila-suave rounded-xl text-lila"><Calendar size={24} /></div>
          <div>
            <h2 className="text-lg font-black text-gray-900">Registro de Caja</h2>
            <p className="text-xs text-gray-500 font-bold uppercase tracking-widest">
              {isToday ? 'Viendo Caja Actual' : `Viendo Cierre: ${selectedDate}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button onClick={() => setViewingHistory(!viewingHistory)}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold transition-all ${viewingHistory ? 'bg-lila text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}>
            <History size={20} /><span className="hidden sm:inline">Historial</span>
          </button>

          {isToday && <div className="h-8 w-px bg-gray-200 mx-2 hidden sm:block" />}

          <input type="date"
            value={selectedDate.includes('/') ? localToIso(selectedDate) : selectedDate}
            onChange={(e) => setSelectedDate(isoToLocal(e.target.value))}
            className="flex-1 sm:flex-none border-2 border-gray-100 rounded-xl px-4 py-2 focus:ring-2 focus:ring-lila outline-none font-bold text-gray-700"
          />

          {/* ── Botón Exportar con dropdown ─────────────────── */}
          <div className="relative shrink-0" ref={exportMenuRef}>
            <button
              onClick={() => setShowExportMenu(v => !v)}
              title="Exportar a Excel"
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl font-bold bg-green-500 hover:bg-green-600 text-white transition-all active:scale-95"
            >
              <FileDown size={18} />
              <span className="hidden sm:inline text-sm">Exportar</span>
              <ChevronDown size={14} className={`transition-transform ${showExportMenu ? 'rotate-180' : ''}`} />
            </button>

            <AnimatePresence>
              {showExportMenu && (
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.97 }}
                  transition={{ duration: 0.12 }}
                  className="absolute right-0 top-full mt-2 bg-white border border-gray-100 rounded-2xl shadow-2xl z-30 overflow-hidden min-w-[210px]"
                >
                  {/* Opción: día */}
                  <button
                    onClick={() => {
                      if (displayData) exportarCajaAExcel(displayData);
                      setShowExportMenu(false);
                    }}
                    disabled={!displayData}
                    className="w-full flex items-center gap-3 px-4 py-3 text-sm font-bold text-gray-700 hover:bg-lila-suave hover:text-lila transition-colors disabled:opacity-40 disabled:cursor-not-allowed text-left"
                  >
                    <span className="text-base">📅</span>
                    <div>
                      <p>Este día</p>
                      <p className="text-[10px] text-gray-400 font-medium">{selectedDate}</p>
                    </div>
                  </button>

                  <div className="border-t border-gray-50" />

                  {/* Opción: semana */}
                  <button
                    onClick={() => {
                      const datos = getDatosSemana();
                      if (datos.length === 0) { alert('No hay datos para esta semana'); return; }
                      exportarResumenPeriodo(datos, 'Semana');
                      setShowExportMenu(false);
                    }}
                    className="w-full flex items-center gap-3 px-4 py-3 text-sm font-bold text-gray-700 hover:bg-lila-suave hover:text-lila transition-colors text-left"
                  >
                    <span className="text-base">📆</span>
                    <div>
                      <p>Esta semana</p>
                      <p className="text-[10px] text-gray-400 font-medium">
                        {datosSemana.length} día{datosSemana.length !== 1 ? 's' : ''} con datos
                      </p>
                    </div>
                  </button>

                  <div className="border-t border-gray-50" />

                  {/* Opción: mes */}
                  <button
                    onClick={() => {
                      const datos = getDatosMes();
                      if (datos.length === 0) { alert('No hay datos para este mes'); return; }
                      exportarResumenPeriodo(datos, 'Mes');
                      setShowExportMenu(false);
                    }}
                    className="w-full flex items-center gap-3 px-4 py-3 text-sm font-bold text-gray-700 hover:bg-lila-suave hover:text-lila transition-colors text-left"
                  >
                    <span className="text-base">🗓️</span>
                    <div>
                      <p>Este mes</p>
                      <p className="text-[10px] text-gray-400 font-medium capitalize">{labelMes()}</p>
                    </div>
                  </button>

                  <div className="border-t-2 border-emerald-100 my-1" />
                  <p className="px-4 pt-2 pb-1 text-[9px] font-black text-emerald-600 uppercase tracking-widest">📊 Ganancia Real (Tickets)</p>

                  <button
                    onClick={() => { exportarTicketsXLSX(ticketsHoy, selectedISO); setShowExportMenu(false); }}
                    disabled={ticketsHoy.length === 0}
                    className="w-full flex items-center gap-3 px-4 py-3 text-sm font-bold text-gray-700 hover:bg-emerald-50 hover:text-emerald-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed text-left"
                  >
                    <span className="text-base">💰</span>
                    <div>
                      <p>Ganancia — Este día</p>
                      <p className="text-[10px] text-emerald-600 font-bold">
                        {ticketsHoy.length} ticket{ticketsHoy.length !== 1 ? 's' : ''} · Gs {formatGs(gananciaHoy)}
                      </p>
                    </div>
                  </button>

                  <div className="border-t border-gray-50" />

                  <button
                    onClick={() => { exportarTicketsXLSX(ticketsSemana, 'semana_' + selectedISO); setShowExportMenu(false); }}
                    disabled={ticketsSemana.length === 0}
                    className="w-full flex items-center gap-3 px-4 py-3 text-sm font-bold text-gray-700 hover:bg-emerald-50 hover:text-emerald-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed text-left"
                  >
                    <span className="text-base">💰</span>
                    <div>
                      <p>Ganancia — Esta semana</p>
                      <p className="text-[10px] text-emerald-600 font-bold">
                        {ticketsSemana.length} ticket{ticketsSemana.length !== 1 ? 's' : ''} · Gs {formatGs(gananciaSemana)}
                      </p>
                    </div>
                  </button>

                  <div className="border-t border-gray-50" />

                  <button
                    onClick={() => { exportarTicketsXLSX(ticketsMes, labelMes()); setShowExportMenu(false); }}
                    disabled={ticketsMes.length === 0}
                    className="w-full flex items-center gap-3 px-4 py-3 text-sm font-bold text-gray-700 hover:bg-emerald-50 hover:text-emerald-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed text-left"
                  >
                    <span className="text-base">💰</span>
                    <div>
                      <p>Ganancia — Este mes</p>
                      <p className="text-[10px] text-emerald-600 font-bold capitalize">
                        {ticketsMes.length} ticket{ticketsMes.length !== 1 ? 's' : ''} · Gs {formatGs(gananciaMes)}
                      </p>
                    </div>
                  </button>

                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      <AnimatePresence mode="wait">
        {viewingHistory ? (
          <motion.div key="history" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}
            className="grid grid-cols-1 md:grid-cols-4 gap-6">

            {/* Nav historial */}
            <div className="md:col-span-1">
              <div className="card p-4 space-y-4">
                <button onClick={() => setViewingHistory(false)}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-lila text-white font-bold text-sm hover:bg-lila/90 transition-colors">
                  <ArrowUpCircle size={16} className="rotate-[-90deg]" />
                  Volver a caja actual
                </button>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={17} />
                  <input type="text" placeholder="Buscar fecha..." value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 bg-gray-50 border border-gray-100 rounded-xl outline-none focus:ring-2 focus:ring-lila font-bold text-sm" />
                </div>
                <div className="space-y-2 max-h-[500px] overflow-y-auto custom-scrollbar">
                  {Object.entries(groupedHistory).map(([month, items]: [string, any]) => (
                    <div key={month} className="space-y-1">
                      <button onClick={() => setExpandedMonth(expandedMonth === month ? null : month)}
                        className="w-full flex items-center justify-between p-2 hover:bg-gray-50 rounded-lg transition-colors group">
                        <span className="text-sm font-black text-gray-700 uppercase tracking-tight">{month}</span>
                        <ArrowDownCircle size={15} className={`text-gray-300 group-hover:text-lila transition-transform ${expandedMonth === month ? 'rotate-180' : ''}`} />
                      </button>
                      {expandedMonth === month && (
                        <div className="pl-4 space-y-1">
                          {items
                            .filter((i: any) => !searchTerm || i.fecha?.includes(searchTerm))
                            .map((item: any) => (
                              <button key={item.fecha}
                                onClick={() => { setSelectedDate(item.fecha); setViewingHistory(false); }}
                                className={`w-full text-left p-2 rounded-lg text-sm font-bold transition-all ${selectedDate === item.fecha ? 'bg-lila text-white' : 'text-gray-500 hover:bg-lila-suave hover:text-lila'}`}>
                                {item.fecha}
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Detalle del día seleccionado */}
            <div className="md:col-span-3">
              {displayData ? (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    {stats.slice(0, 4).map(s => (
                      <div key={s.label} className="card p-4 text-center">
                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{s.label}</p>
                        <p className={`text-xl font-black ${s.color}`}>Gs {formatGs(s.value)}</p>
                      </div>
                    ))}
                  </div>

                  {/* Tabla de ventas — mesas + delivery + a retirar */}
                  <div className="card p-6">
                    <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
                      <Receipt size={20} className="text-lila" /> Ventas del Día
                      {cerradasHoy.length > 0 && (
                        <span className="text-xs font-black text-lila bg-lila-suave rounded-full px-2.5 py-0.5">{cerradasHoy.length}</span>
                      )}
                    </h3>
                    <div className="overflow-x-auto max-h-[420px] overflow-y-auto custom-scrollbar">
                      <table className="w-full">
                        <thead className="sticky top-0 bg-white z-10">
                          <tr className="text-left border-b border-gray-100">
                            <th className="pb-3 text-[10px] font-black text-gray-400 uppercase tracking-widest">Venta</th>
                            <th className="pb-3 text-[10px] font-black text-gray-400 uppercase tracking-widest">Items</th>
                            <th className="pb-3 text-[10px] font-black text-gray-400 uppercase tracking-widest">Pago</th>
                            <th className="pb-3 text-right text-[10px] font-black text-gray-400 uppercase tracking-widest">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                          {cerradasHoy.map((m: any, idx: number) => {
                            const itemCount = getMesaItemCount(m);
                            const total     = getMesaTotal(m);
                            const metodo    = m.metodoPagoTotal || m.metodoPagoResumen ||
                              (Array.isArray(m.pagos) && m.pagos.length > 0 ? m.pagos.map((p: any) => p.metodo).join(', ') : '—');
                            return (
                              <tr key={m._tipo + '-' + idx}
                                className="hover:bg-lila-suave transition-colors cursor-pointer"
                                onClick={() => setSelectedMesa(normalizeMesa(m))}>
                                <td className="py-3 font-bold text-gray-700">{labelCerrada(m)}</td>
                                <td className="py-3 text-sm text-gray-500">{itemCount} productos</td>
                                <td className="py-3 text-sm text-gray-500">{metodo}</td>
                                <td className="py-3 text-right font-black text-lila-oscuro">Gs {formatGs(total)}</td>
                              </tr>
                            );
                          })}
                          {(cerradasHoy.length > 0) && (
                            <tr className="border-t-2 border-gray-200 bg-lila-suave">
                              <td colSpan={3} className="py-3 px-2 font-black text-lila-oscuro text-sm uppercase tracking-widest">
                                Total del Día
                              </td>
                              <td className="py-3 text-right font-black text-lila-oscuro text-lg">
                                Gs {formatGs(totalVentas)}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Retiros del día */}
                  {displayData.retiros?.length > 0 && (
                    <div className="card p-5">
                      <h3 className="text-base font-bold mb-3 flex items-center gap-2 text-red-500">
                        <ArrowDownCircle size={18} /> Retiros del Día
                      </h3>
                      <div className="space-y-2">
                        {displayData.retiros.map((r: any, i: number) => (
                          <div key={i} className="flex justify-between items-center p-3 bg-red-50 rounded-xl">
                            <span className="text-sm font-semibold text-gray-700">{r.descripcion}</span>
                            <span className="font-black text-red-500">-Gs {formatGs(r.monto)}</span>
                          </div>
                        ))}
                        <div className="flex justify-between items-center pt-2 border-t border-red-100">
                          <span className="text-xs font-black text-gray-500 uppercase tracking-widest">Total retirado</span>
                          <span className="text-lg font-black text-red-500">-Gs {formatGs(currentRetiros)}</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="card p-12 text-center text-gray-400 space-y-3">
                  <Calendar size={40} className="mx-auto opacity-20" />
                  <p className="font-bold">Seleccioná un día del historial</p>
                </div>
              )}
            </div>
          </motion.div>
        ) : (
          <motion.div key="today" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}
            className="space-y-6">

            {/* Stats grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
              {stats.map((s: any) => {
                const Icon = s.icon;
                return (
                  <div key={s.label} className={`card p-4 flex flex-col gap-2 ${s.highlight ? 'border-2 border-emerald-300 bg-emerald-50' : ''}`}>
                    <div className="flex items-center gap-2">
                      <Icon size={16} className={s.color} />
                      <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest leading-tight">{s.label}</p>
                    </div>
                    <p className={`text-lg sm:text-xl font-black ${s.color}`}>Gs {formatGs(s.value)}</p>
                  </div>
                );
              })}
            </div>

            {/* Retiros + Mesas */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Retiros e Ingresos */}
              <div className="card space-y-4 p-4 sm:p-6">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <h3 className="text-lg sm:text-xl font-bold flex items-center gap-2 text-gray-700">
                    {tipoMovimiento === 'retiro'
                      ? <><ArrowDownCircle size={24} className="text-red-400" /> Retiros de Efectivo</>
                      : <><ArrowUpCircle  size={24} className="text-blue-400" /> Ingresos de Efectivo</>}
                  </h3>
                  {isToday && (
                    <div className="flex gap-1 bg-gray-100 rounded-xl p-1">
                      <button
                        onClick={() => setTipoMovimiento('retiro')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all ${tipoMovimiento === 'retiro' ? 'bg-red-500 text-white shadow' : 'text-gray-500 hover:text-red-500'}`}>
                        Retiro
                      </button>
                      <button
                        onClick={() => setTipoMovimiento('ingreso')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-black transition-all ${tipoMovimiento === 'ingreso' ? 'bg-blue-500 text-white shadow' : 'text-gray-500 hover:text-blue-500'}`}>
                        Ingreso
                      </button>
                    </div>
                  )}
                </div>

                {isToday ? (
                  <>
                    {tipoMovimiento === 'retiro' ? (
                      /* ── Formulario retiro ── */
                      <div className="space-y-3">
                        <div className="space-y-1">
                          <label className="block text-[10px] font-black text-lila-oscuro uppercase tracking-widest">Monto</label>
                          <div className="relative">
                            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-black text-sm pointer-events-none select-none">Gs</span>
                            <MontoInput value={nuevoRetiro.monto}
                              onChange={(v) => setNuevoRetiro(prev => ({ ...prev, monto: v }))}
                              className="w-full pl-12 pr-4 py-3 border-2 border-lila/30 rounded-xl text-right text-xl font-black focus:ring-2 focus:ring-lila outline-none" />
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label className="block text-[10px] font-black text-lila-oscuro uppercase tracking-widest">Motivo</label>
                          <input type="text" placeholder="Ej: Compra de insumos"
                            value={nuevoRetiro.motivo}
                            onChange={(e) => setNuevoRetiro(prev => ({ ...prev, motivo: e.target.value }))}
                            className="w-full border-2 border-lila/30 rounded-xl px-4 py-2.5 text-sm font-bold focus:ring-2 focus:ring-lila outline-none" />
                        </div>
                        <button onClick={() => setShowInsumoPanel(!showInsumoPanel)}
                          className="text-xs font-black text-lila-oscuro underline underline-offset-2 hover:text-lila transition-colors">
                          {showInsumoPanel ? '▲ Ocultar vinculación a insumo' : '▼ Vincular a insumo (opcional)'}
                        </button>
                        {showInsumoPanel && (
                          <div className="space-y-3 bg-lila-suave rounded-2xl p-4 border border-lila/20">
                            <div className="space-y-1">
                              <label className="block text-[10px] font-black text-lila-oscuro uppercase tracking-widest">Insumo</label>
                              <select value={nuevoRetiro.insumoId}
                                onChange={(e) => {
                                  const ins = insumos.find(i => i._id === e.target.value);
                                  setNuevoRetiro(prev => ({ ...prev, insumoId: e.target.value, insumoNombre: ins?.nombre || '', insumoUnidad: ins?.unidad || '' }));
                                }}
                                className="w-full border-2 border-lila/30 rounded-xl px-3 py-2.5 text-sm font-bold focus:ring-2 focus:ring-lila outline-none bg-white text-gray-700">
                                <option value="">Seleccionar insumo...</option>
                                {insumos.map(i => <option key={i._id} value={i._id}>{i.nombre} ({i.unidad})</option>)}
                              </select>
                            </div>
                            {nuevoRetiro.insumoId && (
                              <div className="grid grid-cols-2 gap-2">
                                <div className="space-y-1">
                                  <label className="block text-[10px] font-bold text-lila-oscuro uppercase tracking-widest">Cantidad ({nuevoRetiro.insumoUnidad || 'u'})</label>
                                  <input type="number" min="0.01" step="0.01" value={nuevoRetiro.insumoCantidad}
                                    onChange={(e) => setNuevoRetiro(prev => ({ ...prev, insumoCantidad: e.target.value }))}
                                    className="w-full border-2 border-lila/30 rounded-xl px-3 py-2.5 text-sm font-bold focus:ring-2 focus:ring-lila outline-none" placeholder="0" />
                                </div>
                                <div className="space-y-1">
                                  <label className="block text-[10px] font-bold text-lila-oscuro uppercase tracking-widest">Precio unitario (Gs)</label>
                                  <input type="number" min="0" step="100" value={nuevoRetiro.insumoNuevoPrecio}
                                    onChange={(e) => setNuevoRetiro(prev => ({ ...prev, insumoNuevoPrecio: e.target.value }))}
                                    className="w-full border-2 border-lila/30 rounded-xl px-3 py-2.5 text-sm font-bold focus:ring-2 focus:ring-lila outline-none" placeholder="0" />
                                </div>
                              </div>
                            )}
                            <p className="text-[10px] text-lila-oscuro/70 italic">Se registrará una compra de stock y se actualizará el precio del insumo.</p>
                          </div>
                        )}
                        <button onClick={handleAddRetiro}
                          disabled={!nuevoRetiro.monto || !nuevoRetiro.motivo.trim()}
                          className="w-full py-3 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed bg-red-500 hover:bg-red-600 text-white shadow-md shadow-red-200">
                          <ArrowDownCircle size={17} /> Registrar Retiro{nuevoRetiro.insumoNombre ? ` — ${nuevoRetiro.insumoNombre}` : ''}
                        </button>
                      </div>
                    ) : (
                      /* ── Formulario ingreso ── */
                      <div className="space-y-3">
                        <div className="space-y-1">
                          <label className="block text-[10px] font-black text-blue-600 uppercase tracking-widest">Monto</label>
                          <div className="relative">
                            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-black text-sm pointer-events-none select-none">Gs</span>
                            <MontoInput value={nuevoIngreso.monto}
                              onChange={(v) => setNuevoIngreso(prev => ({ ...prev, monto: v }))}
                              className="w-full pl-12 pr-4 py-3 border-2 border-blue-200 rounded-xl text-right text-xl font-black focus:ring-2 focus:ring-blue-400 outline-none" />
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label className="block text-[10px] font-black text-blue-600 uppercase tracking-widest">Descripción</label>
                          <input type="text" placeholder="Ej: Fondeo inicial, préstamo, corrección"
                            value={nuevoIngreso.descripcion}
                            onChange={(e) => setNuevoIngreso(prev => ({ ...prev, descripcion: e.target.value }))}
                            onKeyDown={(e) => e.key === 'Enter' && handleAddIngreso()}
                            className="w-full border-2 border-blue-200 rounded-xl px-4 py-2.5 text-sm font-bold focus:ring-2 focus:ring-blue-400 outline-none" />
                        </div>
                        <button onClick={handleAddIngreso}
                          disabled={!nuevoIngreso.monto || !nuevoIngreso.descripcion.trim()}
                          className="w-full py-3 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed bg-blue-500 hover:bg-blue-600 text-white shadow-md shadow-blue-200">
                          <ArrowUpCircle size={17} /> Registrar Ingreso
                        </button>
                      </div>
                    )}

                    {/* Lista retiros del día */}
                    {displayData?.retiros?.length > 0 && (
                      <div className="space-y-2 pt-2 border-t border-gray-100">
                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Retiros de hoy ({displayData.retiros.length})</p>
                        <div className="space-y-2 max-h-[180px] overflow-y-auto custom-scrollbar pr-1">
                          {displayData.retiros.map((r: any, i: number) => (
                            <div key={r._id || i} className="flex items-center justify-between p-3 bg-red-50 rounded-xl border border-red-100 gap-3">
                              <div className="flex items-center gap-3 flex-1 min-w-0">
                                <div className="w-7 h-7 rounded-full bg-red-100 flex items-center justify-center shrink-0">
                                  <ArrowDownCircle size={14} className="text-red-500" />
                                </div>
                                <span className="text-sm font-semibold text-gray-700 truncate">{r.descripcion}</span>
                              </div>
                              <span className="font-black text-red-500 shrink-0 text-sm">-Gs {formatGs(r.monto)}</span>
                            </div>
                          ))}
                        </div>
                        <div className="flex justify-between items-center pt-1 border-t border-red-100">
                          <span className="text-xs font-black text-gray-500 uppercase tracking-widest">Total retirado</span>
                          <span className="font-black text-red-500">-Gs {formatGs(currentRetiros)}</span>
                        </div>
                      </div>
                    )}

                    {/* Lista ingresos del día */}
                    {displayData?.ingresos?.length > 0 && (
                      <div className="space-y-2 pt-2 border-t border-gray-100">
                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Ingresos de hoy ({displayData.ingresos.length})</p>
                        <div className="space-y-2 max-h-[180px] overflow-y-auto custom-scrollbar pr-1">
                          {displayData.ingresos.map((r: any, i: number) => (
                            <div key={r._id || i} className="flex items-center justify-between p-3 bg-blue-50 rounded-xl border border-blue-100 gap-3">
                              <div className="flex items-center gap-3 flex-1 min-w-0">
                                <div className="w-7 h-7 rounded-full bg-blue-100 flex items-center justify-center shrink-0">
                                  <ArrowUpCircle size={14} className="text-blue-500" />
                                </div>
                                <span className="text-sm font-semibold text-gray-700 truncate">{r.descripcion}</span>
                              </div>
                              <span className="font-black text-blue-500 shrink-0 text-sm">+Gs {formatGs(r.monto)}</span>
                            </div>
                          ))}
                        </div>
                        <div className="flex justify-between items-center pt-1 border-t border-blue-100">
                          <span className="text-xs font-black text-gray-500 uppercase tracking-widest">Total ingresado</span>
                          <span className="font-black text-blue-500">+Gs {formatGs(currentIngresos)}</span>
                        </div>
                      </div>
                    )}

                    {!displayData?.retiros?.length && !displayData?.ingresos?.length && (
                      <div className="text-center py-6 text-gray-300 text-sm italic">Sin movimientos registrados hoy</div>
                    )}
                  </>
                ) : (
                  <div className="space-y-3">
                    {displayData?.retiros?.length > 0 && (
                      <>
                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Retiros</p>
                        <div className="space-y-2 max-h-[180px] overflow-y-auto custom-scrollbar pr-1">
                          {displayData.retiros.map((r: any, i: number) => (
                            <div key={r._id || i} className="flex items-center justify-between p-3 bg-red-50 rounded-xl border border-red-100 gap-3">
                              <div className="flex items-center gap-3 flex-1 min-w-0">
                                <div className="w-7 h-7 rounded-full bg-red-100 flex items-center justify-center shrink-0">
                                  <ArrowDownCircle size={14} className="text-red-500" />
                                </div>
                                <span className="text-sm font-semibold text-gray-700 truncate">{r.descripcion}</span>
                              </div>
                              <span className="font-black text-red-500 shrink-0 text-sm">-Gs {formatGs(r.monto)}</span>
                            </div>
                          ))}
                        </div>
                        <div className="flex justify-between items-center pt-1 border-t border-red-100">
                          <span className="text-xs font-black text-gray-500 uppercase tracking-widest">Total retirado</span>
                          <span className="font-black text-red-500">-Gs {formatGs(currentRetiros)}</span>
                        </div>
                      </>
                    )}
                    {displayData?.ingresos?.length > 0 && (
                      <>
                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mt-3">Ingresos</p>
                        <div className="space-y-2 max-h-[180px] overflow-y-auto custom-scrollbar pr-1">
                          {displayData.ingresos.map((r: any, i: number) => (
                            <div key={r._id || i} className="flex items-center justify-between p-3 bg-blue-50 rounded-xl border border-blue-100 gap-3">
                              <div className="flex items-center gap-3 flex-1 min-w-0">
                                <div className="w-7 h-7 rounded-full bg-blue-100 flex items-center justify-center shrink-0">
                                  <ArrowUpCircle size={14} className="text-blue-500" />
                                </div>
                                <span className="text-sm font-semibold text-gray-700 truncate">{r.descripcion}</span>
                              </div>
                              <span className="font-black text-blue-500 shrink-0 text-sm">+Gs {formatGs(r.monto)}</span>
                            </div>
                          ))}
                        </div>
                        <div className="flex justify-between items-center pt-1 border-t border-blue-100">
                          <span className="text-xs font-black text-gray-500 uppercase tracking-widest">Total ingresado</span>
                          <span className="font-black text-blue-500">+Gs {formatGs(currentIngresos)}</span>
                        </div>
                      </>
                    )}
                    {!displayData?.retiros?.length && !displayData?.ingresos?.length && (
                      <div className="py-10 text-center text-gray-300 text-sm italic">Sin movimientos en este cierre</div>
                    )}
                  </div>
                )}
              </div>

              {/* Ventas cerradas — mesas + delivery + a retirar */}
              <div className="card space-y-4 p-4 sm:p-6">
                <h3 className="text-lg sm:text-xl font-bold flex items-center gap-2 text-gray-700">
                  <Receipt size={24} /> Ventas Cerradas Hoy
                  {cerradasHoy.length > 0 && (
                    <span className="text-xs font-black text-lila bg-lila-suave rounded-full px-2.5 py-0.5">{cerradasHoy.length}</span>
                  )}
                </h3>
                <div className="space-y-2 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
                  {(cerradasHoy.length > 0) ? (
                    cerradasHoy.map((m: any, idx: number) => {
                      const total = getMesaTotal(m);
                      const acento =
                        m._tipo === 'delivery' ? 'hover:bg-blue-50 hover:border-blue-300'
                        : m._tipo === 'retiro' ? 'hover:bg-yellow-50 hover:border-yellow-300'
                        : 'hover:bg-lila-suave hover:border-lila';
                      return (
                        <div key={m._tipo + '-' + idx}
                          onClick={() => setSelectedMesa(normalizeMesa(m))}
                          className={`flex justify-between items-center p-3 bg-gray-50 rounded-xl border border-gray-100 cursor-pointer transition-all ${acento}`}>
                          <div>
                            <p className="font-bold text-sm text-gray-900">{labelCerrada(m)}</p>
                            <p className="text-[10px] text-gray-400 font-medium">
                              {getMesaItemCount(m)} productos · {m.metodoPagoTotal || m.metodoPagoResumen || (Array.isArray(m.pagos) && m.pagos.length ? m.pagos.map((p: any) => p.metodo).join(', ') : '—')}
                            </p>
                          </div>
                          <p className="text-sm font-black text-lila shrink-0">Gs {formatGs(total)}</p>
                        </div>
                      );
                    })
                  ) : (
                    <div className="py-12 text-center text-gray-400 italic text-sm flex flex-col items-center gap-2">
                      <Receipt size={32} className="opacity-20" />
                      Sin ventas cerradas aún
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Cerrar caja */}
            {isToday && (
              <div className="flex justify-center pt-4 sm:pt-8">
                <button onClick={() => setShowConfirmCerrar(true)}
                  className="w-full sm:w-auto bg-lila-oscuro text-white px-8 sm:px-12 py-4 sm:py-5 rounded-2xl sm:rounded-3xl font-black text-xl sm:text-2xl shadow-2xl hover:scale-[1.02] active:scale-95 transition-all flex items-center justify-center gap-4">
                  <CheckCircle size={32} className="text-amarillo shrink-0" /> Cerrar Caja del Día
                </button>
              </div>
            )}

            {/* Modal confirmación cerrar caja */}
            <AnimatePresence>
              {showConfirmCerrar && (
                <motion.div
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
                  onClick={() => setShowConfirmCerrar(false)}
                >
                  <motion.div
                    initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }}
                    className="bg-white rounded-3xl shadow-2xl p-8 max-w-sm w-full flex flex-col items-center gap-6"
                    onClick={e => e.stopPropagation()}
                  >
                    <div className="w-16 h-16 rounded-full bg-amarillo/20 flex items-center justify-center">
                      <CheckCircle size={36} className="text-amarillo" />
                    </div>
                    <div className="text-center space-y-2">
                      <p className="text-xl font-black text-gray-800">¿Cerrar la caja del día?</p>
                      <p className="text-sm text-gray-500 font-medium">Esta acción registrará el cierre y no se puede deshacer.</p>
                    </div>
                    <div className="flex gap-3 w-full">
                      <button
                        onClick={() => setShowConfirmCerrar(false)}
                        className="flex-1 py-3 rounded-2xl border-2 border-gray-200 font-bold text-gray-600 hover:bg-gray-50 transition-colors"
                      >
                        Cancelar
                      </button>
                      <button
                        onClick={handleCerrarCaja}
                        className="flex-1 py-3 rounded-2xl bg-lila-oscuro text-white font-bold hover:bg-lila transition-colors"
                      >
                        Sí, cerrar
                      </button>
                    </div>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
}
