import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Truck, Plus, Trash2, Send, MapPin, Phone, User,
  DollarSign, CreditCard, Smartphone, Wallet, Printer,
  ChefHat, Receipt, Search, ChevronDown, FileText, Tag, X, Clock, ShoppingBag, CheckCircle,
  BarChart2, Users, TrendingUp, Star, Award,
} from 'lucide-react';
import { api, socket, imprimirHTML } from '../api';
import { Delivery as DeliveryType, OrderItem, MenuItem } from '../types';
import { MENU_ITEMS } from '../constants';

// ─── Helpers ────────────────────────────────────────────────
const formatGs = (n: number) =>
  Math.round(n || 0).toLocaleString('es-PY').replace(/,/g, '.');

// Color del grid (delivery/retiro slot) según estados de items
//   🟣 Lila       → Pendiente (recién cargado)
//   🟡 Amarillo   → Cocina (enviado a cocina)
//   🟢 Verde      → Listo
//   🔵 Azul       → Entregado
const getGridColor = (filas: any[]) => {
  if (!filas?.length) return 'bg-white border-gray-100 text-gray-400 hover:border-lila/50';
  if (filas.every((f: any) => f.estado === 'Entregado'))
    return 'bg-blue-500 border-blue-600 text-white shadow-lg';
  if (filas.every((f: any) => f.estado === 'Listo' || f.estado === 'Entregado'))
    return 'bg-green-500 border-green-600 text-white shadow-lg';
  if (filas.some((f: any) => f.estado === 'Cocina'))
    return 'bg-yellow-400 border-yellow-500 text-gray-900 shadow-lg';
  if (filas.some((f: any) => f.estado === 'Pendiente'))
    return 'bg-purple-500 border-purple-600 text-white shadow-lg';
  return 'bg-amarillo border-lila-oscuro text-lila-oscuro shadow-lg';
};

// Badge color del estado individual del item
const getEstadoBadgeColor = (estado: string) => {
  switch (estado) {
    case 'Pendiente': return 'bg-purple-100 text-purple-700 border border-purple-300';
    case 'Cocina':    return 'bg-yellow-100 text-yellow-800 border border-yellow-300';
    case 'Listo':     return 'bg-green-100 text-green-700 border border-green-400';
    case 'Entregado': return 'bg-blue-100 text-blue-700 border border-blue-300';
    default:          return 'bg-gray-100 text-gray-500';
  }
};



// Consolida filas del mismo producto/agregados para mostrar totales + estado en la vista.
// Acumula _sumaTotal para calcular precioUnit promedio ponderado correcto al mostrar,
// evitando que un ítem guardado sin precio de agregados contamine todo el grupo.
const consolidarVistaFilas = (filas: any[]): any[] => {
  const map = new Map<string, any>();
  filas.forEach(fila => {
    const key = `${fila.producto}||${[...(fila.agregados || [])].sort().join(',')}`;
    const precioFila = (fila.precioUnit || 0) * (fila.cantidad || 1);
    if (map.has(key)) {
      const g = map.get(key)!;
      g._sumaTotal += precioFila;
      g.cantidad += fila.cantidad;
      g.cantPorEstado[fila.estado] = (g.cantPorEstado[fila.estado] || 0) + fila.cantidad;
    } else {
      map.set(key, { ...fila, _sumaTotal: precioFila, cantPorEstado: { [fila.estado]: fila.cantidad } });
    }
  });
  return Array.from(map.values()).map(item => ({
    ...item,
    precioUnit: item.cantidad > 0 ? Math.round(item._sumaTotal / item.cantidad) : (item.precioUnit || 0),
  }));
};

// ────────────────────────────────────────────────────────────
export default function Delivery({ userRole = 'mozo' }: { userRole?: string }) {
  // ── Tab activo: delivery o retiro ─────────────────────────
  const [activeTab, setActiveTab] = useState<'delivery' | 'retiro' | 'clientes'>('delivery');
  const [historial,  setHistorial]  = useState<any[]>([]);

  // ── Panel clientes frecuentes ─────────────────────────────
  const [showClientes, setShowClientes] = useState(false);
  const [tickets, setTickets]           = useState<any[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);

  // ── Estado Delivery ───────────────────────────────────────
  const [selectedDelivery, setSelectedDelivery] = useState<number | null>(null);
  const [deliveries, setDeliveries]             = useState<DeliveryType[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>(MENU_ITEMS);
  // Productos con categoria "Agregados" — cargados desde la DB
  const [agregadosItems, setAgregadosItems] = useState<{ nombre: string; precio: number }[]>([]);

  // Formulario nueva orden
  const [cantidad, setCantidad]                   = useState(1);
  const [cantidadStr, setCantidadStr]             = useState('1');
  const [producto, setProducto]                   = useState('');
  const [cantAgregados, setCantAgregados]         = useState<Record<string, number>>({});
  const [nota, setNota]                           = useState('');
  const [busqueda, setBusqueda]                   = useState('');
  const [expandedCategory, setExpandedCategory]   = useState<string | null>(null);
  const [showProductDropdown, setShowProductDropdown]   = useState(false);
  const [showAgregadosDropdown, setShowAgregadosDropdown] = useState(false);
  const [busquedaAgregados, setBusquedaAgregados]         = useState('');

  // Datos del cliente
  const [clienteNombre, setClienteNombre] = useState('');
  const [clienteTelefono, setClienteTelefono] = useState('');
  const [clienteDireccion, setClienteDireccion] = useState('');

  // ── Estado Retiros ────────────────────────────────────────
  const [selectedRetiro, setSelectedRetiro]       = useState<number | null>(null);
  const [retiros, setRetiros]                     = useState<any[]>([]);
  const [retiroNombre, setRetiroNombre]           = useState('');
  const [retiroTelefono, setRetiroTelefono]       = useState('');
  const [retiroCantidad, setRetiroCantidad]       = useState(1);
  const [retiroProducto, setRetiroProducto]       = useState('');
  const [retiroAgregados, setRetiroAgregados]     = useState<string[]>([]);
  const [retiroNota, setRetiroNota]               = useState('');
  const [retiroBusqueda, setRetiroBusqueda]       = useState('');
  const [retiroExpCat, setRetiroExpCat]           = useState<string | null>(null);
  const [showRetiroProd, setShowRetiroProd]       = useState(false);
  const [showRetiroAgreg, setShowRetiroAgreg]         = useState(false);
  const [busquedaRetiroAgreg, setBusquedaRetiroAgreg] = useState('');
  const [retiroPagos, setRetiroPagos]             = useState<{ metodo: string; monto: number }[]>([]);
  const [retiroMetodo, setRetiroMetodo]           = useState('Efectivo');
  const [retiroPagoDisplay, setRetiroPagoDisplay] = useState('');
  const [retiroPagoValor, setRetiroPagoValor]     = useState(0);
  const [retiroDescDisplay, setRetiroDescDisplay] = useState('');
  const [retiroDescValor, setRetiroDescValor]     = useState(0);

  const retiroProdRef  = useRef<HTMLDivElement>(null);
  const retiroAgregRef = useRef<HTMLDivElement>(null);

  const retiroActual = selectedRetiro !== null
    ? retiros.find(r => r.numero === selectedRetiro) || null
    : null;

  // Pago y descuento
  const [pagos, setPagos]               = useState<{ metodo: string; monto: number }[]>([]);
  const [metodoPago, setMetodoPago]     = useState('Efectivo');
  const [montoPagoDisplay, setMontoPagoDisplay] = useState('');
  const [montoPagoValor, setMontoPagoValor]     = useState(0);
  const [descuentoDisplay, setDescuentoDisplay] = useState('');
  const [descuentoValor, setDescuentoValor]     = useState(0);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const agregRef    = useRef<HTMLDivElement>(null);

  const ALERTA_MIN = 17;

  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10000);
    return () => clearInterval(timer);
  }, []);

  const getDeliveryDuration = (filas: any[]) => {
    const oldest = filas
      .filter(f => f.estado === 'Cocina' && f.enviadoAt)
      .sort((a, b) => new Date(a.enviadoAt).getTime() - new Date(b.enviadoAt).getTime())[0];
    if (!oldest) return 0;
    return Math.floor((now.getTime() - new Date(oldest.enviadoAt).getTime()) / 60000);
  };

  useEffect(() => {
    fetchData();
    api.getCashRegisterHistory().then(data => setHistorial(Array.isArray(data) ? data : []));
    socket.on('deliveries-cambiados', fetchDeliveries);
    socket.on('retiros-cambiados', fetchRetiros);
    socket.on('cocina-actualizada', fetchDeliveries);
    return () => {
      socket.off('deliveries-cambiados', fetchDeliveries);
      socket.off('retiros-cambiados', fetchRetiros);
      socket.off('cocina-actualizada', fetchDeliveries);
    };
  }, []);

  const clientesFrecuentes = useMemo(() => {
    const map: Record<string, { nombre: string; telefono: string; pedidos: number; total: number }> = {};
    historial
      .filter(c => c.canal === 'delivery' || c.canal === 'retiro-pedido')
      .forEach(c => {
        const nombre = c.cliente?.nombre?.trim();
        if (!nombre) return;
        const key = nombre.toLowerCase();
        if (!map[key]) map[key] = { nombre, telefono: c.cliente?.telefono || '', pedidos: 0, total: 0 };
        map[key].pedidos++;
        map[key].total += Number(c.totalCobrado || 0);
      });
    return Object.values(map).sort((a, b) => b.pedidos - a.pedidos).slice(0, 20);
  }, [historial]);

  const itemsMasPedidos = useMemo(() => {
    const map: Record<string, number> = {};
    historial
      .filter(c => c.canal === 'delivery' || c.canal === 'retiro-pedido')
      .forEach(c => {
        (c.lineas || []).forEach((l: any) => {
          const prod = l.producto?.trim();
          if (!prod) return;
          map[prod] = (map[prod] || 0) + (Number(l.cantidad) || 1);
        });
      });
    return Object.entries(map).map(([nombre, cantidad]) => ({ nombre, cantidad }))
      .sort((a, b) => b.cantidad - a.cantidad).slice(0, 20);
  }, [historial]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node))
        setShowProductDropdown(false);
      if (agregRef.current && !agregRef.current.contains(e.target as Node))
        setShowAgregadosDropdown(false);
      if (retiroProdRef.current && !retiroProdRef.current.contains(e.target as Node))
        setShowRetiroProd(false);
      if (retiroAgregRef.current && !retiroAgregRef.current.contains(e.target as Node))
        setShowRetiroAgreg(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const fetchData       = () => Promise.all([fetchDeliveries(), fetchProducts(), fetchRetiros()]);
  const fetchDeliveries = async () => {
    try { setDeliveries(await api.getDeliveries()); }
    catch (err) { console.error(err); }
  };
  const fetchRetiros = async () => {
    try {
      const data = await api.getRetiros();
      setRetiros(Array.isArray(data) ? data : []);
    } catch (err) { console.error(err); }
  };
  const fetchProducts = async () => {
    try {
      const data = await api.getProductos();
      const apiItems: MenuItem[] = data
        .filter((p: any) => p.categoria !== 'Agregados')
        .map((p: any) => ({
          nombre:    p.nombre,
          precio:    p.precioVenta || 0,
          categoria: p.categoria,
        }));

      // ✅ Merge: API tiene prioridad; MENU_ITEMS cubre lo que no esté en DB
      const merged = [...apiItems];
      MENU_ITEMS.forEach(hc => {
        if (!merged.find(m => m.nombre === hc.nombre)) merged.push(hc);
      });
      setMenuItems(merged);

      setAgregadosItems(data
        .filter((p: any) => p.categoria === 'Agregados' && p.activo !== false)
        .map((p: any) => ({ nombre: p.nombre, precio: p.precioVenta || 0 }))
      );
    } catch (err) { console.error(err); }
  };

  const deliveryActual = selectedDelivery !== null
    ? deliveries.find(d => d.numero === selectedDelivery) || null
    : null;

  // ─── Productos agrupados y filtrados ────────────────────
  const groupedProducts = menuItems.reduce((acc, item) => {
    const cat = item.categoria || 'Otros';
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(item);
    return acc;
  }, {} as Record<string, MenuItem[]>);

  // Normaliza texto para búsqueda — a prueba de motores viejos:
  // quita acentos, baja a minúsculas y elimina TODO lo que no sea letra/número
  // (espacios raros, invisibles, símbolos). No depende de que normalize() funcione bien.
  const DIACRITICOS = new RegExp('[\\u0300-\\u036f]', 'g');
  const NO_ALFANUM  = new RegExp('[^a-z0-9]+', 'g');
  const normalizar = (s: string) => {
    try {
      return (s || '').toString().normalize('NFD').replace(DIACRITICOS, '').toLowerCase().replace(NO_ALFANUM, ' ').trim();
    } catch {
      return (s || '').toString().toLowerCase().replace(NO_ALFANUM, ' ').trim();
    }
  };

  const groupedFiltered = Object.entries(groupedProducts).reduce(
    (acc, [cat, items]) => {
      const q = normalizar(busqueda);
      const filtrados = (items as MenuItem[]).filter((i: MenuItem) =>
        normalizar(i.nombre).includes(q)
      );
      if (filtrados.length > 0) acc[cat] = filtrados;
      return acc;
    },
    {} as Record<string, MenuItem[]>
  );

  const agregadosFiltrados = busquedaAgregados.trim()
    ? agregadosItems.filter(a => normalizar(a.nombre).includes(normalizar(busquedaAgregados)))
    : agregadosItems;

  const retiroAgregadosFiltrados = busquedaRetiroAgreg.trim()
    ? agregadosItems.filter(a => normalizar(a.nombre).includes(normalizar(busquedaRetiroAgreg)))
    : agregadosItems;

  // ── Helpers agregados ──────────────────────────────────────
  const getAgregadosList = () =>
    Object.entries(cantAgregados)
      .filter(([, c]) => c > 0)
      .map(([nombre, cant]) => cant > 1 ? `${nombre} x${cant}` : nombre);

  const getPrecioAgregados = () =>
    Object.entries(cantAgregados)
      .filter(([, c]) => c > 0)
      .reduce((sum, [nombre, cant]) => {
        const ag = agregadosItems.find(a => a.nombre === nombre);
        return sum + (ag?.precio || 0) * cant;
      }, 0);

  // Parsea "Nombre x2" o "Nombre" y suma precios desde agregadosItems (formato delivery/mesas)
  const calcPrecioAgregsDelivery = (agregados: string[]) =>
    (agregados || []).reduce((sum, agStr) => {
      const m = String(agStr).match(/^(.+?)\s+x(\d+)$/i);
      const nombre = m ? m[1].trim() : agStr.trim();
      const cant   = m ? parseInt(m[2], 10) : 1;
      const ag     = agregadosItems.find(a => a.nombre === nombre);
      return sum + (ag?.precio || 0) * cant;
    }, 0);

  // Suma precios desde array crudo de retiro (nombres repetidos = cantidad)
  // Ej: ["Doble crema", "Doble crema", "Jalapeño"] → precio de 2x Doble crema + 1x Jalapeño
  const calcRetiroAgregadosPrecio = (agList: string[]) =>
    (agList || []).reduce((sum, nombre) => {
      const ag = agregadosItems.find(a => a.nombre === nombre);
      return sum + (ag?.precio || 0);
    }, 0);

  // ─── Agregar orden (con merge) ───────────────────────────
  const handleAddOrder = async () => {
    const tieneAgregados = Object.values(cantAgregados).some(c => c > 0);
    if (!deliveryActual || (!producto && !tieneAgregados) || selectedDelivery === null) return;
    const menuItem = producto ? menuItems.find(i => i.nombre === producto) : null;
    if (producto && !menuItem) return;

    const agList  = getAgregadosList();
    const agNorm  = [...agList].sort().join('|');
    const nombreItem = producto || agList.join(', ');

    // Si hay agregados pero la clausura tiene agregadosItems vacío, recargar inline
    let precioAgregadosCalc = getPrecioAgregados();
    const tieneAgregsSeleccionados = Object.values(cantAgregados).some(c => c > 0);
    if (tieneAgregsSeleccionados && precioAgregadosCalc === 0) {
      try {
        const data = await api.getProductos();
        const freshAgregs = data
          .filter((p: any) => p.categoria === 'Agregados' && p.activo !== false)
          .map((p: any) => ({ nombre: p.nombre, precio: p.precioVenta || 0 }));
        setAgregadosItems(freshAgregs);
        precioAgregadosCalc = Object.entries(cantAgregados)
          .filter(([, c]) => c > 0)
          .reduce((sum, [nombre, cant]) => {
            const ag = freshAgregs.find((a: any) => a.nombre === nombre);
            return sum + (ag?.precio || 0) * cant;
          }, 0);
      } catch { }
    }

    const precioUnit = (menuItem?.precio || 0) + precioAgregadosCalc;

    const existingIdx = deliveryActual.filas.findIndex((f: any) =>
      f.producto === nombreItem &&
      [...(f.agregados || [])].sort().join('|') === agNorm &&
      f.estado === 'Pendiente'
    );

    let updatedFilas: OrderItem[];
    if (existingIdx >= 0) {
      updatedFilas = deliveryActual.filas.map((f, i) =>
        i === existingIdx
          ? { ...f, cantidad: f.cantidad + cantidad, precioUnit }
          : f
      );
    } else {
      const newItem: any = {
        id:         Date.now().toString() + Math.random().toString(36).slice(2, 5),
        producto:   nombreItem,
        cantidad,
        agregados:  agList,
        nota:       nota.trim() || undefined,
        precioUnit,
        estado:     'Pendiente',
      };
      updatedFilas = [...deliveryActual.filas, newItem];
    }

    setDeliveries(prev => prev.map(d =>
      d.numero === selectedDelivery
        ? { ...d, filas: updatedFilas }
        : d
    ));

    setCantidad(1);
    setCantidadStr('1');
    setProducto('');
    setCantAgregados({});
    setNota('');
    setBusqueda('');
    setBusquedaAgregados('');

    try {
      await api.saveDelivery({
        numero:  selectedDelivery,
        filas:   updatedFilas,
        pagos:   deliveryActual.pagos,
        usuario: 'Admin',
        nombre:  clienteNombre,
        telefono: clienteTelefono,
        direccion: clienteDireccion,
      });
    } catch (err) {
      console.error(err);
      await fetchDeliveries();
    }
  };

  // ─── Eliminar item ───────────────────────────────────────
  const handleRemoveItem = async (id: string) => {
    if (!deliveryActual || selectedDelivery === null) return;
    const updatedFilas = deliveryActual.filas.filter(f => f.id !== id);

    // ✅ Actualizar estado local inmediatamente
    setDeliveries(prev => prev.map(d =>
      d.numero === selectedDelivery ? { ...d, filas: updatedFilas } : d
    ));

    try {
      await api.saveDelivery({
        numero:  selectedDelivery,
        filas:   updatedFilas,
        pagos:   deliveryActual.pagos,
        usuario: 'Admin',
      });
    } catch (err) {
      console.error(err);
      await fetchDeliveries();
    }
  };

  // ─── Enviar a cocina ─────────────────────────────────────
  const handleEnviarACocina = async () => {
    if (!deliveryActual || selectedDelivery === null) return;
    const pendientes = deliveryActual.filas.filter(f => f.estado === 'Pendiente');
    if (pendientes.length === 0) return;
    try {
      await api.sendToKitchen({
        tipo:       'delivery',
        referencia: selectedDelivery.toString(),
        items: pendientes.map(i => ({
          itemId:      i.id,
          consumicion: i.producto,
          cantidad:    i.cantidad,
          agregados:   i.agregados,
          nota:        (i as any).nota || '',
        })),
      });
      const now = new Date().toISOString();
      const updatedFilas = deliveryActual.filas.map(f =>
        f.estado === 'Pendiente' ? { ...f, estado: 'Cocina' as const, enviadoAt: now } : f
      );

      setDeliveries(prev => prev.map(d =>
        d.numero === selectedDelivery ? { ...d, filas: updatedFilas } : d
      ));

      await api.saveDelivery({
        numero:  selectedDelivery,
        filas:   updatedFilas,
        pagos:   deliveryActual.pagos,
        usuario: 'Admin',
        nombre:  clienteNombre,
        telefono: clienteTelefono,
        direccion: clienteDireccion,
      });
    } catch (err) { console.error(err); }
  };

  // ─── Helper formato guaraní ──────────────────────────────
  const fmtInput = (raw: string): { display: string; valor: number } => {
    const digits = raw.replace(/\D/g, '');
    const valor  = digits === '' ? 0 : parseInt(digits, 10);
    return { display: digits === '' ? '' : valor.toLocaleString('es-PY'), valor };
  };

  // ─── Pagos ───────────────────────────────────────────────
  const handleAddPago = () => {
    const monto = montoPagoValor > 0 ? montoPagoValor : Math.max(0, total - pagos.reduce((a, p) => a + p.monto, 0));
    if (!monto || monto <= 0) return;
    const newPagos = [...pagos, { metodo: metodoPago, monto }];
    setPagos(newPagos);
    const restante = Math.max(0, total - newPagos.reduce((a, p) => a + p.monto, 0));
    setMontoPagoDisplay(restante > 0 ? formatGs(restante) : '');
    setMontoPagoValor(restante);
  };
  const handleRemovePago = (i: number) => setPagos(pagos.filter((_, idx) => idx !== i));
  const totalPagado = pagos.reduce((a, p) => a + p.monto, 0);

  // ─── Totales ─────────────────────────────────────────────
  const subtotal = deliveryActual?.filas.reduce((t, i) => {
    const precioGuardado = Number(
      (i as any).precioUnit     ||
      (i as any).precioUnitario ||
      (i as any).precioVenta    ||
      0
    );
    const precioBase   = menuItems.find(m => m.nombre === i.producto)?.precio || 0;
    const precioAgregs = calcPrecioAgregsDelivery((i as any).agregados || []);
    // Si precioGuardado ya incluye agregados (> solo el precio base), confiar en él.
    // Si no, reconstruir desde precios actuales (ítems legacy o guardados con bug).
    const precio = (precioGuardado > 0 && precioGuardado > precioBase)
      ? precioGuardado
      : (precioBase + precioAgregs);
    return t + precio * (i.cantidad || 0);
  }, 0) || 0;
  const descuento = Math.max(0, descuentoValor);
  const total     = Math.max(0, subtotal - descuento);

  // ─── Marcar delivery como entregado ─────────────────────
  const handleMarcarEntregadoDelivery = async () => {
    if (!deliveryActual || selectedDelivery === null) return;
    const hayEnCocina = deliveryActual.filas.some((f: any) => f.estado === 'Cocina' || f.estado === 'Listo');
    if (!hayEnCocina) return;
    try {
      await api.saveDelivery({
        numero: selectedDelivery,
        filas:  deliveryActual.filas.map((f: any) =>
          (f.estado === 'Cocina' || f.estado === 'Listo') ? { ...f, estado: 'Entregado' } : f
        ),
        pagos:   deliveryActual.pagos,
        usuario: deliveryActual.usuario || '',
        nombre:  deliveryActual.nombre  || '',
      });
    } catch (err) { console.error(err); }
  };

  // ─── Finalizar pedido ────────────────────────────────────
  const handleFinalizarPedido = async () => {
    if (!deliveryActual || selectedDelivery === null || subtotal === 0 || totalPagado < total) return;
    try {
      const ahora = new Date().toISOString();

      // ── 1. Config de costos para el snapshot ─────────────
      const cfg = await api.getConfigCostos().catch(() => ({ pctFijo: 17, pctOperativo: 13, pctManoObra: 20 }));
      const pctFijo      = (cfg.pctFijo      ?? 17) / 100;
      const pctOperativo = (cfg.pctOperativo ?? 13) / 100;
      const pctManoObra  = (cfg.pctManoObra  ?? 20) / 100;

      // ── 2. Construir líneas del ticket ───────────────────
      const lineas = deliveryActual.filas.map((item: any) => {
        const precioGuardado_snap = Number(item.precioUnit || item.precioVenta || 0);
        const precioBase_snap     = menuItems.find(m => m.nombre === item.producto)?.precio || 0;
        const precioAgregs_snap   = calcPrecioAgregsDelivery(item.agregados || []);
        const precioVentaUnitario = (precioGuardado_snap > 0 && precioGuardado_snap > precioBase_snap)
          ? precioGuardado_snap
          : (precioBase_snap + precioAgregs_snap) || precioGuardado_snap;

        const prodDB = menuItems.find(m => m.nombre === item.producto) as any;
        const costoInsumosUnitario = Number(prodDB?.costoInsumos || 0);
        // Para combos: costoTotalProduccion ya incluye los costos de todos los sub-productos
        // con sus % aplicados. No se vuelve a multiplicar por porcentajes.
        const costoTotalUnitario = prodDB?.tipo === 'combo'
          ? Number(prodDB?.costoTotalProduccion || 0)
          : costoInsumosUnitario * (1 + pctFijo + pctOperativo + pctManoObra);
        const gananciaUnitaria     = precioVentaUnitario - costoTotalUnitario;

        return {
          producto:             item.producto,
          cantidad:             item.cantidad,
          agregados:            item.agregados || [],
          nota:                 item.nota || '',
          precioVentaUnitario,
          costoInsumosUnitario,
          pctFijoAplicado:      pctFijo,
          pctOperativoAplicado: pctOperativo,
          pctManoObraAplicado:  pctManoObra,
          costoTotalUnitario,
          gananciaUnitaria,
          categoria:            prodDB?.categoria || '',
          totalLinea:           precioVentaUnitario * item.cantidad,
          gananciaLinea:        gananciaUnitaria * item.cantidad,
        };
      });

      const totalCosto    = lineas.reduce((a: number, l: any) => a + l.costoTotalUnitario * l.cantidad, 0);
      const gananciaTotal = total - totalCosto;

      // ── 3. Crear Ticket ───────────────────────────────────
      await api.crearTicket({
        canal:        'delivery',
        referencia:   selectedDelivery,
        usuario:      deliveryActual.usuario || 'Admin',
        abiertaEn:    null, // delivery no tiene ciclo de apertura explícito
        cerradaEn:    ahora,
        lineas,
        pagos,
        descuento:    descuentoValor,
        subtotal,
        totalCobrado: total,
        totalCosto,
        gananciaTotal,
        configSnapshot: { pctFijo: cfg.pctFijo, pctOperativo: cfg.pctOperativo, pctManoObra: cfg.pctManoObra },
        cliente: {
          nombre:    clienteNombre,
          telefono:  clienteTelefono,
          direccion: clienteDireccion,
        },
      });

      // ── 4. Enviar a caja con snapshot completo ────────────
      const deliveryConPagos = {
        ...deliveryActual,
        pagos,
        nombre: clienteNombre,
        telefono: clienteTelefono,
        direccion: clienteDireccion,
      };
      await api.closeDeliveryToCaja({ delivery: deliveryConPagos, total, pagos });

      // ── 5. Limpiar en DB ──────────────────────────────────
      await api.saveDelivery({
        numero:  selectedDelivery,
        filas:   [],
        pagos:   [],
        usuario: '',
        nombre:  '',
        telefono: '',
        direccion: '',
      });
      // No deleteamos — el slot queda libre con datos vacíos para reutilizar

      // ── 6. Reset local ────────────────────────────────────
      setSelectedDelivery(null);
      setPagos([]);
      setDescuentoDisplay('');
      setDescuentoValor(0);
      setMontoPagoDisplay('');
      setMontoPagoValor(0);
      setCantidad(1);
      setProducto('');
      setCantAgregados({});
      setNota('');
      setClienteNombre('');
      setClienteTelefono('');
      setClienteDireccion('');

      await fetchDeliveries();
    } catch (err) { console.error(err); }
  };

  // ─── Logo SVG compartido (igual que en Mesas) ───────────────
  const logoSVG = `
    <div style="text-align:center;margin-bottom:4px;">
      <svg viewBox="215 35 250 250" width="140" height="140" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <path id="arcTop" d="M 230,160 A 110,110 0 0,1 450,160"/>
          <path id="arcBot" d="M 248,160 A 92,92 0 0,0 432,160"/>
        </defs>
        <circle cx="340" cy="160" r="118" fill="none" stroke="#000" stroke-width="5"/>
        <circle cx="340" cy="160" r="110" fill="none" stroke="#000" stroke-width="1.5"/>
        <text font-size="15" font-family="Arial,sans-serif" fill="#000" font-style="italic" font-weight="bold" letter-spacing="1">
          <textPath href="#arcTop" startOffset="50%" text-anchor="middle" dy="13">waffles &amp; crepes</textPath>
        </text>
        <text x="340" y="178" text-anchor="middle" font-size="72" font-weight="900" font-style="italic" font-family="'Brush Script MT','Segoe Script',cursive" fill="#000">Creppy</text>
        <text font-size="14" font-family="Arial,sans-serif" fill="#000" font-style="italic" font-weight="bold" letter-spacing="2">
          <textPath href="#arcBot" startOffset="50%" text-anchor="middle" dy="-6">est. 2022</textPath>
        </text>
      </svg>
    </div>`;

  // ─── Imprimir comanda delivery ───────────────────────────
  const imprimirComandaDelivery = async () => {
    if (!deliveryActual) return;
    const hora = new Date().toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });
    const items = deliveryActual.filas.filter(f => f.estado === 'Pendiente');
    if (!items.length) return;
    const itemsHTML = items.map(item => `
      <div class="item">
        <div class="row">
          <span class="cant">${item.cantidad}x</span>
          <span class="prod">${item.producto}</span>
        </div>
        ${item.agregados?.length ? item.agregados.map((agr: string) => `<div class="agr">+ ${agr}</div>`).join('') : ''}
      </div>`).join('');
    const notasItems = items.filter((i: any) => (i as any).nota);
    const notasHTML = notasItems.length
      ? `<div class="notas-section"><div class="notas-titulo">⚠ NOTAS</div>${notasItems.map((i: any) => `<div class="nota-item"><span class="nota-label">NOTA = </span>${(i as any).nota}</div>`).join('')}</div>`
      : '';
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<style>
  *{margin:0;padding:0;box-sizing:border-box;}
  body{font-family:Arial,sans-serif;width:80mm;margin:0;padding:6px 0;}
  .titulo{font-size:15px;font-weight:900;text-align:center;text-transform:uppercase;border-bottom:2px solid #000;padding-bottom:4px;margin-bottom:3px;}
  .hora{text-align:center;font-size:10px;color:#555;margin-bottom:8px;}
  .item{border-bottom:1px dashed #ccc;padding:5px 0;}
  .row{display:flex;align-items:baseline;gap:6px;}
  .cant{font-size:15px;font-weight:900;min-width:26px;}
  .prod{font-size:13px;font-weight:bold;}
  .agr{font-size:10px;color:#444;margin-left:32px;margin-top:1px;}
  .notas-section{border-top:2px dashed #000;margin-top:10px;padding-top:8px;}
  .notas-titulo{font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:1px;margin-bottom:5px;}
  .nota-item{font-size:12px;border:2px solid #000;border-radius:3px;padding:4px 8px;margin-top:4px;}
  .nota-label{font-weight:900;}
  @media print{body{width:80mm;margin:0;}}
</style></head><body>
  <div class="titulo">DELIVERY #${selectedDelivery}</div>
  <div class="hora">🕐 ${hora}</div>
  ${itemsHTML}
  ${notasHTML}
</body></html>`;
    await imprimirHTML(html);

    const now = new Date().toISOString();
    const updatedFilas = deliveryActual.filas.map(f =>
      f.estado === 'Pendiente' ? { ...f, estado: 'Cocina' as const, enviadoAt: now } : f
    );
    setDeliveries(prev => prev.map(d =>
      d.numero === selectedDelivery ? { ...d, filas: updatedFilas } : d
    ));
    await api.saveDelivery({ numero: selectedDelivery!, filas: updatedFilas, pagos: deliveryActual.pagos });
  };

  // ─── Imprimir cuenta delivery ────────────────────────────
  const imprimirCuenta = async () => {
    if (!deliveryActual) return;
    const fecha = new Date().toLocaleString('es-PY');

    const filasDeliveryMerged = (() => {
      const m = new Map<string, any>();
      deliveryActual.filas.forEach((item: any) => {
        const key = `${item.producto}||${[...(item.agregados||[])].sort().join(',')}||${item.precioUnit||0}`;
        if (m.has(key)) { m.get(key).cantidad += item.cantidad; } else { m.set(key, { ...item }); }
      });
      return Array.from(m.values());
    })();
    const itemsHTML = filasDeliveryMerged.map((item: any) => {
      const precio = (item as any).precioUnit || 0;
      return `<tr>
        <td style="padding:4px 8px;text-align:center;">${item.cantidad}</td>
        <td style="padding:4px 8px;">
          ${item.producto}
          ${item.agregados?.length ? `<br/><small style="color:#888">+ ${item.agregados.join(', ')}</small>` : ''}
        </td>
        <td style="padding:4px 8px;text-align:right;">Gs ${formatGs(precio)}</td>
        <td style="padding:4px 8px;text-align:right;font-weight:bold;">Gs ${formatGs(precio * item.cantidad)}</td>
      </tr>`;
    }).join('');

    const pagosHTML = pagos.map(p =>
      `<tr><td style="padding:3px 8px;">${p.metodo}</td><td style="padding:3px 8px;text-align:right;font-weight:bold;">Gs ${formatGs(p.monto)}</td></tr>`
    ).join('');

    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<title>Delivery #${selectedDelivery}</title>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family:Arial,sans-serif; font-size:12px; color:#111; width:80mm; margin:0; padding:6px 0 20px 0; }
  h1 { font-size:18px; text-align:center; font-weight:900; margin-bottom:2px; }
  .sub { text-align:center; color:#555; font-size:11px; margin-bottom:10px; }
  hr { border:none; border-top:1px dashed #aaa; margin:8px 0; }
  table { width:100%; border-collapse:collapse; }
  th { font-size:10px; text-transform:uppercase; color:#666; padding:4px 8px; text-align:left; border-bottom:1px solid #ddd; }
  .total-row td { font-size:15px; font-weight:900; padding:6px 8px; border-top:1px dashed #aaa; }
  .desc-row td { color:#27ae60; font-size:12px; padding:3px 8px; }
  .gracias { text-align:center; margin-top:14px; font-size:12px; color:#666; }
  @media print { body { width:80mm; margin:0; } }
</style></head><body>
  ${logoSVG}
  <h1>🛵 Delivery #${selectedDelivery}</h1>
  <p class="sub">${fecha}</p>
  ${clienteNombre ? `<p class="sub"><strong>${clienteNombre}</strong>${clienteTelefono ? ` · ${clienteTelefono}` : ''}</p>` : ''}
  ${clienteDireccion ? `<p class="sub">${clienteDireccion}</p>` : ''}
  <hr/>
  <table><thead><tr>
    <th style="text-align:center">Cant.</th><th>Producto</th>
    <th style="text-align:right">P.Unit</th><th style="text-align:right">Total</th>
  </tr></thead><tbody>${itemsHTML}</tbody></table>
  <hr/>
  ${descuento > 0 ? `<table>
    <tr class="desc-row"><td>Subtotal</td><td style="text-align:right">Gs ${formatGs(subtotal)}</td></tr>
    <tr class="desc-row"><td>Descuento</td><td style="text-align:right">-Gs ${formatGs(descuento)}</td></tr>
  </table>` : ''}
  <table><tr class="total-row"><td>TOTAL</td><td style="text-align:right">Gs ${formatGs(total)}</td></tr></table>
  ${pagos.length > 0 ? `<hr/><table><thead><tr><th>Pago</th><th style="text-align:right">Monto</th></tr></thead><tbody>${pagosHTML}</tbody></table>` : ''}
  <p class="gracias">¡Gracias por su pedido!</p>
</body></html>`;

    await imprimirHTML(html);
  };

  // ═══════════════════════════════════════════════════════════
  // VISTA DETALLE DELIVERY
  // ═══════════════════════════════════════════════════════════
  if (selectedDelivery) {
    return (
      <div className="space-y-4 sm:space-y-6">

        {/* Barra superior */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <button
            onClick={() => { setSelectedDelivery(null); setPagos([]); setDescuentoDisplay(''); setDescuentoValor(0); setBusquedaAgregados(''); setShowAgregadosDropdown(false); }}
            className="btn-secondary flex items-center justify-center gap-2 w-full sm:w-auto"
          >
            ← Volver al Grid
          </button>
          <div className="flex items-center gap-3 justify-end flex-wrap">
            {(() => {
              const dur = getDeliveryDuration(deliveryActual?.filas || []);
              const delayed = dur >= ALERTA_MIN;
              return dur > 0 ? (
                <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full font-black text-sm ${delayed ? 'bg-red-500 text-white shadow-lg shadow-red-200' : 'bg-gray-100 text-gray-600'}`}>
                  <Clock size={delayed ? 16 : 13}/> {delayed ? `⚠ ${dur} MIN` : `${dur} min`}
                </div>
              ) : null;
            })()}
            <span className="text-sm font-black text-gray-500 uppercase tracking-wider">
              🛵 Delivery #{selectedDelivery}
            </span>
            <div className={`w-3 h-3 rounded-full ${deliveryActual?.filas.length ? 'bg-green-500' : 'bg-gray-300'}`}/>
            <div className="flex gap-1.5">
              <button
                onClick={handleEnviarACocina}
                className="p-2 bg-orange-100 rounded-xl text-orange-600 hover:bg-orange-500 hover:text-white transition-all" title="Enviar a cocina">
                <ChefHat size={18}/>
              </button>
              <button
                onClick={imprimirComandaDelivery}
                className="p-2 bg-orange-100 rounded-xl text-orange-600 hover:bg-orange-500 hover:text-white transition-all" title="Imprimir comanda">
                <Printer size={18}/>
              </button>
              <button
                onClick={imprimirCuenta}
                className="p-2 bg-gray-100 rounded-xl text-gray-600 hover:bg-lila hover:text-white transition-all" title="Imprimir cuenta">
                <Printer size={18}/>
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          {/* ─── COL IZQUIERDA ─── */}
          <div className="xl:col-span-2 space-y-5">

            {/* Datos del cliente */}
            <div className="card p-4 sm:p-5 space-y-4">
              <h3 className="text-base font-black flex items-center gap-2 text-gray-700">
                <User size={18} className="text-lila"/> Datos del Cliente
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">Cliente</label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={15}/>
                    <input type="text" value={clienteNombre} onChange={e => setClienteNombre(e.target.value)}
                      placeholder="Nombre del cliente"
                      className="w-full pl-9 pr-3 py-2.5 border-2 border-gray-100 rounded-xl font-bold text-gray-700 focus:border-lila outline-none text-sm"/>
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">Teléfono</label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={15}/>
                    <input type="text" value={clienteTelefono} onChange={e => setClienteTelefono(e.target.value)}
                      placeholder="Número de contacto"
                      className="w-full pl-9 pr-3 py-2.5 border-2 border-gray-100 rounded-xl font-bold text-gray-700 focus:border-lila outline-none text-sm"/>
                  </div>
                </div>
                <div className="sm:col-span-2 space-y-1">
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">Dirección</label>
                  <div className="relative">
                    <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={15}/>
                    <input type="text" value={clienteDireccion} onChange={e => setClienteDireccion(e.target.value)}
                      placeholder="Dirección de entrega"
                      className="w-full pl-9 pr-3 py-2.5 border-2 border-gray-100 rounded-xl font-bold text-gray-700 focus:border-lila outline-none text-sm"/>
                  </div>
                </div>
              </div>
            </div>

            {/* Formulario nueva orden */}
            <div className="card p-0 overflow-hidden">
              <div className="bg-lila-oscuro px-5 py-3 flex items-center justify-between">
                <h2 className="text-base font-black text-white flex items-center gap-2">
                  <Plus size={18}/> Nueva Orden — Delivery #{selectedDelivery}
                </h2>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-white/70 font-bold">💰 Total: Gs {formatGs(subtotal)}</span>
                  <button onClick={handleEnviarACocina}
                    className="flex items-center gap-1.5 bg-yellow-400 hover:bg-yellow-300 text-gray-900 px-3 py-1.5 rounded-xl font-black text-xs transition-all active:scale-95">
                    <ChefHat size={15}/> Enviar a cocina
                  </button>
                </div>
              </div>

              <div className="p-4 sm:p-5 space-y-3">
                {/* Encabezados */}
                <div className="hidden sm:grid grid-cols-[80px_1fr_80px_1fr] gap-3">
                  {['Cant.','Consumisión','Cant. Agreg.','Agregados'].map(h => (
                    <p key={h} className="text-[10px] font-black text-gray-400 uppercase tracking-widest px-1">{h}</p>
                  ))}
                </div>

                {/* Inputs */}
                <div className="grid grid-cols-1 sm:grid-cols-[80px_1fr_80px_1fr] gap-3 items-start">

                  {/* Cant. */}
                  <div>
                    <label className="sm:hidden block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Cant.</label>
                    <input type="text" inputMode="numeric"
                      value={cantidadStr}
                      onFocus={e => e.target.select()}
                      onChange={e => { const v = e.target.value.replace(/\D/g,''); setCantidadStr(v); setCantidad(v ? Math.max(1,parseInt(v)) : 1); }}
                      onBlur={() => setCantidadStr(String(Math.max(1, cantidad)))}
                      className="w-full border-2 border-gray-200 rounded-xl px-3 py-2.5 text-center font-black text-gray-800 focus:border-lila outline-none"/>
                  </div>

                  {/* Consumisión con buscador + acordeón */}
                  <div className="relative" ref={dropdownRef}>
                    <label className="sm:hidden block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Consumisión</label>
                    <button
                      onClick={() => { setShowProductDropdown(v => !v); if (!showProductDropdown) setBusqueda(''); }}
                      className={`w-full border-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold flex items-center justify-between transition-colors ${producto ? 'border-lila bg-lila-suave text-lila-oscuro' : 'border-gray-200 text-gray-400 bg-white'}`}>
                      <span className="truncate">{producto || 'Seleccionar consumisión'}</span>
                      <ChevronDown size={16} className={`shrink-0 transition-transform ${showProductDropdown ? 'rotate-180' : ''}`}/>
                    </button>
                    <AnimatePresence>
                      {showProductDropdown && (
                        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
                          className="absolute z-30 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-2xl shadow-xl overflow-hidden">
                          <div className="p-2 border-b border-gray-100">
                            <div className="relative">
                              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
                              <input type="text" placeholder="Buscar producto..." value={busqueda}
                                onChange={e => { setBusqueda(e.target.value); setExpandedCategory(null); }}
                                className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 rounded-xl outline-none focus:border-lila" autoFocus/>
                            </div>
                          </div>
                          <div className="max-h-64 overflow-y-auto custom-scrollbar">
                            {Object.keys(groupedFiltered).length === 0 ? (
                              <p className="text-sm text-gray-400 text-center py-6 italic">Sin resultados</p>
                            ) : Object.entries(groupedFiltered).map(([cat, items]) => (
                              <div key={cat}>
                                <button onClick={() => setExpandedCategory(expandedCategory === cat ? null : cat)}
                                  className="w-full flex items-center justify-between px-4 py-2.5 bg-gray-50 hover:bg-gray-100 transition-colors border-b border-gray-100">
                                  <span className="font-bold text-gray-700 text-sm">{cat}</span>
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs text-gray-400">{items.length}</span>
                                    <ChevronDown size={14} className={`text-gray-400 transition-transform ${expandedCategory === cat || busqueda ? 'rotate-180' : ''}`}/>
                                  </div>
                                </button>
                                {(expandedCategory === cat || busqueda !== '') && items.map(item => (
                                  <button key={item.nombre}
                                    onClick={() => { setProducto(item.nombre); setShowProductDropdown(false); setBusqueda(''); }}
                                    className={`w-full text-left px-5 py-2 text-sm transition-all flex justify-between items-center ${producto === item.nombre ? 'bg-lila text-white' : 'hover:bg-lila-suave text-gray-600 hover:text-lila-oscuro'}`}>
                                    <span>{item.nombre}</span>
                                    <span className="font-bold text-xs opacity-70">Gs {formatGs(item.precio)}</span>
                                  </button>
                                ))}
                              </div>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* Cant. Agreg. */}
                  <div>
                    <label className="sm:hidden block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Cant. Agreg.</label>
                    <div className="w-full border-2 border-gray-100 rounded-xl px-3 py-2.5 text-center font-black text-gray-500 bg-gray-50 select-none">
                      {Object.values(cantAgregados).filter(c => c > 0).reduce((a, b) => a + b, 0)}
                    </div>
                  </div>

                  {/* Agregados */}
                  <div className="relative" ref={agregRef}>
                    <label className="sm:hidden block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Agregados</label>
                    <button onClick={() => { setShowAgregadosDropdown(v => !v); setBusquedaAgregados(''); }}
                      className={`w-full border-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold flex items-center justify-between transition-colors ${Object.values(cantAgregados).some(c=>c>0) ? 'border-lila bg-lila-suave text-lila-oscuro' : 'border-gray-200 text-gray-400 bg-white'}`}>
                      <span className="truncate">{!Object.values(cantAgregados).some(c=>c>0) ? 'Seleccionar' : getAgregadosList().join(', ')}</span>
                      <ChevronDown size={16} className={`shrink-0 transition-transform ${showAgregadosDropdown ? 'rotate-180' : ''}`}/>
                    </button>
                    <AnimatePresence>
                      {showAgregadosDropdown && (
                        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
                          className="absolute z-30 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-2xl shadow-xl overflow-hidden">
                          <div className="p-2 border-b border-gray-100 space-y-1.5">
                            <div className="relative">
                              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
                              <input autoFocus type="text" placeholder="Buscar agregado..." value={busquedaAgregados}
                                onChange={e => setBusquedaAgregados(e.target.value)}
                                className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 rounded-xl outline-none focus:border-lila"/>
                            </div>
                            {Object.values(cantAgregados).some(c=>c>0) && (
                              <button onClick={() => setCantAgregados({})} className="w-full text-[10px] text-red-400 font-bold hover:text-red-600 text-right px-1">Limpiar selección</button>
                            )}
                          </div>
                          <div className="max-h-52 overflow-y-auto custom-scrollbar p-1">
                            {(() => {
                              if (agregadosFiltrados.length === 0)
                                return <p className="text-xs text-gray-400 italic text-center py-4">Sin resultados</p>;
                              return agregadosFiltrados.map(ag => {
                                const cant = cantAgregados[ag.nombre] || 0;
                                return (
                                  <div key={ag.nombre} className={`flex items-center justify-between px-4 py-2 rounded-xl gap-2 ${cant > 0 ? 'bg-lila/10' : 'hover:bg-gray-50'}`}>
                                    <div className="flex-1 min-w-0">
                                      <p className={`text-sm font-semibold truncate ${cant > 0 ? 'text-lila-oscuro' : 'text-gray-700'}`}>{ag.nombre}</p>
                                      <p className="text-[10px] text-gray-400">Gs {formatGs(ag.precio)} c/u</p>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button onClick={() => setCantAgregados(prev => ({ ...prev, [ag.nombre]: Math.max(0,(prev[ag.nombre]||0)-1) }))}
                                        className="w-6 h-6 rounded-full bg-gray-200 hover:bg-red-100 text-gray-700 font-black text-sm flex items-center justify-center transition-colors">−</button>
                                      <span className={`w-5 text-center font-black text-sm ${cant > 0 ? 'text-lila-oscuro' : 'text-gray-400'}`}>{cant}</span>
                                      <button onClick={() => setCantAgregados(prev => ({ ...prev, [ag.nombre]: (prev[ag.nombre]||0)+1 }))}
                                        className="w-6 h-6 rounded-full bg-lila hover:bg-lila-oscuro text-white font-black text-sm flex items-center justify-center transition-colors">+</button>
                                      {cant > 0 && <span className="text-[10px] font-bold text-lila-oscuro w-14 text-right">Gs {formatGs(ag.precio * cant)}</span>}
                                    </div>
                                  </div>
                                );
                              });
                            })()}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>

                {/* Nota */}
                <div className="space-y-1">
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-1">
                    <FileText size={11}/> Nota para cocina
                  </label>
                  <input type="text" value={nota} onChange={e => setNota(e.target.value)}
                    placeholder="Ej: sin cebolla, bien cocido..."
                    className="w-full border-2 border-gray-100 rounded-xl px-3 py-2.5 text-sm text-gray-700 font-medium focus:border-lila outline-none placeholder:text-gray-300"/>
                </div>

                <button onClick={handleAddOrder} disabled={!producto && !Object.values(cantAgregados).some(c=>c>0)}
                  className="btn-primary w-full py-3 font-black text-base shadow-lg active:scale-95 transition-transform disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2">
                  <Plus size={18}/> Agregar al Pedido
                </button>
              </div>
            </div>

            {/* Lista de productos */}
            <div className="card overflow-hidden p-0">
              <div className="px-4 sm:px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50">
                <h3 className="font-black text-gray-700 flex items-center gap-2">
                  <Truck size={18} className="text-lila"/> Productos
                  {deliveryActual && deliveryActual.filas.length > 0 && (
                    <span className="bg-lila text-white text-[10px] font-black px-2 py-0.5 rounded-full">{deliveryActual.filas.length}</span>
                  )}
                </h3>
                <button onClick={imprimirCuenta} className="btn-secondary py-1.5 px-3 text-xs flex items-center gap-1.5">
                  <Printer size={13}/><span className="hidden sm:inline">Imprimir</span>
                </button>
              </div>

              {/* Mobile */}
              <div className="sm:hidden divide-y divide-gray-100">
                {consolidarVistaFilas(deliveryActual?.filas || []).map((item: any) => {
                  const precio = (item as any).precioUnit || 0;
                  const cantPorEstado: Record<string, number> = item.cantPorEstado || { [item.estado]: item.cantidad };
                  const estados = Object.entries(cantPorEstado) as [string, number][];
                  return (
                    <div key={item.id} className="flex items-start justify-between px-4 py-3 gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="bg-lila-suave text-lila-oscuro text-xs font-black px-2 py-0.5 rounded-full shrink-0">{item.cantidad}×</span>
                          <span className="font-semibold text-sm truncate">{item.producto}</span>
                          {estados.length === 1
                            ? <span className={`text-[9px] font-black px-1.5 py-0.5 rounded ${getEstadoBadgeColor(item.estado)}`}>{item.estado}</span>
                            : estados.map(([est, cant]) => (
                                <span key={est} className={`text-[9px] font-black px-1.5 py-0.5 rounded ${getEstadoBadgeColor(est)}`}>{cant}/{item.cantidad} {est}</span>
                              ))
                          }
                        </div>
                        {item.agregados?.length > 0 && <p className="text-xs text-gray-400 mt-0.5 pl-8 break-words">{item.agregados.join(', ')}</p>}
                        {(item as any).nota && <p className="text-xs text-orange-500 font-semibold mt-0.5 pl-8 italic">📝 {(item as any).nota}</p>}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-bold text-lila-oscuro text-sm">Gs {formatGs(precio * item.cantidad)}</span>
                        {userRole === 'admin' && (
                          <button onClick={() => handleRemoveItem(item.id)} className="text-red-400 hover:bg-red-50 p-1.5 rounded-lg"><Trash2 size={15}/></button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {deliveryActual?.filas.length === 0 && (
                  <p className="px-4 py-10 text-center text-gray-400 italic text-sm">Sin productos cargados</p>
                )}
              </div>

              {/* Desktop */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-gray-50 text-gray-500 text-xs uppercase tracking-wider">
                    <tr>
                      <th className="px-4 py-3">Cant.</th>
                      <th className="px-4 py-3">Consumisión</th>
                      <th className="px-4 py-3">Estado</th>
                      <th className="px-4 py-3">Agregados</th>
                      <th className="px-4 py-3">Nota</th>
                      <th className="px-4 py-3">Precio Unit.</th>
                      <th className="px-4 py-3">Total</th>
                      <th className="px-4 py-3 text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {consolidarVistaFilas(deliveryActual?.filas || []).map((item: any) => {
                      const precio = (item as any).precioUnit || 0;
                      const cantPorEstado: Record<string, number> = item.cantPorEstado || { [item.estado]: item.cantidad };
                      const estados = Object.entries(cantPorEstado) as [string, number][];
                      const estadoDominante = [...estados].sort(([,a],[,b]) => b - a)[0]?.[0] || item.estado;
                      return (
                        <tr key={item.id} className="hover:bg-gray-50 transition-colors">
                          <td className="px-4 py-3 font-bold">{item.cantidad}</td>
                          <td className="px-4 py-3 font-medium">{item.producto}</td>
                          <td className="px-4 py-3">
                            {estados.length === 1
                              ? <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${getEstadoBadgeColor(estadoDominante)}`}>{item.estado}</span>
                              : <span className="flex flex-wrap gap-1">{estados.map(([est, cant]) => (
                                  <span key={est} className={`text-[10px] font-black px-2 py-0.5 rounded-full ${getEstadoBadgeColor(est)}`}>{cant}/{item.cantidad} {est}</span>
                                ))}</span>
                            }
                          </td>
                          <td className="px-4 py-3 text-xs text-gray-500 break-words max-w-[150px]">{item.agregados?.join(', ') || '-'}</td>
                          <td className="px-4 py-3 text-xs text-orange-500 italic">{(item as any).nota || '-'}</td>
                          <td className="px-4 py-3 text-sm">Gs {formatGs(precio)}</td>
                          <td className="px-4 py-3 font-bold text-lila-oscuro">Gs {formatGs(precio * item.cantidad)}</td>
                          <td className="px-4 py-3 text-right">
                            {userRole === 'admin' && (
                              <button onClick={() => handleRemoveItem(item.id)} className="text-red-400 hover:bg-red-50 p-1.5 rounded-lg"><Trash2 size={16}/></button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {deliveryActual?.filas.length === 0 && (
                      <tr><td colSpan={7} className="px-4 py-12 text-center text-gray-400 italic">Sin productos cargados</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* ─── COL DERECHA ─── */}
          <div className="space-y-5">
            <div className="card p-0 shadow-2xl overflow-hidden border-2 border-lila">
              <div className="bg-lila-oscuro px-5 py-4">
                <h3 className="text-base font-black text-white">Resumen de Cuenta</h3>
              </div>

              {/* Totales */}
              <div className="bg-gray-50 px-5 py-4 space-y-2 border-b border-gray-200">
                <div className="flex justify-between items-center">
                  <span className="text-sm font-semibold text-gray-500">Subtotal</span>
                  <span className="text-sm font-bold text-gray-800">Gs {formatGs(subtotal)}</span>
                </div>
                {/* Descuento — solo admin */}
                {userRole === 'admin' && (
                <div className="flex items-center gap-2">
                  <Tag size={14} className="text-green-600 shrink-0"/>
                  <span className="text-sm font-semibold text-green-700 shrink-0">Descuento (Gs)</span>
                  <input type="text" inputMode="numeric" min={0} value={descuentoDisplay}
                    onChange={e => { const r = fmtInput(e.target.value); setDescuentoDisplay(r.display); setDescuentoValor(r.valor); }}
                    placeholder="0"
                    className="flex-1 border border-gray-200 rounded-lg px-2 py-1 text-sm font-bold text-green-700 text-right outline-none focus:border-green-400 bg-white w-20"/>
                </div>
                )}
                {descuento > 0 && (
                  <div className="flex justify-between items-center text-green-600">
                    <span className="text-xs font-bold">− Descuento</span>
                    <span className="text-xs font-black">-Gs {formatGs(descuento)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center pt-2 border-t border-gray-300">
                  <span className="text-lg font-black text-lila-oscuro">Total</span>
                  <span className="text-2xl font-black text-lila-oscuro">Gs {formatGs(total)}</span>
                </div>
              </div>

              {/* Agregar pago */}
              <div className="bg-white px-5 py-4 space-y-3 border-b border-gray-200">
                <label className="block text-[10px] font-black uppercase tracking-widest text-gray-400">Agregar Pago</label>
                <div className="flex gap-2">
                  <select value={metodoPago} onChange={e => {
                      setMetodoPago(e.target.value);
                      const restante = Math.max(0, total - totalPagado);
                      setMontoPagoDisplay(restante > 0 ? formatGs(restante) : '');
                      setMontoPagoValor(restante);
                    }}
                    className="flex-1 border-2 border-gray-200 rounded-xl px-2 py-2 text-sm font-semibold text-gray-800 bg-white outline-none focus:border-lila transition-colors">
                    <option value="Efectivo">💵 Efectivo</option>
                    <option value="Tarjeta Débito">💳 Tarjeta Débito</option>
                    <option value="Tarjeta Crédito">💳 Tarjeta Crédito</option>
                    <option value="Transferencia">📲 Transferencia</option>
                    <option value="QR">🔳 QR</option>
                  </select>
                  <input type="text" inputMode="numeric" placeholder={formatGs(Math.max(0, total - totalPagado))} value={montoPagoDisplay}
                    onChange={e => { const r = fmtInput(e.target.value); setMontoPagoDisplay(r.display); setMontoPagoValor(r.valor); }}
                    onFocus={e => { if (!montoPagoValor) { const r = Math.max(0, total - totalPagado); setMontoPagoDisplay(r > 0 ? formatGs(r) : ''); setMontoPagoValor(r); } e.target.select(); }}
                    onKeyDown={e => e.key === 'Enter' && handleAddPago()}
                    className="w-28 border-2 border-gray-200 rounded-xl px-2 py-2 text-sm font-semibold text-gray-800 bg-white outline-none focus:border-lila placeholder:text-gray-300 text-right"/>
                  <button onClick={handleAddPago} className="bg-lila-oscuro text-white px-3 rounded-xl hover:bg-lila active:scale-95 transition-all font-black">
                    <Plus size={16}/>
                  </button>
                </div>
                {pagos.length > 0 && (
                  <div className="space-y-1.5 bg-lila-suave rounded-xl p-3 border border-lila/20">
                    {pagos.map((p, idx) => (
                      <div key={idx} className="flex justify-between items-center">
                        <span className="text-xs font-semibold text-lila-oscuro">{p.metodo}</span>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-black text-gray-800">Gs {formatGs(p.monto)}</span>
                          <button onClick={() => handleRemovePago(idx)} className="text-red-400 hover:text-red-600"><Trash2 size={12}/></button>
                        </div>
                      </div>
                    ))}
                    <div className="pt-1.5 border-t border-lila/30 flex justify-between items-center">
                      <span className="text-xs font-black text-gray-600">Pagado</span>
                      <span className="text-xs font-black text-green-600">Gs {formatGs(totalPagado)}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-xs text-gray-500">Restante</span>
                      <span className="text-xs font-bold text-red-500">Gs {formatGs(Math.max(0, total - totalPagado))}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Imprimir */}
              <div className="bg-white px-5 py-3 border-b border-gray-200">
                <button onClick={imprimirCuenta}
                  className="w-full flex items-center justify-center gap-2 py-2 rounded-xl font-bold text-xs bg-white text-gray-600 border-2 border-gray-200 hover:border-lila hover:text-lila-oscuro transition-all">
                  <Printer size={14}/> Imprimir Cuenta
                </button>
              </div>

              {/* Finalizar */}
              <div className="bg-white px-5 py-4 space-y-2">
                <button
                  onClick={handleMarcarEntregadoDelivery}
                  disabled={!deliveryActual?.filas.some((f: any) => f.estado === 'Cocina' || f.estado === 'Listo')}
                  className="w-full py-3 rounded-2xl text-sm font-black border-2 border-green-400 text-green-600 hover:bg-green-50 transition-all flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <CheckCircle size={18}/> Pedido Listo
                </button>
                <button onClick={handleFinalizarPedido}
                  disabled={subtotal === 0 || totalPagado < total}
                  className={`w-full py-3.5 rounded-2xl text-base font-black shadow-sm transition-all flex items-center justify-center gap-2 ${
                    subtotal > 0 && totalPagado >= total
                      ? 'bg-green-500 text-white hover:bg-green-600 active:scale-95'
                      : 'bg-gray-100 text-gray-400 cursor-not-allowed'
                  }`}>
                  <Send size={18}/> Finalizar Pedido
                </button>
                {subtotal > 0 && totalPagado < total && (
                  <p className="text-[11px] text-center text-red-500 font-bold">
                    Faltan Gs {formatGs(total - totalPagado)} para completar el pago
                  </p>
                )}
              </div>
            </div>

            {/* Notas del repartidor */}
            <div className="card p-5 space-y-3">
              <h3 className="font-bold text-gray-700 flex items-center gap-2">
                <Receipt size={18} className="text-lila"/> Notas del Repartidor
              </h3>
              <textarea
                className="w-full h-28 bg-gray-50 rounded-2xl p-3 text-sm outline-none focus:ring-2 focus:ring-lila border-2 border-gray-100 resize-none font-medium"
                placeholder="Instrucciones para el repartidor..."/>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════
  // GRID DE DELIVERIES
  // ═══════════════════════════════════════════════════════════
  // ── Helpers para retiros ────────────────────────────────
  const fmtInputRetiro = (val: string) => {
    const raw = val.replace(/\./g, '').replace(/\D/g, '');
    const num = parseInt(raw || '0', 10);
    return { display: num ? num.toLocaleString('es-PY').replace(/,/g, '.') : '', valor: num };
  };

  const retiroFilas: OrderItem[] = retiroActual?.filas || [];
  const retiroSubtotal = retiroFilas.reduce((s: number, f: any) => {
    const precioGuardado = Number(f.precioUnit || 0);
    const precioBase     = menuItems.find(m => m.nombre === f.producto)?.precio || 0;
    const precioAgregs   = calcRetiroAgregadosPrecio(f.agregados || []);
    const precio = (precioGuardado > 0 && precioGuardado > precioBase)
      ? precioGuardado
      : (precioBase + precioAgregs);
    return s + precio * (f.cantidad || 0);
  }, 0);
  const retiroDescuento = retiroDescValor;
  const retiroTotal = Math.max(0, retiroSubtotal - retiroDescuento);
  const retiroPagado = retiroPagos.reduce((s, p) => s + p.monto, 0);
  const retiroVuelto = Math.max(0, retiroPagado - retiroTotal);

  const handleAddRetiroItem = async () => {
    if (!retiroProducto || selectedRetiro === null) return;
    const prod = menuItems.find(m => m.nombre === retiroProducto);
    if (!prod) return;

    const agNorm = [...retiroAgregados].sort().join('|');
    // Solo mergear con items pendientes
    const existingIdx = retiroFilas.findIndex((f: any) =>
      f.producto === retiroProducto &&
      [...(f.agregados || [])].sort().join('|') === agNorm &&
      f.estado === 'Pendiente'
    );

    const precioAgregsRetiro = calcRetiroAgregadosPrecio(retiroAgregados);
    const precioUnitRetiro   = prod.precio + precioAgregsRetiro;

    let nuevasFilas: OrderItem[];
    if (existingIdx >= 0) {
      nuevasFilas = retiroFilas.map((f, i) =>
        i === existingIdx
          ? { ...f, cantidad: f.cantidad + retiroCantidad, precioUnit: precioUnitRetiro }
          : f
      );
    } else {
      const newItem: any = {
        id: Date.now().toString() + Math.random().toString(36).slice(2, 5),
        producto: retiroProducto,
        cantidad: retiroCantidad,
        agregados: retiroAgregados,
        nota: retiroNota.trim() || undefined,
        precioUnit: precioUnitRetiro,
        estado: 'Pendiente',
      };
      nuevasFilas = [...retiroFilas, newItem];
    }

    await api.saveRetiro({
      numero: selectedRetiro,
      filas: nuevasFilas,
      clienteNombre: retiroActual?.clienteNombre || '',
      clienteTelefono: retiroActual?.clienteTelefono || '',
      pagos: retiroActual?.pagos || [],
      usuario: retiroActual?.usuario || '',
    });
    setRetiroProducto(''); setRetiroAgregados([]); setRetiroCantidad(1); setRetiroNota(''); setBusquedaRetiroAgreg('');
    await fetchRetiros();
  };

  const handleEnviarRetiroACocina = async () => {
    if (!retiroActual || selectedRetiro === null) return;
    const pendientes = retiroFilas.filter((f: any) => f.estado === 'Pendiente');
    if (!pendientes.length) return;

    // Tipo 'retiro' (no 'delivery') para diferenciar en cocina y stats
    await api.sendToKitchen({
      tipo: 'retiro',
      referencia: String(selectedRetiro),
      items: pendientes.map((f: any) => ({
        itemId:      f.id,
        consumicion: f.producto,
        cantidad:    f.cantidad,
        agregados:   f.agregados,
        nota:        f.nota || '',
      })),
    });

    const now = new Date().toISOString();
    const filas = retiroFilas.map((f: any) =>
      f.estado === 'Pendiente' ? { ...f, estado: 'Cocina', enviadoAt: now } : f
    );
    await api.saveRetiro({ ...retiroActual, filas });
    await fetchRetiros();
  };

  // ─── Imprimir comanda retiro ─────────────────────────────
  const imprimirComandaRetiro = async () => {
    if (!retiroActual) return;
    const hora = new Date().toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });
    const pendientes = retiroFilas.filter((f: any) => f.estado === 'Pendiente');
    if (!pendientes.length) return;
    const itemsHTML = pendientes.map((item: any) => `
      <div class="item">
        <div class="row">
          <span class="cant">${item.cantidad}x</span>
          <span class="prod">${item.producto}</span>
        </div>
        ${item.agregados?.length ? item.agregados.map((agr: string) => `<div class="agr">+ ${agr}</div>`).join('') : ''}
      </div>`).join('');
    const notasRetiro = pendientes.filter((i: any) => i.nota);
    const notasRetiroHTML = notasRetiro.length
      ? `<div class="notas-section"><div class="notas-titulo">⚠ NOTAS</div>${notasRetiro.map((i: any) => `<div class="nota-item"><span class="nota-label">NOTA = </span>${i.nota}</div>`).join('')}</div>`
      : '';
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<style>
  *{margin:0;padding:0;box-sizing:border-box;}
  body{font-family:Arial,sans-serif;width:80mm;margin:0;padding:6px 0;}
  .titulo{font-size:15px;font-weight:900;text-align:center;text-transform:uppercase;border-bottom:2px solid #000;padding-bottom:4px;margin-bottom:3px;}
  .hora{text-align:center;font-size:10px;color:#555;margin-bottom:8px;}
  .item{border-bottom:1px dashed #ccc;padding:5px 0;}
  .row{display:flex;align-items:baseline;gap:6px;}
  .cant{font-size:15px;font-weight:900;min-width:26px;}
  .prod{font-size:13px;font-weight:bold;}
  .agr{font-size:10px;color:#444;margin-left:32px;margin-top:1px;}
  .notas-section{border-top:2px dashed #000;margin-top:10px;padding-top:8px;}
  .notas-titulo{font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:1px;margin-bottom:5px;}
  .nota-item{font-size:12px;border:2px solid #000;border-radius:3px;padding:4px 8px;margin-top:4px;}
  .nota-label{font-weight:900;}
  @media print{body{width:80mm;margin:0;}}
</style></head><body>
  <div class="titulo">A RETIRAR #${selectedRetiro}</div>
  <div class="hora">🕐 ${hora}</div>
  ${itemsHTML}
  ${notasRetiroHTML}
</body></html>`;
    await imprimirHTML(html);

    const now = new Date().toISOString();
    const updatedFilas = retiroFilas.map((f: any) =>
      f.estado === 'Pendiente' ? { ...f, estado: 'Cocina', enviadoAt: now } : f
    );
    await api.saveRetiro({ ...retiroActual, filas: updatedFilas });
    await fetchRetiros();
  };

  // ─── Imprimir cuenta retiro ──────────────────────────────
  const imprimirCuentaRetiro = async () => {
    if (!retiroActual) return;
    const fecha = new Date().toLocaleString('es-PY');

    const filasRetiroMerged = (() => {
      const m = new Map<string, any>();
      retiroFilas.forEach((item: any) => {
        const key = `${item.producto}||${[...(item.agregados||[])].sort().join(',')}||${item.precioUnit||0}`;
        if (m.has(key)) { m.get(key).cantidad += item.cantidad; } else { m.set(key, { ...item }); }
      });
      return Array.from(m.values());
    })();
    const itemsHTML = filasRetiroMerged.map((item: any) => {
      const precio = item.precioUnit || 0;
      return `<tr>
        <td style="padding:4px 8px;text-align:center;">${item.cantidad}</td>
        <td style="padding:4px 8px;">
          ${item.producto}
          ${item.agregados?.length ? `<br/><small style="color:#888">+ ${item.agregados.join(', ')}</small>` : ''}
        </td>
        <td style="padding:4px 8px;text-align:right;">Gs ${formatGs(precio)}</td>
        <td style="padding:4px 8px;text-align:right;font-weight:bold;">Gs ${formatGs(precio * item.cantidad)}</td>
      </tr>`;
    }).join('');

    const pagosHTML = retiroPagos.map((p: any) =>
      `<tr><td style="padding:3px 8px;">${p.metodo}</td><td style="padding:3px 8px;text-align:right;font-weight:bold;">Gs ${formatGs(p.monto)}</td></tr>`
    ).join('');

    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<title>A Retirar #${selectedRetiro}</title>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family:Arial,sans-serif; font-size:12px; color:#111; width:80mm; margin:0; padding:6px 0 20px 0; }
  h1 { font-size:18px; text-align:center; font-weight:900; margin-bottom:2px; }
  .sub { text-align:center; color:#555; font-size:11px; margin-bottom:10px; }
  hr { border:none; border-top:1px dashed #aaa; margin:8px 0; }
  table { width:100%; border-collapse:collapse; }
  th { font-size:10px; text-transform:uppercase; color:#666; padding:4px 8px; text-align:left; border-bottom:1px solid #ddd; }
  .total-row td { font-size:15px; font-weight:900; padding:6px 8px; border-top:1px dashed #aaa; }
  .desc-row td { color:#27ae60; font-size:12px; padding:3px 8px; }
  .gracias { text-align:center; margin-top:14px; font-size:12px; color:#666; }
  @media print { body { width:80mm; margin:0; } }
</style></head><body>
  ${logoSVG}
  <h1>🛍 A Retirar #${selectedRetiro}</h1>
  <p class="sub">${fecha}</p>
  ${retiroActual.clienteNombre ? `<p class="sub"><strong>${retiroActual.clienteNombre}</strong>${retiroActual.clienteTelefono ? ` · ${retiroActual.clienteTelefono}` : ''}</p>` : ''}
  <hr/>
  <table><thead><tr>
    <th style="text-align:center">Cant.</th><th>Producto</th>
    <th style="text-align:right">P.Unit</th><th style="text-align:right">Total</th>
  </tr></thead><tbody>${itemsHTML}</tbody></table>
  <hr/>
  ${retiroDescuento > 0 ? `<table>
    <tr class="desc-row"><td>Subtotal</td><td style="text-align:right">Gs ${formatGs(retiroSubtotal)}</td></tr>
    <tr class="desc-row"><td>Descuento</td><td style="text-align:right">-Gs ${formatGs(retiroDescuento)}</td></tr>
  </table>` : ''}
  <table><tr class="total-row"><td>TOTAL</td><td style="text-align:right">Gs ${formatGs(retiroTotal)}</td></tr></table>
  ${retiroPagos.length > 0 ? `<hr/><table><thead><tr><th>Pago</th><th style="text-align:right">Monto</th></tr></thead><tbody>${pagosHTML}</tbody></table>` : ''}
  <p class="gracias">¡Gracias por su pedido!</p>
</body></html>`;

    await imprimirHTML(html);
  };

  const handleCobrarRetiro = async () => {
    if (!retiroActual || selectedRetiro === null || !retiroPagos.length) return;
    if (retiroPagado < retiroTotal) return;

    try {
      const ahora = new Date().toISOString();

      // Snapshot de costos
      const cfg = await api.getConfigCostos().catch(() => ({ pctFijo: 17, pctOperativo: 13, pctManoObra: 20 }));
      const pctFijo      = (cfg.pctFijo      ?? 17) / 100;
      const pctOperativo = (cfg.pctOperativo ?? 13) / 100;
      const pctManoObra  = (cfg.pctManoObra  ?? 20) / 100;

      const lineas = retiroFilas.map((item: any) => {
        const precioGuardado_r  = Number(item.precioUnit || 0);
        const precioBase_r      = menuItems.find(m => m.nombre === item.producto)?.precio || 0;
        const precioAgregs_r    = calcRetiroAgregadosPrecio(item.agregados || []);
        const precioVentaUnitario = (precioGuardado_r > 0 && precioGuardado_r > precioBase_r)
          ? precioGuardado_r
          : (precioBase_r + precioAgregs_r) || precioGuardado_r;
        const prodDB = menuItems.find(m => m.nombre === item.producto) as any;
        const costoInsumosUnitario = Number(prodDB?.costoInsumos || 0);
        // Para combos: costoTotalProduccion ya incluye los costos de todos los sub-productos
        // con sus % aplicados. No se vuelve a multiplicar por porcentajes.
        const costoTotalUnitario = prodDB?.tipo === 'combo'
          ? Number(prodDB?.costoTotalProduccion || 0)
          : costoInsumosUnitario * (1 + pctFijo + pctOperativo + pctManoObra);
        const gananciaUnitaria     = precioVentaUnitario - costoTotalUnitario;
        return {
          producto: item.producto, cantidad: item.cantidad, agregados: item.agregados || [],
          nota: item.nota || '', precioVentaUnitario, costoInsumosUnitario,
          pctFijoAplicado: pctFijo, pctOperativoAplicado: pctOperativo, pctManoObraAplicado: pctManoObra,
          costoTotalUnitario, gananciaUnitaria,
          categoria: prodDB?.categoria || '',
          totalLinea: precioVentaUnitario * item.cantidad,
          gananciaLinea: gananciaUnitaria * item.cantidad,
        };
      });
      const totalCosto    = lineas.reduce((a: number, l: any) => a + l.costoTotalUnitario * l.cantidad, 0);
      const gananciaTotal = retiroTotal - totalCosto;

      // ✅ FIX: era api.createTicket que no existe — el método correcto es crearTicket
      await api.crearTicket({
        canal: 'retiro',
        referencia: selectedRetiro,
        usuario: retiroActual.usuario || '',
        abiertaEn: (retiroActual as any).abiertaEn || null,
        cerradaEn: ahora,
        lineas,
        pagos: retiroPagos,
        descuento: retiroDescuento,
        subtotal: retiroSubtotal,
        totalCobrado: retiroTotal,
        totalCosto,
        gananciaTotal,
        configSnapshot: { pctFijo: cfg.pctFijo, pctOperativo: cfg.pctOperativo, pctManoObra: cfg.pctManoObra },
        cliente: {
          nombre:    retiroActual.clienteNombre || '',
          telefono:  retiroActual.clienteTelefono || '',
          direccion: '',
        },
      });

      // Snapshot completo a Caja (suma a gananciaRetiro, no delivery)
      const retiroSnapshot = { ...retiroActual, pagos: retiroPagos };
      await api.closeRetiroPedidoToCaja({ retiro: retiroSnapshot, total: retiroTotal, pagos: retiroPagos });

      // El backend ya resetea el slot al eliminar
      await api.closeRetiro(selectedRetiro);

      setSelectedRetiro(null); setRetiroPagos([]);
      setRetiroPagoDisplay(''); setRetiroPagoValor(0);
      setRetiroDescDisplay(''); setRetiroDescValor(0);
      await fetchRetiros();
    } catch (err) {
      console.error('Error al cobrar retiro:', err);
    }
  };

  const handleRemoveRetiroItem = async (id: string) => {
    if (!retiroActual) return;
    const filas = retiroFilas.filter((f: any) => f.id !== id);
    await api.saveRetiro({ ...retiroActual, filas });
    await fetchRetiros();
  };

  return (
    <div className="space-y-4">
      {/* ── Tab switcher ─────────────────────────────────── */}
      <div className="flex gap-2 bg-white p-1.5 rounded-2xl shadow-sm border border-gray-100 w-fit">
        <button
          onClick={() => { setActiveTab('delivery'); setSelectedRetiro(null); }}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm transition-all ${
            activeTab === 'delivery' ? 'bg-lila text-white shadow-md' : 'text-gray-500 hover:bg-gray-50'
          }`}
        >
          <Truck size={16}/> Delivery
          {deliveries.filter(d => d.filas?.length > 0).length > 0 && (
            <span className="bg-red-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-black">
              {deliveries.filter(d => d.filas?.length > 0).length}
            </span>
          )}
        </button>
        <button
          onClick={() => { setActiveTab('retiro'); setSelectedDelivery(null); }}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm transition-all ${
            activeTab === 'retiro' ? 'bg-amarillo text-lila-oscuro shadow-md' : 'text-gray-500 hover:bg-gray-50'
          }`}
        >
          <ShoppingBag size={16}/> A Retirar
          {retiros.filter((r: any) => r.filas?.length > 0).length > 0 && (
            <span className="bg-red-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-black">
              {retiros.filter((r: any) => r.filas?.length > 0).length}
            </span>
          )}
        </button>
        <button
          onClick={() => { setActiveTab('clientes'); setSelectedDelivery(null); setSelectedRetiro(null); }}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm transition-all ${
            activeTab === 'clientes' ? 'bg-lila text-white shadow-md' : 'text-gray-500 hover:bg-gray-50'
          }`}
        >
          <Users size={16}/> Clientes
        </button>
      </div>

      {/* Panel Clientes Frecuentes */}
      {activeTab === 'clientes' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
          <div className="card p-4 space-y-3">
            <h3 className="font-black text-gray-700 flex items-center gap-2">
              <Star size={16} className="text-lila"/> Clientes Frecuentes
              <span className="ml-auto text-xs font-semibold text-gray-400">Delivery & Retiro</span>
            </h3>
            {clientesFrecuentes.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-6">Sin datos aún</p>
            ) : (
              <div className="space-y-2">
                {clientesFrecuentes.map((c, i) => (
                  <div key={i} className="flex items-center gap-3 p-2.5 rounded-xl bg-gray-50 hover:bg-lila-suave transition-colors">
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black shrink-0 ${i === 0 ? 'bg-yellow-400 text-white' : i === 1 ? 'bg-gray-300 text-white' : i === 2 ? 'bg-orange-300 text-white' : 'bg-gray-100 text-gray-500'}`}>
                      {i + 1}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-sm text-gray-800 truncate">{c.nombre}</p>
                      {c.telefono && <p className="text-xs text-gray-400 flex items-center gap-1"><Phone size={10}/>{c.telefono}</p>}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-black text-sm text-lila">{c.pedidos} {c.pedidos === 1 ? 'pedido' : 'pedidos'}</p>
                      <p className="text-xs text-gray-400">Gs {Math.round(c.total).toLocaleString('es-PY').replace(/,/g, '.')}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="card p-4 space-y-3">
            <h3 className="font-black text-gray-700 flex items-center gap-2">
              <TrendingUp size={16} className="text-lila"/> Ítems Más Pedidos
              <span className="ml-auto text-xs font-semibold text-gray-400">Delivery & Retiro</span>
            </h3>
            {itemsMasPedidos.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-6">Sin datos aún</p>
            ) : (
              <div className="space-y-2">
                {itemsMasPedidos.map((item, i) => (
                  <div key={i} className="flex items-center gap-3 p-2.5 rounded-xl bg-gray-50 hover:bg-lila-suave transition-colors">
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black shrink-0 ${i === 0 ? 'bg-yellow-400 text-white' : i === 1 ? 'bg-gray-300 text-white' : i === 2 ? 'bg-orange-300 text-white' : 'bg-gray-100 text-gray-500'}`}>
                      {i + 1}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-sm text-gray-800 truncate">{item.nombre}</p>
                    </div>
                    <span className="font-black text-sm text-lila bg-lila-suave px-2.5 py-1 rounded-lg shrink-0">{item.cantidad}x</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <AnimatePresence mode="wait">
        {activeTab === 'delivery' ? (
          <motion.div key="delivery" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }}>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7 gap-3 sm:gap-4">
              {deliveries.map((d) => {
                const duration  = getDeliveryDuration(d.filas);
                const isDelayed = duration >= ALERTA_MIN;
                const bgClass = getGridColor(d.filas);
                const itemCount = d.filas?.length || 0;
                return (
                  <motion.button key={d.numero} whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}
                    onClick={() => setSelectedDelivery(d.numero)}
                    className={`aspect-square rounded-2xl sm:rounded-3xl flex flex-col items-center justify-center gap-1 sm:gap-2 border-2 transition-all shadow-sm relative ${bgClass}`}
                  >
                    <Truck size={24} className="sm:w-8 sm:h-8"/>
                    <span className="text-sm sm:text-lg font-bold">Delivery {d.numero}</span>
                    {itemCount > 0 && (
                      <div className="absolute -top-2 -right-2 bg-red-500 text-white text-[10px] font-bold px-2 py-1 rounded-full shadow-lg border-2 border-white">
                        {itemCount}
                      </div>
                    )}
                    {duration > 0 && (
                      <div className={`absolute bottom-2 flex items-center gap-1 font-black px-2 py-0.5 rounded-full ${
                        isDelayed ? 'bg-red-600 text-white text-xs shadow-lg animate-bounce' : 'bg-black/10 text-white/80 text-[10px]'
                      }`}>
                        <Clock size={isDelayed ? 12 : 10}/> {isDelayed ? `⚠${duration}m` : `${duration}m`}
                      </div>
                    )}
                  </motion.button>
                );
              })}
            </div>
          </motion.div>
        ) : (
          <motion.div key="retiro" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }}
            className="space-y-4"
          >
            {/* Grid fijo de 7 retiros — mismo layout que delivery */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7 gap-3 sm:gap-4">
              {retiros.map((r: any) => {
                const duration  = getDeliveryDuration(r.filas || []);
                const isDelayed = duration >= ALERTA_MIN;
                const bgClass = getGridColor(r.filas || []);
                const itemCount = r.filas?.length || 0;
                return (
                  <motion.button key={r.numero} whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}
                    onClick={() => setSelectedRetiro(r.numero)}
                    className={`aspect-square rounded-2xl sm:rounded-3xl flex flex-col items-center justify-center gap-1 sm:gap-2 border-2 transition-all shadow-sm relative ${bgClass}`}
                  >
                    <ShoppingBag size={24} className="sm:w-8 sm:h-8"/>
                    <span className="text-sm sm:text-lg font-bold">Retiro {r.numero}</span>
                    {r.clienteNombre && <span className="text-[10px] font-semibold truncate max-w-[80px] px-1 opacity-80">{r.clienteNombre}</span>}
                    {itemCount > 0 && (
                      <div className="absolute -top-2 -right-2 bg-red-500 text-white text-[10px] font-bold px-2 py-1 rounded-full shadow-lg border-2 border-white">
                        {itemCount}
                      </div>
                    )}
                    {duration > 0 && (
                      <div className={`absolute bottom-2 flex items-center gap-1 font-black px-2 py-0.5 rounded-full ${
                        isDelayed ? 'bg-red-600 text-white text-xs shadow-lg animate-bounce' : 'bg-black/10 text-white/80 text-[10px]'
                      }`}>
                        <Clock size={isDelayed ? 12 : 10}/> {isDelayed ? `⚠${duration}m` : `${duration}m`}
                      </div>
                    )}
                  </motion.button>
                );
              })}
            </div>

            {/* Panel detalle del retiro seleccionado */}
            <AnimatePresence>
              {selectedRetiro !== null && retiroActual && (
                <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }}
                  className="card space-y-4"
                >
                  {/* Header */}
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <h3 className="text-xl font-black text-gray-800 flex items-center gap-2">
                      <ShoppingBag className="text-lila"/> Retiro #{selectedRetiro}
                    </h3>
                    <button onClick={() => { setSelectedRetiro(null); setBusquedaRetiroAgreg(''); setShowRetiroAgreg(false); }} className="p-2 hover:bg-gray-100 rounded-xl"><X size={20}/></button>
                  </div>

                  {/* Datos del cliente */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-2 border border-gray-100">
                      <User size={16} className="text-lila shrink-0"/>
                      <input type="text" placeholder="Nombre del cliente" value={retiroActual.clienteNombre || ''}
                        onChange={async e => { await api.saveRetiro({ ...retiroActual, clienteNombre: e.target.value }); fetchRetiros(); }}
                        className="bg-transparent outline-none text-sm font-semibold text-gray-700 w-full"/>
                    </div>
                    <div className="flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-2 border border-gray-100">
                      <Phone size={16} className="text-lila shrink-0"/>
                      <input type="text" placeholder="Teléfono" value={retiroActual.clienteTelefono || ''}
                        onChange={async e => { await api.saveRetiro({ ...retiroActual, clienteTelefono: e.target.value }); fetchRetiros(); }}
                        className="bg-transparent outline-none text-sm font-semibold text-gray-700 w-full"/>
                    </div>
                  </div>

                  {/* ── Formulario igual que Delivery ── */}
                  <div className="card p-0 overflow-hidden">
                    <div className="bg-lila-oscuro px-4 py-3 flex items-center justify-between">
                      <h4 className="text-sm font-black text-white flex items-center gap-2"><Plus size={15}/> Nueva Orden</h4>
                      <span className="text-xs text-white/70 font-bold">Total: Gs {formatGs(retiroSubtotal)}</span>
                    </div>
                    <div className="p-4 space-y-3">
                      {/* Headers */}
                      <div className="hidden sm:grid grid-cols-[72px_1fr_72px_1fr] gap-2">
                        {['Cant.','Consumisión','Cant. Ag.','Agregados'].map(h => (
                          <p key={h} className="text-[10px] font-black text-gray-400 uppercase tracking-widest px-1">{h}</p>
                        ))}
                      </div>
                      {/* Inputs row */}
                      <div className="grid grid-cols-1 sm:grid-cols-[72px_1fr_72px_1fr] gap-2 items-start">
                        {/* Cantidad */}
                        <div>
                          <label className="sm:hidden block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Cant.</label>
                          <input type="number" min={1}
                            value={retiroCantidad === 0 ? '' : retiroCantidad}
                            onFocus={e => e.target.select()}
                            onChange={e => { const v = parseInt(e.target.value); setRetiroCantidad(isNaN(v) ? 0 : v); }}
                            onBlur={() => setRetiroCantidad(c => Math.max(1, c || 1))}
                            className="w-full border-2 border-gray-200 rounded-xl px-3 py-2.5 text-center font-black text-gray-800 focus:border-lila outline-none"/>
                        </div>
                        {/* Producto */}
                        <div className="relative" ref={retiroProdRef}>
                          <label className="sm:hidden block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Consumisión</label>
                          <button onClick={() => { setShowRetiroProd(v => !v); if (!showRetiroProd) setRetiroBusqueda(''); }}
                            className={`w-full border-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold flex items-center justify-between transition-colors ${retiroProducto ? 'border-lila bg-lila-suave text-lila-oscuro' : 'border-gray-200 text-gray-400 bg-white'}`}>
                            <span className="truncate">{retiroProducto || 'Seleccionar...'}</span>
                            <ChevronDown size={16} className={`shrink-0 transition-transform ${showRetiroProd ? 'rotate-180' : ''}`}/>
                          </button>
                          <AnimatePresence>
                            {showRetiroProd && (
                              <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
                                className="absolute z-30 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-2xl shadow-xl overflow-hidden">
                                <div className="p-2 border-b border-gray-100">
                                  <div className="relative">
                                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
                                    <input autoFocus type="text" placeholder="Buscar producto..." value={retiroBusqueda}
                                      onChange={e => { setRetiroBusqueda(e.target.value); setRetiroExpCat(null); }}
                                      className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 rounded-xl outline-none focus:border-lila"/>
                                  </div>
                                </div>
                                <div className="max-h-64 overflow-y-auto custom-scrollbar">
                                  {Object.entries(
                                    menuItems
                                      .filter(m => !retiroBusqueda || normalizar(m.nombre).includes(normalizar(retiroBusqueda)))
                                      .reduce((acc: any, m) => { (acc[m.categoria || 'Otros'] = acc[m.categoria || 'Otros'] || []).push(m); return acc; }, {})
                                  ).map(([cat, items]: any) => (
                                    <div key={cat}>
                                      <button onClick={() => setRetiroExpCat(retiroExpCat === cat ? null : cat)}
                                        className="w-full flex items-center justify-between px-4 py-2.5 bg-gray-50 hover:bg-gray-100 transition-colors border-b border-gray-100">
                                        <span className="font-bold text-gray-700 text-sm">{cat}</span>
                                        <ChevronDown size={14} className={`text-gray-400 transition-transform ${retiroExpCat === cat || retiroBusqueda ? 'rotate-180' : ''}`}/>
                                      </button>
                                      {(retiroExpCat === cat || retiroBusqueda !== '') && items.map((m: MenuItem) => (
                                        <button key={m.nombre}
                                          onClick={() => { setRetiroProducto(m.nombre); setShowRetiroProd(false); setRetiroBusqueda(''); }}
                                          className={`w-full text-left px-5 py-2 text-sm transition-all flex justify-between items-center ${retiroProducto === m.nombre ? 'bg-lila text-white' : 'hover:bg-lila-suave text-gray-600 hover:text-lila-oscuro'}`}>
                                          <span>{m.nombre}</span>
                                          <span className="font-bold text-xs opacity-70">Gs {formatGs(m.precio)}</span>
                                        </button>
                                      ))}
                                    </div>
                                  ))}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                        {/* Cant. Agreg. */}
                        <div>
                          <label className="sm:hidden block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Cant. Ag.</label>
                          <div className={`w-full border-2 rounded-xl px-3 py-2.5 text-center font-black select-none ${retiroAgregados.length > 0 ? 'border-lila/30 text-lila bg-lila-suave' : 'border-gray-100 text-gray-400 bg-gray-50'}`}>
                            {retiroAgregados.length}
                          </div>
                        </div>
                        {/* Agregados */}
                        <div className="relative" ref={retiroAgregRef}>
                          <label className="sm:hidden block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Agregados</label>
                          <button onClick={() => { setShowRetiroAgreg(v => !v); setBusquedaRetiroAgreg(''); }}
                            className={`w-full border-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold flex items-center justify-between transition-colors ${retiroAgregados.length > 0 ? 'border-lila bg-lila-suave text-lila-oscuro' : 'border-gray-200 text-gray-400 bg-white'}`}>
                            <span className="truncate">
                              {retiroAgregados.length === 0 ? 'Sin agregados' : (() => {
                                const counts = new Map<string, number>();
                                retiroAgregados.forEach((a: string) => counts.set(a, (counts.get(a) || 0) + 1));
                                return Array.from(counts.entries()).map(([n, c]) => c > 1 ? `${c}x ${n}` : n).join(', ');
                              })()}
                            </span>
                            <ChevronDown size={16} className={`shrink-0 transition-transform ${showRetiroAgreg ? 'rotate-180' : ''}`}/>
                          </button>
                          <AnimatePresence>
                            {showRetiroAgreg && (
                              <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
                                className="absolute z-30 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-2xl shadow-xl overflow-hidden">
                                <div className="p-2 border-b border-gray-100 space-y-1.5">
                                  <div className="relative">
                                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
                                    <input autoFocus type="text" placeholder="Buscar agregado..." value={busquedaRetiroAgreg}
                                      onChange={e => setBusquedaRetiroAgreg(e.target.value)}
                                      className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 rounded-xl outline-none focus:border-lila"/>
                                  </div>
                                  {retiroAgregados.length > 0 && (
                                    <button onClick={() => setRetiroAgregados([])} className="w-full text-[10px] text-red-400 font-bold hover:text-red-600 text-right px-1">Limpiar selección</button>
                                  )}
                                </div>
                                <div className="max-h-52 overflow-y-auto custom-scrollbar p-1">
                                  {(() => {
                                    if (retiroAgregadosFiltrados.length === 0)
                                      return <p className="text-xs text-gray-400 italic text-center py-4">Sin resultados</p>;
                                    return retiroAgregadosFiltrados.map((ag: any) => {
                                      const count = retiroAgregados.filter((a: string) => a === ag.nombre).length;
                                      return (
                                        <div key={ag.nombre}
                                          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl transition-all ${count > 0 ? 'bg-lila-suave' : 'hover:bg-gray-50'}`}>
                                          <div className="flex-1 min-w-0">
                                            <p className={`text-sm font-semibold truncate ${count > 0 ? 'text-lila-oscuro' : 'text-gray-700'}`}>{ag.nombre}</p>
                                            <p className="text-[10px] text-gray-400 font-bold">Gs {formatGs(ag.precio)}</p>
                                          </div>
                                          <div className="flex items-center gap-1 shrink-0">
                                            <button
                                              onClick={() => setRetiroAgregados((prev: string[]) => { const idx = prev.lastIndexOf(ag.nombre); return idx === -1 ? prev : prev.filter((_: string, i: number) => i !== idx); })}
                                              disabled={count === 0}
                                              className="w-7 h-7 rounded-lg bg-gray-200 hover:bg-red-100 hover:text-red-600 font-black text-lg flex items-center justify-center transition-all disabled:opacity-30 disabled:cursor-not-allowed">−</button>
                                            <span className={`w-6 text-center font-black text-sm ${count > 0 ? 'text-lila-oscuro' : 'text-gray-400'}`}>{count}</span>
                                            <button
                                              onClick={() => setRetiroAgregados((prev: string[]) => [...prev, ag.nombre])}
                                              className="w-7 h-7 rounded-lg bg-lila hover:bg-lila-oscuro text-white font-black text-lg flex items-center justify-center transition-all">+</button>
                                          </div>
                                        </div>
                                      );
                                    });
                                  })()}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      </div>
                      {/* Nota */}
                      <div>
                        <input type="text" value={retiroNota} onChange={e => setRetiroNota(e.target.value)}
                          placeholder="Nota para cocina (ej: sin cebolla)..."
                          className="w-full border-2 border-gray-100 rounded-xl px-3 py-2.5 text-sm text-gray-700 focus:border-lila outline-none placeholder:text-gray-300"/>
                      </div>
                      <button onClick={handleAddRetiroItem} disabled={!retiroProducto}
                        className="w-full btn-primary py-3 font-black text-base shadow-lg active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2">
                        <Plus size={18}/> Agregar al Pedido
                      </button>
                    </div>
                  </div>

                  {/* Lista de ítems */}
                  {retiroFilas.length > 0 && (
                    <div className="space-y-2">
                      {consolidarVistaFilas(retiroFilas).map((item: any) => {
                        const cantPorEstado: Record<string, number> = item.cantPorEstado || { [item.estado]: item.cantidad };
                        const estados = Object.entries(cantPorEstado) as [string, number][];
                        return (
                          <div key={item.id} className="flex items-center justify-between bg-gray-50 rounded-xl px-3 py-2.5 border border-gray-100">
                            <div>
                              <p className="font-bold text-sm text-gray-800">{item.cantidad}x {item.producto}</p>
                              {item.agregados?.length > 0 && (
                                <p className="text-xs text-lila-oscuro break-words">+ {(() => {
                                  const counts = new Map<string, number>();
                                  (item.agregados as string[]).forEach((a: string) => counts.set(a, (counts.get(a) || 0) + 1));
                                  return Array.from(counts.entries()).map(([n, c]) => c > 1 ? `${c}x ${n}` : n).join(', ');
                                })()}</p>
                              )}
                              <span className="flex flex-wrap gap-1 mt-0.5">
                                {estados.length === 1
                                  ? <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                                      item.estado === 'Entregado' ? 'bg-green-100 text-green-700' :
                                      item.estado === 'Cocina' ? 'bg-yellow-100 text-yellow-700' : 'bg-gray-100 text-gray-500'
                                    }`}>{item.estado}</span>
                                  : estados.map(([est, cant]) => (
                                      <span key={est} className={`text-[10px] font-black px-2 py-0.5 rounded-full ${getEstadoBadgeColor(est)}`}>{cant}/{item.cantidad} {est}</span>
                                    ))
                                }
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm text-lila-oscuro">Gs {formatGs(item.precioUnit * item.cantidad)}</span>
                              {userRole === 'admin' && (
                                <button onClick={() => handleRemoveRetiroItem(item.id)} className="text-red-400 hover:bg-red-50 p-1.5 rounded-lg"><Trash2 size={15}/></button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Acciones */}
                  {retiroFilas.some((f: any) => f.estado === 'Pendiente') && (
                    <button onClick={handleEnviarRetiroACocina}
                      className="w-full btn-primary flex items-center justify-center gap-2 py-3">
                      <Send size={18}/> Enviar a Cocina
                    </button>
                  )}
                  {retiroFilas.some((f: any) => f.estado === 'Cocina' || f.estado === 'Listo') && (
                    <button onClick={async () => {
                      if (!retiroActual) return;
                      const filas = retiroFilas.map((f: any) =>
                        (f.estado === 'Cocina' || f.estado === 'Listo') ? { ...f, estado: 'Entregado' } : f
                      );
                      await api.saveRetiro({ ...retiroActual, filas });
                      await fetchRetiros();
                    }}
                      className="w-full border-2 border-green-400 text-green-600 hover:bg-green-50 font-black py-3 rounded-xl flex items-center justify-center gap-2 transition-all">
                      <CheckCircle size={18}/> Pedido Listo
                    </button>
                  )}

                  {/* Cobro */}
                  {retiroFilas.length > 0 && (
                    <div className="border-t border-gray-100 pt-4 space-y-3">
                      <h4 className="font-black text-gray-700 flex items-center gap-2"><Wallet size={16}/>Cobrar</h4>
                      {userRole === 'admin' && (
                        <div className="flex items-center gap-2">
                          <Tag size={14} className="text-green-600 shrink-0"/>
                          <span className="text-sm font-semibold text-green-700 shrink-0">Descuento (Gs)</span>
                          <input type="text" inputMode="numeric" value={retiroDescDisplay}
                            onChange={e => { const r = fmtInputRetiro(e.target.value); setRetiroDescDisplay(r.display); setRetiroDescValor(r.valor); }}
                            placeholder="0"
                            className="flex-1 border border-gray-200 rounded-lg px-2 py-1 text-sm font-bold text-green-700 text-right outline-none focus:border-green-400 bg-white w-20"/>
                        </div>
                      )}
                      <div className="bg-gray-50 rounded-xl p-3 space-y-1 text-sm">
                        <div className="flex justify-between"><span className="text-gray-500">Subtotal</span><span className="font-bold">Gs {formatGs(retiroSubtotal)}</span></div>
                        {retiroDescuento > 0 && <div className="flex justify-between text-green-600"><span>Descuento</span><span className="font-bold">- Gs {formatGs(retiroDescuento)}</span></div>}
                        <div className="flex justify-between text-base font-black text-gray-900 border-t border-gray-200 pt-1 mt-1"><span>Total</span><span>Gs {formatGs(retiroTotal)}</span></div>
                      </div>
                      <div className="flex gap-2">
                        <select value={retiroMetodo} onChange={e => {
                            setRetiroMetodo(e.target.value);
                            const restante = Math.max(0, retiroTotal - retiroPagado);
                            setRetiroPagoDisplay(restante > 0 ? formatGs(restante) : '');
                            setRetiroPagoValor(restante);
                          }}
                          className="border border-gray-200 rounded-xl px-3 py-2 text-sm font-semibold outline-none focus:border-lila bg-white">
                          {['Efectivo','Tarjeta Débito','Tarjeta Crédito','Transferencia','QR'].map(m => <option key={m}>{m}</option>)}
                        </select>
                        <input type="text" inputMode="numeric" value={retiroPagoDisplay}
                          onChange={e => { const r = fmtInputRetiro(e.target.value); setRetiroPagoDisplay(r.display); setRetiroPagoValor(r.valor); }}
                          onFocus={e => { if (!retiroPagoValor) { const r = Math.max(0, retiroTotal - retiroPagado); setRetiroPagoDisplay(r > 0 ? formatGs(r) : ''); setRetiroPagoValor(r); } e.target.select(); }}
                          placeholder={formatGs(Math.max(0, retiroTotal - retiroPagado))}
                          className="flex-1 border border-gray-200 rounded-xl px-3 py-2 text-sm font-bold outline-none focus:border-lila bg-white text-right"/>
                        <button onClick={() => {
                            const monto = retiroPagoValor > 0 ? retiroPagoValor : Math.max(0, retiroTotal - retiroPagado);
                            if (!monto) return;
                            const newPagos = [...retiroPagos, { metodo: retiroMetodo, monto }];
                            setRetiroPagos(newPagos);
                            const restante = Math.max(0, retiroTotal - newPagos.reduce((s, p) => s + p.monto, 0));
                            setRetiroPagoDisplay(restante > 0 ? formatGs(restante) : '');
                            setRetiroPagoValor(restante);
                          }}
                          className="btn-primary px-3"><Plus size={16}/></button>
                      </div>
                      {retiroPagos.map((p, i) => (
                        <div key={i} className="flex justify-between items-center text-sm bg-green-50 rounded-lg px-3 py-1.5">
                          <span className="font-semibold text-green-700">{p.metodo}</span>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-green-800">Gs {formatGs(p.monto)}</span>
                            <button onClick={() => setRetiroPagos(ps => ps.filter((_, j) => j !== i))} className="text-red-400"><X size={14}/></button>
                          </div>
                        </div>
                      ))}
                      {retiroPagado > 0 && retiroVuelto > 0 && (
                        <p className="text-sm font-black text-blue-600 text-right">Vuelto: Gs {formatGs(retiroVuelto)}</p>
                      )}
                      <div className="flex gap-2">
                        <button onClick={imprimirComandaRetiro} disabled={retiroFilas.length === 0}
                          className="flex-none border-2 border-orange-200 text-orange-600 hover:border-orange-400 hover:bg-orange-50 font-black py-3 px-4 rounded-xl flex items-center justify-center gap-2 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                          title="Imprimir comanda para cocina">
                          <ChefHat size={18}/>
                        </button>
                        <button onClick={imprimirCuentaRetiro} disabled={retiroFilas.length === 0}
                          className="flex-none border-2 border-gray-200 text-gray-600 hover:border-lila hover:text-lila font-black py-3 px-4 rounded-xl flex items-center justify-center gap-2 transition-all disabled:opacity-40 disabled:cursor-not-allowed">
                          <Printer size={18}/>
                        </button>
                        <button onClick={handleCobrarRetiro} disabled={retiroPagado < retiroTotal || !retiroPagos.length}
                          className="flex-1 bg-green-500 hover:bg-green-600 text-white font-black py-3 rounded-xl flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg">
                          <CheckCircle size={20}/> Cobrar y Cerrar
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Liberar slot vacío */}
                  {retiroFilas.length === 0 && (retiroActual?.clienteNombre || retiroActual?.clienteTelefono) && (
                    <button onClick={async () => { await api.closeRetiro(selectedRetiro!); setSelectedRetiro(null); await fetchRetiros(); }}
                      className="w-full text-red-400 hover:bg-red-50 border border-red-200 rounded-xl py-2.5 text-sm font-bold transition-colors flex items-center justify-center gap-2">
                      <Trash2 size={16}/> Liberar slot
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
