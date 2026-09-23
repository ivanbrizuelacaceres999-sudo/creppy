import { io } from 'socket.io-client';

const API_URL = '/api';
export const socket = io();

// Quién está usando la app — viaja en cada pedido (headers X-Usuario /
// X-Rol) para que el servidor sepa a quién atribuir los logs de auditoría.
let sesionActual = { usuario: '', rol: '' };
export function setSesion(usuario: string, rol: string) {
  sesionActual = { usuario, rol };
}

function apiFetch(url: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (sesionActual.usuario) headers.set('X-Usuario', encodeURIComponent(sesionActual.usuario));
  if (sesionActual.rol) headers.set('X-Rol', encodeURIComponent(sesionActual.rol));
  return fetch(url, { ...init, headers });
}

// Registra un evento en la colección de logs del servidor. Nunca falla
// hacia afuera: un log que no llega no debe cortar lo que se estaba haciendo.
export function registrarLog(evento: {
  tipo: 'auditoria' | 'error';
  accion: string;
  mensaje?: string;
  nivel?: 'info' | 'warn';
  local?: string;
  referencia?: string | number;
  detalle?: unknown;
}): void {
  apiFetch(`${API_URL}/logs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(evento),
  }).catch(() => {});
}

// Cache en memoria del catálogo de productos/insumos — ver comentario en
// getProductos/getInsumos más abajo.
const CACHE_MS = 20000;
let productosCache: { data: any; ts: number } | null = null;
let insumosCache: { data: any; ts: number } | null = null;

// Para cuando otro dispositivo edita el catálogo: ese cambio llega acá por
// Socket.IO (ver suscripción a 'productos-cambiados'/'insumos-cambiados' en
// Mesas.tsx, Delivery.tsx, Productos.tsx e Insumos.tsx), y hay que invalidar
// el cache ANTES de volver a pedirlo — si no, esta pestaña podría devolver
// su propia cache todavía vigente (hasta 20s vieja) en vez de ir a buscar el
// dato fresco que motivó la sincronización.
export function invalidarCacheCatalogo() {
  productosCache = null;
  insumosCache = null;
}

// ─────────────────────────────────────────────────────────────
// 🖨️ imprimirEnNavegador — impresión real vía el navegador.
//
// Usa un <iframe> oculto en vez de window.open(): un popup requiere que la
// llamada venga de un gesto directo del usuario (click), pero el ticket de
// cocina llega de forma asíncrona por un evento de socket — ahí
// window.open() lo bloquearía el navegador. Un iframe no tiene esa
// restricción, así que funciona tanto al clickear "Imprimir" como al
// recibir un pedido nuevo en la pantalla de cocina.
//
// No es 100% silenciosa (abre el diálogo de impresión del sistema) — para
// evitar ese diálogo hay que configurar la impresora como predeterminada y
// "imprimir siempre en silencio" en el navegador (ej. chrome://settings o
// modo kiosco), algo que se configura una sola vez por dispositivo.
// ─────────────────────────────────────────────────────────────
export function imprimirEnNavegador(html: string): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) { document.body.removeChild(iframe); return; }

  const win = iframe.contentWindow!;
  const cleanup = () => { if (iframe.parentNode) document.body.removeChild(iframe); };

  // Disparar la impresión una sola vez, ya sea por el evento "load" real del
  // iframe o por el fallback de tiempo — lo que llegue primero. Antes se
  // usaba solo un setTimeout fijo de 300ms: en una máquina lenta, o en el
  // build de producción, ese tiempo puede no alcanzar para que el iframe
  // termine de renderizar, y print() sale sobre un documento vacío/a medias.
  let disparado = false;
  const dispararPrint = () => {
    if (disparado) return;
    disparado = true;
    win.focus();
    win.print();
    win.onafterprint = cleanup;
    // Fallback: algunos navegadores no disparan onafterprint de forma confiable.
    setTimeout(cleanup, 3000);
  };

  iframe.onload = dispararPrint;
  // Fallback por si "load" no dispara (pasa en algunos navegadores con
  // documentos escritos vía document.write en vez de con src).
  setTimeout(dispararPrint, 500);

  doc.open();
  doc.write(html);
  doc.close();
}

export const api = {
  // ── Auth ──────────────────────────────────────────────────
  login: async (username: string, password: string) => {
    const res = await apiFetch(`${API_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    return res.json();
  },

  // ── Users ─────────────────────────────────────────────────
  getUsers: async () => {
    const res = await apiFetch(`${API_URL}/usuarios`);
    return res.json();
  },
  createUser: async (data: any) => {
    const res = await apiFetch(`${API_URL}/usuarios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  updateUser: async (id: string, data: any) => {
    const res = await apiFetch(`${API_URL}/usuarios/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  deleteUser: async (id: string) => {
    const res = await apiFetch(`${API_URL}/usuarios/${id}`, { method: 'DELETE' });
    return res.json();
  },
  getRed: async () => {
    const res = await apiFetch(`${API_URL}/red`);
    return res.json();
  },

  // ── Products ──────────────────────────────────────────────
  // Cacheado: casi todas las pantallas (Mesas, Delivery, Estadisticas,
  // Stock, Costos, Reservas...) piden el catálogo completo al montar, y
  // sin esto cada una repetía el mismo fetch de ~100KB. Se invalida solo
  // (CACHE_MS) o al tocar un producto/insumo/compra de stock.
  getProductos: async () => {
    if (productosCache && Date.now() - productosCache.ts < CACHE_MS) return productosCache.data;
    const res = await apiFetch(`${API_URL}/productos`);
    const data = await res.json();
    productosCache = { data, ts: Date.now() };
    return data;
  },

  // ── Insumos ───────────────────────────────────────────────
  getInsumos: async () => {
    if (insumosCache && Date.now() - insumosCache.ts < CACHE_MS) return insumosCache.data;
    const res = await apiFetch(`${API_URL}/insumos`);
    const data = await res.json();
    insumosCache = { data, ts: Date.now() };
    return data;
  },
  crearInsumo: async (data: any) => {
    const res = await apiFetch(`${API_URL}/insumos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    insumosCache = null;
    return res.json();
  },
  editarInsumo: async (id: string, data: any) => {
    const res = await apiFetch(`${API_URL}/insumos/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    insumosCache = null;
    return res.json();
  },
  eliminarInsumo: async (id: string) => {
    const res = await apiFetch(`${API_URL}/insumos/${id}`, { method: 'DELETE' });
    insumosCache = null;
    return res.json();
  },

  // ── Productos CRUD ────────────────────────────────────────
  crearProducto: async (data: any) => {
    const res = await apiFetch(`${API_URL}/productos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    productosCache = null;
    return res.json();
  },
  editarProducto: async (id: string, data: any) => {
    const res = await apiFetch(`${API_URL}/productos/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    productosCache = null;
    return res.json();
  },
  eliminarProducto: async (id: string) => {
    const res = await apiFetch(`${API_URL}/productos/${id}`, { method: 'DELETE' });
    productosCache = null;
    return res.json();
  },

  // ── Tables ────────────────────────────────────────────────
  getMesas: async (local?: string) => {
    const res = await apiFetch(`${API_URL}/mesas?local=${local || 'creppy'}`);
    return res.json();
  },
  saveMesa: async (data: any) => {
    const res = await apiFetch(`${API_URL}/mesas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  closeMesa: async (numero: number, local?: string) => {
    const res = await apiFetch(`${API_URL}/mesas/${numero}?local=${local || 'creppy'}`, { method: 'DELETE' });
    return res.json();
  },

  // ── Deliveries ────────────────────────────────────────────
  getDeliveries: async (local?: string) => {
    const res = await apiFetch(`${API_URL}/deliveries?local=${local || 'creppy'}`);
    return res.json();
  },
  saveDelivery: async (data: any) => {
    const res = await apiFetch(`${API_URL}/deliveries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  closeDelivery: async (numero: number, local?: string) => {
    const res = await apiFetch(`${API_URL}/deliveries/${numero}?local=${local || 'creppy'}`, { method: 'DELETE' });
    return res.json();
  },

  // ── Retiros (pedidos a retirar en local) ──────────────────
  getRetiros: async (local?: string) => {
    const res = await apiFetch(`${API_URL}/retiros?local=${local || 'creppy'}`);
    return res.json();
  },
  saveRetiro: async (data: any) => {
    const res = await apiFetch(`${API_URL}/retiros`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  closeRetiro: async (numero: number, local?: string) => {
    const res = await apiFetch(`${API_URL}/retiros/${numero}?local=${local || 'creppy'}`, { method: 'DELETE' });
    return res.json();
  },
  closeRetiroPedidoToCaja: async (data: any) => {
    const res = await apiFetch(`${API_URL}/cierres/retiro-pedido`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },

  // ── Kitchen ───────────────────────────────────────────────
  getKitchenOrders: async () => {
    const res = await apiFetch(`${API_URL}/cocina/pedidos`);
    return res.json();
  },
  // Manda la comanda a la PC principal con Electron (puesto de impresión).
  // ok:false → no hay puesto conectado.
  imprimirRemoto: async (html: string): Promise<{ ok: boolean; motivo?: string }> => {
    try {
      const res = await apiFetch(`${API_URL}/imprimir-remoto`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ html }),
      });
      return await res.json();
    } catch {
      return { ok: false, motivo: 'sin-conexion' };
    }
  },
  sendToKitchen: async (data: any) => {
    const res = await apiFetch(`${API_URL}/cocina/recibir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  updateKitchenOrder: async (pedidoId: string) => {
    const res = await apiFetch(`${API_URL}/cocina/pedido-listo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pedidoId }),
    });
    return res.json();
  },
  markItemListo: async (pedidoId: string, itemId: string) => {
    const res = await apiFetch(`${API_URL}/cocina/item-listo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pedidoId, itemId }),
    });
    return res.json();
  },

  // ── Reservations ──────────────────────────────────────────
  getReservations: async () => {
    const res = await apiFetch(`${API_URL}/reservas`);
    return res.json();
  },
  createReservation: async (data: any) => {
    const res = await apiFetch(`${API_URL}/reservas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  deleteReservation: async (id: string) => {
    const res = await apiFetch(`${API_URL}/reservas/${id}`, { method: 'DELETE' });
    return res.json();
  },
  pagarReserva: async (id: string, data: { metodoPago: string; total: number }) => {
    const res = await apiFetch(`${API_URL}/reservas/${id}/pagar`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },

  // ── Eventos ───────────────────────────────────────────────
  getEventos: async () => {
    const res = await apiFetch(`${API_URL}/eventos`);
    return res.json();
  },
  getEventosTodos: async () => {
    const res = await apiFetch(`${API_URL}/eventos?todos=1`);
    return res.json();
  },
  createEvento: async (data: any) => {
    const res = await apiFetch(`${API_URL}/eventos`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    return res.json();
  },
  updateEvento: async (id: string, data: any) => {
    const res = await apiFetch(`${API_URL}/eventos/${id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    return res.json();
  },
  deleteEvento: async (id: string) => {
    const res = await apiFetch(`${API_URL}/eventos/${id}`, { method: 'DELETE' });
    return res.json();
  },
  pagarEvento: async (id: string, data: { metodoPago: string; total: number; montoPagado?: number }) => {
    const res = await apiFetch(`${API_URL}/eventos/${id}/pagar`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    return res.json();
  },

  // ── Cash Register ─────────────────────────────────────────
  getCashRegister: async (local?: string): Promise<any> => {
    try {
      const res = await apiFetch(`${API_URL}/cierres/actual?local=${local || 'creppy'}`);
      if (!res.ok) return null;
      const data = await res.json();
      if (data && data.ok === false) return null;
      return data ?? null;
    } catch {
      return null;
    }
  },
  // Sin caja abierta no se puede cobrar (el server también lo bloquea).
  cajaAbierta: async (local?: string): Promise<boolean> => {
    try {
      const res = await apiFetch(`${API_URL}/cierres/estado?local=${local || 'creppy'}`);
      if (!res.ok) return false;
      const data = await res.json();
      return Boolean(data?.abierta);
    } catch {
      return false;
    }
  },
  setInitialCash: async (monto: number, fecha: string, local?: string) => {
    const res = await apiFetch(`${API_URL}/cierres/inicial`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cajaInicial: monto, fecha, local: local || 'creppy' }),
    });
    return res.json();
  },
  getCashRegisterHistory: async (local?: string): Promise<any[]> => {
    try {
      const res = await apiFetch(`${API_URL}/cierres/historial?local=${local || 'creppy'}`);
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  },
  addWithdrawal: async (data: { monto: number; descripcion: string; fecha?: string; local?: string }) => {
    const res = await apiFetch(`${API_URL}/cierres/retiro`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  addIngreso: async (data: { monto: number; descripcion: string; local?: string }) => {
    const res = await apiFetch(`${API_URL}/cierres/ingreso`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  closeMesaToCaja: async (mesa: any, local?: string) => {
    const res = await apiFetch(`${API_URL}/cierres/mesa`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mesa, local: local || mesa?.local || 'creppy' }),
    });
    return res.json();
  },
  // Número consecutivo "Pedido N" del día, servido por el backend (atómico).
  // Ver POST /api/ventas/siguiente-numero en server.ts.
  getSiguienteNumeroVenta: async (local?: string): Promise<{ ok: boolean; numero?: number }> => {
    const res = await apiFetch(`${API_URL}/ventas/siguiente-numero`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ local: local || 'senor-mostaza' }),
    });
    if (!res.ok) return { ok: false };
    return res.json();
  },
  cerrarVenta: async (venta: any, local?: string) => {
    const res = await apiFetch(`${API_URL}/cierres/venta`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ venta, local: local || venta?.local || 'senor-mostaza' }),
    });
    return res.json();
  },
  closeDeliveryToCaja: async (data: any) => {
    const res = await apiFetch(`${API_URL}/cierres/delivery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  closeCashRegister: async (local?: string) => {
    const res = await apiFetch(`${API_URL}/cierres/cerrar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ local: local || 'creppy' }),
    });
    return res.json();
  },

  // ── Tickets ───────────────────────────────────────────────
  crearTicket: async (data: any) => {
    const res = await apiFetch(`${API_URL}/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  getTickets: async (params?: { desde?: string; hasta?: string; canal?: string; local?: string }): Promise<{ ok: boolean; tickets: any[] }> => {
    try {
      const qs = params ? '?' + new URLSearchParams(params as any).toString() : '';
      const res = await apiFetch(`${API_URL}/tickets${qs}`);
      if (!res.ok) return { ok: false, tickets: [] };
      return res.json();
    } catch { return { ok: false, tickets: [] }; }
  },
  getTicketsResumen: async () => {
    const res = await apiFetch(`${API_URL}/tickets/resumen`);
    return res.json();
  },
  getClientesFrecuentes: async () => {
    const res = await apiFetch(`${API_URL}/clientes-frecuentes`);
    return res.json();
  },

  // ── Stats avanzadas (nuevo dashboard) ────────────────────
  getInflacionInsumos: async (): Promise<{ ok: boolean; insumos: any[] }> => {
    try {
      const res = await apiFetch(`${API_URL}/stats/inflacion-insumos`);
      if (!res.ok) return { ok: false, insumos: [] };
      return res.json();
    } catch { return { ok: false, insumos: [] }; }
  },
  getEquilibrio: async (mes?: string, local?: string): Promise<any> => {
    try {
      const params = new URLSearchParams();
      if (mes)   params.set('mes', mes);
      if (local) params.set('local', local);
      const res = await apiFetch(`${API_URL}/stats/equilibrio?${params}`);
      if (!res.ok) return null;
      return res.json();
    } catch { return null; }
  },
  getProductosRentabilidad: async (mes?: string, limite = 30, local?: string): Promise<{ ok: boolean; productos: any[]; ganadores: any[]; enRiesgo: any[] }> => {
    try {
      const params = new URLSearchParams();
      if (mes)    params.set('mes', mes);
      if (limite) params.set('limite', String(limite));
      if (local)  params.set('local', local);
      const res = await apiFetch(`${API_URL}/stats/productos-rentabilidad?${params}`);
      if (!res.ok) return { ok: false, productos: [], ganadores: [], enRiesgo: [] };
      return res.json();
    } catch { return { ok: false, productos: [], ganadores: [], enRiesgo: [] }; }
  },
  getVentaCruzada: async (desde?: string, hasta?: string): Promise<{ ok: boolean; cruces: any[] }> => {
    try {
      const params = new URLSearchParams();
      if (desde) params.set('desde', desde);
      if (hasta) params.set('hasta', hasta);
      const res = await apiFetch(`${API_URL}/stats/venta-cruzada?${params}`);
      if (!res.ok) return { ok: false, cruces: [] };
      return res.json();
    } catch { return { ok: false, cruces: [] }; }
  },

  // ── Configuración de márgenes ─────────────────────────────
  getConfigCostos: async () => {
    const res = await apiFetch(`${API_URL}/costos/config`);
    return res.json();
  },
  guardarConfigCostos: async (data: { pctFijo: number; pctOperativo: number; pctManoObra: number }) => {
    const res = await apiFetch(`${API_URL}/costos/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },

  // ── Costos reales (auditoría) ─────────────────────────────
  getCostosReales: async () => {
    const res = await apiFetch(`${API_URL}/costos/reales`);
    return res.json();
  },
  crearCostoReal: async (data: { descripcion: string; tipo: string; monto: number; mes: string }) => {
    const res = await apiFetch(`${API_URL}/costos/reales`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  eliminarCostoReal: async (id: string) => {
    const res = await apiFetch(`${API_URL}/costos/reales/${id}`, { method: 'DELETE' });
    return res.json();
  },

  // ── Red / Network ─────────────────────────────────────────
  getNetworkInfo: async () => {
    const res = await apiFetch(`${API_URL}/red`);
    return res.json();
  },

  // ── Stock compras ─────────────────────────────────────────
  getStockCompras: async (): Promise<{ ok: boolean; compras: Record<string, any[]> }> => {
    try {
      const res = await apiFetch(`${API_URL}/stock/compras`);
      if (!res.ok) return { ok: false, compras: {} };
      return res.json();
    } catch { return { ok: false, compras: {} }; }
  },
  crearCompraStock: async (data: {
    insumoId: string; fecha: string;
    cantidad: number; precio: number; proveedor?: string;
  }) => {
    const res = await apiFetch(`${API_URL}/stock/compra`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    // Recalcula precioUnitario del insumo y el costo de los productos que lo usan.
    insumosCache = null;
    productosCache = null;
    return res.json();
  },
  eliminarCompraStock: async (id: string) => {
    const res = await apiFetch(`${API_URL}/stock/compra/${id}`, { method: 'DELETE' });
    return res.json();
  },

  // ── Cierres todos (para cálculo de consumo en Stock) ──────
  getCierresTodos: async (local?: string): Promise<{ ok: boolean; cierres: any[] }> => {
    try {
      const qs = local ? `?local=${local}` : '';
      const res = await apiFetch(`${API_URL}/cierres/todos${qs}`);
      if (!res.ok) return { ok: false, cierres: [] };
      return res.json();
    } catch { return { ok: false, cierres: [] }; }
  },

};

// ─────────────────────────────────────────────────────────────
// 🖨️ imprimirHTML — función global de impresión (cuenta y comanda)
//
// Cada dispositivo tiene su propia impresora — no hay relay ni aviso a
// otros dispositivos/pestañas. Imprime únicamente en el que lo generó:
// En Electron:  window.electronAPI.imprimirHTMLDirecto (silent print,
//               contra la impresora de ESA PC).
// En navegador: imprimirEnNavegador (window.print, contra la impresora
//               configurada en ESE dispositivo).
//
// Antes esto además mandaba un relay por Socket.IO para que la PC con
// Electron (u otra pestaña) también imprimiera una copia — pensado para un
// "puesto de impresión compartido". Se sacó: en un local con una impresora
// por dispositivo, ese relay causaba que un pedido tipeado en un celular
// terminara encolado en la impresora de Electron (Windows guarda en cola
// los trabajos de una impresora desconectada y los larga solo al
// reconectarla), imprimiendo tickets ajenos ahí sin que nadie lo pidiera.
// ─────────────────────────────────────────────────────────────
export async function imprimirHTML(html: string): Promise<void> {
  const win = window as any;

  // ── Electron: impresión silenciosa directa ───────────────
  if (win.electronAPI?.imprimirHTMLDirecto) {
    await win.electronAPI.imprimirHTMLDirecto(html);
    return;
  }

  // ── Navegador: imprime solo en este dispositivo ──────────
  imprimirEnNavegador(html);
}
