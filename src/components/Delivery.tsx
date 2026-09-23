import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  Truck, Plus, Trash2, Send, MapPin, Phone, User,
  DollarSign, CreditCard, Smartphone, Wallet, Printer,
  ChefHat, Receipt, Search, ChevronDown, FileText, Tag, X, Clock, ShoppingBag, CheckCircle,
  BarChart2, Users, TrendingUp, Star, Award, ArrowLeft, ClipboardList,
} from 'lucide-react';
import { api, socket, imprimirHTML, invalidarCacheCatalogo, registrarLog } from '../api';
import { Delivery as DeliveryType, OrderItem, MenuItem, Local } from '../types';
import { MENU_ITEMS } from '../constants';
import { ajustarPagosAlTotal } from '../lib/pagos';
import { calcularLineasTicket, calcularSubtotal, porcentajesDeConfig } from '../lib/ticket';
import { useCajaAbierta, MENSAJE_CAJA_CERRADA } from '../lib/caja';
import CargaRapida, {
  PanelLateral, ListaPedidos, SeleccionItem, permisosPedido, puedeEliminarFila, sumarSeleccionAFilas,
} from './CargaRapida';

// ─── Helpers ────────────────────────────────────────────────
const formatGs = (n: number) =>
  Math.round(n || 0).toLocaleString('es-PY').replace(/,/g, '.');

// Logo del ticket para el local "senor-mostaza" (nombre visible "Sgt.
// Pepper's" — ver LOCAL_LABELS en types.ts). Estilos inline: el ticket se
// abre en un iframe/ventana propia sin el <style> del resto de la app, así
// que no puede depender de ninguna clase externa.
const SGT_PEPPERS_LOGO_HTML = `
  <div style="text-align:center;margin-bottom:6px;">
    <div style="width:130px;height:130px;border-radius:50%;background:#000;border:5px solid #fff;box-shadow:0 0 0 1.5px #000;box-sizing:border-box;display:inline-flex;flex-direction:column;align-items:center;justify-content:center;position:relative;overflow:hidden;">
      <div style="position:absolute;top:16px;left:16px;right:16px;bottom:16px;border-radius:50%;border:2px dotted #fff;"></div>
      <span style="color:#fff;font-weight:900;font-size:16px;letter-spacing:1px;font-family:Arial,sans-serif;">SGT.</span>
      <span style="color:#fff;font-weight:900;font-size:24px;line-height:1.15;font-family:Arial,sans-serif;">PEPPER'S</span>
      <span style="color:#fff;font-weight:600;font-size:8px;letter-spacing:2px;margin-top:4px;font-family:Arial,sans-serif;">VILLARRICA-PY</span>
    </div>
  </div>`;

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

// ────────────────────────────────────────────────────────────
// Línea "Mozo: X" para la comanda (quién cargó los productos).
const lineaMozos = (items: any[]) => {
  const mozos = [...new Set(items.map(i => i.cargadoPor).filter(Boolean))] as string[];
  if (!mozos.length) return '';
  return `<div style="text-align:center;font-size:12px;font-weight:900;margin-bottom:2px;">${mozos.length > 1 ? 'Mozos' : 'Mozo'}: ${mozos.join(', ')}</div>`;
};

export default function Delivery({ userRole = 'mozo', usuario = '', local = 'creppy' }: { userRole?: string; usuario?: string; local?: Local }) {
  // Wrappers: todo pedido/ticket queda etiquetado con el local activo,
  // así caja/ganancias/historial quedan separados por local.
  const saveDeliveryLocal   = (data: any) => api.saveDelivery({ ...data, local });
  const saveRetiroLocal     = (data: any) => api.saveRetiro({ ...data, local });
  const sendToKitchenLocal  = (data: any) => api.sendToKitchen({ ...data, local });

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
  const [agregadosItems, setAgregadosItems] = useState<{ nombre: string; precio: number; costoInsumos: number }[]>([]);


  const permisos = permisosPedido(userRole);
  const cajaAbierta = useCajaAbierta(local, permisos.canViewAccountSummary);

  // Panel abierto sobre la carga rápida (delivery o retiro)
  const [panel, setPanel] = useState<null | 'pedidos' | 'cliente'>(null);

  // Aviso breve flotante (resultado de imprimir / errores al cobrar)
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const avisoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mostrarAviso = (a: { tipo: 'ok' | 'error'; texto: string }) => {
    setAviso(a);
    if (avisoTimer.current) clearTimeout(avisoTimer.current);
    avisoTimer.current = setTimeout(() => setAviso(null), a.tipo === 'ok' ? 2500 : 6000);
  };

  // Evitan que un doble toque mande dos veces a cocina o cobre dos veces.
  const enviandoACocina = useRef(false);
  const cobrando = useRef(false);

  // Datos del cliente
  const [clienteNombre, setClienteNombre] = useState('');
  const [clienteTelefono, setClienteTelefono] = useState('');
  const [clienteDireccion, setClienteDireccion] = useState('');
  const [clientesRegistrados, setClientesRegistrados] = useState<any[]>([]);
  const [showSugerenciasCliente, setShowSugerenciasCliente] = useState(false);
  const [showSugerenciasRetiro, setShowSugerenciasRetiro] = useState(false);

  // ── Estado Retiros ────────────────────────────────────────
  const [selectedRetiro, setSelectedRetiro]       = useState<number | null>(null);
  const [retiros, setRetiros]                     = useState<any[]>([]);
  const [retiroNombre, setRetiroNombre]           = useState('');
  const [retiroTelefono, setRetiroTelefono]       = useState('');
  const [retiroPagos, setRetiroPagos]             = useState<{ metodo: string; monto: number }[]>([]);
  const [retiroMetodo, setRetiroMetodo]           = useState('Efectivo');
  const [retiroPagoDisplay, setRetiroPagoDisplay] = useState('');
  const [retiroPagoValor, setRetiroPagoValor]     = useState(0);
  const [retiroDescDisplay, setRetiroDescDisplay] = useState('');
  const [retiroDescValor, setRetiroDescValor]     = useState(0);

  const retiroActual = selectedRetiro !== null
    ? retiros.find(r => r.numero === selectedRetiro) || null
    : null;


  // Al abrir un delivery/retiro: cerrar paneles y cargar los datos de SU
  // cliente (antes quedaban en pantalla los del último que se abrió).
  useEffect(() => {
    setPanel(null);
    if (selectedDelivery === null) return;
    const d: any = deliveries.find(x => x.numero === selectedDelivery);
    setClienteNombre(d?.nombre || '');
    setClienteTelefono(d?.telefono || '');
    setClienteDireccion(d?.direccion || '');
  }, [selectedDelivery]);

  useEffect(() => {
    setPanel(null);
    if (selectedRetiro === null) return;
    const r = retiros.find(x => x.numero === selectedRetiro);
    setRetiroNombre(r?.clienteNombre || '');
    setRetiroTelefono(r?.clienteTelefono || '');
  }, [selectedRetiro]);
  // Pago y descuento
  const [pagos, setPagos]               = useState<{ metodo: string; monto: number }[]>([]);
  const [metodoPago, setMetodoPago]     = useState('Efectivo');
  const [montoPagoDisplay, setMontoPagoDisplay] = useState('');
  const [montoPagoValor, setMontoPagoValor]     = useState(0);
  const [descuentoDisplay, setDescuentoDisplay] = useState('');
  const [descuentoValor, setDescuentoValor]     = useState(0);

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
    // Al entrar o cambiar de local, salir de cualquier delivery/retiro
    // abierto y recargar todo — evita mostrar datos del local anterior.
    setSelectedDelivery(null);
    setSelectedRetiro(null);
    fetchData();
    api.getCashRegisterHistory(local).then(data => setHistorial(Array.isArray(data) ? data : []));
    socket.on('deliveries-cambiados', fetchDeliveries);
    socket.on('retiros-cambiados', fetchRetiros);
    socket.on('cocina-actualizada', fetchDeliveries);
    // El catálogo (productos/insumos) es compartido entre locales. Sin esto,
    // editar un precio en otro dispositivo no se veía acá hasta navegar a
    // otra sección y volver.
    const handlerCatalogo = () => { invalidarCacheCatalogo(); fetchProducts(); };
    socket.on('productos-cambiados', handlerCatalogo);
    socket.on('insumos-cambiados', handlerCatalogo);
    return () => {
      socket.off('deliveries-cambiados', fetchDeliveries);
      socket.off('retiros-cambiados', fetchRetiros);
      socket.off('cocina-actualizada', fetchDeliveries);
      socket.off('productos-cambiados', handlerCatalogo);
      socket.off('insumos-cambiados', handlerCatalogo);
    };
  }, [local]);

  // Clientes ya registrados (para autocompletar nombre/teléfono/dirección)
  useEffect(() => {
    api.getClientesFrecuentes().then((r: any) => { if (r?.ok) setClientesRegistrados(r.clientes); }).catch(() => {});
  }, []);

  const sugerenciasCliente = clienteNombre.trim().length >= 2
    ? clientesRegistrados
        .filter(c => c.nombre?.toLowerCase().includes(clienteNombre.trim().toLowerCase()))
        .slice(0, 6)
    : [];

  const seleccionarCliente = (c: any) => {
    setClienteNombre(c.nombre || '');
    setClienteTelefono(c.telefono || '');
    setClienteDireccion(c.direccion || '');
    setShowSugerenciasCliente(false);
  };

  const sugerenciasRetiro = retiroNombre.trim().length >= 2
    ? clientesRegistrados
        .filter(c => c.nombre?.toLowerCase().includes(retiroNombre.trim().toLowerCase()))
        .slice(0, 6)
    : [];

  const seleccionarClienteRetiro = (c: any) => {
    setShowSugerenciasRetiro(false);
    setRetiroNombre(c.nombre || '');
    setRetiroTelefono(c.telefono || '');
  };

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

  const fetchData       = () => Promise.all([fetchDeliveries(), fetchProducts(), fetchRetiros()]);
  const fetchDeliveries = async () => {
    try { setDeliveries(await api.getDeliveries(local)); }
    catch (err) { console.error(err); }
  };
  const fetchRetiros = async () => {
    try {
      const data = await api.getRetiros(local);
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
        .map((p: any) => ({ nombre: p.nombre, precio: p.precioVenta || 0, costoInsumos: p.costoInsumos || 0 }))
      );
    } catch (err) { console.error(err); }
  };

  const deliveryActual = selectedDelivery !== null
    ? deliveries.find(d => d.numero === selectedDelivery) || null
    : null;

  // ─── Cargar la selección de la grilla al delivery ───────
  const handleCargarDelivery = async (entradas: SeleccionItem[]) => {
    if (!deliveryActual || selectedDelivery === null || entradas.length === 0) return;
    const updatedFilas = sumarSeleccionAFilas(deliveryActual.filas, entradas, agregadosItems, null, usuario);

    setDeliveries(prev => prev.map(d =>
      d.numero === selectedDelivery ? { ...d, filas: updatedFilas } : d
    ));

    try {
      await saveDeliveryLocal({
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
    const eliminado: any = deliveryActual.filas.find((f: any) => f.id === id);
    if (eliminado) {
      registrarLog({
        tipo: 'auditoria', accion: 'ITEM_ELIMINADO', local, referencia: `Delivery ${selectedDelivery}`,
        detalle: { producto: eliminado.producto, cantidad: eliminado.cantidad, agregados: eliminado.agregados, precioUnit: eliminado.precioUnit, estado: eliminado.estado, cargadoPor: eliminado.cargadoPor || '' },
      });
    }
    const updatedFilas = deliveryActual.filas.filter(f => f.id !== id);

    // ✅ Actualizar estado local inmediatamente
    setDeliveries(prev => prev.map(d =>
      d.numero === selectedDelivery ? { ...d, filas: updatedFilas } : d
    ));

    try {
      await saveDeliveryLocal({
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

  // ─── Enviar a cocina (e imprimir la comanda) ─────────────
  // Admin/cajero imprimen en su propio dispositivo. El mozo no tiene
  // impresora: la comanda va a la PC con Electron (servidor). No se espera
  // a que imprima — el mozo sigue trabajando.
  const imprimirComanda = async (html: string) => {
    if (permisos.imprimeEnPuesto) {
      const r = await api.imprimirRemoto(html);
      mostrarAviso(r.ok
        ? { tipo: 'ok', texto: 'Comanda enviada a la impresora de caja' }
        : { tipo: 'error', texto: 'No hay impresora de caja conectada. El pedido igual llegó a cocina.' });
    } else {
      await imprimirHTML(html);
    }
  };

  const handleEnviarACocina = async () => {
    if (!deliveryActual || selectedDelivery === null || enviandoACocina.current) return;
    const pendientes = deliveryActual.filas.filter(f => f.estado === 'Pendiente');
    if (pendientes.length === 0) return;
    enviandoACocina.current = true;
    try {
      await sendToKitchenLocal({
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

      await imprimirComanda(construirHTMLComandaDelivery(pendientes));

      const now = new Date().toISOString();
      const updatedFilas = deliveryActual.filas.map(f =>
        f.estado === 'Pendiente' ? { ...f, estado: 'Cocina' as const, enviadoAt: now } : f
      );

      setDeliveries(prev => prev.map(d =>
        d.numero === selectedDelivery ? { ...d, filas: updatedFilas } : d
      ));

      await saveDeliveryLocal({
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
      mostrarAviso({ tipo: 'error', texto: 'No se pudo enviar a cocina. Revisá la conexión y probá de nuevo.' });
    } finally {
      enviandoACocina.current = false;
    }
  };

  // Guarda nombre/teléfono/dirección (se editan en el panel "Cliente").
  const guardarClienteDelivery = () => {
    if (!deliveryActual || selectedDelivery === null) return;
    const d: any = deliveryActual;
    if ((d.nombre || '') === clienteNombre && (d.telefono || '') === clienteTelefono && (d.direccion || '') === clienteDireccion) return;
    setDeliveries(prev => prev.map(x =>
      x.numero === selectedDelivery ? { ...x, nombre: clienteNombre, telefono: clienteTelefono, direccion: clienteDireccion } : x
    ));
    saveDeliveryLocal({
      numero:    selectedDelivery,
      filas:     deliveryActual.filas,
      pagos:     deliveryActual.pagos,
      nombre:    clienteNombre,
      telefono:  clienteTelefono,
      direccion: clienteDireccion,
    }).catch(err => console.error(err));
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
  const subtotal = calcularSubtotal(deliveryActual?.filas || [], menuItems, agregadosItems);
  const descuento = Math.max(0, descuentoValor);
  const total     = Math.max(0, subtotal - descuento);

  // ─── Marcar delivery como entregado ─────────────────────
  const handleMarcarEntregadoDelivery = async () => {
    if (!deliveryActual || selectedDelivery === null) return;
    const hayEnCocina = deliveryActual.filas.some((f: any) => f.estado === 'Cocina' || f.estado === 'Listo');
    if (!hayEnCocina) return;
    try {
      await saveDeliveryLocal({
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
    if (!deliveryActual || selectedDelivery === null || subtotal === 0 || totalPagado < total || cobrando.current) return;
    cobrando.current = true;
    try {
      // Sin caja abierta el cobro no tiene dónde sumarse.
      if (!(await api.cajaAbierta(local))) {
        mostrarAviso({ tipo: 'error', texto: MENSAJE_CAJA_CERRADA });
        return;
      }
      const ahora = new Date().toISOString();

      // ── 1. Config de costos para el snapshot ─────────────
      const cfg = await api.getConfigCostos().catch(() => ({ pctFijo: 17, pctOperativo: 13, pctManoObra: 20 }));
      const { lineas, totalCosto } = calcularLineasTicket(deliveryActual.filas, menuItems, agregadosItems, porcentajesDeConfig(cfg));
      const gananciaTotal = total - totalCosto;

      // Lo que se persiste es lo realmente cobrado, sin el vuelto que volvió
      // al cliente — si no, Caja suma de más (ver ajustarPagosAlTotal).
      const pagosCobrados = ajustarPagosAlTotal(pagos, total);

      // ── 3. Crear Ticket ───────────────────────────────────
      const ticket = await api.crearTicket({
        canal:        'delivery',
        referencia:   selectedDelivery,
        local,
        usuario:      deliveryActual.usuario || 'Admin',
        abiertaEn:    null, // delivery no tiene ciclo de apertura explícito
        cerradaEn:    ahora,
        lineas,
        pagos:        pagosCobrados,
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
      if (!ticket?.ok) {
        mostrarAviso({ tipo: 'error', texto: ticket?.code === 'CAJA_CERRADA' ? MENSAJE_CAJA_CERRADA : 'No se pudo registrar el cobro. Probá de nuevo.' });
        return;
      }

      // ── 4. Enviar a caja con snapshot completo ────────────
      const deliveryConPagos = {
        ...deliveryActual,
        pagos: pagosCobrados,
        nombre: clienteNombre,
        telefono: clienteTelefono,
        direccion: clienteDireccion,
      };
      await api.closeDeliveryToCaja({ delivery: deliveryConPagos, total, pagos: pagosCobrados, local });

      // ── 5. Limpiar en DB ──────────────────────────────────
      await saveDeliveryLocal({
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
      setClienteNombre('');
      setClienteTelefono('');
      setClienteDireccion('');

      await fetchDeliveries();
    } catch (err) {
      console.error(err);
      mostrarAviso({ tipo: 'error', texto: 'No se pudo cerrar el pedido. Revisá la conexión y probá de nuevo.' });
    } finally {
      cobrando.current = false;
    }
  };

  // ─── Logo SVG compartido (igual que en Mesas) ───────────────
  // Creppy de siempre, o el de Sgt. Pepper's si este delivery/retiro es
  // del local "senor-mostaza" (nombre visible nuevo, valor interno sin
  // cambios — ver LOCAL_LABELS en types.ts). Se usa tanto en la cuenta de
  // delivery como en la de retiro (comparten este mismo logoSVG).
  const logoSVG = local === 'senor-mostaza' ? SGT_PEPPERS_LOGO_HTML : `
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
  // Aparte porque la usan los dos caminos que mandan a cocina: el botón de
  // imprimir comanda y el de "Enviar a cocina" (este último antes no
  // imprimía por su cuenta — la comanda venía de un broadcast del server
  // que se sacó al arreglar la impresión duplicada).
  const construirHTMLComandaDelivery = (items: any[]): string => {
    const hora = new Date().toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });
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
    return `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<style>
  @page{size:80mm auto;margin:0;}
  *{margin:0;padding:0;box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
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
  ${lineaMozos(items)}
  <div class="hora">🕐 ${hora}</div>
  ${itemsHTML}
  ${notasHTML}
</body></html>`;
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
          ${item.agregados?.length ? item.agregados.map((agr: string) => `<br/><small style="color:#888">+ ${agr}</small>`).join('') : ''}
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
  @page { size: 80mm auto; margin: 0; }
  * { margin:0; padding:0; box-sizing:border-box; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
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
  // GRID DE DELIVERIES
  // ═══════════════════════════════════════════════════════════
  // ── Helpers para retiros ────────────────────────────────
  const fmtInputRetiro = (val: string) => {
    const raw = val.replace(/\./g, '').replace(/\D/g, '');
    const num = parseInt(raw || '0', 10);
    return { display: num ? num.toLocaleString('es-PY').replace(/,/g, '.') : '', valor: num };
  };

  const retiroFilas: OrderItem[] = retiroActual?.filas || [];
  const retiroSubtotal = calcularSubtotal(retiroFilas, menuItems, agregadosItems);
  const retiroDescuento = retiroDescValor;
  const retiroTotal = Math.max(0, retiroSubtotal - retiroDescuento);
  const retiroPagado = retiroPagos.reduce((s, p) => s + p.monto, 0);
  const retiroVuelto = Math.max(0, retiroPagado - retiroTotal);

  // ─── Cargar la selección de la grilla al retiro ─────────
  const handleCargarRetiro = async (entradas: SeleccionItem[]) => {
    if (!retiroActual || selectedRetiro === null || entradas.length === 0) return;
    const nuevasFilas = sumarSeleccionAFilas(retiroFilas, entradas, agregadosItems, null, usuario);
    setRetiros(prev => prev.map(r => r.numero === selectedRetiro ? { ...r, filas: nuevasFilas } : r));
    try {
      await saveRetiroLocal({
        numero: selectedRetiro,
        filas: nuevasFilas,
        clienteNombre: retiroNombre,
        clienteTelefono: retiroTelefono,
        pagos: retiroActual.pagos || [],
        usuario: retiroActual.usuario || '',
      });
    } finally {
      await fetchRetiros();
    }
  };

  const handleAddPagoRetiro = () => {
    const monto = retiroPagoValor > 0 ? retiroPagoValor : Math.max(0, retiroTotal - retiroPagado);
    if (!monto) return;
    const newPagos = [...retiroPagos, { metodo: retiroMetodo, monto }];
    setRetiroPagos(newPagos);
    const restante = Math.max(0, retiroTotal - newPagos.reduce((s, p) => s + p.monto, 0));
    setRetiroPagoDisplay(restante > 0 ? formatGs(restante) : '');
    setRetiroPagoValor(restante);
  };

  const handleEnviarRetiroACocina = async () => {
    if (!retiroActual || selectedRetiro === null || enviandoACocina.current) return;
    const pendientes = retiroFilas.filter((f: any) => f.estado === 'Pendiente');
    if (!pendientes.length) return;
    enviandoACocina.current = true;
    try {
      // Tipo 'retiro' (no 'delivery') para diferenciar en cocina y stats
      await sendToKitchenLocal({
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

      await imprimirComanda(construirHTMLComandaRetiro(pendientes));

      const now = new Date().toISOString();
      const filas = retiroFilas.map((f: any) =>
        f.estado === 'Pendiente' ? { ...f, estado: 'Cocina', enviadoAt: now } : f
      );
      setRetiros(prev => prev.map(r => r.numero === selectedRetiro ? { ...r, filas } : r));
      await saveRetiroLocal({ ...retiroActual, filas, clienteNombre: retiroNombre, clienteTelefono: retiroTelefono });
      await fetchRetiros();
    } catch (err) {
      console.error(err);
      mostrarAviso({ tipo: 'error', texto: 'No se pudo enviar a cocina. Revisá la conexión y probá de nuevo.' });
    } finally {
      enviandoACocina.current = false;
    }
  };

  const handleMarcarEntregadoRetiro = async () => {
    if (!retiroActual) return;
    const filas = retiroFilas.map((f: any) =>
      (f.estado === 'Cocina' || f.estado === 'Listo') ? { ...f, estado: 'Entregado' } : f
    );
    await saveRetiroLocal({ ...retiroActual, filas });
    await fetchRetiros();
  };

  // Guarda nombre/teléfono de quien retira (se editan en el panel "Cliente").
  const guardarClienteRetiro = () => {
    if (!retiroActual || selectedRetiro === null) return;
    if ((retiroActual.clienteNombre || '') === retiroNombre && (retiroActual.clienteTelefono || '') === retiroTelefono) return;
    saveRetiroLocal({ ...retiroActual, clienteNombre: retiroNombre, clienteTelefono: retiroTelefono })
      .then(fetchRetiros)
      .catch(err => console.error(err));
  };

  // ─── Imprimir comanda retiro ─────────────────────────────
  // Aparte por lo mismo que la de delivery: la usan el botón de imprimir
  // comanda y el de "Enviar a cocina".
  const construirHTMLComandaRetiro = (pendientes: any[]): string => {
    const hora = new Date().toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });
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
    return `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<style>
  @page{size:80mm auto;margin:0;}
  *{margin:0;padding:0;box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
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
  ${lineaMozos(pendientes)}
  <div class="hora">🕐 ${hora}</div>
  ${itemsHTML}
  ${notasRetiroHTML}
</body></html>`;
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
          ${item.agregados?.length ? item.agregados.map((agr: string) => `<br/><small style="color:#888">+ ${agr}</small>`).join('') : ''}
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
  @page { size: 80mm auto; margin: 0; }
  * { margin:0; padding:0; box-sizing:border-box; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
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
    if (!retiroActual || selectedRetiro === null || !retiroPagos.length || cobrando.current) return;
    if (retiroPagado < retiroTotal) return;
    cobrando.current = true;

    try {
      // Sin caja abierta el cobro no tiene dónde sumarse.
      if (!(await api.cajaAbierta(local))) {
        mostrarAviso({ tipo: 'error', texto: MENSAJE_CAJA_CERRADA });
        return;
      }
      const ahora = new Date().toISOString();

      // Snapshot de costos
      const cfg = await api.getConfigCostos().catch(() => ({ pctFijo: 17, pctOperativo: 13, pctManoObra: 20 }));
      const { lineas, totalCosto } = calcularLineasTicket(retiroFilas, menuItems, agregadosItems, porcentajesDeConfig(cfg));
      const gananciaTotal = retiroTotal - totalCosto;

      // Lo que se persiste es lo realmente cobrado, sin el vuelto que volvió
      // al cliente — si no, Caja suma de más (ver ajustarPagosAlTotal).
      const retiroPagosCobrados = ajustarPagosAlTotal(retiroPagos, retiroTotal);

      // ✅ FIX: era api.createTicket que no existe — el método correcto es crearTicket
      const ticket = await api.crearTicket({
        canal: 'retiro',
        referencia: selectedRetiro,
        local,
        usuario: retiroActual.usuario || '',
        abiertaEn: (retiroActual as any).abiertaEn || null,
        cerradaEn: ahora,
        lineas,
        pagos: retiroPagosCobrados,
        descuento: retiroDescuento,
        subtotal: retiroSubtotal,
        totalCobrado: retiroTotal,
        totalCosto,
        gananciaTotal,
        configSnapshot: { pctFijo: cfg.pctFijo, pctOperativo: cfg.pctOperativo, pctManoObra: cfg.pctManoObra },
        cliente: {
          nombre:    retiroNombre,
          telefono:  retiroTelefono,
          direccion: '',
        },
      });
      if (!ticket?.ok) {
        mostrarAviso({ tipo: 'error', texto: ticket?.code === 'CAJA_CERRADA' ? MENSAJE_CAJA_CERRADA : 'No se pudo registrar el cobro. Probá de nuevo.' });
        return;
      }

      // Snapshot completo a Caja (suma a gananciaRetiro, no delivery)
      const retiroSnapshot = { ...retiroActual, clienteNombre: retiroNombre, clienteTelefono: retiroTelefono, pagos: retiroPagosCobrados };
      await api.closeRetiroPedidoToCaja({ retiro: retiroSnapshot, total: retiroTotal, pagos: retiroPagosCobrados, local });

      // El backend ya resetea el slot al eliminar
      await api.closeRetiro(selectedRetiro, local);

      setSelectedRetiro(null); setRetiroPagos([]);
      setRetiroPagoDisplay(''); setRetiroPagoValor(0);
      setRetiroDescDisplay(''); setRetiroDescValor(0);
      await fetchRetiros();
    } catch (err) {
      console.error('Error al cobrar retiro:', err);
      mostrarAviso({ tipo: 'error', texto: 'No se pudo cobrar el retiro. Revisá la conexión y probá de nuevo.' });
    } finally {
      cobrando.current = false;
    }
  };

  const handleRemoveRetiroItem = async (id: string) => {
    if (!retiroActual) return;
    const eliminado: any = retiroFilas.find((f: any) => f.id === id);
    if (eliminado) {
      registrarLog({
        tipo: 'auditoria', accion: 'ITEM_ELIMINADO', local, referencia: `Retiro ${selectedRetiro}`,
        detalle: { producto: eliminado.producto, cantidad: eliminado.cantidad, agregados: eliminado.agregados, precioUnit: eliminado.precioUnit, estado: eliminado.estado, cargadoPor: eliminado.cargadoPor || '' },
      });
    }
    const filas = retiroFilas.filter((f: any) => f.id !== id);
    await saveRetiroLocal({ ...retiroActual, filas });
    await fetchRetiros();
  };

  // ═══════════════════════════════════════════════════════════
  // VISTA DETALLE — Delivery y A Retirar comparten el mismo flujo que Mesas
  // ═══════════════════════════════════════════════════════════
  const METODOS_PAGO: [string, string][] = [
    ['Efectivo', '💵 Efectivo'],
    ['Tarjeta Débito', '💳 Tarjeta Débito'],
    ['Tarjeta Crédito', '💳 Tarjeta Crédito'],
    ['Tarjeta Socio', '🎫 Tarjeta Socio'],
    ['Transferencia', '📲 Transferencia'],
    ['QR', '🔳 QR'],
  ];

  const renderDetalle = (cfg: {
    esRetiro: boolean;
    numero: number;
    filas: OrderItem[];
    onVolver: () => void;
    onCargar: (entradas: SeleccionItem[]) => Promise<void>;
    onEnviarCocina: () => void;
    onMarcarEntregado: () => void;
    onImprimirCuenta: () => void;
    onEliminar: (id: string) => void;
    onCobrar: () => void;
    // Guarda los datos del cliente al cerrar su panel.
    onCerrarCliente: () => void;
    clienteResumen: string;
    camposCliente: React.ReactNode;
    extraCliente?: React.ReactNode;
    pago: {
      subtotal: number; descuento: number; total: number;
      pagos: { metodo: string; monto: number }[]; pagado: number;
      metodo: string; onMetodo: (m: string) => void;
      montoDisplay: string; onMonto: (raw: string) => void; onMontoFocus: () => void;
      onAddPago: () => void; onRemovePago: (i: number) => void;
      descDisplay: string; onDesc: (raw: string) => void;
    };
  }) => {
    const { pago } = cfg;
    const titulo = cfg.esRetiro ? `A Retirar #${cfg.numero}` : `Delivery #${cfg.numero}`;
    const unidades   = cfg.filas.reduce((s, f) => s + (f.cantidad || 0), 0);
    const pendientes = cfg.filas.filter(f => f.estado === 'Pendiente').reduce((s, f) => s + (f.cantidad || 0), 0);
    const hayParaEntregar = cfg.filas.some(f => f.estado === 'Cocina' || f.estado === 'Listo');
    const duracion  = getDeliveryDuration(cfg.filas);
    const demorado  = duracion >= ALERTA_MIN;
    const vuelto    = Math.max(0, pago.pagado - pago.total);
    const cerrarCliente = () => { cfg.onCerrarCliente(); setPanel(null); };

    const accionBase = 'h-11 px-3.5 rounded-xl font-black text-sm flex items-center gap-2 shrink-0 transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed disabled:active:scale-100';
    const kbd = (k: string, extra = 'text-gray-400 border-gray-200') => (
      <kbd className={`hidden lg:inline text-[10px] font-black border rounded px-1.5 py-0.5 ${extra}`}>{k}</kbd>
    );

    // Resumen de pago al costado (como en Ventas) — solo roles que cobran.
    const resumenPago = (
      <div className="card p-5 space-y-4 h-fit xl:sticky xl:top-28">
        <div className="flex items-center justify-between">
          <h3 className="font-black text-gray-900 flex items-center gap-2">
            <Wallet size={18} className="text-lila"/> Resumen de pago
          </h3>
          <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">{titulo}</span>
        </div>

        <div className="space-y-2">
          <div className="flex justify-between text-sm font-bold text-gray-600">
            <span>Subtotal</span><span>Gs {formatGs(pago.subtotal)}</span>
          </div>
          {permisos.isAdmin ? (
            <div className="flex items-center gap-2">
              <Tag size={14} className="text-green-600 shrink-0"/>
              <span className="text-sm font-bold text-gray-600 shrink-0">Descuento</span>
              <input
                type="text" inputMode="numeric" value={pago.descDisplay}
                onChange={e => pago.onDesc(e.target.value)}
                placeholder="0" aria-label="Descuento en guaraníes"
                className="flex-1 min-w-0 border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-right font-bold outline-none focus:border-lila"
              />
            </div>
          ) : pago.descuento > 0 && (
            <div className="flex justify-between text-sm font-bold text-green-600">
              <span>Descuento</span><span>-Gs {formatGs(pago.descuento)}</span>
            </div>
          )}
          <div className="flex justify-between text-lg font-black text-lila-oscuro pt-1 border-t border-gray-100">
            <span>TOTAL</span><span>Gs {formatGs(pago.total)}</span>
          </div>
        </div>

        <div className="border-t border-gray-100 pt-3 space-y-2">
          <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Pago</p>
          <div className="flex gap-2">
            <select value={pago.metodo} onChange={e => pago.onMetodo(e.target.value)} aria-label="Método de pago"
              className="flex-1 min-w-0 border border-gray-200 rounded-xl px-2 py-2 text-sm font-semibold outline-none focus:border-lila bg-white">
              {METODOS_PAGO.map(([valor, etiqueta]) => <option key={valor} value={valor}>{etiqueta}</option>)}
            </select>
            <input type="text" inputMode="numeric" value={pago.montoDisplay}
              onChange={e => pago.onMonto(e.target.value)}
              onFocus={e => { pago.onMontoFocus(); e.target.select(); }}
              onKeyDown={e => e.key === 'Enter' && pago.onAddPago()}
              placeholder={formatGs(Math.max(0, pago.total - pago.pagado))} aria-label="Monto"
              className="w-24 border border-gray-200 rounded-xl px-2 py-2 text-sm font-bold text-right outline-none focus:border-lila"/>
            <button onClick={pago.onAddPago} aria-label="Agregar pago" className="btn-primary px-3"><Plus size={16}/></button>
          </div>
          {pago.pagos.map((p, idx) => (
            <div key={idx} className="flex justify-between items-center text-sm bg-green-50 rounded-lg px-3 py-1.5">
              <span className="font-semibold text-green-700">{p.metodo}</span>
              <div className="flex items-center gap-2">
                <span className="font-black text-green-700">Gs {formatGs(p.monto)}</span>
                <button onClick={() => pago.onRemovePago(idx)} aria-label="Quitar pago" className="text-red-400 hover:bg-red-100 rounded-full p-1"><X size={13}/></button>
              </div>
            </div>
          ))}
          <div className="flex justify-between text-xs font-bold text-gray-500 pt-1">
            <span>Pagado</span><span>Gs {formatGs(pago.pagado)}</span>
          </div>
          {vuelto > 0 ? (
            <div className="flex justify-between text-sm font-black text-blue-600">
              <span>Vuelto</span><span>Gs {formatGs(vuelto)}</span>
            </div>
          ) : pago.subtotal > 0 && pago.pagado < pago.total && (
            <div className="flex justify-between text-xs font-bold text-red-500">
              <span>Restante</span><span>Gs {formatGs(pago.total - pago.pagado)}</span>
            </div>
          )}
        </div>

        <div className="border-t border-gray-100 pt-3 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button onClick={cfg.onEnviarCocina} disabled={pendientes === 0} title="D — manda a cocina e imprime la comanda"
              className="btn-secondary py-2.5 font-black text-sm flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed">
              <Send size={16}/> Imprimir pedido
            </button>
            <button onClick={cfg.onImprimirCuenta} disabled={cfg.filas.length === 0} title="F — imprimir cuenta"
              className="btn-secondary py-2.5 font-black text-sm flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed">
              <Printer size={16}/> Imprimir cuenta
            </button>
          </div>
          {cajaAbierta === false && (
            <p role="alert" className="text-sm font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-center">
              {MENSAJE_CAJA_CERRADA}
            </p>
          )}
          <button onClick={cfg.onCobrar} disabled={pago.subtotal === 0 || pago.pagado < pago.total || cajaAbierta === false}
            className="btn-primary w-full py-3 font-black text-base flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed">
            <CheckCircle size={20}/> Cobrar y Cerrar
          </button>
        </div>
      </div>
    );

    return (
      <div className="space-y-4 pb-44 lg:pb-0">
        {createPortal(
          <AnimatePresence>
            {aviso && (
              <motion.div
                role="status" aria-live="polite"
                initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}
                className={`fixed left-3 right-3 bottom-24 lg:left-auto lg:right-6 lg:bottom-6 lg:max-w-sm z-[90] rounded-2xl px-4 py-3 shadow-xl font-bold text-sm flex items-center gap-2 ${
                  aviso.tipo === 'ok' ? 'bg-green-600 text-white' : 'bg-red-600 text-white'
                }`}
                onClick={() => setAviso(null)}
              >
                {aviso.tipo === 'ok' ? <Printer size={18} className="shrink-0"/> : <X size={18} className="shrink-0"/>}
                {aviso.texto}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}

        {/* ── Encabezado ── */}
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            onClick={cfg.onVolver}
            aria-label="Volver"
            className="h-11 px-3 sm:px-4 rounded-xl bg-lila-suave text-lila-oscuro font-black flex items-center gap-2 hover:bg-lila/20 active:scale-95 transition-all shrink-0"
          >
            <ArrowLeft size={18}/> <span className="hidden sm:inline">{cfg.esRetiro ? 'Retiros' : 'Deliveries'}</span>
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="text-xl sm:text-2xl font-black text-gray-900 leading-tight flex items-center gap-2">
              {cfg.esRetiro ? <ShoppingBag size={22} className="text-lila shrink-0"/> : <Truck size={22} className="text-lila shrink-0"/>}
              {titulo}
            </h1>
            <p className="text-xs font-bold text-gray-400 truncate">{cfg.clienteResumen || 'Sin datos del cliente'}</p>
          </div>
          {duracion > 0 && (
            <div className={`flex items-center gap-1.5 px-3 h-9 rounded-full font-black text-sm shrink-0 ${demorado ? 'bg-red-500 text-white shadow-lg shadow-red-200' : 'bg-gray-100 text-gray-600'}`}>
              <Clock size={demorado ? 16 : 13}/> {demorado ? `⚠ ${duracion} min` : `${duracion} min`}
            </div>
          )}
        </div>

        {/* ── Acciones ── */}
        <div className="flex gap-2 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap pb-1">
          <button
            onClick={cfg.onEnviarCocina}
            disabled={pendientes === 0}
            title="Enviar a cocina e imprimir la comanda (D)"
            className={`${accionBase} ${pendientes > 0 ? 'bg-orange-500 text-white shadow-md shadow-orange-500/20 hover:bg-orange-600' : 'bg-gray-100 text-gray-500'}`}
          >
            <ChefHat size={17}/> Enviar a cocina
            {pendientes > 0 && <span className="bg-white/25 rounded-full px-2 py-0.5 text-xs">{pendientes}</span>}
            {kbd('D', 'border-current opacity-60')}
          </button>
          <button
            onClick={() => setPanel('pedidos')}
            title="Ver pedidos (P)"
            className={`${accionBase} hidden lg:flex bg-white border-2 border-gray-100 text-gray-700 hover:border-lila/40`}
          >
            <ClipboardList size={17}/> Pedidos
            {unidades > 0 && <span className="bg-lila text-white rounded-full px-2 py-0.5 text-xs">{unidades}</span>}
            {kbd('P')}
          </button>
          <button
            onClick={() => setPanel('cliente')}
            title="Datos del cliente (C)"
            className={`${accionBase} ${cfg.clienteResumen ? 'bg-lila-suave text-lila-oscuro border-2 border-lila/30' : 'bg-white border-2 border-gray-100 text-gray-700 hover:border-lila/40'}`}
          >
            <User size={17}/> Cliente
            {kbd('C')}
          </button>
          {permisos.canViewAccountSummary && (
            <button onClick={cfg.onImprimirCuenta} className={`${accionBase} bg-white border-2 border-gray-100 text-gray-700 hover:border-lila/40`} title="Imprimir cuenta (F)">
              <Printer size={17}/> Cuenta
              {kbd('F')}
            </button>
          )}
        </div>

        {/* ── Carga rápida ── */}
        <CargaRapida
          menuItems={menuItems}
          agregadosItems={agregadosItems}
          onCargar={cfg.onCargar}
          onAtajoCuenta={permisos.canViewAccountSummary ? cfg.onImprimirCuenta : undefined}
          onAtajoPedido={cfg.onEnviarCocina}
          onAtajoVerPedidos={() => setPanel(p => p === 'pedidos' ? null : 'pedidos')}
          onAtajoClientes={() => { if (panel === 'cliente') cerrarCliente(); else setPanel('cliente'); }}
          lateral={permisos.canViewAccountSummary ? resumenPago : null}
          accionesMovil={
            <button
              onClick={() => setPanel('pedidos')}
              aria-label={`Ver pedidos (${unidades})`}
              className="relative h-14 px-4 rounded-2xl border-2 border-gray-200 bg-white text-gray-700 font-black text-xs flex flex-col items-center justify-center gap-0.5 active:scale-95 shrink-0"
            >
              <ClipboardList size={20}/> Pedidos
              {unidades > 0 && (
                <span className="absolute -top-2 -right-2 min-w-[24px] h-6 px-1.5 rounded-full bg-lila text-white text-xs font-black flex items-center justify-center shadow">
                  {unidades}
                </span>
              )}
            </button>
          }
        />

        {/* ── Panel: pedidos cargados ── */}
        <PanelLateral
          abierto={panel === 'pedidos'}
          onCerrar={() => setPanel(null)}
          titulo={`Pedidos · ${titulo}`}
          subtitulo={`${unidades} item${unidades !== 1 ? 's' : ''} cargado${unidades !== 1 ? 's' : ''}`}
          ancho="lg"
          pie={
            <div className="space-y-2">
              {cfg.filas.length > 0 && (
                <div className="flex justify-between items-baseline px-1">
                  <span className="text-sm font-bold text-gray-500">Total</span>
                  <span className="text-lg font-black text-lila-oscuro">Gs {formatGs(pago.total)}</span>
                </div>
              )}
              <button
                onClick={cfg.onEnviarCocina}
                disabled={pendientes === 0}
                className="w-full h-12 rounded-2xl bg-orange-500 hover:bg-orange-600 text-white font-black flex items-center justify-center gap-2 shadow-md disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98]"
              >
                <Send size={18}/> Enviar a cocina e imprimir{pendientes > 0 ? ` (${pendientes})` : ''}
              </button>
              <button
                onClick={cfg.onMarcarEntregado}
                disabled={!hayParaEntregar}
                className="w-full h-12 rounded-2xl border-2 border-gray-200 font-black text-sm text-gray-700 flex items-center justify-center gap-2 hover:border-lila disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <CheckCircle size={17}/> Pedido listo
              </button>
            </div>
          }
        >
          <ListaPedidos
            filas={cfg.filas}
            mostrarPrecios
            puedeEliminar={item => puedeEliminarFila(permisos, item)}
            onEliminar={cfg.onEliminar}
          />
        </PanelLateral>

        {/* ── Panel: datos del cliente ── */}
        <PanelLateral
          abierto={panel === 'cliente'}
          onCerrar={cerrarCliente}
          titulo="Datos del cliente"
          subtitulo={titulo}
          pie={
            <button onClick={cerrarCliente} className="w-full h-12 rounded-2xl bg-lila text-white font-black active:scale-[0.98]">
              Listo
            </button>
          }
        >
          <div className="p-4 sm:p-5 space-y-3">
            {cfg.camposCliente}
            {cfg.extraCliente}
          </div>
        </PanelLateral>
      </div>
    );
  };

  const inputCliente = 'w-full h-12 pl-10 pr-3 border-2 border-gray-100 rounded-xl font-bold text-gray-700 focus:border-lila outline-none text-sm bg-white';

  if (selectedDelivery !== null) {
    const filasDelivery = deliveryActual?.filas || [];
    return renderDetalle({
      esRetiro: false,
      numero: selectedDelivery,
      filas: filasDelivery,
      onVolver: () => {
        guardarClienteDelivery();
        setSelectedDelivery(null); setPagos([]); setDescuentoDisplay(''); setDescuentoValor(0);
        setMontoPagoDisplay(''); setMontoPagoValor(0);
      },
      onCargar: handleCargarDelivery,
      onEnviarCocina: handleEnviarACocina,
      onMarcarEntregado: handleMarcarEntregadoDelivery,
      onImprimirCuenta: imprimirCuenta,
      onEliminar: handleRemoveItem,
      onCobrar: handleFinalizarPedido,
      onCerrarCliente: guardarClienteDelivery,
      clienteResumen: [clienteNombre, clienteTelefono, clienteDireccion].map(s => s.trim()).filter(Boolean).join(' · '),
      camposCliente: (
        <>
          <label className="block space-y-1">
            <span className="text-[11px] font-black text-gray-400 uppercase tracking-widest">Cliente</span>
            <div className="relative">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={16}/>
              <input type="text" value={clienteNombre}
                onChange={e => { setClienteNombre(e.target.value); setShowSugerenciasCliente(true); }}
                onFocus={() => setShowSugerenciasCliente(true)}
                onBlur={() => setShowSugerenciasCliente(false)}
                placeholder="Nombre del cliente" autoComplete="off"
                className={inputCliente}/>
              {showSugerenciasCliente && sugerenciasCliente.length > 0 && (
                <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden">
                  {sugerenciasCliente.map((c) => (
                    <button key={c._id} type="button"
                      onMouseDown={(e) => { e.preventDefault(); seleccionarCliente(c); }}
                      className="w-full text-left px-3 py-2.5 hover:bg-lila-suave transition-colors flex items-center justify-between gap-2">
                      <span className="font-bold text-sm text-gray-700 truncate">{c.nombre}</span>
                      {c.telefono && <span className="text-xs text-gray-400 shrink-0">{c.telefono}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-black text-gray-400 uppercase tracking-widest">Teléfono</span>
            <div className="relative">
              <Phone className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={16}/>
              <input type="tel" value={clienteTelefono} onChange={e => setClienteTelefono(e.target.value)}
                placeholder="Número de contacto" className={inputCliente}/>
            </div>
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-black text-gray-400 uppercase tracking-widest">Dirección</span>
            <div className="relative">
              <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={16}/>
              <input type="text" value={clienteDireccion} onChange={e => setClienteDireccion(e.target.value)}
                placeholder="Dirección de entrega" className={inputCliente}/>
            </div>
          </label>
        </>
      ),
      pago: {
        subtotal, descuento, total, pagos, pagado: totalPagado,
        metodo: metodoPago,
        onMetodo: (m) => {
          setMetodoPago(m);
          const restante = Math.max(0, total - totalPagado);
          setMontoPagoDisplay(restante > 0 ? formatGs(restante) : '');
          setMontoPagoValor(restante);
        },
        montoDisplay: montoPagoDisplay,
        onMonto: (raw) => { const r = fmtInput(raw); setMontoPagoDisplay(r.display); setMontoPagoValor(r.valor); },
        onMontoFocus: () => {
          if (!montoPagoValor) { const r = Math.max(0, total - totalPagado); setMontoPagoDisplay(r > 0 ? formatGs(r) : ''); setMontoPagoValor(r); }
        },
        onAddPago: handleAddPago,
        onRemovePago: handleRemovePago,
        descDisplay: descuentoDisplay,
        onDesc: (raw) => { const r = fmtInput(raw); setDescuentoDisplay(r.display); setDescuentoValor(r.valor); },
      },
    });
  }

  if (selectedRetiro !== null) {
    return renderDetalle({
      esRetiro: true,
      numero: selectedRetiro,
      filas: retiroFilas,
      onVolver: () => {
        guardarClienteRetiro();
        setSelectedRetiro(null); setRetiroPagos([]);
        setRetiroPagoDisplay(''); setRetiroPagoValor(0);
        setRetiroDescDisplay(''); setRetiroDescValor(0);
      },
      onCargar: handleCargarRetiro,
      onEnviarCocina: handleEnviarRetiroACocina,
      onMarcarEntregado: handleMarcarEntregadoRetiro,
      onImprimirCuenta: imprimirCuentaRetiro,
      onEliminar: handleRemoveRetiroItem,
      onCobrar: handleCobrarRetiro,
      onCerrarCliente: guardarClienteRetiro,
      clienteResumen: [retiroNombre, retiroTelefono].map(s => s.trim()).filter(Boolean).join(' · '),
      camposCliente: (
        <>
          <label className="block space-y-1">
            <span className="text-[11px] font-black text-gray-400 uppercase tracking-widest">Quién retira</span>
            <div className="relative">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={16}/>
              <input type="text" value={retiroNombre}
                onChange={e => { setRetiroNombre(e.target.value); setShowSugerenciasRetiro(true); }}
                onFocus={() => setShowSugerenciasRetiro(true)}
                onBlur={() => setShowSugerenciasRetiro(false)}
                placeholder="Nombre del cliente" autoComplete="off"
                className={inputCliente}/>
              {showSugerenciasRetiro && sugerenciasRetiro.length > 0 && (
                <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden">
                  {sugerenciasRetiro.map((c) => (
                    <button key={c._id} type="button"
                      onMouseDown={(e) => { e.preventDefault(); seleccionarClienteRetiro(c); }}
                      className="w-full text-left px-3 py-2.5 hover:bg-lila-suave transition-colors flex items-center justify-between gap-2">
                      <span className="font-bold text-sm text-gray-700 truncate">{c.nombre}</span>
                      {c.telefono && <span className="text-xs text-gray-400 shrink-0">{c.telefono}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-black text-gray-400 uppercase tracking-widest">Teléfono</span>
            <div className="relative">
              <Phone className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={16}/>
              <input type="tel" value={retiroTelefono} onChange={e => setRetiroTelefono(e.target.value)}
                placeholder="Teléfono" className={inputCliente}/>
            </div>
          </label>
        </>
      ),
      extraCliente: retiroFilas.length === 0 && (retiroNombre || retiroTelefono) ? (
        <button
          onClick={async () => { await api.closeRetiro(selectedRetiro, local); setPanel(null); setSelectedRetiro(null); await fetchRetiros(); }}
          className="w-full h-11 text-red-500 hover:bg-red-50 border border-red-200 rounded-xl text-sm font-bold transition-colors flex items-center justify-center gap-2"
        >
          <Trash2 size={16}/> Liberar este retiro
        </button>
      ) : null,
      pago: {
        subtotal: retiroSubtotal, descuento: retiroDescuento, total: retiroTotal,
        pagos: retiroPagos, pagado: retiroPagado,
        metodo: retiroMetodo,
        onMetodo: (m) => {
          setRetiroMetodo(m);
          const restante = Math.max(0, retiroTotal - retiroPagado);
          setRetiroPagoDisplay(restante > 0 ? formatGs(restante) : '');
          setRetiroPagoValor(restante);
        },
        montoDisplay: retiroPagoDisplay,
        onMonto: (raw) => { const r = fmtInputRetiro(raw); setRetiroPagoDisplay(r.display); setRetiroPagoValor(r.valor); },
        onMontoFocus: () => {
          if (!retiroPagoValor) { const r = Math.max(0, retiroTotal - retiroPagado); setRetiroPagoDisplay(r > 0 ? formatGs(r) : ''); setRetiroPagoValor(r); }
        },
        onAddPago: handleAddPagoRetiro,
        onRemovePago: (i) => setRetiroPagos(ps => ps.filter((_, j) => j !== i)),
        descDisplay: retiroDescDisplay,
        onDesc: (raw) => { const r = fmtInputRetiro(raw); setRetiroDescDisplay(r.display); setRetiroDescValor(r.valor); },
      },
    });
  }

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

      {/* Leyenda de colores del grid */}
      {activeTab !== 'clientes' && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-white rounded-2xl px-4 py-3 shadow-sm border border-gray-100">
          <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Referencia</span>
          <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded-full bg-purple-500"/><span className="text-xs font-bold text-gray-600">Pedido cargado</span></div>
          <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded-full bg-yellow-400"/><span className="text-xs font-bold text-gray-600">En cocina</span></div>
          <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded-full bg-green-500"/><span className="text-xs font-bold text-gray-600">Listo</span></div>
          <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded-full bg-blue-500"/><span className="text-xs font-bold text-gray-600">Entregado</span></div>
          <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded-full bg-white border border-gray-300"/><span className="text-xs font-bold text-gray-600">Vacío</span></div>
        </div>
      )}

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

          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
