import { io } from 'socket.io-client';

const API_URL = '/api';
export const socket = io();

export const api = {
  // ── Auth ──────────────────────────────────────────────────
  login: async (username: string, password: string) => {
    const res = await fetch(`${API_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    return res.json();
  },

  // ── Users ─────────────────────────────────────────────────
  getUsers: async () => {
    const res = await fetch(`${API_URL}/usuarios`);
    return res.json();
  },
  createUser: async (data: any) => {
    const res = await fetch(`${API_URL}/usuarios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  updateUser: async (id: string, data: any) => {
    const res = await fetch(`${API_URL}/usuarios/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  deleteUser: async (id: string) => {
    const res = await fetch(`${API_URL}/usuarios/${id}`, { method: 'DELETE' });
    return res.json();
  },
  getRed: async () => {
    const res = await fetch(`${API_URL}/red`);
    return res.json();
  },

  // ── Products ──────────────────────────────────────────────
  getProductos: async () => {
    const res = await fetch(`${API_URL}/productos`);
    return res.json();
  },

  // ── Insumos ───────────────────────────────────────────────
  getInsumos: async () => {
    const res = await fetch(`${API_URL}/insumos`);
    return res.json();
  },
  crearInsumo: async (data: any) => {
    const res = await fetch(`${API_URL}/insumos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  editarInsumo: async (id: string, data: any) => {
    const res = await fetch(`${API_URL}/insumos/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  eliminarInsumo: async (id: string) => {
    const res = await fetch(`${API_URL}/insumos/${id}`, { method: 'DELETE' });
    return res.json();
  },

  // ── Productos CRUD ────────────────────────────────────────
  crearProducto: async (data: any) => {
    const res = await fetch(`${API_URL}/productos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  editarProducto: async (id: string, data: any) => {
    const res = await fetch(`${API_URL}/productos/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  eliminarProducto: async (id: string) => {
    const res = await fetch(`${API_URL}/productos/${id}`, { method: 'DELETE' });
    return res.json();
  },

  // ── Tables ────────────────────────────────────────────────
  getMesas: async () => {
    const res = await fetch(`${API_URL}/mesas`);
    return res.json();
  },
  saveMesa: async (data: any) => {
    const res = await fetch(`${API_URL}/mesas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  closeMesa: async (numero: number) => {
    const res = await fetch(`${API_URL}/mesas/${numero}`, { method: 'DELETE' });
    return res.json();
  },

  // ── Deliveries ────────────────────────────────────────────
  getDeliveries: async () => {
    const res = await fetch(`${API_URL}/deliveries`);
    return res.json();
  },
  saveDelivery: async (data: any) => {
    const res = await fetch(`${API_URL}/deliveries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  closeDelivery: async (numero: number) => {
    const res = await fetch(`${API_URL}/deliveries/${numero}`, { method: 'DELETE' });
    return res.json();
  },

  // ── Retiros (pedidos a retirar en local) ──────────────────
  getRetiros: async () => {
    const res = await fetch(`${API_URL}/retiros`);
    return res.json();
  },
  saveRetiro: async (data: any) => {
    const res = await fetch(`${API_URL}/retiros`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  closeRetiro: async (numero: number) => {
    const res = await fetch(`${API_URL}/retiros/${numero}`, { method: 'DELETE' });
    return res.json();
  },
  closeRetiroPedidoToCaja: async (data: any) => {
    const res = await fetch(`${API_URL}/cierres/retiro-pedido`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },

  // ── Kitchen ───────────────────────────────────────────────
  getKitchenOrders: async () => {
    const res = await fetch(`${API_URL}/cocina/pedidos`);
    return res.json();
  },
  sendToKitchen: async (data: any) => {
    const res = await fetch(`${API_URL}/cocina/recibir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  updateKitchenOrder: async (pedidoId: string) => {
    const res = await fetch(`${API_URL}/cocina/pedido-listo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pedidoId }),
    });
    return res.json();
  },
  markItemListo: async (pedidoId: string, itemId: string) => {
    const res = await fetch(`${API_URL}/cocina/item-listo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pedidoId, itemId }),
    });
    return res.json();
  },

  // ── Reservations ──────────────────────────────────────────
  getReservations: async () => {
    const res = await fetch(`${API_URL}/reservas`);
    return res.json();
  },
  createReservation: async (data: any) => {
    const res = await fetch(`${API_URL}/reservas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  deleteReservation: async (id: string) => {
    const res = await fetch(`${API_URL}/reservas/${id}`, { method: 'DELETE' });
    return res.json();
  },
  pagarReserva: async (id: string, data: { metodoPago: string; total: number }) => {
    const res = await fetch(`${API_URL}/reservas/${id}/pagar`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },

  // ── Eventos ───────────────────────────────────────────────
  getEventos: async () => {
    const res = await fetch(`${API_URL}/eventos`);
    return res.json();
  },
  getEventosTodos: async () => {
    const res = await fetch(`${API_URL}/eventos?todos=1`);
    return res.json();
  },
  createEvento: async (data: any) => {
    const res = await fetch(`${API_URL}/eventos`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    return res.json();
  },
  updateEvento: async (id: string, data: any) => {
    const res = await fetch(`${API_URL}/eventos/${id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    return res.json();
  },
  deleteEvento: async (id: string) => {
    const res = await fetch(`${API_URL}/eventos/${id}`, { method: 'DELETE' });
    return res.json();
  },
  pagarEvento: async (id: string, data: { metodoPago: string; total: number; montoPagado?: number }) => {
    const res = await fetch(`${API_URL}/eventos/${id}/pagar`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    return res.json();
  },

  // ── Cash Register ─────────────────────────────────────────
  getCashRegister: async (): Promise<any> => {
    try {
      const res = await fetch(`${API_URL}/cierres/actual`);
      if (!res.ok) return null;
      const data = await res.json();
      if (data && data.ok === false) return null;
      return data ?? null;
    } catch {
      return null;
    }
  },
  setInitialCash: async (monto: number, fecha: string) => {
    const res = await fetch(`${API_URL}/cierres/inicial`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cajaInicial: monto, fecha }),
    });
    return res.json();
  },
  getCashRegisterHistory: async (): Promise<any[]> => {
    try {
      const res = await fetch(`${API_URL}/cierres/historial`);
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  },
  addWithdrawal: async (data: { monto: number; descripcion: string; fecha?: string }) => {
    const res = await fetch(`${API_URL}/cierres/retiro`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  addIngreso: async (data: { monto: number; descripcion: string }) => {
    const res = await fetch(`${API_URL}/cierres/ingreso`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  closeMesaToCaja: async (mesa: any) => {
    const res = await fetch(`${API_URL}/cierres/mesa`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mesa }),
    });
    return res.json();
  },
  closeDeliveryToCaja: async (data: any) => {
    const res = await fetch(`${API_URL}/cierres/delivery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  closeCashRegister: async () => {
    const res = await fetch(`${API_URL}/cierres/cerrar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    return res.json();
  },

  // ── Tickets ───────────────────────────────────────────────
  crearTicket: async (data: any) => {
    const res = await fetch(`${API_URL}/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  getTickets: async (params?: { desde?: string; hasta?: string; canal?: string }): Promise<{ ok: boolean; tickets: any[] }> => {
    try {
      const qs = params ? '?' + new URLSearchParams(params as any).toString() : '';
      const res = await fetch(`${API_URL}/tickets${qs}`);
      if (!res.ok) return { ok: false, tickets: [] };
      return res.json();
    } catch { return { ok: false, tickets: [] }; }
  },
  getTicketsResumen: async () => {
    const res = await fetch(`${API_URL}/tickets/resumen`);
    return res.json();
  },
  getClientesFrecuentes: async () => {
    const res = await fetch(`${API_URL}/clientes-frecuentes`);
    return res.json();
  },

  // ── Stats avanzadas (nuevo dashboard) ────────────────────
  getInflacionInsumos: async (): Promise<{ ok: boolean; insumos: any[] }> => {
    try {
      const res = await fetch(`${API_URL}/stats/inflacion-insumos`);
      if (!res.ok) return { ok: false, insumos: [] };
      return res.json();
    } catch { return { ok: false, insumos: [] }; }
  },
  getEquilibrio: async (mes?: string): Promise<any> => {
    try {
      const qs  = mes ? `?mes=${mes}` : '';
      const res = await fetch(`${API_URL}/stats/equilibrio${qs}`);
      if (!res.ok) return null;
      return res.json();
    } catch { return null; }
  },
  getProductosRentabilidad: async (mes?: string, limite = 30): Promise<{ ok: boolean; productos: any[]; ganadores: any[]; enRiesgo: any[] }> => {
    try {
      const params = new URLSearchParams();
      if (mes)    params.set('mes', mes);
      if (limite) params.set('limite', String(limite));
      const res = await fetch(`${API_URL}/stats/productos-rentabilidad?${params}`);
      if (!res.ok) return { ok: false, productos: [], ganadores: [], enRiesgo: [] };
      return res.json();
    } catch { return { ok: false, productos: [], ganadores: [], enRiesgo: [] }; }
  },

  // ── Configuración de márgenes ─────────────────────────────
  getConfigCostos: async () => {
    const res = await fetch(`${API_URL}/costos/config`);
    return res.json();
  },
  guardarConfigCostos: async (data: { pctFijo: number; pctOperativo: number; pctManoObra: number }) => {
    const res = await fetch(`${API_URL}/costos/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },

  // ── Costos reales (auditoría) ─────────────────────────────
  getCostosReales: async () => {
    const res = await fetch(`${API_URL}/costos/reales`);
    return res.json();
  },
  crearCostoReal: async (data: { descripcion: string; tipo: string; monto: number; mes: string }) => {
    const res = await fetch(`${API_URL}/costos/reales`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  eliminarCostoReal: async (id: string) => {
    const res = await fetch(`${API_URL}/costos/reales/${id}`, { method: 'DELETE' });
    return res.json();
  },

  // ── Red / Network ─────────────────────────────────────────
  getNetworkInfo: async () => {
    const res = await fetch(`${API_URL}/red`);
    return res.json();
  },

  // ── Stock compras ─────────────────────────────────────────
  getStockCompras: async (): Promise<{ ok: boolean; compras: Record<string, any[]> }> => {
    try {
      const res = await fetch(`${API_URL}/stock/compras`);
      if (!res.ok) return { ok: false, compras: {} };
      return res.json();
    } catch { return { ok: false, compras: {} }; }
  },
  crearCompraStock: async (data: {
    insumoId: string; fecha: string;
    cantidad: number; precio: number; proveedor?: string;
  }) => {
    const res = await fetch(`${API_URL}/stock/compra`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return res.json();
  },
  eliminarCompraStock: async (id: string) => {
    const res = await fetch(`${API_URL}/stock/compra/${id}`, { method: 'DELETE' });
    return res.json();
  },

  // ── Cierres todos (para cálculo de consumo en Stock) ──────
  getCierresTodos: async (): Promise<{ ok: boolean; cierres: any[] }> => {
    try {
      const res = await fetch(`${API_URL}/cierres/todos`);
      if (!res.ok) return { ok: false, cierres: [] };
      return res.json();
    } catch { return { ok: false, cierres: [] }; }
  },

};

// ─────────────────────────────────────────────────────────────
// 🖨️ imprimirHTML — función global de impresión
//
// En Electron:    llama window.electronAPI.imprimirHTMLDirecto (silent print)
// En web/remoto:  emite socket 'imprimir-ticket-cuenta' → el servidor
//                 hace relay → la PC con Electron escucha y imprime sola.
//                 Los dispositivos remotos nunca abren diálogo de impresión.
// ─────────────────────────────────────────────────────────────
export async function imprimirHTML(html: string): Promise<void> {
  const win = window as any;

  // ── Electron: impresión silenciosa directa ───────────────
  if (win.electronAPI?.imprimirHTMLDirecto) {
    await win.electronAPI.imprimirHTMLDirecto(html);
    return;
  }

  // ── Web/remoto: delegar a la PC principal via Socket.IO ──
  // El servidor hace relay con io.emit('imprimir-ticket-cuenta', html)
  // y App.tsx en la PC con Electron lo recibe e imprime.
  socket.emit('solicitar-impresion-cuenta', html);
}
