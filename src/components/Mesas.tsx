import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  Utensils, Plus, Trash2, Send, CheckCircle, Printer, Tag,
  ChefHat, Split, Smartphone, Wallet, ClipboardList,
  Clock, X, Users, ArrowLeft,
} from 'lucide-react';
import { api, socket, imprimirHTML, invalidarCacheCatalogo, registrarLog } from '../api';
import { MenuItem, Mesa, OrderItem, Local } from '../types';
import { MENU_ITEMS } from '../constants';
import { ajustarPagosAlTotal } from '../lib/pagos';
import { calcularLineasTicket, calcularSubtotal, porcentajesDeConfig } from '../lib/ticket';
import { useCajaAbierta, MENSAJE_CAJA_CERRADA } from '../lib/caja';
import CargaRapida, {
  PanelLateral, ListaPedidos, SeleccionItem, permisosPedido, puedeEliminarFila, sumarSeleccionAFilas,
} from './CargaRapida';

// ─── Helpers ────────────────────────────────────────────────
const formatGs = (n: number) =>
  Math.round(n).toLocaleString('es-PY').replace(/,/g, '.');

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

// ────────────────────────────────────────────────────────────
export default function Mesas({ userRole = 'mozo', usuario = '', local = 'creppy' }: { userRole?: string; usuario?: string; local?: Local }) {
  // Wrapper: toda mesa/pedido/ticket queda etiquetado con el local activo,
  // así caja/ganancias/historial quedan separados por local.
  const saveMesaLocal = (data: any) => api.saveMesa({ ...data, local });
  const permisos = permisosPedido(userRole);
  const cajaAbierta = useCajaAbierta(local, permisos.canViewAccountSummary);

  const [selectedMesa, setSelectedMesa] = useState<number | null>(null);
  const [mesas, setMesas]               = useState<Mesa[]>([]);
  // ✅ Inicializar con MENU_ITEMS de constants: precios siempre disponibles
  // desde el primer render, incluso antes de que cargue la API
  const [menuItems, setMenuItems]       = useState<MenuItem[]>(MENU_ITEMS);
  // Productos con categoria "Agregados" — cargados desde la DB
  const [agregadosItems, setAgregadosItems] = useState<{ nombre: string; precio: number; costoInsumos: number }[]>([]);

  // Panel abierto sobre la carga rápida de la mesa
  const [panel, setPanel] = useState<null | 'pedidos' | 'clientes'>(null);

  // Pago y descuento
  const [pagos, setPagos]             = useState<{ metodo: string; monto: number }[]>([]);
  const [metodoPago, setMetodoPago]   = useState('Efectivo');
  const [montoPagoDisplay, setMontoPagoDisplay] = useState('');
  const [montoPagoValor, setMontoPagoValor]     = useState(0);
  const [descuentoDisplay, setDescuentoDisplay] = useState('');
  const [descuentoValor, setDescuentoValor]     = useState(0);

  // Cuentas separadas por cliente
  const [cuentaSeparada, setCuentaSeparada]         = useState(false);
  const [clientes, setClientes]                     = useState<{ id: string; nombre: string }[]>([]);
  const [nuevoClienteNombre, setNuevoClienteNombre] = useState('');
  const [clienteSeleccionado, setClienteSeleccionado] = useState<string | null>(null);
  // Asignación post-carga: ítem seleccionado para asignar a cliente
  const [itemAsignando, setItemAsignando]           = useState<string | null>(null);
  const [cantAsignacion, setCantAsignacion]         = useState(1);

  const [showSplitModal, setShowSplitModal] = useState(false);
  const [selectedForSplit, setSelectedForSplit] = useState<string[]>([]);

  // ── Datos opcionales del cliente al cobrar (para estadísticas / RUC) ──
  const [clienteNombre, setClienteNombre]       = useState('');
  const [clienteContacto, setClienteContacto]   = useState('');
  const [clienteRuc, setClienteRuc]             = useState('');
  const [showClientePanel, setShowClientePanel] = useState(false);
  const [clientesRegistrados, setClientesRegistrados] = useState<any[]>([]);
  const [showSugerenciasCliente, setShowSugerenciasCliente] = useState(false);

  useEffect(() => {
    // Al entrar o cambiar de local, salir de cualquier mesa abierta y
    // recargar el grid — evita mostrar datos del local anterior.
    setSelectedMesa(null);
    fetchData();
    socket.on('mesas-cambiadas', fetchMesas);
    // El catálogo (productos/insumos) es compartido entre locales. Sin esto,
    // editar un precio en otro dispositivo no se veía acá hasta navegar a
    // otra sección y volver.
    const handlerCatalogo = () => { invalidarCacheCatalogo(); fetchProducts(); };
    socket.on('productos-cambiados', handlerCatalogo);
    socket.on('insumos-cambiados', handlerCatalogo);
    return () => {
      socket.off('mesas-cambiadas', fetchMesas);
      socket.off('productos-cambiados', handlerCatalogo);
      socket.off('insumos-cambiados', handlerCatalogo);
    };
  }, [local]);

  // Clientes ya registrados (para autocompletar nombre/teléfono/RUC)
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
    setClienteContacto(c.telefono || '');
    setClienteRuc(c.ruc || '');
    setShowSugerenciasCliente(false);
    // No usa persistMesaState() acá porque leería el estado viejo (todavía no
    // se re-renderizó tras los setState de arriba) — guarda directo con los
    // valores recién seleccionados.
    if (mesaActual && selectedMesa !== null) {
      saveMesaLocal({
        numero:    selectedMesa,
        filas:     mesaActual.filas,
        pagos:     pagos,
        usuario:   mesaActual.usuario || 'Admin',
        descuento: descuentoValor,
        clientes:  cuentaSeparada ? clientes : [],
        cliente: { nombre: c.nombre || '', telefono: c.telefono || '', ruc: c.ruc || '' },
      });
    }
  };

  // ── Cargar estado guardado al entrar a una mesa ─────────────
  // Carga pagos, descuento y clientes desde la DB al seleccionar cualquier mesa.
  // Al volver al grid (selectedMesa=null), resetea prevMesaRef para que al
  // regresar a la misma mesa se vuelvan a cargar los datos persistidos.
  const prevMesaRef = useRef<number | null>(null);
  useEffect(() => {
    if (selectedMesa !== null && prevMesaRef.current !== selectedMesa) {
      const mesa = mesas.find(m => m.numero === selectedMesa);
      // Pagos parciales guardados
      setPagos(mesa?.pagos || []);
      // Descuento guardado
      const desc = mesa?.descuento || 0;
      setDescuentoValor(desc);
      setDescuentoDisplay(desc > 0 ? String(desc) : '');
      // Cuentas separadas guardadas
      const savedClientes = mesa?.clientes || [];
      setCuentaSeparada(savedClientes.length > 0);
      setClientes(savedClientes);
      setClienteSeleccionado(null);
      setNuevoClienteNombre('');
      setItemAsignando(null);
      setCantAsignacion(1);
      const savedCliente = mesa?.cliente || {};
      setClienteNombre(savedCliente.nombre || '');
      setClienteContacto(savedCliente.telefono || '');
      setClienteRuc(savedCliente.ruc || '');
      setShowClientePanel(Boolean(savedCliente.nombre || savedCliente.telefono || savedCliente.ruc));
      prevMesaRef.current = selectedMesa;
      setPanel(null);
    } else if (selectedMesa === null) {
      // Al volver al grid, reset ref para que volver a la misma mesa recargue datos
      prevMesaRef.current = null;
      setPanel(null);
    }
  }, [selectedMesa]);

  const fetchData  = () => Promise.all([fetchMesas(), fetchProducts()]);
  const fetchMesas = async () => {
    try { setMesas(await api.getMesas(local)); }
    catch (err) { console.error(err); }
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
        if (!merged.find(m => m.nombre === hc.nombre)) {
          merged.push(hc);
        }
      });
      setMenuItems(merged);

      setAgregadosItems(data
        .filter((p: any) => p.categoria === 'Agregados' && p.activo !== false)
        .map((p: any) => ({ nombre: p.nombre, precio: p.precioVenta || 0, costoInsumos: p.costoInsumos || 0 }))
      );
    } catch (err) {
      // Si falla la API, al menos tenemos MENU_ITEMS como fallback (ya está en estado inicial)
      console.error(err);
    }
  };

  const mesaActual = selectedMesa !== null
    ? mesas.find(m => m.numero === selectedMesa) || null
    : null;

  // ─── Cuentas separadas — helpers ────────────────────────
  // Los ítems de la mesa se mapean a clientes usando item.clienteId
  // Si cuentaSeparada=false, todos los ítems van al total general.
  const getItemsDeCliente = (clienteId: string) =>
    (mesaActual?.filas || []).filter((f: any) => f.clienteId === clienteId);

  const getTotalCliente = (clienteId: string) =>
    getItemsDeCliente(clienteId).reduce((s: number, f: any) => s + (f.precioUnit || 0) * f.cantidad, 0);

  const persistMesaState = async (
    nextClientes = clientes,
    nextCuentaSeparada = cuentaSeparada,
  ) => {
    if (!mesaActual || selectedMesa === null) return;
    await saveMesaLocal({
      numero:    selectedMesa,
      filas:     mesaActual.filas,
      pagos:     pagos,
      usuario:   mesaActual.usuario || 'Admin',
      descuento: descuentoValor,
      clientes:  nextCuentaSeparada ? nextClientes : [],
      cliente: {
        nombre:   clienteNombre.trim(),
        telefono: clienteContacto.trim(),
        ruc:      clienteRuc.trim(),
      },
    });
  };

  const handleAgregarCliente = async () => {
    const nombre = nuevoClienteNombre.trim();
    if (!nombre) return;
    const id = Date.now().toString();
    const nextClientes = [...clientes, { id, nombre }];
    setClientes(nextClientes);
    setCuentaSeparada(true);
    setClienteSeleccionado(id);
    setNuevoClienteNombre('');
    try { await persistMesaState(nextClientes, true); }
    catch (err) { console.error(err); }
  };

  const handleQuitarCliente = async (id: string) => {
    const nextClientes = clientes.filter(c => c.id !== id);
    setClientes(nextClientes);
    if (clienteSeleccionado === id) setClienteSeleccionado(null);
    try { await persistMesaState(nextClientes, cuentaSeparada && nextClientes.length > 0); }
    catch (err) { console.error(err); }
  };

  const handleToggleCuentaSeparada = async () => {
    const nextCuentaSeparada = !cuentaSeparada;
    setCuentaSeparada(nextCuentaSeparada);
    setItemAsignando(null);
    if (!nextCuentaSeparada) setClienteSeleccionado(null);
    try { await persistMesaState(clientes, nextCuentaSeparada); }
    catch (err) { console.error(err); }
  };

  // Asigna cantidad de un ítem ya cargado a un cliente.
  // ⚠ Para evitar doble cobro: REDUCE la cantidad del padre y crea sub-ítem con clienteId
  const handleAsignarItemACliente = async (itemId: string, clienteId: string, cant: number) => {
    if (!mesaActual || selectedMesa === null) return;
    const item = mesaActual.filas.find((f: any) => f.id === itemId) as any;
    if (!item) return;

    const cantFinal = Math.min(cant, item.cantidad);
    if (cantFinal <= 0) return;

    // Construir nuevo array de filas:
    // 1. Reducir cantidad del padre (o eliminarlo si queda en 0)
    // 2. Agregar sub-ítem con clienteId
    let nuevasFilas: any[] = mesaActual.filas
      .map((f: any) => {
        if (f.id !== itemId) return f;
        const nuevaCant = f.cantidad - cantFinal;
        return nuevaCant > 0 ? { ...f, cantidad: nuevaCant } : null;
      })
      .filter(Boolean);

    const subItem: any = {
      id: Date.now().toString() + Math.random().toString(36).slice(2, 5),
      producto: item.producto,
      cantidad: cantFinal,
      agregados: item.agregados || [],
      nota: item.nota || '',
      precioUnit: item.precioUnit || 0,
      estado: item.estado,
      enviadoAt: item.enviadoAt,
      ...(item.cargadoPor ? { cargadoPor: item.cargadoPor } : {}),
      clienteId,
    };
    nuevasFilas.push(subItem);

    // Update local inmediato + persistir
    setMesas(prev => prev.map(m =>
      m.numero === selectedMesa ? { ...m, filas: nuevasFilas } : m
    ));

    await saveMesaLocal({
      numero:    selectedMesa,
      filas:     nuevasFilas,
      pagos:     pagos,
      usuario:   'Admin',
      descuento: descuentoValor,
      clientes:  cuentaSeparada ? clientes : [],
    });
    setItemAsignando(null);
    setCantAsignacion(1);
  };

  // ─── Cargar la selección de la grilla a la mesa ─────────
  const handleCargarSeleccion = async (entradas: SeleccionItem[]) => {
    if (!mesaActual || selectedMesa === null || entradas.length === 0) return;
    // Con cuenta separada y clientes cargados, cada ítem tiene que ir a alguien.
    if (cuentaSeparada && clientes.length > 0 && !clienteSeleccionado) return;

    const targetClienteId = cuentaSeparada && clienteSeleccionado ? clienteSeleccionado : null;
    const updatedFilas = sumarSeleccionAFilas(mesaActual.filas, entradas, agregadosItems, targetClienteId, usuario);

    setMesas(prev => prev.map(m =>
      m.numero === selectedMesa ? { ...m, filas: updatedFilas } : m
    ));

    try {
      await saveMesaLocal({
        numero:    selectedMesa,
        filas:     updatedFilas,
        pagos:     pagos,
        usuario:   'Admin',
        descuento: descuentoValor,
        clientes:  cuentaSeparada ? clientes : [],
      });
    } catch (err) {
      console.error(err);
      await fetchMesas();
    }
  };

  // ─── Eliminar item ───────────────────────────────────────
  const handleRemoveItem = async (id: string) => {
    if (!mesaActual || selectedMesa === null) return;
    const eliminado: any = mesaActual.filas.find((f: any) => f.id === id);
    if (eliminado) {
      registrarLog({
        tipo: 'auditoria', accion: 'ITEM_ELIMINADO', local, referencia: `Mesa ${selectedMesa}`,
        detalle: { producto: eliminado.producto, cantidad: eliminado.cantidad, agregados: eliminado.agregados, precioUnit: eliminado.precioUnit, estado: eliminado.estado, cargadoPor: eliminado.cargadoPor || '' },
      });
    }
    const updatedFilas = mesaActual.filas.filter(f => f.id !== id);

    // ✅ Actualizar estado local inmediatamente
    setMesas(prev => prev.map(m =>
      m.numero === selectedMesa ? { ...m, filas: updatedFilas } : m
    ));

    try {
      await saveMesaLocal({
        numero:    selectedMesa,
        filas:     updatedFilas,
        pagos:     pagos,
        usuario:   'Admin',
        descuento: descuentoValor,
        clientes:  cuentaSeparada ? clientes : [],
      });
    } catch (err) {
      console.error(err);
      await fetchMesas();
    }
  };

  // Aviso breve flotante (resultado de mandar la comanda a imprimir).
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const avisoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mostrarAviso = (a: { tipo: 'ok' | 'error'; texto: string }) => {
    setAviso(a);
    if (avisoTimer.current) clearTimeout(avisoTimer.current);
    avisoTimer.current = setTimeout(() => setAviso(null), a.tipo === 'ok' ? 2500 : 6000);
  };

  // ─── Enviar a cocina ─────────────────────────────────────
  // Solo manda los items en estado 'Pendiente'.
  // El backend mergea con el pedido activo si ya existe.
  // Evita que un doble toque (común en el celular) mande y imprima dos veces
  // la misma comanda: el estado de las filas recién cambia al terminar.
  const enviandoACocina = useRef(false);
  const handleEnviarACocina = async () => {
    if (!mesaActual || selectedMesa === null || enviandoACocina.current) return;
    const pendientes = mesaActual.filas.filter(f => f.estado === 'Pendiente');
    if (pendientes.length === 0) return;
    enviandoACocina.current = true;
    try {
      await api.sendToKitchen({
        tipo:      'mesa',
        referencia: selectedMesa.toString(),
        items: pendientes.map(i => ({
          itemId:      i.id,
          consumicion: i.producto,
          cantidad:    i.cantidad,
          agregados:   i.agregados,
          nota:        (i as any).nota || '',
        })),
      });

      // Admin/cajero imprimen en su propio dispositivo. El mozo no tiene
      // impresora: la comanda va al puesto de impresión (PC principal con
      // Electron). No se espera a que imprima — el mozo sigue trabajando.
      const htmlComanda = construirHTMLComanda(pendientes);
      if (permisos.imprimeEnPuesto) {
        const r = await api.imprimirRemoto(htmlComanda);
        mostrarAviso(r.ok
          ? { tipo: 'ok', texto: 'Comanda enviada a la impresora de caja' }
          : { tipo: 'error', texto: 'No hay impresora de caja conectada. El pedido igual llegó a cocina.' });
      } else {
        await imprimirHTML(htmlComanda);
      }

      const now = new Date().toISOString();
      const updatedFilas = mesaActual.filas.map(f =>
        f.estado === 'Pendiente' ? { ...f, estado: 'Cocina' as const, enviadoAt: now } : f
      );

      // Update local inmediato + persistir
      setMesas(prev => prev.map(m =>
        m.numero === selectedMesa ? { ...m, filas: updatedFilas } : m
      ));

      await saveMesaLocal({
        numero:    selectedMesa,
        filas:     updatedFilas,
        pagos:     pagos,
        usuario:   'Admin',
        descuento: descuentoValor,
        clientes:  cuentaSeparada ? clientes : [],
      });
    } catch (err) {
      console.error(err);
      mostrarAviso({ tipo: 'error', texto: 'No se pudo enviar a cocina. Revisá la conexión y probá de nuevo.' });
    } finally {
      enviandoACocina.current = false;
    }
  };

  // ─── Marcar mesa como entregada ────────────────────────
  // Pasa items 'Cocina'|'Listo' a 'Entregado'
  const handleMarcarEntregado = async () => {
    if (!mesaActual || selectedMesa === null) return;
    const hayParaEntregar = mesaActual.filas.some(f => f.estado === 'Cocina' || f.estado === 'Listo');
    if (!hayParaEntregar) return;
    try {
      const updatedFilas = mesaActual.filas.map(f =>
        (f.estado === 'Cocina' || f.estado === 'Listo') ? { ...f, estado: 'Entregado' as const } : f
      );

      setMesas(prev => prev.map(m =>
        m.numero === selectedMesa ? { ...m, filas: updatedFilas } : m
      ));

      await saveMesaLocal({
        numero:    selectedMesa,
        filas:     updatedFilas,
        pagos:     pagos,
        usuario:   'Admin',
        descuento: descuentoValor,
        clientes:  cuentaSeparada ? clientes : [],
      });
    } catch (err) { console.error(err); }
  };

  // ─── Imprimir pedido (ticket cocina simple — sin logo) ───
  // Extraído aparte porque lo usan los DOS caminos que mandan a cocina:
  // el botón "Imprimir pedido" y el de "Enviar a cocina" (este último
  // antes no imprimía nada por su cuenta: la comanda le llegaba por un
  // broadcast del server que se sacó al arreglar la impresión duplicada,
  // y quedó sin imprimir hasta que se volvió a llamar acá).
  const construirHTMLComanda = (pendientes: OrderItem[]): string => {
    const hora = new Date().toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });

    const mozos = [...new Set(pendientes.map(i => i.cargadoPor).filter(Boolean))] as string[];
    const variosMozos = mozos.length > 1;

    const renderItem = (item: OrderItem) => `
      <div class="item">
        <div class="row">
          <span class="cant">${item.cantidad}x</span>
          <span class="prod">${item.producto}</span>
        </div>
        ${item.agregados?.length ? item.agregados.map((agr: string) => `<div class="agr">+ ${agr}</div>`).join('') : ''}
        ${variosMozos && item.cargadoPor ? `<div class="agr">Mozo: ${item.cargadoPor}</div>` : ''}
      </div>`;

    // Si hay cuenta separada, agrupar por cliente
    const usarAgrupado = cuentaSeparada && clientes.length > 0;
    let itemsHTML = '';
    if (usarAgrupado) {
      const generales = pendientes.filter(f => !(f as any).clienteId);
      if (generales.length > 0) {
        itemsHTML += `<div class="cliente-header">— General —</div>${generales.map(renderItem).join('')}`;
      }
      clientes.forEach(c => {
        const items = pendientes.filter(f => (f as any).clienteId === c.id);
        if (items.length > 0) {
          itemsHTML += `<div class="cliente-header">👤 ${c.nombre}</div>${items.map(renderItem).join('')}`;
        }
      });
    } else {
      itemsHTML = pendientes.map(renderItem).join('');
    }

    const notasItems = pendientes.filter(i => (i as any).nota);
    const notasHTML = notasItems.length
      ? `<div class="notas-section">
           <div class="notas-titulo">⚠ NOTAS</div>
           ${notasItems.map(i => `<div class="nota-item"><span class="nota-label">NOTA = </span>${(i as any).nota}</div>`).join('')}
         </div>`
      : '';

    return `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<style>
  @page{size:80mm auto;margin:0;}
  *{margin:0;padding:0;box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
  body{font-family:Arial,sans-serif;width:80mm;margin:0;padding:6px 0;}
  .titulo{font-size:15px;font-weight:900;text-align:center;text-transform:uppercase;
          border-bottom:2px solid #000;padding-bottom:4px;margin-bottom:3px;}
  .hora{text-align:center;font-size:10px;color:#555;margin-bottom:8px;}
  .mozo{text-align:center;font-size:12px;font-weight:900;margin-bottom:2px;}
  .cliente-header{font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:1px;
                  background:#f0f0f0;padding:3px 6px;margin:6px 0 2px;border-left:3px solid #000;}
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
  <div class="titulo">MESA ${selectedMesa}</div>
  ${mozos.length ? `<div class="mozo">${variosMozos ? 'Mozos' : 'Mozo'}: ${mozos.join(', ')}</div>` : ''}
  <div class="hora">🕐 ${hora}</div>
  ${itemsHTML}
  ${notasHTML}
</body></html>`;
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

  const calcSubtotal = (items: OrderItem[]) => calcularSubtotal(items, menuItems, agregadosItems);

  const subtotal  = mesaActual ? calcSubtotal(mesaActual.filas) : 0;
  const descuento = Math.max(0, descuentoValor);
  const total     = Math.max(0, subtotal - descuento);

  // ─── Cerrar mesa ─────────────────────────────────────────
  // Evita dos tickets por un doble click en "Cobrar y Cerrar".
  const cerrandoMesa = useRef(false);
  const handleEnviarAlCierre = async () => {
    if (!mesaActual || selectedMesa === null || subtotal === 0 || totalPagado < total || cerrandoMesa.current) return;
    cerrandoMesa.current = true;
    try {
      // Sin caja abierta el cobro no tiene dónde sumarse: antes se creaba el
      // ticket y se vaciaba la mesa igual, y esa plata nunca entraba a caja.
      if (!(await api.cajaAbierta(local))) {
        mostrarAviso({ tipo: 'error', texto: MENSAJE_CAJA_CERRADA });
        return;
      }
      const ahora = new Date().toISOString();

      // ── 1. Obtener config de costos para el snapshot ──────
      const cfg = await api.getConfigCostos().catch(() => ({ pctFijo: 17, pctOperativo: 13, pctManoObra: 20 }));
      const { lineas, totalCosto } = calcularLineasTicket(mesaActual.filas, menuItems, agregadosItems, porcentajesDeConfig(cfg));
      const gananciaTotal = total - totalCosto;

      // Lo que se persiste es lo realmente cobrado, sin el vuelto que volvió
      // al cliente — si no, Caja suma de más (ver ajustarPagosAlTotal).
      const pagosCobrados = ajustarPagosAlTotal(pagos, total);

      // ── 3. Crear Ticket (snapshot inmutable) ──────────────
      const ticket = await api.crearTicket({
        canal:       'mesa',
        referencia:  selectedMesa,
        local,
        usuario:     mesaActual.usuario || 'Admin',
        abiertaEn:   (mesaActual as any).abiertaEn || null,
        cerradaEn:   ahora,
        lineas,
        pagos:       pagosCobrados,
        descuento:   descuentoValor,
        subtotal,
        totalCobrado: total,
        totalCosto,
        gananciaTotal,
        configSnapshot: { pctFijo: cfg.pctFijo, pctOperativo: cfg.pctOperativo, pctManoObra: cfg.pctManoObra },
        // ── Datos opcionales del cliente ──────────────────
        cliente: {
          nombre:   clienteNombre.trim(),
          telefono: clienteContacto.trim(),
          ruc:      clienteRuc.trim(),
        },
      });
      if (!ticket?.ok) {
        mostrarAviso({ tipo: 'error', texto: ticket?.code === 'CAJA_CERRADA' ? MENSAJE_CAJA_CERRADA : 'No se pudo registrar el cobro. Probá de nuevo.' });
        return;
      }

      // ── 4. Enviar a caja (mantiene compatibilidad con historial viejo) ──
      const mesaConPagos = { ...mesaActual, pagos: pagosCobrados };
      await api.closeMesaToCaja(mesaConPagos, local);

      // ── 5. Limpiar mesa en DB ─────────────────────────────
      await saveMesaLocal({
        numero:  selectedMesa,
        filas:   [],
        pagos:   [],
        usuario: '',
      });
      await api.closeMesa(selectedMesa, local);

      // ── 6. Reset estado local ─────────────────────────────
      setSelectedMesa(null);
      setPagos([]);
      setDescuentoDisplay('');
      setDescuentoValor(0);
      setMontoPagoDisplay('');
      setMontoPagoValor(0);
      setMetodoPago('Efectivo');
      setCuentaSeparada(false);
      setClientes([]);
      setClienteSeleccionado(null);
      setItemAsignando(null);
      setCantAsignacion(1);
      // ── Reset datos del cliente ────────────────────────
      setClienteNombre(''); setClienteContacto(''); setClienteRuc('');
      setShowClientePanel(false);

      await fetchMesas();
    } catch (err) {
      console.error(err);
      mostrarAviso({ tipo: 'error', texto: 'No se pudo cerrar la mesa. Revisá la conexión y probá de nuevo.' });
    } finally {
      cerrandoMesa.current = false;
    }
  };

  // ─── Split ───────────────────────────────────────────────
  const handleSplitAccount = async () => {
    if (!mesaActual || selectedMesa === null || selectedForSplit.length === 0) return;
    try {
      await saveMesaLocal({
        numero:    selectedMesa,
        filas:     mesaActual.filas.filter(f => !selectedForSplit.includes(f.id)),
        pagos:     pagos,
        usuario:   'Admin',
        descuento: descuentoValor,
        clientes:  cuentaSeparada ? clientes : [],
      });
      setShowSplitModal(false);
      setSelectedForSplit([]);
    } catch (err) { console.error(err); }
  };

  // ─── Imprimir cuenta ─────────────────────────────────────
  const imprimirCuenta = async () => {
    if (!mesaActual) return;
    const fecha = new Date().toLocaleString('es-PY');
    const label = selectedMesa! <= 20 ? 'Salón' : 'Patio';

    // Logo del ticket: Creppy de siempre, o el de Sgt. Pepper's si la mesa
    // es del local "senor-mostaza" (nombre visible nuevo, valor interno
    // sin cambios — ver LOCAL_LABELS en types.ts).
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

    const buildItemsHTML = (filas: any[]) => {
      const merged = new Map<string, any>();
      filas.forEach(item => {
        const key = `${item.producto}||${[...(item.agregados||[])].sort().join(',')}||${item.precioUnit||0}`;
        if (merged.has(key)) { merged.get(key).cantidad += item.cantidad; }
        else { merged.set(key, { ...item }); }
      });
      return Array.from(merged.values()).map(item => {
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
    };

    const pagosHTML = pagos.map(p => `<tr>
      <td style="padding:3px 8px;">${p.metodo}</td>
      <td style="padding:3px 8px;text-align:right;font-weight:bold;">Gs ${formatGs(p.monto)}</td>
    </tr>`).join('');

    const clientesSection = cuentaSeparada && clientes.length > 0
      ? clientes.map(c => {
          const items = getItemsDeCliente(c.id);
          const tot = getTotalCliente(c.id);
          return `<hr style="border:none;border-top:1px dashed #aaa;margin:8px 0;"/>
<p style="font-weight:900;font-size:13px;margin-bottom:4px;">&#128100; ${c.nombre}</p>
<table style="width:100%;border-collapse:collapse;"><tbody>${buildItemsHTML(items)}</tbody></table>
<p style="text-align:right;font-weight:bold;font-size:12px;margin-top:4px;">Subtotal: Gs ${formatGs(tot)}</p>`;
        }).join('')
      : '';

    const itemsNormales = cuentaSeparada && clientes.length > 0
      ? (mesaActual.filas as any[]).filter((f: any) => !f.clienteId)
      : mesaActual.filas;

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8"/>
  <title>Cuenta — Mesa ${selectedMesa}</title>
  <style>
    @page { size: 80mm auto; margin: 0; }
    * { margin:0; padding:0; box-sizing:border-box; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    body { font-family: Arial, sans-serif; font-size: 12px; color: #111; width: 80mm; margin: 0; padding: 6px 0 20px 0; }
    .logo { display:block; max-width:160px; max-height:80px; object-fit:contain; margin: 0 auto 8px; }
    h1 { font-size: 18px; text-align: center; font-weight: 900; margin-bottom: 2px; }
    .sub { text-align: center; color: #555; font-size: 11px; margin-bottom: 10px; }
    hr { border: none; border-top: 1px dashed #aaa; margin: 8px 0; }
    table { width: 100%; border-collapse: collapse; }
    th { font-size: 10px; text-transform: uppercase; color: #666; padding: 4px 8px; text-align: left; border-bottom: 1px solid #ddd; }
    .total-row td { font-size: 15px; font-weight: 900; padding: 6px 8px; border-top: 1px dashed #aaa; }
    .descuento-row td { color: #27ae60; font-size: 12px; padding: 3px 8px; }
    .gracias { text-align: center; margin-top: 14px; font-size: 12px; color: #666; }
    @media print { body { width: 80mm; margin: 0; } }
  </style>
</head>
<body>
  ${logoSVG}
  <h1>Mesa ${selectedMesa}</h1>
  <p class="sub">${label} · ${fecha}</p>
  ${cuentaSeparada && clientes.length > 0 ? clientesSection : `
  <hr/>
  <table>
    <thead>
      <tr>
        <th style="text-align:center">Cant.</th>
        <th>Producto</th>
        <th style="text-align:right">P.Unit</th>
        <th style="text-align:right">Total</th>
      </tr>
    </thead>
    <tbody>${buildItemsHTML(itemsNormales as any[])}</tbody>
  </table>`}
  <hr/>
  ${descuento > 0 ? `
  <table>
    <tr class="descuento-row"><td>Subtotal</td><td style="text-align:right">Gs ${formatGs(subtotal)}</td></tr>
    <tr class="descuento-row"><td>Descuento</td><td style="text-align:right">-Gs ${formatGs(descuento)}</td></tr>
  </table>` : ''}
  <table>
    <tr class="total-row">
      <td>TOTAL GENERAL</td>
      <td style="text-align:right">Gs ${formatGs(total)}</td>
    </tr>
  </table>
  ${pagos.length > 0 ? `
  <hr/>
  <table>
    <thead><tr><th>Pago</th><th style="text-align:right">Monto</th></tr></thead>
    <tbody>${pagosHTML}</tbody>
  </table>` : ''}
  <hr/>
  <p style="text-align:center;font-size:10px;color:#888;font-weight:bold;text-transform:uppercase;letter-spacing:1px;margin-bottom:6px;">Sugerencia de propina</p>
  <table style="width:100%;border-collapse:collapse;">
    <tr>
      <td style="text-align:center;padding:4px 2px;">
        <div style="font-size:10px;color:#888;">5%</div>
        <div style="font-weight:bold;font-size:12px;">Gs ${formatGs(total * 0.05)}</div>
      </td>
      <td style="text-align:center;padding:4px 2px;border-left:1px dashed #ccc;border-right:1px dashed #ccc;">
        <div style="font-size:10px;color:#888;">10%</div>
        <div style="font-weight:bold;font-size:12px;">Gs ${formatGs(total * 0.10)}</div>
      </td>
      <td style="text-align:center;padding:4px 2px;">
        <div style="font-size:10px;color:#888;">A elección</div>
        <div style="font-weight:bold;font-size:12px;">Gs ___________</div>
      </td>
    </tr>
  </table>
  <p class="gracias">¡Gracias por su visita!</p>
</body>
</html>`;

    await imprimirHTML(html);
  };

  // ─── Estado de la mesa ───────────────────────────────────
  // Paleta unificada:
  //   🟣 Lila      → Pedido cargado (estado Pendiente)
  //   🟡 Amarillo  → Pedido enviado a cocina
  //   🟢 Verde     → Pedido listo desde cocina
  //   🔵 Azul      → Pedido entregado al cliente
  const getMesaStatusColor = (mesa: Mesa) => {
    if (!mesa.filas?.length) return 'bg-white text-gray-400 border-gray-200';
    const filas = mesa.filas;

    // Si todos están entregados → Azul
    if (filas.every(f => f.estado === 'Entregado'))
      return 'bg-blue-500 text-white shadow-lg shadow-blue-200 border-blue-600';
    // Si todos están listos (sin pendientes ni en cocina) → Verde
    if (filas.every(f => f.estado === 'Listo' || f.estado === 'Entregado'))
      return 'bg-green-500 text-white shadow-lg shadow-green-100 border-green-600';
    // Si hay alguno en cocina → Amarillo
    if (filas.some(f => f.estado === 'Cocina'))
      return 'bg-yellow-400 text-gray-900 shadow-lg shadow-yellow-100 border-yellow-500';
    // Si hay pendientes → Lila
    if (filas.some(f => f.estado === 'Pendiente'))
      return 'bg-purple-500 text-white shadow-lg shadow-purple-200 border-purple-600';
    return 'bg-lila text-white border-lila-oscuro';
  };

  // ── Volver al grid guardando pagos, descuento y clientes ────
  // El guardado se dispara en segundo plano — no bloquea la vuelta al
  // grid esperando la red. Antes esperaba el await del guardado antes de
  // sacar la mesa de pantalla, lo que hacía sentir la transición lenta.
  const handleVolverAlGrid = () => {
    if (selectedMesa !== null && mesaActual) {
      saveMesaLocal({
        numero:    selectedMesa,
        filas:     mesaActual.filas,
        pagos:     pagos,
        usuario:   mesaActual.usuario || 'Admin',
        descuento: descuentoValor,
        clientes:  cuentaSeparada ? clientes : [],
        cliente: {
          nombre:   clienteNombre.trim(),
          telefono: clienteContacto.trim(),
          ruc:      clienteRuc.trim(),
        },
      }).catch((err) => console.error(err));
    }
    setSelectedMesa(null);
    setDescuentoDisplay('');
    setDescuentoValor(0);
    setPagos([]);
  };

  const ALERTA_MIN = 17;

  const getOrderDuration = (enviadoAt?: string) => {
    if (!enviadoAt) return 0;
    return Math.floor((Date.now() - new Date(enviadoAt).getTime()) / 60000);
  };

  // ═══════════════════════════════════════════════════════════
  // VISTA DETALLE DE MESA
  // ═══════════════════════════════════════════════════════════
  if (selectedMesa) {
    const oldestOrder = mesaActual?.filas
      .filter(f => f.estado === 'Cocina' && f.enviadoAt)
      .sort((a, b) => new Date(a.enviadoAt!).getTime() - new Date(b.enviadoAt!).getTime())[0];
    const duration  = oldestOrder ? getOrderDuration(oldestOrder.enviadoAt) : 0;
    const isDelayed = duration >= ALERTA_MIN;

    const filasMesa      = mesaActual?.filas || [];
    const unidadesMesa   = filasMesa.reduce((s, f) => s + (f.cantidad || 0), 0);
    const pendientes     = filasMesa.filter(f => f.estado === 'Pendiente').reduce((s, f) => s + (f.cantidad || 0), 0);
    const hayParaEntregar = filasMesa.some(f => f.estado === 'Cocina' || f.estado === 'Listo');
    const usarClientes   = cuentaSeparada && clientes.length > 0;
    const clienteActivo  = usarClientes ? clientes.find(c => c.id === clienteSeleccionado) || null : null;
    const bloqueoCarga   = usarClientes && !clienteActivo ? 'Elegí a qué cliente cargar' : null;

    const accionBase = 'h-11 px-3.5 rounded-xl font-black text-sm flex items-center gap-2 shrink-0 transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed disabled:active:scale-100';
    const vuelto = Math.max(0, totalPagado - total);

    // Resumen de cuenta al costado (como en Ventas) — solo roles que cobran.
    const resumenCuenta = (
      <div className="card p-5 space-y-4 h-fit xl:sticky xl:top-28">
        <div className="flex items-center justify-between">
          <h3 className="font-black text-gray-900 flex items-center gap-2">
            <Wallet size={18} className="text-lila"/> Resumen de pago
          </h3>
          <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Mesa {selectedMesa}</span>
        </div>

        {/* Totales */}
        <div className="space-y-2">
          <div className="flex justify-between text-sm font-bold text-gray-600">
            <span>Subtotal</span><span>Gs {formatGs(subtotal)}</span>
          </div>
          {permisos.isAdmin ? (
            <div className="flex items-center gap-2">
              <Tag size={14} className="text-green-600 shrink-0"/>
              <span className="text-sm font-bold text-gray-600 shrink-0">Descuento</span>
              <input
                type="text" inputMode="numeric" value={descuentoDisplay}
                onChange={(e) => { const r = fmtInput(e.target.value); setDescuentoDisplay(r.display); setDescuentoValor(r.valor); }}
                placeholder="0" aria-label="Descuento en guaraníes"
                className="flex-1 min-w-0 border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-right font-bold outline-none focus:border-lila"
              />
            </div>
          ) : descuento > 0 && (
            <div className="flex justify-between text-sm font-bold text-green-600">
              <span>Descuento</span><span>-Gs {formatGs(descuento)}</span>
            </div>
          )}
          <div className="flex justify-between text-lg font-black text-lila-oscuro pt-1 border-t border-gray-100">
            <span>TOTAL</span><span>Gs {formatGs(total)}</span>
          </div>
        </div>

        {/* Pago */}
        <div className="border-t border-gray-100 pt-3 space-y-2">
          <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Pago</p>
          <div className="flex gap-2">
            <select value={metodoPago} onChange={(e) => {
                setMetodoPago(e.target.value);
                const restante = Math.max(0, total - totalPagado);
                setMontoPagoDisplay(restante > 0 ? formatGs(restante) : '');
                setMontoPagoValor(restante);
              }}
              aria-label="Método de pago"
              className="flex-1 min-w-0 border border-gray-200 rounded-xl px-2 py-2 text-sm font-semibold outline-none focus:border-lila bg-white">
              <option value="Efectivo">💵 Efectivo</option>
              <option value="Tarjeta Débito">💳 Tarjeta Débito</option>
              <option value="Tarjeta Crédito">💳 Tarjeta Crédito</option>
              <option value="Tarjeta Socio">🎫 Tarjeta Socio</option>
              <option value="Transferencia">📲 Transferencia</option>
              <option value="QR">🔳 QR</option>
            </select>
            <input type="text" inputMode="numeric" value={montoPagoDisplay}
              onChange={(e) => { const r = fmtInput(e.target.value); setMontoPagoDisplay(r.display); setMontoPagoValor(r.valor); }}
              onFocus={(e) => { if (!montoPagoValor) { const r = Math.max(0, total - totalPagado); setMontoPagoDisplay(r > 0 ? formatGs(r) : ''); setMontoPagoValor(r); } e.target.select(); }}
              onKeyDown={(e) => e.key === 'Enter' && handleAddPago()}
              placeholder={formatGs(Math.max(0, total - totalPagado))} aria-label="Monto"
              className="w-24 border border-gray-200 rounded-xl px-2 py-2 text-sm font-bold text-right outline-none focus:border-lila"/>
            <button onClick={handleAddPago} aria-label="Agregar pago" className="btn-primary px-3"><Plus size={16}/></button>
          </div>
          {pagos.map((p, idx) => (
            <div key={idx} className="flex justify-between items-center text-sm bg-green-50 rounded-lg px-3 py-1.5">
              <span className="font-semibold text-green-700">{p.metodo}</span>
              <div className="flex items-center gap-2">
                <span className="font-black text-green-700">Gs {formatGs(p.monto)}</span>
                <button onClick={() => handleRemovePago(idx)} aria-label="Quitar pago" className="text-red-400 hover:bg-red-100 rounded-full p-1"><X size={13}/></button>
              </div>
            </div>
          ))}
          <div className="flex justify-between text-xs font-bold text-gray-500 pt-1">
            <span>Pagado</span><span>Gs {formatGs(totalPagado)}</span>
          </div>
          {vuelto > 0 ? (
            <div className="flex justify-between text-sm font-black text-blue-600">
              <span>Vuelto</span><span>Gs {formatGs(vuelto)}</span>
            </div>
          ) : subtotal > 0 && totalPagado < total && (
            <div className="flex justify-between text-xs font-bold text-red-500">
              <span>Restante</span><span>Gs {formatGs(total - totalPagado)}</span>
            </div>
          )}
        </div>

        {/* Datos del cliente (opcional — nombre, contacto, RUC) */}
        <div className="border-t border-gray-100 pt-3">
          <button
            onClick={() => setShowClientePanel(v => !v)}
            aria-expanded={showClientePanel}
            className="w-full flex items-center justify-between text-[10px] font-black text-gray-400 uppercase tracking-widest hover:text-lila transition-colors"
          >
            <span className="flex items-center gap-1.5"><Users size={12}/> Datos del cliente (opcional)</span>
            <span>{showClientePanel ? '▲' : '▼'}</span>
          </button>
          {showClientePanel && (
            <div className="mt-3 space-y-2">
              <div className="relative">
                <input
                  type="text" placeholder="Nombre del cliente"
                  value={clienteNombre}
                  onChange={e => { setClienteNombre(e.target.value); setShowSugerenciasCliente(true); }}
                  onFocus={() => setShowSugerenciasCliente(true)}
                  onBlur={() => { setShowSugerenciasCliente(false); persistMesaState(); }}
                  autoComplete="off"
                  className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm font-medium focus:border-lila outline-none bg-white"
                />
                {showSugerenciasCliente && sugerenciasCliente.length > 0 && (
                  <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden">
                    {sugerenciasCliente.map((c) => (
                      <button
                        key={c._id}
                        type="button"
                        onMouseDown={(e) => { e.preventDefault(); seleccionarCliente(c); }}
                        className="w-full text-left px-3 py-2 hover:bg-lila-suave transition-colors flex items-center justify-between gap-2"
                      >
                        <span className="font-bold text-sm text-gray-700 truncate">{c.nombre}</span>
                        {c.telefono && <span className="text-xs text-gray-400 shrink-0">{c.telefono}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <input
                type="text" placeholder="Teléfono / Contacto"
                value={clienteContacto} onChange={e => setClienteContacto(e.target.value)}
                onBlur={() => persistMesaState()}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm font-medium focus:border-lila outline-none bg-white"
              />
              <input
                type="text" placeholder="RUC (para factura)"
                value={clienteRuc} onChange={e => setClienteRuc(e.target.value)}
                onBlur={() => persistMesaState()}
                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm font-medium focus:border-lila outline-none bg-white"
              />
            </div>
          )}
        </div>

        {/* Acciones */}
        <div className="border-t border-gray-100 pt-3 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <button onClick={handleEnviarACocina} disabled={pendientes === 0} title="D — manda a cocina e imprime la comanda"
              className="btn-secondary py-2.5 font-black text-sm flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed">
              <Send size={16}/> Imprimir pedido
            </button>
            <button onClick={imprimirCuenta} disabled={filasMesa.length === 0} title="F — imprimir cuenta"
              className="btn-secondary py-2.5 font-black text-sm flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed">
              <Printer size={16}/> Imprimir cuenta
            </button>
          </div>
          {cajaAbierta === false && (
            <p role="alert" className="text-sm font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-center">
              {MENSAJE_CAJA_CERRADA}
            </p>
          )}
          <button onClick={handleEnviarAlCierre} disabled={subtotal === 0 || totalPagado < total || cajaAbierta === false}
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
            onClick={handleVolverAlGrid}
            aria-label="Volver a las mesas"
            className="h-11 px-3 sm:px-4 rounded-xl bg-lila-suave text-lila-oscuro font-black flex items-center gap-2 hover:bg-lila/20 active:scale-95 transition-all shrink-0"
          >
            <ArrowLeft size={18}/> <span className="hidden sm:inline">Mesas</span>
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-black text-gray-400 uppercase tracking-widest leading-none">
              {selectedMesa <= 20 ? 'Salón' : 'Patio'}
            </p>
            <h1 className="text-xl sm:text-2xl font-black text-gray-900 leading-tight">Mesa {selectedMesa}</h1>
          </div>
          {duration > 0 && (
            <div className={`flex items-center gap-1.5 px-3 h-9 rounded-full font-black text-sm shrink-0 ${isDelayed ? 'bg-red-500 text-white shadow-lg shadow-red-200' : 'bg-gray-100 text-gray-600'}`}>
              <Clock size={isDelayed ? 16 : 13}/> {isDelayed ? `⚠ ${duration} min` : `${duration} min`}
            </div>
          )}
        </div>

        {/* ── Acciones ── */}
        <div className="flex gap-2 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap pb-1">
          <button
            onClick={handleEnviarACocina}
            disabled={pendientes === 0}
            title="Enviar a cocina e imprimir la comanda (D)"
            className={`${accionBase} ${pendientes > 0 ? 'bg-orange-500 text-white shadow-md shadow-orange-500/20 hover:bg-orange-600' : 'bg-gray-100 text-gray-500'}`}
          >
            <ChefHat size={17}/> Enviar a cocina
            {pendientes > 0 && <span className="bg-white/25 rounded-full px-2 py-0.5 text-xs">{pendientes}</span>}
            <kbd className="hidden lg:inline text-[10px] font-black border rounded px-1.5 py-0.5 border-current opacity-60">D</kbd>
          </button>
          <button
            onClick={() => setPanel('pedidos')}
            title="Ver pedidos (P)"
            className={`${accionBase} hidden lg:flex bg-white border-2 border-gray-100 text-gray-700 hover:border-lila/40`}
          >
            <ClipboardList size={17}/> Pedidos
            {unidadesMesa > 0 && <span className="bg-lila text-white rounded-full px-2 py-0.5 text-xs">{unidadesMesa}</span>}
            <kbd className="text-[10px] font-black text-gray-400 border border-gray-200 rounded px-1.5 py-0.5">P</kbd>
          </button>
          <button
            onClick={() => setPanel('clientes')}
            title="Cuenta dividida (C)"
            className={`${accionBase} ${cuentaSeparada ? 'bg-lila-suave text-lila-oscuro border-2 border-lila/30' : 'bg-white border-2 border-gray-100 text-gray-700 hover:border-lila/40'}`}
          >
            <Users size={17}/> {cuentaSeparada ? `Clientes${clientes.length ? ` (${clientes.length})` : ''}` : 'Dividir cuenta'}
            <kbd className="hidden lg:inline text-[10px] font-black text-gray-400 border border-gray-200 rounded px-1.5 py-0.5">C</kbd>
          </button>
          {permisos.canViewAccountSummary && (
            <button onClick={imprimirCuenta} className={`${accionBase} bg-white border-2 border-gray-100 text-gray-700 hover:border-lila/40`} title="Imprimir cuenta (F)">
              <Printer size={17}/> Cuenta
              <kbd className="hidden lg:inline text-[10px] font-black border rounded px-1.5 py-0.5 text-gray-400 border-gray-200">F</kbd>
            </button>
          )}
          <button
            onClick={() => {
              const url = `${window.location.origin}/mesa/${selectedMesa}`;
              window.open(`https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(url)}`, '_blank');
            }}
            aria-label="Generar QR"
            className={`${accionBase} hidden sm:flex bg-white border-2 border-gray-100 text-gray-500 hover:border-lila/40`} title="Generar QR"
          >
            <Smartphone size={17}/>
          </button>
        </div>

        {/* ── Carga rápida ── */}
        <CargaRapida
          menuItems={menuItems}
          agregadosItems={agregadosItems}
          onCargar={handleCargarSeleccion}
          onAtajoCuenta={permisos.canViewAccountSummary ? imprimirCuenta : undefined}
          onAtajoPedido={handleEnviarACocina}
          onAtajoVerPedidos={() => setPanel(p => p === 'pedidos' ? null : 'pedidos')}
          onAtajoClientes={() => setPanel(p => p === 'clientes' ? null : 'clientes')}
          lateral={permisos.canViewAccountSummary ? resumenCuenta : null}
          bloqueo={bloqueoCarga}
          destino={clienteActivo?.nombre || null}
          encabezado={usarClientes ? (
            <div className="flex items-center gap-2 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 pb-1">
              <span className="text-[11px] font-black text-gray-400 uppercase tracking-widest shrink-0">Cargar a</span>
              {clientes.map(c => (
                <button
                  key={c.id}
                  onClick={() => setClienteSeleccionado(prev => prev === c.id ? null : c.id)}
                  aria-pressed={clienteSeleccionado === c.id}
                  className={`h-10 px-4 rounded-xl text-sm font-black border-2 shrink-0 transition-all active:scale-95 ${
                    clienteSeleccionado === c.id ? 'bg-lila text-white border-lila shadow-md' : 'bg-white text-gray-600 border-gray-200 hover:border-lila/50'
                  }`}
                >
                  {c.nombre}
                </button>
              ))}
              <button onClick={() => setPanel('clientes')} className="h-10 px-3 rounded-xl text-sm font-black text-lila-oscuro hover:bg-lila-suave flex items-center gap-1 shrink-0">
                <Plus size={15}/> Cliente
              </button>
            </div>
          ) : null}
          accionesMovil={
            <button
              onClick={() => setPanel('pedidos')}
              aria-label={`Ver pedidos (${unidadesMesa})`}
              className="relative h-14 px-4 rounded-2xl border-2 border-gray-200 bg-white text-gray-700 font-black text-xs flex flex-col items-center justify-center gap-0.5 active:scale-95 shrink-0"
            >
              <ClipboardList size={20}/> Pedidos
              {unidadesMesa > 0 && (
                <span className="absolute -top-2 -right-2 min-w-[24px] h-6 px-1.5 rounded-full bg-lila text-white text-xs font-black flex items-center justify-center shadow">
                  {unidadesMesa}
                </span>
              )}
            </button>
          }
        />

        {/* ── Panel: pedidos cargados ── */}
        <PanelLateral
          abierto={panel === 'pedidos'}
          onCerrar={() => setPanel(null)}
          titulo={`Pedidos · Mesa ${selectedMesa}`}
          subtitulo={`${unidadesMesa} item${unidadesMesa !== 1 ? 's' : ''} cargado${unidadesMesa !== 1 ? 's' : ''}`}
          ancho="lg"
          pie={
            <div className="space-y-2">
              {filasMesa.length > 0 && (
                <div className="flex justify-between items-baseline px-1">
                  <span className="text-sm font-bold text-gray-500">Total</span>
                  <span className="text-lg font-black text-lila-oscuro">Gs {formatGs(total)}</span>
                </div>
              )}
              <button
                onClick={handleEnviarACocina}
                disabled={pendientes === 0}
                className="w-full h-12 rounded-2xl bg-orange-500 hover:bg-orange-600 text-white font-black flex items-center justify-center gap-2 shadow-md disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98]"
              >
                <Send size={18}/> Enviar a cocina e imprimir{pendientes > 0 ? ` (${pendientes})` : ''}
              </button>
              <button
                onClick={handleMarcarEntregado}
                disabled={!hayParaEntregar}
                className="w-full h-12 rounded-2xl border-2 border-gray-200 font-black text-sm text-gray-700 flex items-center justify-center gap-2 hover:border-lila disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <CheckCircle size={17}/> Marcar entregado
              </button>
            </div>
          }
        >
          <ListaPedidos
            filas={filasMesa}
            clientes={usarClientes ? clientes : []}
            mostrarPrecios
            puedeEliminar={item => puedeEliminarFila(permisos, item)}
            onEliminar={handleRemoveItem}
          />
        </PanelLateral>

        {/* ── Panel: cuenta separada / clientes ── */}
        <PanelLateral
          abierto={panel === 'clientes'}
          onCerrar={() => setPanel(null)}
          titulo="Cuenta separada"
          subtitulo={`Mesa ${selectedMesa}`}
          pie={
            <button onClick={() => setPanel(null)} className="w-full h-12 rounded-2xl bg-lila text-white font-black active:scale-[0.98]">
              Listo
            </button>
          }
        >
          <div className="p-4 sm:p-5 space-y-5">
            <button
              onClick={handleToggleCuentaSeparada}
              role="switch" aria-checked={cuentaSeparada}
              className={`w-full h-14 px-4 rounded-2xl flex items-center justify-between font-black transition-colors ${
                cuentaSeparada ? 'bg-lila text-white' : 'bg-lila-suave text-lila-oscuro hover:bg-lila/10'
              }`}
            >
              <span className="flex items-center gap-2"><Users size={18}/> Separar la cuenta por cliente</span>
              <span className={`relative w-12 h-7 rounded-full transition-colors ${cuentaSeparada ? 'bg-white/30' : 'bg-gray-200'}`}>
                <span className={`absolute top-1 w-5 h-5 rounded-full bg-white shadow transition-all ${cuentaSeparada ? 'left-6' : 'left-1'}`}/>
              </span>
            </button>

            {cuentaSeparada && (
              <>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Nombre del cliente..."
                    value={nuevoClienteNombre}
                    onChange={e => setNuevoClienteNombre(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleAgregarCliente()}
                    className="flex-1 h-12 border-2 border-gray-100 rounded-xl px-3 font-semibold outline-none focus:border-lila"
                  />
                  <button onClick={handleAgregarCliente} disabled={!nuevoClienteNombre.trim()} aria-label="Agregar cliente"
                    className="w-12 h-12 rounded-xl bg-lila text-white flex items-center justify-center disabled:opacity-40">
                    <Plus size={20}/>
                  </button>
                </div>

                {clientes.length === 0 ? (
                  <p className="text-sm text-gray-400 text-center py-4">Agregá clientes para separar la cuenta</p>
                ) : (
                  <div className="space-y-2">
                    <p className="text-[11px] font-black text-gray-400 uppercase tracking-widest">Cargar próximos productos a</p>
                    <div className="flex flex-wrap gap-2">
                      {clientes.map(c => (
                        <div key={c.id} className={`flex items-center rounded-xl border-2 overflow-hidden ${clienteSeleccionado === c.id ? 'border-lila bg-lila text-white' : 'border-gray-200 bg-white text-gray-700'}`}>
                          <button onClick={() => setClienteSeleccionado(prev => prev === c.id ? null : c.id)} className="h-10 pl-4 pr-2 font-black text-sm">
                            {c.nombre}
                          </button>
                          <button onClick={() => handleQuitarCliente(c.id)} aria-label={`Quitar a ${c.nombre}`}
                            className={`h-10 w-9 flex items-center justify-center ${clienteSeleccionado === c.id ? 'text-white/70 hover:text-white' : 'text-red-300 hover:text-red-500'}`}>
                            <X size={15}/>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Asignar ítems ya cargados que todavía no tienen cliente */}
                {clientes.length > 0 && filasMesa.some((f: any) => !f.clienteId) && (
                  <div className="space-y-2 pt-2 border-t border-gray-100">
                    <p className="text-[11px] font-black text-gray-400 uppercase tracking-widest pt-3">Asignar lo ya cargado</p>
                    {(filasMesa as any[]).filter((f: any) => !f.clienteId).map((item: any) => (
                      <div key={item.id}>
                        <button
                          onClick={() => { setItemAsignando(prev => prev === item.id ? null : item.id); setCantAsignacion(item.cantidad); }}
                          className={`w-full min-h-12 flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-sm border-2 text-left transition-all ${
                            itemAsignando === item.id ? 'border-lila bg-lila-suave' : 'border-gray-100 bg-gray-50 hover:border-lila/40'
                          }`}
                        >
                          <span className="font-bold text-gray-700 break-words">{item.cantidad}× {item.producto}</span>
                          <span className="text-[11px] text-gray-400 shrink-0">sin cliente</span>
                        </button>
                        {itemAsignando === item.id && (
                          <div className="mt-1.5 p-3 bg-lila-suave rounded-xl space-y-2.5">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-black text-lila-oscuro mr-auto">¿Cuántos?</span>
                              <button onClick={() => setCantAsignacion(c => Math.max(1, c - 1))} aria-label="Restar"
                                className="w-10 h-10 rounded-xl bg-white border border-gray-200 font-black text-lila flex items-center justify-center">−</button>
                              <span className="w-8 text-center font-black text-gray-800">{cantAsignacion}</span>
                              <button onClick={() => setCantAsignacion(c => Math.min(item.cantidad, c + 1))} aria-label="Sumar"
                                className="w-10 h-10 rounded-xl bg-white border border-gray-200 font-black text-lila flex items-center justify-center">+</button>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {clientes.map(c => (
                                <button key={c.id}
                                  onClick={() => handleAsignarItemACliente(item.id, c.id, cantAsignacion)}
                                  className="h-10 px-3 bg-lila text-white text-sm font-black rounded-xl hover:bg-lila-oscuro transition-colors">
                                  → {c.nombre}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </PanelLateral>

        {/* Modal Split */}
        <AnimatePresence>
          {showSplitModal && (
            <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}
                className="card max-w-2xl w-full p-6 space-y-5"
              >
                <div className="flex justify-between items-center border-b pb-4">
                  <h3 className="text-xl font-black text-lila-oscuro flex items-center gap-2"><Split size={22}/> Cuentas Separadas</h3>
                  <button onClick={() => setShowSplitModal(false)} className="text-gray-400 hover:text-gray-600"><X size={22}/></button>
                </div>
                <p className="text-sm text-gray-500 font-bold uppercase tracking-widest">Seleccioná los items para pagar por separado:</p>
                <div className="space-y-2 max-h-[400px] overflow-auto pr-2 custom-scrollbar">
                  {mesaActual?.filas.map((item) => (
                    <button key={item.id}
                      onClick={() => setSelectedForSplit(prev => prev.includes(item.id) ? prev.filter(id => id !== item.id) : [...prev, item.id])}
                      className={`w-full flex justify-between items-center p-4 rounded-2xl border-2 transition-all ${selectedForSplit.includes(item.id) ? 'bg-lila-suave border-lila text-lila-oscuro' : 'bg-white border-gray-100 hover:border-gray-200'}`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-5 h-5 rounded-lg border-2 flex items-center justify-center ${selectedForSplit.includes(item.id) ? 'bg-lila border-lila text-white' : 'border-gray-300'}`}>
                          {selectedForSplit.includes(item.id) && <CheckCircle size={12}/>}
                        </div>
                        <div className="text-left">
                          <p className="font-black text-sm">{item.cantidad}× {item.producto}</p>
                          <p className="text-[10px] opacity-60">{item.agregados?.join(', ') || 'Sin agregados'}</p>
                        </div>
                      </div>
                      <p className="font-black text-sm">Gs {formatGs((item as any).precioUnit * item.cantidad)}</p>
                    </button>
                  ))}
                </div>
                <div className="pt-4 border-t flex flex-col sm:flex-row justify-between items-center gap-4">
                  <div className="text-center sm:text-left">
                    <p className="text-xs font-black text-gray-400 uppercase tracking-widest">Total Seleccionado</p>
                    <p className="text-3xl font-black text-lila-oscuro">
                      Gs {formatGs(calcSubtotal(mesaActual?.filas.filter(f => selectedForSplit.includes(f.id)) || []))}
                    </p>
                  </div>
                  <button onClick={handleSplitAccount} disabled={selectedForSplit.length === 0}
                    className="btn-primary w-full sm:w-auto px-8 py-3.5 disabled:opacity-50 disabled:grayscale">
                    Pagar Seleccionados
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════
  // GRID DE MESAS
  // ═══════════════════════════════════════════════════════════
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-white rounded-2xl px-4 py-3 shadow-sm border border-gray-100">
        <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Referencia</span>
        <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded-full bg-purple-500"/><span className="text-xs font-bold text-gray-600">Pedido cargado</span></div>
        <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded-full bg-yellow-400"/><span className="text-xs font-bold text-gray-600">En cocina</span></div>
        <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded-full bg-green-500"/><span className="text-xs font-bold text-gray-600">Listo</span></div>
        <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded-full bg-blue-500"/><span className="text-xs font-bold text-gray-600">Entregado</span></div>
        <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded-full bg-white border border-gray-300"/><span className="text-xs font-bold text-gray-600">Vacía</span></div>
      </div>
      <div className="space-y-4">
        <h3 className="text-lg font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
          <div className="w-8 h-1 bg-lila rounded-full"/> Salón (1-20)
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-10 gap-3 sm:gap-4">
          {mesas.filter(m => m.numero <= 20).map((mesa) => (
            <MesaButton key={mesa.numero} mesa={mesa} onClick={() => setSelectedMesa(mesa.numero)}
              statusColor={getMesaStatusColor(mesa)} duration={
                (() => {
                  const o = mesa.filas.filter(f => f.estado === 'Cocina' && f.enviadoAt).sort((a,b) => new Date(a.enviadoAt!).getTime() - new Date(b.enviadoAt!).getTime())[0];
                  return o ? getOrderDuration(o.enviadoAt) : 0;
                })()
              }
            />
          ))}
        </div>
      </div>
      <div className="space-y-4">
        <h3 className="text-lg font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
          <div className="w-8 h-1 bg-orange-400 rounded-full"/> Patio (21-40)
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-10 gap-3 sm:gap-4">
          {mesas.filter(m => m.numero > 20).map((mesa) => (
            <MesaButton key={mesa.numero} mesa={mesa} onClick={() => setSelectedMesa(mesa.numero)} isPatio
              statusColor={getMesaStatusColor(mesa)} duration={
                (() => {
                  const o = mesa.filas.filter(f => f.estado === 'Cocina' && f.enviadoAt).sort((a,b) => new Date(a.enviadoAt!).getTime() - new Date(b.enviadoAt!).getTime())[0];
                  return o ? Math.floor((Date.now() - new Date(o.enviadoAt!).getTime()) / 60000) : 0;
                })()
              }
            />
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Botón de mesa ──────────────────────────────────────────
function MesaButton({
  mesa, onClick, isPatio, statusColor, duration,
}: {
  mesa: Mesa; onClick: () => void; isPatio?: boolean; statusColor: string; duration: number;
}) {
  const ALERTA_MIN = 17;
  const isDelayed = duration >= ALERTA_MIN;
  return (
    <motion.button
      whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.95 }}
      onClick={onClick}
      className={`aspect-square rounded-2xl sm:rounded-3xl flex flex-col items-center justify-center gap-1 sm:gap-2 transition-all shadow-sm border-2 relative ${statusColor} ${isPatio ? 'border-dashed' : 'border-solid'}`}
    >
      <Utensils size={24} className="sm:w-8 sm:h-8"/>
      <span className="text-sm sm:text-lg font-bold">Mesa {mesa.numero}</span>
      {duration > 0 && (
        <div className={`absolute bottom-2 flex items-center gap-1 font-black px-2 py-0.5 rounded-full ${
          isDelayed
            ? 'bg-red-600 text-white text-xs shadow-lg animate-bounce'
            : 'bg-black/10 text-white/80 text-[10px]'
        }`}>
          <Clock size={isDelayed ? 12 : 10}/> {isDelayed ? `⚠${duration}m` : `${duration}m`}
        </div>
      )}
      {mesa.filas.length > 0 && (
        <div className="absolute -top-2 -right-2 bg-red-500 text-white text-[10px] font-bold px-2 py-1 rounded-full shadow-lg border-2 border-white">
          {mesa.filas.length}
        </div>
      )}
    </motion.button>
  );
}
