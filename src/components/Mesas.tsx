import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Utensils, Plus, Trash2, Send, CheckCircle, Printer, Tag,
  ChefHat, Split, DollarSign, CreditCard, Smartphone, Wallet,
  Clock, Search, ChevronDown, FileText, X, Users,
} from 'lucide-react';
import { api, socket, imprimirHTML } from '../api';
import { MenuItem, Mesa, OrderItem, Pago } from '../types';
import { MENU_ITEMS } from '../constants';

// ─── Helpers ────────────────────────────────────────────────
const formatGs = (n: number) =>
  Math.round(n).toLocaleString('es-PY').replace(/,/g, '.');

// Color del badge según estado del ítem.
// Lila → Pendiente | Amarillo → Cocina | Verde → Listo | Azul → Entregado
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
// Acumula el valor total (sumaTotal) para que el precioUnit del grupo sea el promedio
// ponderado correcto, evitando que el primer ítem (que pudo haberse guardado sin precio
// de agregados) contamine el precio de toda la fila consolidada.
const consolidarVistaFilas = (filas: any[]): any[] => {
  const map = new Map<string, any>();
  filas.forEach(fila => {
    const key = `${fila.producto}||${[...(fila.agregados || [])].sort().join(',')}||${fila.clienteId || ''}`;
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
export default function Mesas({ userRole = 'mozo' }: { userRole?: string }) {
  const [selectedMesa, setSelectedMesa] = useState<number | null>(null);
  const [mesas, setMesas]               = useState<Mesa[]>([]);
  // ✅ Inicializar con MENU_ITEMS de constants: precios siempre disponibles
  // desde el primer render, incluso antes de que cargue la API
  const [menuItems, setMenuItems]       = useState<MenuItem[]>(MENU_ITEMS);
  // Productos con categoria "Agregados" — cargados desde la DB
  const [agregadosItems, setAgregadosItems] = useState<{ nombre: string; precio: number }[]>([]);

  // Formulario nueva orden
  const [cantidad, setCantidad]           = useState(1);
  const [cantidadStr, setCantidadStr]     = useState('1');
  const [producto, setProducto]           = useState('');
  // { "Doble crema": 2, "Jalapeño": 1 } — cantidad por agregado
  const [cantAgregados, setCantAgregados] = useState<Record<string, number>>({});
  const [nota, setNota]                   = useState('');
  const [busqueda, setBusqueda]                 = useState('');
  const [busquedaAgregados, setBusquedaAgregados] = useState('');
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [showProductDropdown, setShowProductDropdown] = useState(false);
  const [showAgregadosDropdown, setShowAgregadosDropdown] = useState(false);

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

  const dropdownRef  = useRef<HTMLDivElement>(null);
  const agregRef     = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchData();
    socket.on('mesas-cambiadas', fetchMesas);
    return () => { socket.off('mesas-cambiadas', fetchMesas); };
  }, []);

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
    } else if (selectedMesa === null) {
      // Al volver al grid, reset ref para que volver a la misma mesa recargue datos
      prevMesaRef.current = null;
    }
  }, [selectedMesa]);

  // Cerrar dropdowns al hacer click fuera
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node))
        setShowProductDropdown(false);
      if (agregRef.current && !agregRef.current.contains(e.target as Node)) {
        setShowAgregadosDropdown(false);
        setBusquedaAgregados('');
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const fetchData  = () => Promise.all([fetchMesas(), fetchProducts()]);
  const fetchMesas = async () => {
    try { setMesas(await api.getMesas()); }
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
        .map((p: any) => ({ nombre: p.nombre, precio: p.precioVenta || 0 }))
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
    await api.saveMesa({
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
      clienteId,
    };
    nuevasFilas.push(subItem);

    // Update local inmediato + persistir
    setMesas(prev => prev.map(m =>
      m.numero === selectedMesa ? { ...m, filas: nuevasFilas } : m
    ));

    await api.saveMesa({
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

  // ─── Productos filtrados por búsqueda ───────────────────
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

  // ─── Helpers agregados ──────────────────────────────────────
  // Lista para guardar/mostrar: ["Doble crema x2", "Jalapeño"]
  const getAgregadosList = () =>
    Object.entries(cantAgregados)
      .filter(([, c]) => c > 0)
      .map(([nombre, cant]) => cant > 1 ? `${nombre} x${cant}` : nombre);

  // Suma los precios de los agregados seleccionados
  const getPrecioAgregados = () =>
    Object.entries(cantAgregados)
      .filter(([, c]) => c > 0)
      .reduce((sum, [nombre, cant]) => {
        const ag = agregadosItems.find(a => a.nombre === nombre);
        return sum + (ag?.precio || 0) * cant;
      }, 0);

  // ─── Agregar orden ───────────────────────────────────────
  const handleAddOrder = async () => {
    const tieneAgregados = Object.values(cantAgregados).some(c => c > 0);
    // Permite agregar solo si hay producto O hay agregados seleccionados
    if (!mesaActual || (!producto && !tieneAgregados) || selectedMesa === null) return;
    const menuItem = producto ? menuItems.find(i => i.nombre === producto) : null;
    if (producto && !menuItem) return;

    // Si está activada cuenta separada con clientes pero ninguno seleccionado, bloquear
    if (cuentaSeparada && clientes.length > 0 && !clienteSeleccionado) return;

    const targetClienteId = cuentaSeparada && clienteSeleccionado ? clienteSeleccionado : null;
    const agList  = getAgregadosList();
    const agNorm  = [...agList].sort().join('|');
    // Cuando no hay producto, el nombre del ítem es la lista de agregados
    const nombreItem = producto || agList.join(', ');

    // Calcular precio de agregados. Si la clausura tiene agregadosItems vacío
    // (carga inicial lenta o cambio concurrente de productos), recargar inline.
    let precioAgregadosCalc = getPrecioAgregados();
    const tieneAgregsSeleccionados = Object.values(cantAgregados).some(c => c > 0);
    if (tieneAgregsSeleccionados && precioAgregadosCalc === 0) {
      try {
        const data = await api.getProductos();
        const freshAgregs = data
          .filter((p: any) => p.categoria === 'Agregados' && p.activo !== false)
          .map((p: any) => ({ nombre: p.nombre, precio: p.precioVenta || 0 }));
        setAgregadosItems(freshAgregs);
        // Calcular con datos frescos (no con la clausura estale)
        precioAgregadosCalc = Object.entries(cantAgregados)
          .filter(([, c]) => c > 0)
          .reduce((sum, [nombre, cant]) => {
            const ag = freshAgregs.find((a: any) => a.nombre === nombre);
            return sum + (ag?.precio || 0) * cant;
          }, 0);
      } catch { /* si falla, quedamos con 0 */ }
    }

    // Precio = producto + suma de agregados (con cantidad)
    const precioUnit = (menuItem?.precio || 0) + precioAgregadosCalc;

    const existingIdx = mesaActual.filas.findIndex((f: any) => {
      const fAgNorm = [...(f.agregados || [])].sort().join('|');
      const sameProducto = f.producto === nombreItem && fAgNorm === agNorm;
      const sameCliente  = (f.clienteId || null) === targetClienteId;
      const isPendiente  = f.estado === 'Pendiente';
      return sameProducto && sameCliente && isPendiente;
    });

    let updatedFilas: OrderItem[];
    if (existingIdx >= 0) {
      updatedFilas = mesaActual.filas.map((f, i) =>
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
        ...(targetClienteId ? { clienteId: targetClienteId } : {}),
      };
      updatedFilas = [...mesaActual.filas, newItem];
    }

    setMesas(prev => prev.map(m =>
      m.numero === selectedMesa ? { ...m, filas: updatedFilas } : m
    ));

    setCantidad(1);
    setCantidadStr('1');
    setProducto('');
    setCantAgregados({});
    setNota('');
    setBusqueda('');

    try {
      await api.saveMesa({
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
    const updatedFilas = mesaActual.filas.filter(f => f.id !== id);

    // ✅ Actualizar estado local inmediatamente
    setMesas(prev => prev.map(m =>
      m.numero === selectedMesa ? { ...m, filas: updatedFilas } : m
    ));

    try {
      await api.saveMesa({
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

  // ─── Enviar a cocina ─────────────────────────────────────
  // Solo manda los items en estado 'Pendiente'.
  // El backend mergea con el pedido activo si ya existe.
  const handleEnviarACocina = async () => {
    if (!mesaActual || selectedMesa === null) return;
    const pendientes = mesaActual.filas.filter(f => f.estado === 'Pendiente');
    if (pendientes.length === 0) return;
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
      const now = new Date().toISOString();
      const updatedFilas = mesaActual.filas.map(f =>
        f.estado === 'Pendiente' ? { ...f, estado: 'Cocina' as const, enviadoAt: now } : f
      );

      // Update local inmediato + persistir
      setMesas(prev => prev.map(m =>
        m.numero === selectedMesa ? { ...m, filas: updatedFilas } : m
      ));

      await api.saveMesa({
        numero:    selectedMesa,
        filas:     updatedFilas,
        pagos:     pagos,
        usuario:   'Admin',
        descuento: descuentoValor,
        clientes:  cuentaSeparada ? clientes : [],
      });
    } catch (err) { console.error(err); }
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

      await api.saveMesa({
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
  const imprimirPedido = async () => {
    if (!mesaActual) return;
    const hora = new Date().toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });
    const pendientes = mesaActual.filas.filter(f => f.estado === 'Pendiente');
    if (!pendientes.length) return;

    const renderItem = (item: OrderItem) => `
      <div class="item">
        <div class="row">
          <span class="cant">${item.cantidad}x</span>
          <span class="prod">${item.producto}</span>
        </div>
        ${item.agregados?.length ? item.agregados.map((agr: string) => `<div class="agr">+ ${agr}</div>`).join('') : ''}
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

    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<style>
  *{margin:0;padding:0;box-sizing:border-box;}
  body{font-family:Arial,sans-serif;width:80mm;margin:0;padding:6px 0;}
  .titulo{font-size:15px;font-weight:900;text-align:center;text-transform:uppercase;
          border-bottom:2px solid #000;padding-bottom:4px;margin-bottom:3px;}
  .hora{text-align:center;font-size:10px;color:#555;margin-bottom:8px;}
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
  <div class="hora">🕐 ${hora}</div>
  ${itemsHTML}
  ${notasHTML}
</body></html>`;

    await imprimirHTML(html);

    const now = new Date().toISOString();
    const updatedFilas = mesaActual.filas.map(f =>
      f.estado === 'Pendiente' ? { ...f, estado: 'Cocina' as const, enviadoAt: now } : f
    );
    setMesas(prev => prev.map(m =>
      m.numero === selectedMesa ? { ...m, filas: updatedFilas } : m
    ));
    await api.saveMesa({
      numero:    selectedMesa!,
      filas:     updatedFilas,
      pagos:     pagos,
      usuario:   'Admin',
      descuento: descuentoValor,
      clientes:  cuentaSeparada ? clientes : [],
    });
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

  // Parsea "Nombre x2" o "Nombre" y suma precios desde agregadosItems.
  const calcPrecioAgregados = (agregados: string[]) =>
    (agregados || []).reduce((sum, agStr) => {
      const m = String(agStr).match(/^(.+?)\s+x(\d+)$/i);
      const nombre = m ? m[1].trim() : agStr.trim();
      const cant   = m ? parseInt(m[2], 10) : 1;
      const ag     = agregadosItems.find(a => a.nombre === nombre);
      return sum + (ag?.precio || 0) * cant;
    }, 0);

  const calcSubtotal = (items: OrderItem[]) =>
    items.reduce((acc, item) => {
      const precioGuardado = Number(
        (item as any).precioUnit     ||
        (item as any).precioUnitario ||
        (item as any).precioVenta    ||
        0
      );
      const precioBase   = menuItems.find(m => m.nombre === item.producto)?.precio || 0;
      const precioAgregs = calcPrecioAgregados((item as any).agregados || []);
      // Si el precio guardado es mayor que el precio base, confiar en él (ya incluye agregados).
      // Si es igual o menor, el ítem fue guardado sin el precio de los agregados → reconstruir.
      const precio = (precioGuardado > 0 && precioGuardado > precioBase)
        ? precioGuardado
        : (precioBase + precioAgregs);
      return acc + precio * (item.cantidad || 0);
    }, 0);

  const subtotal  = mesaActual ? calcSubtotal(mesaActual.filas) : 0;
  const descuento = Math.max(0, descuentoValor);
  const total     = Math.max(0, subtotal - descuento);

  // ─── Cerrar mesa ─────────────────────────────────────────
  const handleEnviarAlCierre = async () => {
    if (!mesaActual || selectedMesa === null || subtotal === 0 || totalPagado < total) return;
    try {
      const ahora = new Date().toISOString();

      // ── 1. Obtener config de costos para el snapshot ──────
      const cfg = await api.getConfigCostos().catch(() => ({ pctFijo: 17, pctOperativo: 13, pctManoObra: 20 }));
      const pctFijo      = (cfg.pctFijo      ?? 17) / 100;
      const pctOperativo = (cfg.pctOperativo ?? 13) / 100;
      const pctManoObra  = (cfg.pctManoObra  ?? 20) / 100;

      // ── 2. Construir líneas del ticket (snapshot) ─────────
      const lineas = mesaActual.filas.map((item: any) => {
        // Precio de venta: usar precioUnit guardado en la fila (el real al momento de vender)
        // Fallback a menuItems si no está guardado
        const precioBase_snap     = menuItems.find(m => m.nombre === item.producto)?.precio || 0;
        const precioAgregs_snap   = calcPrecioAgregados(item.agregados || []);
        const precioGuardado_snap = Number(item.precioUnit || item.precioVenta || 0);
        const precioVentaUnitario = (precioGuardado_snap > 0 && precioGuardado_snap > precioBase_snap)
          ? precioGuardado_snap
          : (precioBase_snap + precioAgregs_snap) || precioGuardado_snap;

        // Costo de insumos: viene guardado en el producto de menuItems (ya actualizado por CPP)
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

      // ── 3. Crear Ticket (snapshot inmutable) ──────────────
      await api.crearTicket({
        canal:       'mesa',
        referencia:  selectedMesa,
        usuario:     mesaActual.usuario || 'Admin',
        abiertaEn:   (mesaActual as any).abiertaEn || null,
        cerradaEn:   ahora,
        lineas,
        pagos,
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

      // ── 4. Enviar a caja (mantiene compatibilidad con historial viejo) ──
      const mesaConPagos = { ...mesaActual, pagos };
      await api.closeMesaToCaja(mesaConPagos);

      // ── 5. Limpiar mesa en DB ─────────────────────────────
      await api.saveMesa({
        numero:  selectedMesa,
        filas:   [],
        pagos:   [],
        usuario: '',
      });
      await api.closeMesa(selectedMesa);

      // ── 6. Reset estado local ─────────────────────────────
      setSelectedMesa(null);
      setPagos([]);
      setDescuentoDisplay('');
      setDescuentoValor(0);
      setMontoPagoDisplay('');
      setMontoPagoValor(0);
      setMetodoPago('Efectivo');
      setCantidad(1);
      setCantidadStr('1');
      setProducto('');
      setCantAgregados({});
      setNota('');
      setCuentaSeparada(false);
      setClientes([]);
      setClienteSeleccionado(null);
      setItemAsignando(null);
      setCantAsignacion(1);
      setBusqueda('');
      // ── Reset datos del cliente ────────────────────────
      setClienteNombre(''); setClienteContacto(''); setClienteRuc('');
      setShowClientePanel(false);

      await fetchMesas();
    } catch (err) { console.error(err); }
  };

  // ─── Split ───────────────────────────────────────────────
  const handleSplitAccount = async () => {
    if (!mesaActual || selectedMesa === null || selectedForSplit.length === 0) return;
    try {
      await api.saveMesa({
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
            ${item.agregados?.length ? `<br/><small style="color:#888">+ ${item.agregados.join(', ')}</small>` : ''}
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
    * { margin:0; padding:0; box-sizing:border-box; }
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
  useEffect(() => {
    if (!mesaActual || selectedMesa === null) return;

    const handleShortcut = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      const isTyping =
        tagName === 'input' ||
        tagName === 'textarea' ||
        tagName === 'select' ||
        Boolean(target?.isContentEditable);

      if (isTyping || event.ctrlKey || event.metaKey || event.altKey) return;

      const key = event.key.toLowerCase();
      if (key === 'c') {
        event.preventDefault();
        imprimirCuenta();
      }
      if (key === 'r') {
        event.preventDefault();
        imprimirPedido();
      }
    };

    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [mesaActual, selectedMesa, imprimirCuenta, imprimirPedido]);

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
  const handleVolverAlGrid = async () => {
    if (selectedMesa !== null && mesaActual) {
      try {
        await api.saveMesa({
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
        });
      } catch (err) { console.error(err); }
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

    return (
      <div className="space-y-4 sm:space-y-6">
        {/* Barra superior */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <button
            onClick={handleVolverAlGrid}
            className="btn-secondary flex items-center justify-center gap-2 w-full sm:w-auto"
          >
            ← Volver al Grid
          </button>
          <div className="flex items-center gap-3 justify-center sm:justify-end flex-wrap">
            {duration > 0 && (
              <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full font-black text-sm ${isDelayed ? 'bg-red-500 text-white shadow-lg shadow-red-200' : 'bg-gray-100 text-gray-600'}`}>
                <Clock size={isDelayed ? 16 : 13}/> {isDelayed ? `⚠ ${duration} MIN` : `${duration} min`}
              </div>
            )}
            <span className="text-sm font-black text-gray-500 uppercase tracking-wider">
              {selectedMesa <= 20 ? 'Salón' : 'Patio'} — Mesa {selectedMesa}
            </span>
            <div className={`w-3 h-3 rounded-full ${mesaActual?.estado === 'abierta' ? 'bg-green-500' : 'bg-gray-300'}`}/>
            <div className="flex gap-1.5">
              <button
                onClick={() => {
                  const url = `${window.location.origin}/mesa/${selectedMesa}`;
                  window.open(`https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(url)}`, '_blank');
                }}
                className="p-2 bg-gray-100 rounded-xl text-gray-600 hover:bg-lila hover:text-white transition-all" title="Generar QR">
                <Smartphone size={18}/>
              </button>
              <button
                onClick={handleEnviarACocina}
                className="p-2 bg-orange-100 rounded-xl text-orange-600 hover:bg-orange-500 hover:text-white transition-all" title="Enviar a cocina">
                <ChefHat size={18}/>
              </button>
              <button onClick={imprimirCuenta} className="p-2 bg-gray-100 rounded-xl text-gray-600 hover:bg-lila hover:text-white transition-all" title="Imprimir cuenta">
                <Printer size={18}/>
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          {/* ─────────────────────────────────────── */}
          {/* COL IZQUIERDA: formulario + pedidos     */}
          {/* ─────────────────────────────────────── */}
          <div className="xl:col-span-2 space-y-5">

            {/* ══ FORMULARIO NUEVA ORDEN ══════════════ */}
            <div className="card p-0 overflow-hidden">
              {/* Header del formulario */}
              <div className="bg-lila-oscuro px-5 py-3 flex items-center justify-between">
                <h2 className="text-base font-black text-white flex items-center gap-2">
                  <Plus size={18}/> Nueva Orden — Mesa {selectedMesa}
                </h2>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-white/70 font-bold">
                    💰 Total: Gs {formatGs(subtotal)}
                  </span>
                  <button
                    onClick={handleEnviarACocina}
                    className="flex items-center gap-1.5 bg-yellow-400 hover:bg-yellow-300 text-gray-900 px-3 py-1.5 rounded-xl font-black text-xs transition-all active:scale-95"
                  >
                    <ChefHat size={15}/> Enviar a cocina
                  </button>
                </div>
              </div>

              {/* ── Grid de inputs (imagen referencia) ── */}
              <div className="p-4 sm:p-5 space-y-3">
                {/* Encabezados de columna */}
                <div className="hidden sm:grid grid-cols-[80px_1fr_80px_1fr] gap-3">
                  {['Cant.','Consumisión','Cant. Agreg.','Agregados'].map(h => (
                    <p key={h} className="text-[10px] font-black text-gray-400 uppercase tracking-widest px-1">{h}</p>
                  ))}
                </div>

                {/* Row de inputs */}
                <div className="grid grid-cols-1 sm:grid-cols-[80px_1fr_80px_1fr] gap-3 items-start">

                  {/* Cant. */}
                  <div>
                    <label className="sm:hidden block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Cant.</label>
                    <input
                      type="text" inputMode="numeric" value={cantidadStr}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const v = e.target.value.replace(/\D/g, '');
                        setCantidadStr(v);
                        setCantidad(v ? Math.max(1, parseInt(v)) : 1);
                      }}
                      onBlur={() => setCantidadStr(String(Math.max(1, cantidad)))}
                      className="w-full border-2 border-gray-200 rounded-xl px-3 py-2.5 text-center font-black text-gray-800 focus:border-lila outline-none"
                    />
                  </div>

                  {/* Consumisión con búsqueda + acordeón */}
                  <div className="relative" ref={dropdownRef}>
                    <label className="sm:hidden block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Consumisión</label>
                    <button
                      onClick={() => { setShowProductDropdown(v => !v); if (!showProductDropdown) setBusqueda(''); }}
                      className={`w-full border-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold flex items-center justify-between transition-colors ${producto ? 'border-lila bg-lila-suave text-lila-oscuro' : 'border-gray-200 text-gray-400 bg-white'}`}
                    >
                      <span className="truncate">{producto || 'Seleccionar consumisión'}</span>
                      <ChevronDown size={16} className={`shrink-0 transition-transform ${showProductDropdown ? 'rotate-180' : ''}`}/>
                    </button>
                    <AnimatePresence>
                      {showProductDropdown && (
                        <motion.div
                          initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
                          className="absolute z-30 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-2xl shadow-xl overflow-hidden"
                        >
                          {/* Búsqueda */}
                          <div className="p-2 border-b border-gray-100">
                            <div className="relative">
                              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
                              <input
                                type="text" placeholder="Buscar producto..." value={busqueda}
                                onChange={(e) => { setBusqueda(e.target.value); setExpandedCategory(null); }}
                                className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 rounded-xl outline-none focus:border-lila"
                                autoFocus
                              />
                            </div>
                          </div>
                          {/* Lista */}
                          <div className="max-h-64 overflow-y-auto custom-scrollbar">
                            {Object.keys(groupedFiltered).length === 0 ? (
                              <p className="text-sm text-gray-400 text-center py-6 italic">Sin resultados</p>
                            ) : Object.entries(groupedFiltered).map(([cat, items]) => (
                              <div key={cat}>
                                <button
                                  onClick={() => setExpandedCategory(expandedCategory === cat ? null : cat)}
                                  className="w-full flex items-center justify-between px-4 py-2.5 bg-gray-50 hover:bg-gray-100 transition-colors border-b border-gray-100"
                                >
                                  <span className="font-bold text-gray-700 text-sm">{cat}</span>
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs text-gray-400">{items.length}</span>
                                    <ChevronDown size={14} className={`text-gray-400 transition-transform ${expandedCategory === cat || busqueda ? 'rotate-180' : ''}`}/>
                                  </div>
                                </button>
                                {(expandedCategory === cat || busqueda !== '') && (
                                  <div>
                                    {items.map(item => (
                                      <button
                                        key={item.nombre}
                                        onClick={() => { setProducto(item.nombre); setShowProductDropdown(false); setBusqueda(''); }}
                                        className={`w-full text-left px-5 py-2 text-sm transition-all flex justify-between items-center ${
                                          producto === item.nombre ? 'bg-lila text-white' : 'hover:bg-lila-suave text-gray-600 hover:text-lila-oscuro'
                                        }`}
                                      >
                                        <span>{item.nombre}</span>
                                        <span className="font-bold text-xs opacity-70">Gs {formatGs(item.precio)}</span>
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* Cant. Agr. */}
                  <div>
                    <label className="sm:hidden block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Cant. Agreg.</label>
                    <div className="w-full border-2 border-gray-100 rounded-xl px-3 py-2.5 text-center font-black text-gray-500 bg-gray-50 select-none">
                      {Object.values(cantAgregados).filter(c => c > 0).reduce((a, b) => a + b, 0)}
                    </div>
                  </div>

                  {/* Agregados multi-select con cantidad */}
                  <div className="relative" ref={agregRef}>
                    <label className="sm:hidden block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Agregados</label>
                    <button
                      onClick={() => { setShowAgregadosDropdown(v => !v); setBusquedaAgregados(''); }}
                      className={`w-full border-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold flex items-center justify-between transition-colors ${Object.values(cantAgregados).some(c=>c>0) ? 'border-lila bg-lila-suave text-lila-oscuro' : 'border-gray-200 text-gray-400 bg-white'}`}
                    >
                      <span className="truncate">
                        {!Object.values(cantAgregados).some(c=>c>0) ? 'Seleccionar' : getAgregadosList().join(', ')}
                      </span>
                      <ChevronDown size={16} className={`shrink-0 transition-transform ${showAgregadosDropdown ? 'rotate-180' : ''}`}/>
                    </button>
                    <AnimatePresence>
                      {showAgregadosDropdown && (
                        <motion.div
                          initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
                          className="absolute z-30 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-2xl shadow-xl overflow-hidden"
                        >
                          <div className="p-2 border-b border-gray-100 space-y-1.5">
                            <div className="relative">
                              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"/>
                              <input
                                type="text" placeholder="Buscar agregado..." value={busquedaAgregados}
                                onChange={(e) => setBusquedaAgregados(e.target.value)}
                                className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 rounded-xl outline-none focus:border-lila"
                                autoFocus
                              />
                            </div>
                            {Object.values(cantAgregados).some(c=>c>0) && (
                              <button onClick={() => setCantAgregados({})} className="w-full text-[10px] text-red-400 font-bold hover:text-red-600 text-right px-1">Limpiar selección</button>
                            )}
                          </div>
                          <div className="max-h-52 overflow-y-auto custom-scrollbar p-1">
                            {agregadosFiltrados.length === 0 && (
                              <p className="text-xs text-gray-400 italic text-center py-4">Sin resultados</p>
                            )}
                            {agregadosFiltrados.map(ag => {
                              const cant = cantAgregados[ag.nombre] || 0;
                              return (
                                <div key={ag.nombre} className={`flex items-center justify-between px-4 py-2 rounded-xl gap-2 ${cant > 0 ? 'bg-lila/10' : 'hover:bg-gray-50'}`}>
                                  <div className="flex-1 min-w-0">
                                    <p className={`text-sm font-semibold truncate ${cant > 0 ? 'text-lila-oscuro' : 'text-gray-700'}`}>{ag.nombre}</p>
                                    <p className="text-[10px] text-gray-400">Gs {formatGs(ag.precio)} c/u</p>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      onClick={() => setCantAgregados(prev => ({ ...prev, [ag.nombre]: Math.max(0, (prev[ag.nombre]||0) - 1) }))}
                                      className="w-6 h-6 rounded-full bg-gray-200 hover:bg-red-100 text-gray-700 font-black text-sm flex items-center justify-center transition-colors"
                                    >−</button>
                                    <span className={`w-5 text-center font-black text-sm ${cant > 0 ? 'text-lila-oscuro' : 'text-gray-400'}`}>{cant}</span>
                                    <button
                                      onClick={() => setCantAgregados(prev => ({ ...prev, [ag.nombre]: (prev[ag.nombre]||0) + 1 }))}
                                      className="w-6 h-6 rounded-full bg-lila hover:bg-lila-oscuro text-white font-black text-sm flex items-center justify-center transition-colors"
                                    >+</button>
                                    {cant > 0 && <span className="text-[10px] font-bold text-lila-oscuro w-14 text-right">Gs {formatGs(ag.precio * cant)}</span>}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>

                {/* Nota del pedido */}
                <div className="space-y-1">
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest flex items-center gap-1">
                    <FileText size={11}/> Nota para cocina (se imprime con el pedido)
                  </label>
                  <input
                    type="text"
                    value={nota}
                    onChange={(e) => setNota(e.target.value)}
                    placeholder="Ej: sin sal, bien cocido, alérgico a..."
                    className="w-full border-2 border-gray-100 rounded-xl px-3 py-2.5 text-sm text-gray-700 font-medium focus:border-lila outline-none placeholder:text-gray-300"
                  />
                </div>

                {/* ── CUENTA SEPARADA ─────────────────────── */}
                <div className="border border-lila/30 rounded-2xl overflow-hidden">
                  <button
                    onClick={handleToggleCuentaSeparada}
                    className={`w-full flex items-center justify-between px-4 py-2.5 text-sm font-bold transition-colors ${
                      cuentaSeparada ? 'bg-lila text-white' : 'bg-lila-suave text-lila-oscuro hover:bg-lila/10'
                    }`}
                  >
                    <span className="flex items-center gap-2"><Users size={14}/> Cuenta separada</span>
                    <span className="text-[11px] font-black opacity-70">{cuentaSeparada ? 'ON' : 'OFF'}</span>
                  </button>

                  {cuentaSeparada && (
                    <div className="p-3 space-y-3 bg-white">
                      {/* Input nuevo cliente */}
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="Nombre del cliente..."
                          value={nuevoClienteNombre}
                          onChange={e => setNuevoClienteNombre(e.target.value)}
                          onKeyDown={e => e.key === 'Enter' && handleAgregarCliente()}
                          className="flex-1 border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-lila"
                        />
                        <button onClick={handleAgregarCliente} className="btn-primary px-3"><Plus size={16}/></button>
                      </div>

                      {/* Chips de cliente para próximo ítem */}
                      {clientes.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-[11px] font-black text-gray-400 uppercase tracking-wider">Cargar próximo ítem a:</p>
                          <div className="flex flex-wrap gap-1.5">
                            {clientes.map(c => (
                              <button key={c.id} onClick={() => setClienteSeleccionado(prev => prev === c.id ? null : c.id)}
                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all border-2 ${
                                  clienteSeleccionado === c.id
                                    ? 'bg-lila text-white border-lila-oscuro'
                                    : 'bg-white text-gray-600 border-gray-200 hover:border-lila'
                                }`}
                              >
                                {c.nombre}
                                <span onClick={e => { e.stopPropagation(); handleQuitarCliente(c.id); }}
                                  className="text-red-300 hover:text-red-500 ml-1"><X size={10}/></span>
                              </button>
                            ))}
                          </div>

                          {/* Asignación post-carga: items SIN cliente todavía */}
                          {mesaActual && (mesaActual.filas as any[]).filter((f: any) => !f.clienteId).length > 0 && (
                            <div>
                              <p className="text-[11px] font-black text-gray-400 uppercase tracking-wider mb-1.5">Asignar ítem ya cargado:</p>
                              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                                {(mesaActual.filas as any[])
                                  .filter((f: any) => !f.clienteId)
                                  .map((item: any) => {
                                    const disponible = item.cantidad;
                                    return (
                                      <div key={item.id}>
                                        <button
                                          onClick={() => { setItemAsignando(prev => prev === item.id ? null : item.id); setCantAsignacion(disponible); }}
                                          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm border-2 transition-all ${
                                            itemAsignando === item.id
                                              ? 'border-lila bg-lila-suave'
                                              : 'border-gray-100 bg-gray-50 hover:border-lila/40'
                                          }`}
                                        >
                                          <span className="font-semibold text-gray-700">{item.cantidad}x {item.producto}</span>
                                          <span className="text-[11px] text-gray-400">{disponible} disp.</span>
                                        </button>

                                        {/* Panel de asignación */}
                                        {itemAsignando === item.id && disponible > 0 && (
                                          <div className="mt-1 p-2 bg-lila-suave rounded-xl space-y-2">
                                            <p className="text-[11px] font-black text-lila-oscuro">¿A quién y cuántos?</p>
                                            <div className="flex items-center gap-2">
                                              <button onClick={() => setCantAsignacion(c => Math.max(1, c - 1))}
                                                className="w-7 h-7 rounded-lg bg-white border border-gray-200 font-bold text-lila flex items-center justify-center">−</button>
                                              <span className="w-6 text-center font-black text-gray-800">{cantAsignacion}</span>
                                              <button onClick={() => setCantAsignacion(c => Math.min(disponible, c + 1))}
                                                className="w-7 h-7 rounded-lg bg-white border border-gray-200 font-bold text-lila flex items-center justify-center">+</button>
                                              <span className="text-[11px] text-gray-400">máx {disponible}</span>
                                            </div>
                                            <div className="flex flex-wrap gap-1.5">
                                              {clientes.map(c => (
                                                <button key={c.id}
                                                  onClick={() => handleAsignarItemACliente(item.id, c.id, cantAsignacion)}
                                                  className="px-3 py-1 bg-lila text-white text-xs font-bold rounded-lg hover:bg-lila-oscuro transition-colors">
                                                  → {c.nombre}
                                                </button>
                                              ))}
                                            </div>
                                          </div>
                                        )}
                                        {itemAsignando === item.id && disponible === 0 && (
                                          <p className="text-[11px] text-green-600 font-bold px-2 mt-1">✓ Todo asignado</p>
                                        )}
                                      </div>
                                    );
                                  })}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {clientes.length === 0 && (
                        <p className="text-xs text-gray-400 text-center py-1">Agregá clientes para separar la cuenta</p>
                      )}
                    </div>
                  )}
                </div>

                {/* Selector de cliente activo para próximo ítem (visible solo cuando hay clientes) */}
                {cuentaSeparada && clientes.length > 0 && clienteSeleccionado && (
                  <div className="bg-lila/10 border border-lila/30 rounded-xl px-3 py-2 text-xs font-bold text-lila-oscuro flex items-center gap-2">
                    <Users size={12}/> Cargando a: <span className="text-lila">{clientes.find(c => c.id === clienteSeleccionado)?.nombre}</span>
                  </div>
                )}

                {/* Botón agregar */}
                <button
                  onClick={handleAddOrder}
                  disabled={(!producto && !Object.values(cantAgregados).some(c=>c>0)) || (cuentaSeparada && clientes.length > 0 && !clienteSeleccionado)}
                  className="btn-primary w-full py-3 font-black text-base shadow-lg active:scale-95 transition-transform disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  <Plus size={18}/> Agregar orden
                  {cuentaSeparada && clienteSeleccionado && (
                    <span className="text-[11px] font-semibold opacity-80">
                      → {clientes.find(c => c.id === clienteSeleccionado)?.nombre}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* ══ LISTA DE PEDIDOS ════════════════════ */}
            <div className="card overflow-hidden p-0">
              <div className="px-4 sm:px-6 py-4 border-b border-gray-100 flex justify-between items-center bg-gray-50">
                <h3 className="font-black text-gray-700 flex items-center gap-2">
                  <Utensils size={18} className="text-lila"/> Pedidos
                  {mesaActual && mesaActual.filas.length > 0 && (
                    <span className="bg-lila text-white text-[10px] font-black px-2 py-0.5 rounded-full">{mesaActual.filas.length}</span>
                  )}
                </h3>
                <div className="flex items-center gap-2">
                  <button onClick={imprimirPedido} className="btn-secondary py-1.5 px-3 text-xs flex items-center gap-1.5" title="Imprimir comanda para cocina">
                    <Printer size={13}/><span className="hidden sm:inline">Comanda</span>
                  </button>
                  <button onClick={imprimirCuenta} className="btn-secondary py-1.5 px-3 text-xs flex items-center gap-1.5 sm:hidden" title="Imprimir cuenta">
                    <DollarSign size={13}/> Cuenta
                  </button>
                </div>              </div>

              {/* ── Helper render de un ítem (mobile) ── */}
              {(() => {
                const renderItemMobile = (item: any) => {
                  const precio   = (item as any).precioUnit || 0;
                  const cantidad = item.cantidad || 0;
                  const cantPorEstado: Record<string, number> = item.cantPorEstado || { [item.estado]: item.cantidad };
                  const estados = Object.entries(cantPorEstado) as [string, number][];
                  const estadoDominante = [...estados].sort(([,a],[,b]) => b - a)[0]?.[0] || item.estado;
                  const estadoColor = getEstadoBadgeColor(estadoDominante);
                  return (
                    <div key={item.id} className="flex items-start justify-between px-4 py-3 gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="bg-lila-suave text-lila-oscuro text-xs font-black px-2 py-0.5 rounded-full shrink-0">{cantidad}×</span>
                          <span className="font-semibold text-sm truncate">{item.producto}</span>
                          {estados.length === 1
                            ? <span className={`text-[9px] font-black px-1.5 py-0.5 rounded ${estadoColor}`}>{item.estado}</span>
                            : estados.map(([est, cant]) => (
                                <span key={est} className={`text-[9px] font-black px-1.5 py-0.5 rounded ${getEstadoBadgeColor(est)}`}>{cant}/{cantidad} {est}</span>
                              ))
                          }
                        </div>
                        {item.agregados?.length > 0 && <p className="text-xs text-gray-400 mt-0.5 pl-8">{item.agregados.join(', ')}</p>}
                        {(item as any).nota && <p className="text-xs text-orange-500 font-semibold mt-0.5 pl-8 italic">📝 {(item as any).nota}</p>}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-bold text-lila-oscuro text-sm">Gs {formatGs(precio * cantidad)}</span>
                        {userRole === 'admin' && (
                          <button onClick={() => handleRemoveItem(item.id)} className="text-red-400 hover:bg-red-50 p-1.5 rounded-lg transition-colors"><Trash2 size={15}/></button>
                        )}
                      </div>
                    </div>
                  );
                };

                const renderItemDesktop = (item: any) => {
                  const precio   = (item as any).precioUnit || 0;
                  const cantidad = item.cantidad || 0;
                  const cantPorEstado: Record<string, number> = item.cantPorEstado || { [item.estado]: item.cantidad };
                  const estados = Object.entries(cantPorEstado) as [string, number][];
                  const estadoDominante = [...estados].sort(([,a],[,b]) => b - a)[0]?.[0] || item.estado;
                  const estadoColor = getEstadoBadgeColor(estadoDominante);
                  return (
                    <tr key={item.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-4 py-3 font-bold">{cantidad}</td>
                      <td className="px-4 py-3 font-medium">{item.producto}</td>
                      <td className="px-4 py-3">
                        {estados.length === 1
                          ? <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${estadoColor}`}>{item.estado}</span>
                          : <span className="flex flex-wrap gap-1">{estados.map(([est, cant]) => (
                              <span key={est} className={`text-[10px] font-black px-2 py-0.5 rounded-full ${getEstadoBadgeColor(est)}`}>{cant}/{cantidad} {est}</span>
                            ))}</span>
                        }
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-500">{item.agregados?.join(', ') || '-'}</td>
                      <td className="px-4 py-3 text-xs text-orange-500 italic font-medium">{(item as any).nota || '-'}</td>
                      <td className="px-4 py-3 text-sm">Gs {formatGs(precio)}</td>
                      <td className="px-4 py-3 font-bold text-lila-oscuro">Gs {formatGs(precio * cantidad)}</td>
                      <td className="px-4 py-3 text-right">
                        {userRole === 'admin' && (
                          <button onClick={() => handleRemoveItem(item.id)} className="text-red-400 hover:bg-red-50 p-1.5 rounded-lg transition-colors"><Trash2 size={16}/></button>
                        )}
                      </td>
                    </tr>
                  );
                };

                const filas = mesaActual?.filas || [];
                const usarAgrupado = cuentaSeparada && clientes.length > 0;

                if (!usarAgrupado) {
                  const filasVista = consolidarVistaFilas(filas);
                  return (
                    <>
                      <div className="sm:hidden divide-y divide-gray-100">
                        {filasVista.map(renderItemMobile)}
                        {filasVista.length === 0 && <p className="px-4 py-10 text-center text-gray-400 italic text-sm">No hay pedidos cargados</p>}
                      </div>
                      <div className="hidden sm:block overflow-x-auto">
                        <table className="w-full text-left">
                          <thead className="bg-gray-50 text-gray-500 text-xs uppercase tracking-wider">
                            <tr>
                              <th className="px-4 py-3">Cant.</th><th className="px-4 py-3">Consumisión</th>
                              <th className="px-4 py-3">Estado</th><th className="px-4 py-3">Agregados</th>
                              <th className="px-4 py-3">Nota</th><th className="px-4 py-3">Precio Unit.</th>
                              <th className="px-4 py-3">Total</th><th className="px-4 py-3 text-right">Acción</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                            {filasVista.map(renderItemDesktop)}
                            {filasVista.length === 0 && <tr><td colSpan={8} className="px-4 py-12 text-center text-gray-400 italic">No hay pedidos cargados</td></tr>}
                          </tbody>
                        </table>
                      </div>
                    </>
                  );
                }

                // ── Vista agrupada por cliente ──────────────────────────
                const itemsGenerales = consolidarVistaFilas(filas.filter(f => !(f as any).clienteId));
                const grupos = clientes.map(c => ({
                  cliente: c,
                  items: consolidarVistaFilas(filas.filter(f => (f as any).clienteId === c.id)),
                })).filter(g => g.items.length > 0);

                const clienteColors = ['bg-violet-500', 'bg-blue-500', 'bg-emerald-500', 'bg-orange-500', 'bg-pink-500', 'bg-cyan-500'];

                return (
                  <>
                    {/* Mobile agrupado */}
                    <div className="sm:hidden">
                      {itemsGenerales.length > 0 && (
                        <div>
                          <div className="px-4 py-2 bg-gray-100 flex items-center gap-2">
                            <span className="text-[10px] font-black text-gray-500 uppercase tracking-widest">General</span>
                          </div>
                          <div className="divide-y divide-gray-100">{itemsGenerales.map(renderItemMobile)}</div>
                        </div>
                      )}
                      {grupos.map((g, gi) => (
                        <div key={g.cliente.id}>
                          <div className={`px-4 py-2 flex items-center gap-2 ${clienteColors[gi % clienteColors.length]} bg-opacity-10`}>
                            <span className={`w-2 h-2 rounded-full ${clienteColors[gi % clienteColors.length]}`}/>
                            <span className="text-[11px] font-black text-gray-700 uppercase tracking-widest">👤 {g.cliente.nombre}</span>
                            <span className="ml-auto text-[10px] font-bold text-gray-400">
                              Gs {formatGs(g.items.reduce((s, f) => s + ((f as any).precioUnit || 0) * f.cantidad, 0))}
                            </span>
                          </div>
                          <div className="divide-y divide-gray-100">{g.items.map(renderItemMobile)}</div>
                        </div>
                      ))}
                      {filas.length === 0 && <p className="px-4 py-10 text-center text-gray-400 italic text-sm">No hay pedidos cargados</p>}
                    </div>

                    {/* Desktop agrupado */}
                    <div className="hidden sm:block overflow-x-auto">
                      <table className="w-full text-left">
                        <thead className="bg-gray-50 text-gray-500 text-xs uppercase tracking-wider">
                          <tr>
                            <th className="px-4 py-3">Cant.</th><th className="px-4 py-3">Consumisión</th>
                            <th className="px-4 py-3">Estado</th><th className="px-4 py-3">Agregados</th>
                            <th className="px-4 py-3">Nota</th><th className="px-4 py-3">Precio Unit.</th>
                            <th className="px-4 py-3">Total</th><th className="px-4 py-3 text-right">Acción</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {itemsGenerales.length > 0 && (
                            <>
                              <tr><td colSpan={8} className="px-4 py-1.5 bg-gray-100 text-[10px] font-black text-gray-500 uppercase tracking-widest">General</td></tr>
                              {itemsGenerales.map(renderItemDesktop)}
                            </>
                          )}
                          {grupos.map((g, gi) => (
                            <React.Fragment key={g.cliente.id}>
                              <tr>
                                <td colSpan={8} className="px-4 py-1.5">
                                  <div className="flex items-center gap-2">
                                    <span className={`w-2 h-2 rounded-full shrink-0 ${clienteColors[gi % clienteColors.length]}`}/>
                                    <span className="text-[11px] font-black text-gray-700 uppercase tracking-widest">👤 {g.cliente.nombre}</span>
                                    <span className="ml-auto text-[10px] font-bold text-gray-400">
                                      Gs {formatGs(g.items.reduce((s, f) => s + ((f as any).precioUnit || 0) * f.cantidad, 0))}
                                    </span>
                                  </div>
                                </td>
                              </tr>
                              {g.items.map(renderItemDesktop)}
                            </React.Fragment>
                          ))}
                          {filas.length === 0 && <tr><td colSpan={8} className="px-4 py-12 text-center text-gray-400 italic">No hay pedidos cargados</td></tr>}
                        </tbody>
                      </table>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>

          {/* ─────────────────────────────────────── */}
          {/* COL DERECHA: resumen + acciones         */}
          {/* ─────────────────────────────────────── */}
          <div className="space-y-5">

            {/* Resumen de cuenta */}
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
                  <input
                    type="text"
                    inputMode="numeric"
                    min={0}
                    value={descuentoDisplay}
                    onChange={(e) => { const r = fmtInput(e.target.value); setDescuentoDisplay(r.display); setDescuentoValor(r.valor); }}
                    placeholder="0"
                    className="flex-1 border border-gray-200 rounded-lg px-2 py-1 text-sm font-bold text-green-700 text-right outline-none focus:border-green-400 bg-white w-20"
                  />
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
                  <select value={metodoPago} onChange={(e) => {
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
                    onChange={(e) => { const r = fmtInput(e.target.value); setMontoPagoDisplay(r.display); setMontoPagoValor(r.valor); }}
                    onFocus={(e) => { if (!montoPagoValor) { const r = Math.max(0, total - totalPagado); setMontoPagoDisplay(r > 0 ? formatGs(r) : ''); setMontoPagoValor(r); } e.target.select(); }}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddPago()}
                    className="w-28 border-2 border-gray-200 rounded-xl px-2 py-2 text-sm font-semibold text-gray-800 bg-white outline-none focus:border-lila transition-colors placeholder:text-gray-300 text-right"/>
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
                          <button onClick={() => handleRemovePago(idx)} className="text-red-400 hover:text-red-600 transition-colors"><Trash2 size={12}/></button>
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

              {/* Botón secundario: Imprimir Cuenta (ticket cliente) */}
              <div className="bg-white px-5 py-3 border-b border-gray-200">
                <button onClick={imprimirCuenta} className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl font-bold text-xs bg-white text-gray-600 border-2 border-gray-200 hover:border-lila hover:text-lila-oscuro transition-all" title="Imprimir ticket para el cliente">
                  <Printer size={14}/> Imprimir Cuenta
                </button>
              </div>

              {/* ── Datos del cliente (opcional — nombre, contacto, RUC) ── */}
              <div className="bg-gray-50 px-5 py-3 border-b border-gray-200">
                <button
                  onClick={() => setShowClientePanel(v => !v)}
                  className="w-full flex items-center justify-between text-[10px] font-black text-gray-400 uppercase tracking-widest hover:text-lila transition-colors"
                >
                  <span className="flex items-center gap-1.5">
                    <Users size={12} /> Datos del cliente (opcional)
                  </span>
                  <span>{showClientePanel ? '▲' : '▼'}</span>
                </button>
                {showClientePanel && (
                  <div className="mt-3 space-y-2">
                    <input
                      type="text" placeholder="Nombre del cliente"
                      value={clienteNombre} onChange={e => setClienteNombre(e.target.value)}
                      onBlur={() => persistMesaState()}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm font-medium focus:border-lila focus:ring-1 focus:ring-lila outline-none bg-white"
                    />
                    <input
                      type="text" placeholder="Teléfono / Contacto"
                      value={clienteContacto} onChange={e => setClienteContacto(e.target.value)}
                      onBlur={() => persistMesaState()}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm font-medium focus:border-lila focus:ring-1 focus:ring-lila outline-none bg-white"
                    />
                    <input
                      type="text" placeholder="RUC (para factura)"
                      value={clienteRuc} onChange={e => setClienteRuc(e.target.value)}
                      onBlur={() => persistMesaState()}
                      className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm font-medium focus:border-lila focus:ring-1 focus:ring-lila outline-none bg-white"
                    />
                  </div>
                )}
              </div>

              <div className="bg-white px-5 py-4 space-y-2">
                <button
                  onClick={handleEnviarAlCierre}
                  disabled={subtotal === 0 || totalPagado < total}
                  className={`w-full py-3.5 rounded-2xl text-base font-black shadow-sm transition-all flex items-center justify-center gap-2 ${
                    subtotal > 0 && totalPagado >= total
                      ? 'bg-green-500 text-white hover:bg-green-600 active:scale-95'
                      : 'bg-gray-100 text-gray-400 cursor-not-allowed'
                  }`}
                >
                  <Send size={18}/> Finalizar y Cerrar Mesa
                </button>
                {subtotal > 0 && totalPagado < total && (
                  <p className="text-[11px] text-center text-red-500 font-bold">
                    Faltan Gs {formatGs(total - totalPagado)} para completar el pago
                  </p>
                )}
              </div>
            </div>

            {/* Acciones de cocina */}
            <div className="card space-y-4 p-5">
              <h3 className="font-bold flex items-center gap-2 text-gray-700"><ChefHat size={18} className="text-lila"/> Acciones de Cocina</h3>
              <div className="grid grid-cols-1 gap-2.5">
                <button onClick={handleEnviarACocina}
                  className="w-full btn-primary flex items-center justify-center gap-2 py-3.5 bg-orange-500 hover:bg-orange-600 shadow-lg shadow-orange-500/20">
                  <Send size={18}/> Enviar a Cocina
                </button>
                <button
                  onClick={handleMarcarEntregado}
                  disabled={!mesaActual?.filas.some(f => f.estado === 'Cocina' || f.estado === 'Listo')}
                  className="w-full btn-secondary flex items-center justify-center gap-2 py-3.5 border-2 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <CheckCircle size={18}/> Marcar Entregado
                </button>
                <button
                  onClick={imprimirPedido}
                  disabled={!mesaActual?.filas.some(f => f.estado === 'Pendiente' || f.estado === 'Cocina')}
                  className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl font-bold border-2 border-gray-200 text-gray-600 hover:border-lila hover:text-lila transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Printer size={18}/> Imprimir Pedido
                </button>
              </div>
            </div>
          </div>
        </div>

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
