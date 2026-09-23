import { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  CalendarDays, Plus, Phone, Users, Clock, Trash2,
  Printer, CheckCircle, ChevronLeft, ChevronRight, Tag,
  CreditCard, X, Wallet, TrendingUp, ShoppingBag, Star,
  PartyPopper, ChefHat, Edit2, DollarSign, Save, PlusCircle,
} from 'lucide-react';
import { api, socket, imprimirHTML } from '../api';

const formatGs = (n: number) =>
  Math.round(n || 0).toLocaleString('es-PY').replace(/,/g, '.');

const METODOS_PAGO = ['Efectivo', 'QR', 'Tarjeta Débito', 'Tarjeta Crédito', 'Tarjeta Socio', 'Transferencia', 'Sin definir'];

// ─── Ticket con logo (igual que Mesas) ──────────────────────
function generarTicketReserva(r: any): string {
  const fechaImpresion = new Date().toLocaleString('es-PY');
  const restante       = (r.total || 0) - (r.senia || 0);

  const filasBocaditos = (titulo: string, lista: string[]) =>
    lista?.length
      ? `<tr><td colspan="2" style="padding-top:6px;font-weight:900;font-size:11px;text-transform:uppercase;color:#555">${titulo}</td></tr>
         ${lista.map(b => `<tr><td style="padding-left:8px">• ${b}</td><td></td></tr>`).join('')}`
      : '';

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<style>
  *{margin:0;padding:0;box-sizing:border-box;}
  body{font-family:Arial,sans-serif;font-size:12px;width:80mm;margin:0;padding:6px 0;}
  .logo{display:block;max-width:160px;max-height:80px;object-fit:contain;margin:0 auto 8px;}
  h1{font-size:18px;text-align:center;font-weight:900;margin-bottom:2px;}
  .sub{text-align:center;color:#555;font-size:11px;margin-bottom:10px;}
  hr{border:none;border-top:1px dashed #aaa;margin:8px 0;}
  table{width:100%;border-collapse:collapse;}
  td{padding:3px 4px;font-size:13px;vertical-align:top;}
  .label{font-weight:900;white-space:nowrap;padding-right:8px;}
  .total-row td{font-size:15px;font-weight:900;padding:6px 4px;border-top:1px dashed #aaa;}
  .senia-row td{color:#16a34a;font-size:12px;padding:3px 4px;}
  .restante-row td{color:#7A1FA2;font-size:13px;font-weight:900;padding:3px 4px;}
  .gracias{text-align:center;margin-top:12px;font-size:11px;color:#666;}
  @media print{body{width:80mm;margin:0;}}
</style></head><body>
  <img src="/logo.png" class="logo" onerror="this.style.display='none'"/>
  <h1>RESERVA BABY SHOWER</h1>
  <p class="sub">Impreso: ${fechaImpresion}</p>
  <hr/>
  <table>
    <tr><td class="label">Cliente:</td><td>${r.nombreCliente}</td></tr>
    ${r.telefono ? `<tr><td class="label">Teléfono:</td><td>${r.telefono}</td></tr>` : ''}
    <tr><td class="label">Fecha y hora:</td><td>${r.fecha}</td></tr>
    <tr><td class="label">Personas:</td><td>${r.personas}</td></tr>
    ${r.senia ? `<tr><td class="label">Seña:</td><td>Gs ${formatGs(r.senia)}</td></tr>` : ''}
    ${r.metodoPagoSenia ? `<tr><td class="label">Método seña:</td><td>${r.metodoPagoSenia}</td></tr>` : ''}
    ${r.decoracion?.nombre ? `<tr><td class="label">Decoración:</td><td>${r.decoracion.nombre}</td></tr>` : ''}
    ${r.combo?.nombre
      ? `<tr><td class="label">Combo:</td><td>${r.combo.nombre}</td></tr>
         <tr><td class="label">Precio/persona:</td><td>Gs ${formatGs(r.combo.precio)}</td></tr>`
      : ''}
    ${filasBocaditos('🍬 Bocaditos Dulces', r.bocaditosDulces)}
    ${filasBocaditos('🥟 Bocaditos Salados', r.bocaditosSalados)}
    ${r.torta ? `<tr><td class="label">Torta:</td><td>${r.torta}</td></tr>` : ''}
    ${r.notas ? `<tr><td class="label">Notas:</td><td>${r.notas}</td></tr>` : ''}
  </table>
  <hr/>
  <table>
    <tr class="total-row"><td>TOTAL</td><td style="text-align:right">Gs ${formatGs(r.total)}</td></tr>
    ${r.senia ? `<tr class="senia-row"><td>Seña abonada</td><td style="text-align:right">- Gs ${formatGs(r.senia)}</td></tr>` : ''}
    ${restante > 0 ? `<tr class="restante-row"><td>Restante a abonar</td><td style="text-align:right">Gs ${formatGs(restante)}</td></tr>` : ''}
    ${r.metodoPago ? `<tr><td style="font-size:11px;color:#555">Método de pago</td><td style="text-align:right;font-size:11px;color:#555">${r.metodoPago}</td></tr>` : ''}
  </table>
  <p class="gracias">¡Gracias por elegirnos!</p>
</body></html>`;
}

// ─── Descripción de consumición ──────────────────────────────
function generarDescripcionConsumicion({ combo, personas, bocaditosSalados = [], bocaditosDulces = [], torta = '' }: any): string {
  if (!combo) return '';
  const l: string[] = [];
  l.push(`COMBO: ${combo.nombre}`, '');
  l.push('Incluye:');
  l.push('• 2 rondas de jugo');
  l.push(`• Café o chocolate caliente (1 por persona — ${personas})`);
  l.push('• Decoración de mesa');
  if (bocaditosDulces.length > 0) {
    l.push('', 'Bocaditos dulces:');
    bocaditosDulces.forEach((b: string) => l.push(`• ${b}`));
  }
  if (bocaditosSalados.length > 0) {
    l.push('', `Bocaditos salados elegidos (${bocaditosSalados.length}):`);
    bocaditosSalados.forEach((b: string) => l.push(`• ${b}`));
  }
  if (combo.nombre?.includes('80')) {
    l.push('', 'Extras:');
    l.push('• Cupcakes');
    if (torta) l.push(`• Torta a elección: ${torta}`);
    l.push('• Cartel para porta retrato');
  }
  return l.join('\n');
}

// ─── Enviar seña a caja ──────────────────────────────────────
async function enviarSeniaACaja(r: { nombreCliente: string; fecha: string; senia: number; metodoPagoSenia: string }) {
  if (!r.senia || r.senia <= 0) return;
  const payload = {
    numero: 'Seña Reserva',
    items: [{
      consumicion: `Seña reserva ${r.nombreCliente} (${r.fecha})`,
      cantidad: 1,
      agregados: [],
      total: r.senia,
    }],
    pagos: [{ id: Date.now().toString(), metodo: r.metodoPagoSenia, monto: r.senia }],
    total: r.senia,
  };
  try { await api.closeMesaToCaja(payload); } catch (err) { console.error(err); }
}

// ─── Helpers evento ─────────────────────────────────────────
const EVENTO_FORM_DEFAULT = {
  nombre: '', clienteNombre: '', clienteTelefono: '',
  fecha: '', hora: '', decoracion: false, precioDecoracion: 0,
  notas: '', confirmado: false, menus: [] as any[],
  senia: 0, metodoPagoSenia: 'Efectivo',
};

function calcEventoTotal(ev: any): number {
  let total = ev.decoracion ? Number(ev.precioDecoracion || 0) : 0;
  (ev.menus || []).forEach((m: any) => {
    total += m.precioTipo === 'por-persona'
      ? Number(m.precio || 0) * Number(m.personas || 1)
      : Number(m.precio || 0);
  });
  return total;
}

function generarTicketEvento(ev: any): string {
  const fechaImpresion = new Date().toLocaleString('es-PY');
  const total = calcEventoTotal(ev);
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<style>
  *{margin:0;padding:0;box-sizing:border-box;}
  body{font-family:Arial,sans-serif;font-size:12px;width:80mm;margin:0;padding:6px 0;}
  .logo{display:block;max-width:160px;max-height:80px;object-fit:contain;margin:0 auto 8px;}
  h1{font-size:16px;text-align:center;font-weight:900;margin-bottom:2px;}
  .sub{text-align:center;color:#555;font-size:11px;margin-bottom:10px;}
  hr{border:none;border-top:1px dashed #aaa;margin:8px 0;}
  table{width:100%;border-collapse:collapse;}
  td{padding:3px 4px;font-size:12px;vertical-align:top;}
  .label{font-weight:900;white-space:nowrap;padding-right:8px;font-size:11px;}
  .menu-title{font-weight:900;font-size:11px;text-transform:uppercase;padding-top:6px;color:#333;}
  .total-row td{font-size:15px;font-weight:900;padding:6px 4px;border-top:1px dashed #aaa;}
  .gracias{text-align:center;margin-top:12px;font-size:11px;color:#666;}
</style></head><body>
  <img src="/logo.png" class="logo" onerror="this.style.display='none'"/>
  <h1>EVENTO ESPECIAL</h1>
  <p class="sub">Impreso: ${fechaImpresion}</p>
  <hr/>
  <table>
    <tr><td class="label">Evento:</td><td>${ev.nombre}</td></tr>
    ${ev.clienteNombre ? `<tr><td class="label">Cliente:</td><td>${ev.clienteNombre}</td></tr>` : ''}
    ${ev.clienteTelefono ? `<tr><td class="label">Teléfono:</td><td>${ev.clienteTelefono}</td></tr>` : ''}
    ${ev.fecha ? `<tr><td class="label">Fecha:</td><td>${ev.fecha}${ev.hora ? ' ' + ev.hora : ''}</td></tr>` : ''}
    ${ev.decoracion ? `<tr><td class="label">Decoración:</td><td>Gs ${formatGs(ev.precioDecoracion)}</td></tr>` : ''}
  </table>
  ${(ev.menus || []).map((m: any) => `
  <hr/>
  <table>
    <tr><td colspan="2" class="menu-title">${m.nombre}</td></tr>
    ${(m.items || []).map((it: any) => `<tr><td style="padding-left:6px;font-size:11px">• ${it.producto}</td><td style="text-align:right;font-size:11px">${it.cantidad}x</td></tr>`).join('')}
    <tr><td class="label" style="padding-top:4px">Personas:</td><td style="font-size:11px">${m.personas}</td></tr>
    <tr><td class="label">Precio:</td><td style="font-size:11px">${m.precioTipo === 'por-persona' ? `Gs ${formatGs(m.precio)} x pers. = Gs ${formatGs(m.precio * m.personas)}` : `Gs ${formatGs(m.precio)} (evento)`}</td></tr>
  </table>`).join('')}
  <hr/>
  <table>
    <tr class="total-row"><td>TOTAL EVENTO</td><td style="text-align:right">Gs ${formatGs(total)}</td></tr>
    ${(ev.senia || 0) > 0 ? `<tr><td style="font-size:11px;color:#16a34a;font-weight:bold">Seña abonada (${ev.metodoPagoSenia})</td><td style="text-align:right;font-size:11px;color:#16a34a;font-weight:bold">- Gs ${formatGs(ev.senia)}</td></tr>` : ''}
    ${(ev.senia || 0) > 0 ? `<tr><td style="font-size:12px;font-weight:900;color:#7A1FA2">Restante a abonar</td><td style="text-align:right;font-size:12px;font-weight:900;color:#7A1FA2">Gs ${formatGs(Math.max(total - (ev.senia || 0), 0))}</td></tr>` : ''}
    ${ev.metodoPago ? `<tr><td style="font-size:11px;color:#555">Método de pago</td><td style="text-align:right;font-size:11px;color:#555">${ev.metodoPago}</td></tr>` : ''}
  </table>
  ${ev.notas ? `<p style="font-size:11px;margin-top:6px;padding:4px 6px;background:#f5f5f5;border-radius:4px;">Notas: ${ev.notas}</p>` : ''}
  <p class="gracias">¡Gracias por elegirnos!</p>
</body></html>`;
}

// ─── Enviar pago final a caja ────────────────────────────────
async function enviarPagoACaja(r: any, metodoPago: string, montoPagado: number) {
  const label = r.combo?.nombre || (r.decoracion ? 'Decoración' : 'Reserva');
  const notaSenia = r.senia > 0 ? ` (seña previa: Gs ${formatGs(r.senia)})` : '';
  const payload = {
    numero: 'Reserva',
    items: [{
      consumicion: `${label} — ${r.nombreCliente}${notaSenia}`,
      cantidad: Number(r.personas || 1),
      agregados: [],
      total: montoPagado,
    }],
    pagos: [{ id: Date.now().toString(), metodo: metodoPago, monto: montoPagado }],
    total: montoPagado,
  };
  try { await api.closeMesaToCaja(payload); } catch (err) { console.error(err); }
}

// ════════════════════════════════════════════════════════════
export default function Reservas() {
  const [reservas,           setReservas]           = useState<any[]>([]);
  const [productos,          setProductos]           = useState<any[]>([]);
  const [calendarioFecha,    setCalendarioFecha]    = useState(new Date());
  const [fechaSeleccionada,  setFechaSeleccionada]  = useState<string | null>(null);
  const [showModal,          setShowModal]           = useState(false);
  const [showMetodoModal,    setShowMetodoModal]     = useState<any>(null);
  const [activeTab,          setActiveTab]           = useState<'reservas' | 'clientes' | 'eventos'>('reservas');
  const [historial,          setHistorial]           = useState<any[]>([]);
  const [eventos,            setEventos]            = useState<any[]>([]);
  const [showEventoModal,    setShowEventoModal]    = useState(false);
  const [eventoEditId,       setEventoEditId]       = useState<string | null>(null);
  const [showEventoPagar,    setShowEventoPagar]    = useState<any | null>(null);
  const [eventoForm,         setEventoForm]         = useState<any>({ ...EVENTO_FORM_DEFAULT });

  // ── Categorías desde DB ─────────────────────────────────
  const norm = (v: string) => String(v || '').trim().toLowerCase();
  const porCat = (cat: string) => productos.filter(p => norm(p.categoria) === norm(cat));

  const combosItems           = porCat('Combos Baby Shower');
  const bocaditosDulcesItems  = porCat('Baby Shower Dulce').map(p => p.nombre);
  const bocaditosSaladosItems = porCat('Baby Shower Salado').map(p => p.nombre);
  const tortaItems            = porCat('Tortas').map(p => p.nombre); // categoría "Torta"

  // ── Form nueva reserva ──────────────────────────────────
  const [form, setForm] = useState<any>({
    nombre: '', telefono: '', senia: 0, metodoPagoSenia: 'Efectivo',
    fecha: '', hora: '', personas: 1,
    comboIdx: '', conDecoracion: false, precioDecoracion: 0,
    bocaditosDulces: [] as string[],
    bocaditosSalados: [] as string[],
    torta: '', notas: '',
  });

  // ── Clientes frecuentes e items más pedidos ─────────────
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

  // ── Carga inicial ───────────────────────────────────────
  useEffect(() => {
    fetchReservas();
    fetchProductos();
    fetchEventos();
    api.getCashRegisterHistory().then(data => setHistorial(Array.isArray(data) ? data : []));
    socket.on('reservas-actualizadas', fetchReservas);
    socket.on('eventos-actualizados', fetchEventos);
    return () => {
      socket.off('reservas-actualizadas', fetchReservas);
      socket.off('eventos-actualizados', fetchEventos);
    };
  }, []);

  const fetchReservas = async () => {
    try {
      const data = await api.getReservations();
      setReservas(Array.isArray(data) ? data : []);
    } catch (err) { console.error(err); }
  };

  const fetchEventos = async () => {
    try {
      const data = await api.getEventos();
      setEventos(Array.isArray(data) ? data : []);
    } catch (err) { console.error(err); }
  };

  const fetchProductos = async () => {
    try {
      const data = await api.getProductos();
      // Normalizar precioVenta → precio (igual que Mesas.tsx)
      const mapped = Array.isArray(data)
        ? data.map((p: any) => ({ ...p, precio: p.precioVenta || 0 }))
        : [];
      setProductos(mapped);
    } catch (err) { console.error(err); }
  };

  // ── Reservas visibles: no pagadas y con contenido pendiente ─
  // Sin combo ni decoración (total=0) se ocultan si ya pasó su hora
  const ahora = new Date();
  const reservasPendientes = useMemo(() =>
    reservas.filter(r => {
      if (r.pagado) return false;
      if (!r.total || r.total === 0) {
        // Reserva gratuita: ocultar si ya pasó la fecha/hora
        const fechaReserva = new Date(r.fecha.replace(' ', 'T'));
        return fechaReserva > ahora;
      }
      return true; // con combo o deco: siempre visible hasta pagar
    }),
  [reservas]);

  // ── Calendario ──────────────────────────────────────────
  const año      = calendarioFecha.getFullYear();
  const mes      = calendarioFecha.getMonth();
  const primerDia = new Date(año, mes, 1).getDay();
  const diasMes   = new Date(año, mes + 1, 0).getDate();
  const mesISO    = `${año}-${String(mes + 1).padStart(2, '0')}`;
  const cantidadMes = reservas.filter(r => r.fecha?.startsWith(mesISO)).length;
  const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

  const reservasDelDia = useMemo(() => {
    if (!fechaSeleccionada) return [];
    return reservas.filter(r => r.fecha?.startsWith(fechaSeleccionada));
  }, [reservas, fechaSeleccionada]);

  // ── Cálculo total ───────────────────────────────────────
  const calcTotal = () => {
    const personas = Number(form.personas || 1);
    const combo    = form.comboIdx !== '' ? combosItems[Number(form.comboIdx)] : null;

    if (combo) return combo.precio * personas;   // deco incluida en combo
    if (form.conDecoracion) return Number(form.precioDecoracion || 0) * personas;
    return 0;                                     // solo agenda, gratis
  };
  const total = calcTotal();

  // ── Guardar reserva ─────────────────────────────────────
  const handleGuardar = async () => {
    if (!form.nombre.trim() || !form.fecha || !form.hora) return;
    if (form.comboIdx !== '' && form.bocaditosSalados.length !== 5) {
      alert('Debés elegir exactamente 5 bocaditos salados.');
      return;
    }

    const personas = Number(form.personas || 1);
    const combo    = form.comboIdx !== '' ? combosItems[Number(form.comboIdx)] || null : null;
    const deco     = (!combo && form.conDecoracion)
      ? { nombre: 'Decoración', precio: Number(form.precioDecoracion || 0) }
      : null;
    const senia    = Number(form.senia) || 0;

    const nuevaReserva = {
      nombreCliente:          form.nombre.trim(),
      telefono:               form.telefono.trim(),
      senia,
      metodoPagoSenia:        form.metodoPagoSenia,
      fecha:                  `${form.fecha} ${form.hora}`,
      personas,
      combo,
      decoracion:             combo ? null : deco,  // deco es parte del combo, no separada
      bocaditosSalados:       combo ? form.bocaditosSalados : [],
      bocaditosDulces:        combo ? form.bocaditosDulces  : [],
      torta:                  combo ? form.torta : '',
      descripcionConsumicion: combo
        ? generarDescripcionConsumicion({
            combo, personas,
            bocaditosSalados: form.bocaditosSalados,
            bocaditosDulces:  form.bocaditosDulces,
            torta: form.torta,
          })
        : '',
      notas: form.notas.trim(),
      total,
    };

    try {
      await api.createReservation(nuevaReserva);

      // Si hay seña → mandar a caja ahora mismo
      if (senia > 0) {
        await enviarSeniaACaja({
          nombreCliente:   nuevaReserva.nombreCliente,
          fecha:           nuevaReserva.fecha,
          senia,
          metodoPagoSenia: form.metodoPagoSenia,
        });
      }

      setShowModal(false);
      resetForm();
    } catch (err) { console.error(err); }
  };

  const resetForm = () => setForm({
    nombre: '', telefono: '', senia: 0, metodoPagoSenia: 'Efectivo',
    fecha: '', hora: '', personas: 1,
    comboIdx: '', conDecoracion: false, precioDecoracion: 0,
    bocaditosDulces: [], bocaditosSalados: [],
    torta: '', notas: '',
  });

  // ── Cobrar reserva ──────────────────────────────────────
  const handleCobrar = async (r: any, metodoPago: string) => {
    const restante = (r.total || 0) - (r.senia || 0);
    const montoPagado = Math.max(restante, 0);

    // Solo mandar a caja si hay algo que cobrar ahora
    if (montoPagado > 0) {
      await enviarPagoACaja(r, metodoPago, montoPagado);
    }

    // Marcar como pagada en DB
    await api.pagarReserva(r._id, { metodoPago, total: r.total });
    setShowMetodoModal(null);
  };

  const handleEliminar = async (id: string) => {
    if (!confirm('¿Eliminar esta reserva?')) return;
    await api.deleteReservation(id);
  };

  const handleImprimir = async (r: any) => {
    await imprimirHTML(generarTicketReserva(r));
  };

  // ── Eventos handlers ────────────────────────────────────
  const handleGuardarEvento = async () => {
    if (!eventoForm.nombre.trim()) return;
    const menus = eventoForm.menus.map(({ _busqueda, ...m }: any) => ({
      ...m, personas: Number(m.personas || 1), precio: Number(m.precio || 0),
    }));
    const senia = Number(eventoForm.senia) || 0;
    const payload = { ...eventoForm, menus, senia, total: calcEventoTotal({ ...eventoForm, menus }) };
    try {
      if (eventoEditId) {
        await api.updateEvento(eventoEditId, payload);
      } else {
        await api.createEvento(payload);
        // Seña nueva → registrar en caja inmediatamente
        if (senia > 0) {
          await enviarSeniaACaja({
            nombreCliente: eventoForm.clienteNombre || eventoForm.nombre,
            fecha: eventoForm.fecha || '',
            senia,
            metodoPagoSenia: eventoForm.metodoPagoSenia,
          });
        }
      }
      setShowEventoModal(false);
      setEventoEditId(null);
      setEventoForm({ ...EVENTO_FORM_DEFAULT });
      fetchEventos();
    } catch (err) { console.error(err); }
  };

  const handleEliminarEvento = async (id: string) => {
    if (!confirm('¿Eliminar este evento?')) return;
    await api.deleteEvento(id);
    fetchEventos();
  };

  const handlePagarEvento = async (ev: any, metodoPago: string) => {
    const totalEv   = ev.total || calcEventoTotal(ev);
    const restante  = Math.max(totalEv - (ev.senia || 0), 0);
    // montoPagado = lo que se cobra ahora; seña ya fue a caja al crear el evento
    await api.pagarEvento(ev._id, { metodoPago, total: totalEv, montoPagado: restante });
    setShowEventoPagar(null);
    fetchEventos();
  };

  const handleImprimirEvento = async (ev: any) => {
    await imprimirHTML(generarTicketEvento(ev));
  };

  const openEditEvento = (ev: any) => {
    setEventoForm({
      nombre: ev.nombre || '',
      clienteNombre: ev.clienteNombre || '',
      clienteTelefono: ev.clienteTelefono || '',
      fecha: ev.fecha || '',
      hora: ev.hora || '',
      decoracion: ev.decoracion || false,
      precioDecoracion: ev.precioDecoracion || 0,
      notas: ev.notas || '',
      confirmado: ev.confirmado || false,
      menus: (ev.menus || []).map((m: any) => ({ ...m, _busqueda: '' })),
    });
    setEventoEditId(ev._id);
    setShowEventoModal(true);
  };

  const addMenuEvento = () => {
    setEventoForm((p: any) => ({
      ...p,
      menus: [...p.menus, { nombre: `Menú ${p.menus.length + 1}`, items: [], personas: 1, precioTipo: 'por-persona', precio: 0, _busqueda: '' }],
    }));
  };

  const removeMenuEvento = (idx: number) => {
    setEventoForm((p: any) => ({ ...p, menus: p.menus.filter((_: any, i: number) => i !== idx) }));
  };

  const updateMenu = (idx: number, key: string, val: any) => {
    setEventoForm((p: any) => ({
      ...p, menus: p.menus.map((m: any, i: number) => i === idx ? { ...m, [key]: val } : m),
    }));
  };

  const addItemToMenu = (menuIdx: number, producto: string) => {
    setEventoForm((p: any) => {
      const menus = [...p.menus];
      const m = { ...menus[menuIdx] };
      const existe = m.items.findIndex((it: any) => it.producto === producto);
      if (existe >= 0) {
        m.items = m.items.map((it: any, i: number) => i === existe ? { ...it, cantidad: it.cantidad + 1 } : it);
      } else {
        m.items = [...m.items, { producto, cantidad: 1 }];
      }
      m._busqueda = '';
      menus[menuIdx] = m;
      return { ...p, menus };
    });
  };

  const updateItemCantidad = (menuIdx: number, itemIdx: number, delta: number) => {
    setEventoForm((p: any) => {
      const menus = [...p.menus];
      const m = { ...menus[menuIdx] };
      m.items = m.items.map((it: any, i: number) =>
        i === itemIdx ? { ...it, cantidad: Math.max(1, it.cantidad + delta) } : it,
      );
      menus[menuIdx] = m;
      return { ...p, menus };
    });
  };

  const removeItemFromMenu = (menuIdx: number, itemIdx: number) => {
    setEventoForm((p: any) => {
      const menus = [...p.menus];
      const m = { ...menus[menuIdx] };
      m.items = m.items.filter((_: any, i: number) => i !== itemIdx);
      menus[menuIdx] = m;
      return { ...p, menus };
    });
  };

  // ── Toggle bocaditos ────────────────────────────────────
  const toggleBocadito = (tipo: 'dulce' | 'salado', val: string) => {
    if (tipo === 'salado') {
      setForm((prev: any) => {
        const ya = prev.bocaditosSalados.includes(val);
        if (!ya && prev.bocaditosSalados.length >= 5) return prev;
        return { ...prev, bocaditosSalados: ya ? prev.bocaditosSalados.filter((b: string) => b !== val) : [...prev.bocaditosSalados, val] };
      });
    } else {
      setForm((prev: any) => {
        const ya = prev.bocaditosDulces.includes(val);
        return { ...prev, bocaditosDulces: ya ? prev.bocaditosDulces.filter((b: string) => b !== val) : [...prev.bocaditosDulces, val] };
      });
    }
  };

  const comboSeleccionado = form.comboIdx !== '' ? combosItems[Number(form.comboIdx)] : null;

  // ── JSX ─────────────────────────────────────────────────
  return (
    <div className="space-y-4 sm:space-y-6">

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h2 className="text-xl font-bold text-gray-700 flex items-center gap-2">
          <CalendarDays className="text-lila"/> Reservas Baby Shower
        </h2>
        <div className="flex items-center gap-2">
          <div className="flex bg-gray-100 rounded-xl p-1 gap-1">
            <button onClick={() => setActiveTab('reservas')}
              className={`px-4 py-1.5 rounded-lg text-sm font-bold transition-all ${activeTab === 'reservas' ? 'bg-white shadow text-lila' : 'text-gray-500 hover:text-gray-700'}`}>
              <CalendarDays size={14} className="inline mr-1.5"/>Reservas
            </button>
            <button onClick={() => setActiveTab('eventos')}
              className={`px-4 py-1.5 rounded-lg text-sm font-bold transition-all ${activeTab === 'eventos' ? 'bg-white shadow text-lila' : 'text-gray-500 hover:text-gray-700'}`}>
              <PartyPopper size={14} className="inline mr-1.5"/>Eventos
            </button>
            <button onClick={() => setActiveTab('clientes')}
              className={`px-4 py-1.5 rounded-lg text-sm font-bold transition-all ${activeTab === 'clientes' ? 'bg-white shadow text-lila' : 'text-gray-500 hover:text-gray-700'}`}>
              <Users size={14} className="inline mr-1.5"/>Clientes
            </button>
          </div>
          {activeTab === 'reservas' && (
            <button onClick={() => setShowModal(true)} className="btn-primary flex items-center gap-2 px-5 py-2.5">
              <Plus size={18}/> Nueva Reserva
            </button>
          )}
          {activeTab === 'eventos' && (
            <button onClick={() => { setEventoEditId(null); setEventoForm({ ...EVENTO_FORM_DEFAULT }); setShowEventoModal(true); }}
              className="btn-primary flex items-center gap-2 px-5 py-2.5">
              <Plus size={18}/> Nuevo Evento
            </button>
          )}
        </div>
      </div>

      {/* Panel Clientes Frecuentes */}
      {activeTab === 'clientes' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">

          {/* Clientes frecuentes */}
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

          {/* Items más pedidos */}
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
                    <div className="shrink-0">
                      <span className="font-black text-sm text-lila bg-lila-suave px-2.5 py-1 rounded-lg">{item.cantidad}x</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

        </div>
      )}

      {/* ── Panel Eventos ──────────────────────────────────── */}
      {activeTab === 'eventos' && (
        <div className="space-y-4">
          {eventos.length === 0 ? (
            <div className="card flex flex-col items-center justify-center py-16 text-gray-400">
              <PartyPopper size={40} className="opacity-30 mb-3"/>
              <p className="font-semibold text-sm">No hay eventos registrados</p>
              <p className="text-xs mt-1">Creá uno con el botón "Nuevo Evento"</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {eventos.map(ev => {
                const totalEv = ev.total || calcEventoTotal(ev);
                return (
                  <div key={ev._id} className={`card p-4 space-y-3 border-2 transition-all ${ev.pagado ? 'border-green-200 opacity-70' : ev.confirmado ? 'border-lila/30' : 'border-gray-100'}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="font-black text-gray-800">{ev.nombre}</h4>
                          {ev.confirmado && <span className="text-[10px] font-black text-white bg-lila rounded-full px-2 py-0.5">CONFIRMADO</span>}
                          {ev.pagado && <span className="text-[10px] font-black text-white bg-green-500 rounded-full px-2 py-0.5">PAGADO</span>}
                        </div>
                        {ev.clienteNombre && <p className="text-sm text-gray-600 font-semibold mt-0.5">{ev.clienteNombre}</p>}
                        {ev.clienteTelefono && <p className="text-xs text-gray-400 flex items-center gap-1"><Phone size={10}/>{ev.clienteTelefono}</p>}
                        {ev.fecha && <p className="text-xs text-gray-400 flex items-center gap-1"><Clock size={10}/>{ev.fecha}{ev.hora ? ` · ${ev.hora}` : ''}</p>}
                        {ev.decoracion && <p className="text-xs text-purple-500 font-semibold">Decoración: Gs {formatGs(ev.precioDecoracion)}</p>}
                        {(ev.senia || 0) > 0 && (
                          <p className="text-xs text-green-600 font-bold flex items-center gap-1">
                            <Tag size={10}/> Seña: Gs {formatGs(ev.senia)} ({ev.metodoPagoSenia})
                          </p>
                        )}
                        {ev.notas && <p className="text-xs text-orange-500 italic mt-1">📝 {ev.notas}</p>}
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xl font-black text-lila-oscuro">Gs {formatGs(totalEv)}</p>
                        <p className="text-xs text-gray-400">{(ev.menus || []).length} {(ev.menus || []).length === 1 ? 'menú' : 'menús'}</p>
                      </div>
                    </div>

                    {/* Menús resumen */}
                    {(ev.menus || []).length > 0 && (
                      <div className="space-y-1.5">
                        {ev.menus.map((m: any, mi: number) => (
                          <div key={mi} className="bg-gray-50 rounded-xl px-3 py-2">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-black text-gray-600">{m.nombre}</span>
                              <span className="text-xs font-bold text-lila">
                                {m.precioTipo === 'por-persona'
                                  ? `${m.personas} pers. × Gs ${formatGs(m.precio)} = Gs ${formatGs(m.precio * m.personas)}`
                                  : `Gs ${formatGs(m.precio)} (evento)`}
                              </span>
                            </div>
                            {m.items?.length > 0 && (
                              <p className="text-[10px] text-gray-400 mt-0.5 truncate">
                                {m.items.map((it: any) => `${it.producto} (${it.cantidad}x)`).join(' · ')}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex gap-2 pt-1">
                      <button onClick={() => handleImprimirEvento(ev)}
                        className="flex-1 py-2 text-xs font-bold rounded-xl bg-gray-100 hover:bg-gray-200 flex items-center justify-center gap-1.5 text-gray-600 transition-all">
                        <Printer size={13}/> Imprimir
                      </button>
                      {!ev.pagado && (
                        <button onClick={() => openEditEvento(ev)}
                          className="flex-1 py-2 text-xs font-bold rounded-xl bg-lila-suave hover:bg-lila/20 flex items-center justify-center gap-1.5 text-lila transition-all">
                          <Edit2 size={13}/> Editar
                        </button>
                      )}
                      {!ev.pagado && totalEv > 0 && (
                        <button onClick={() => setShowEventoPagar(ev)}
                          className="flex-1 py-2 text-xs font-bold rounded-xl bg-green-500 hover:bg-green-600 text-white flex items-center justify-center gap-1.5 transition-all shadow-sm">
                          <DollarSign size={13}/> Cobrar
                        </button>
                      )}
                      <button onClick={() => handleEliminarEvento(ev._id)}
                        className="p-2 text-xs font-bold rounded-xl bg-red-50 hover:bg-red-100 text-red-500 transition-all">
                        <Trash2 size={13}/>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Calendario + Reservas del día */}
      {activeTab === 'reservas' && <>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">

        {/* Calendario */}
        <div className="card space-y-4">
          <div className="flex items-center justify-between bg-lila-suave rounded-xl px-4 py-2.5">
            <span className="text-sm font-bold text-lila-oscuro">Reservas este mes</span>
            <span className="text-2xl font-black text-lila">{cantidadMes}</span>
          </div>

          <div className="flex items-center justify-between">
            <button onClick={() => setCalendarioFecha(d => new Date(d.getFullYear(), d.getMonth() - 1))}
              className="p-2 rounded-xl hover:bg-gray-100 transition-colors">
              <ChevronLeft size={20} className="text-gray-500"/>
            </button>
            <span className="font-black text-gray-700 capitalize">
              {calendarioFecha.toLocaleString('es-ES', { month: 'long', year: 'numeric' })}
            </span>
            <button onClick={() => setCalendarioFecha(d => new Date(d.getFullYear(), d.getMonth() + 1))}
              className="p-2 rounded-xl hover:bg-gray-100 transition-colors">
              <ChevronRight size={20} className="text-gray-500"/>
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1">
            {DIAS.map(d => (
              <div key={d} className="text-center text-[10px] font-black text-gray-400 uppercase py-1">{d}</div>
            ))}
            {Array.from({ length: primerDia }, (_, i) => <div key={`e${i}`}/>)}
            {Array.from({ length: diasMes }, (_, i) => {
              const dia = i + 1;
              const fechaISO = `${año}-${String(mes+1).padStart(2,'0')}-${String(dia).padStart(2,'0')}`;
              const cantidad = reservas.filter(r => r.fecha?.startsWith(fechaISO)).length;
              const selected = fechaSeleccionada === fechaISO;
              const hoy = new Date().toISOString().split('T')[0] === fechaISO;
              return (
                <button key={dia} onClick={() => setFechaSeleccionada(fechaISO)}
                  className={`aspect-square rounded-xl text-sm font-bold transition-all relative flex flex-col items-center justify-center ${
                    selected ? 'bg-lila text-white shadow-md'
                    : hoy    ? 'ring-2 ring-lila text-lila'
                    : 'hover:bg-gray-100 text-gray-700'
                  }`}>
                  {dia}
                  {cantidad > 0 && (
                    <span className={`text-[9px] font-black leading-none ${selected ? 'text-white/80' : 'text-lila'}`}>
                      {cantidad}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Reservas del día */}
        <div className="card min-h-[200px]">
          {!fechaSeleccionada ? (
            <div className="h-full flex flex-col items-center justify-center py-12 text-gray-400">
              <CalendarDays size={40} className="opacity-30 mb-3"/>
              <p className="text-sm font-semibold">Seleccioná un día en el calendario</p>
            </div>
          ) : (
            <div className="space-y-3">
              <h3 className="font-black text-gray-700 flex items-center gap-2">
                <Clock size={18} className="text-lila"/>
                {fechaSeleccionada.split('-').reverse().join('/')}
                <span className="bg-lila text-white text-xs px-2 py-0.5 rounded-full">{reservasDelDia.length}</span>
              </h3>
              {reservasDelDia.length === 0
                ? <p className="text-gray-400 italic text-sm py-6 text-center">No hay reservas este día</p>
                : <div className="space-y-3 max-h-[440px] overflow-y-auto pr-1">
                    {reservasDelDia.map(r => (
                      <ReservaCard key={r._id} r={r}
                        onImprimir={() => handleImprimir(r)}
                        onCobrar={() => setShowMetodoModal(r)}
                        onEliminar={() => handleEliminar(r._id)}
                      />
                    ))}
                  </div>
              }
            </div>
          )}
        </div>
      </div>

      {/* Lista de todas las reservas pendientes */}
      {reservasPendientes.length > 0 && (
        <div className="card space-y-3">
          <h3 className="font-black text-gray-700">
            Reservas pendientes de cobro ({reservasPendientes.length})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-500 text-xs uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 text-left">Cliente</th>
                  <th className="px-4 py-3 text-left">Fecha</th>
                  <th className="px-4 py-3 text-left">Pers.</th>
                  <th className="px-4 py-3 text-left">Combo / Deco</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Seña</th>
                  <th className="px-4 py-3 text-right">Resta</th>
                  <th className="px-4 py-3"/>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {reservasPendientes.map(r => {
                  const restante = (r.total || 0) - (r.senia || 0);
                  return (
                    <tr key={r._id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-4 py-3 font-semibold">
                        {r.nombreCliente}
                        {r.telefono && <span className="block text-xs text-gray-400">{r.telefono}</span>}
                      </td>
                      <td className="px-4 py-3 text-gray-600 text-xs">{r.fecha}</td>
                      <td className="px-4 py-3">{r.personas}</td>
                      <td className="px-4 py-3 text-gray-600 text-xs">
                        {r.combo?.nombre || r.decoracion?.nombre || <span className="italic text-gray-400">Solo agenda</span>}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-lila-oscuro">
                        {r.total > 0 ? `Gs ${formatGs(r.total)}` : <span className="text-gray-400 font-normal italic">Gratis</span>}
                      </td>
                      <td className="px-4 py-3 text-right text-green-600 font-semibold text-xs">
                        {r.senia ? `Gs ${formatGs(r.senia)}` : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-lila text-xs">
                        {restante > 0 ? `Gs ${formatGs(restante)}` : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex gap-1 justify-end">
                          <button onClick={() => handleImprimir(r)} title="Imprimir"
                            className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500"><Printer size={14}/></button>
                          {r.total > 0 && (
                            <button onClick={() => setShowMetodoModal(r)} title="Cobrar"
                              className="p-1.5 rounded-lg hover:bg-green-100 text-green-600"><CheckCircle size={14}/></button>
                          )}
                          <button onClick={() => handleEliminar(r._id)} title="Eliminar"
                            className="p-1.5 rounded-lg hover:bg-red-100 text-red-500"><Trash2 size={14}/></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ══ MODAL NUEVA RESERVA ══════════════════════════════ */}
      <AnimatePresence>
        {showModal && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
            onClick={e => e.target === e.currentTarget && setShowModal(false)}>
            <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">

              <div className="bg-lila text-white px-6 py-4 flex items-center justify-between shrink-0">
                <h2 className="font-black text-lg">🎉 Nueva Reserva Baby Shower</h2>
                <button onClick={() => { setShowModal(false); resetForm(); }}
                  className="p-1.5 rounded-lg hover:bg-white/20"><X size={20}/></button>
              </div>

              <div className="overflow-y-auto p-5 sm:p-6 space-y-4 flex-1">

                {/* Datos básicos */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Nombre del cliente" required>
                    <input value={form.nombre} onChange={e => setForm((p: any) => ({ ...p, nombre: e.target.value }))}
                      className="input-base" placeholder="María García"/>
                  </Field>
                  <Field label="Teléfono">
                    <input value={form.telefono} onChange={e => setForm((p: any) => ({ ...p, telefono: e.target.value }))}
                      className="input-base" placeholder="0981 000 000"/>
                  </Field>
                </div>

                {/* Seña */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Seña (Gs)">
                    <input type="number" min="0" value={form.senia}
                      onChange={e => setForm((p: any) => ({ ...p, senia: e.target.value }))}
                      className="input-base" placeholder="0"/>
                  </Field>
                  <Field label="Método de seña">
                    <select value={form.metodoPagoSenia}
                      onChange={e => setForm((p: any) => ({ ...p, metodoPagoSenia: e.target.value }))}
                      className="input-base">
                      {METODOS_PAGO.map(m => <option key={m}>{m}</option>)}
                    </select>
                  </Field>
                </div>

                {/* Fecha / Hora */}
                <div className="grid grid-cols-3 gap-3">
                  <Field label="Fecha" required className="col-span-2">
                    <input type="date" value={form.fecha}
                      onChange={e => setForm((p: any) => ({ ...p, fecha: e.target.value }))}
                      className="input-base"/>
                  </Field>
                  <Field label="Hora" required>
                    <input type="time" value={form.hora}
                      onChange={e => setForm((p: any) => ({ ...p, hora: e.target.value }))}
                      className="input-base"/>
                  </Field>
                </div>

                <Field label="Personas">
                  <input type="number" min="1" value={form.personas}
                    onChange={e => setForm((p: any) => ({ ...p, personas: e.target.value }))}
                    className="input-base w-28"/>
                </Field>

                {/* Combo */}
                {combosItems.length > 0 && (
                  <Field label="Combo">
                    <select value={form.comboIdx} onChange={e => setForm((p: any) => ({
                      ...p, comboIdx: e.target.value,
                      bocaditosSalados: [], bocaditosDulces: [], torta: '',
                      // Si elige combo, quitar decoración (incluida en el precio)
                      conDecoracion: false, precioDecoracion: 0,
                    }))} className="input-base">
                      <option value="">Sin combo</option>
                      {combosItems.map((c: any, i: number) => (
                        <option key={i} value={i}>{c.nombre} — Gs {formatGs(c.precio)} p/persona</option>
                      ))}
                    </select>
                  </Field>
                )}

                {/* Decoración (solo si no hay combo — ya está incluida en el combo) */}
                {form.comboIdx === '' && (
                  <div className="space-y-2">
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">
                      Decoración
                    </label>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setForm((p: any) => ({ ...p, conDecoracion: false, precioDecoracion: 0 }))}
                        className={`flex-1 py-2 text-sm font-bold rounded-xl border-2 transition-all ${
                          !form.conDecoracion ? 'bg-gray-100 border-gray-300 text-gray-700' : 'bg-white border-gray-200 text-gray-400'
                        }`}>
                        Sin decoración
                      </button>
                      <button
                        onClick={() => setForm((p: any) => ({ ...p, conDecoracion: true }))}
                        className={`flex-1 py-2 text-sm font-bold rounded-xl border-2 transition-all ${
                          form.conDecoracion ? 'bg-lila text-white border-lila' : 'bg-white border-gray-200 text-gray-400'
                        }`}>
                        Con decoración
                      </button>
                    </div>
                    {form.conDecoracion && (
                      <div className="mt-1">
                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">
                          Precio de decoración (Gs) por persona
                        </label>
                        <input
                          type="number" min="0"
                          value={form.precioDecoracion}
                          onChange={e => setForm((p: any) => ({ ...p, precioDecoracion: e.target.value }))}
                          className="input-base w-full"
                          placeholder="Ej: 50000"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Info: decoración incluida si hay combo */}
                {form.comboIdx !== '' && (
                  <p className="text-xs text-lila font-semibold bg-lila-suave rounded-xl px-3 py-2">
                    ✅ La decoración ya está incluida en el precio del combo.
                  </p>
                )}

                {/* Bocaditos (solo si hay combo) */}
                {form.comboIdx !== '' && (
                  <div className="space-y-4 bg-gray-50 rounded-2xl p-4 border border-gray-100">

                    {bocaditosDulcesItems.length > 0 && (
                      <div>
                        <p className="text-[11px] font-black text-gray-500 uppercase tracking-widest mb-2">
                          🍬 Bocaditos Dulces
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {bocaditosDulcesItems.map((b: string) => (
                            <button key={b} onClick={() => toggleBocadito('dulce', b)}
                              className={`text-xs px-3 py-1.5 rounded-full font-bold border-2 transition-all ${
                                form.bocaditosDulces.includes(b)
                                  ? 'bg-lila text-white border-lila'
                                  : 'bg-white text-gray-600 border-gray-200 hover:border-lila/40'
                              }`}>{b}</button>
                          ))}
                        </div>
                      </div>
                    )}

                    {bocaditosSaladosItems.length > 0 && (
                      <div>
                        <p className="text-[11px] font-black text-gray-500 uppercase tracking-widest mb-1">
                          🥟 Bocaditos Salados (Elegir hasta 5) —{' '}
                          <span className={form.bocaditosSalados.length === 5 ? 'text-green-600' : 'text-orange-500'}>
                            {form.bocaditosSalados.length}/5
                          </span>
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {bocaditosSaladosItems.map((b: string) => (
                            <button key={b} onClick={() => toggleBocadito('salado', b)}
                              className={`text-xs px-3 py-1.5 rounded-full font-bold border-2 transition-all ${
                                form.bocaditosSalados.includes(b)
                                  ? 'bg-amarillo text-lila-oscuro border-amarillo'
                                  : 'bg-white text-gray-600 border-gray-200 hover:border-amarillo/40'
                              }`}>{b}</button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Torta solo si el combo incluye "80" en el nombre (mismo criterio que generarDescripcionConsumicion) */}
                    {tortaItems.length > 0 && form.comboIdx !== '' && Number(form.comboIdx) >= 1 && (
                      <div>
                        <p className="text-[11px] font-black text-gray-500 uppercase tracking-widest mb-2">🎂 Torta</p>
                        <select value={form.torta}
                          onChange={e => setForm((p: any) => ({ ...p, torta: e.target.value }))}
                          className="input-base">
                          <option value="">Sin torta</option>
                          {tortaItems.map((t: string) => <option key={t}>{t}</option>)}
                        </select>
                      </div>
                    )}
                  </div>
                )}

                {/* Notas */}
                <Field label="Notas">
                  <textarea value={form.notas}
                    onChange={e => setForm((p: any) => ({ ...p, notas: e.target.value }))}
                    className="input-base min-h-[60px] resize-none"
                    placeholder="Alergias, preferencias, colores..."/>
                </Field>

                {/* Total */}
                <div className={`rounded-xl px-4 py-3 flex justify-between items-center ${total > 0 ? 'bg-lila-suave' : 'bg-gray-50'}`}>
                  <span className="font-black text-sm text-gray-600">TOTAL ESTIMADO</span>
                  {total > 0
                    ? <span className="text-2xl font-black text-lila">Gs {formatGs(total)}</span>
                    : <span className="text-sm font-bold text-gray-400 italic">Solo agenda (sin costo)</span>
                  }
                </div>

              </div>

              <div className="px-5 pb-5 pt-3 border-t border-gray-100 shrink-0">
                <button onClick={handleGuardar}
                  disabled={!form.nombre.trim() || !form.fecha || !form.hora}
                  className="w-full btn-primary py-3.5 text-base disabled:opacity-40 disabled:cursor-not-allowed">
                  Guardar Reserva
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ══ MODAL COBRAR ════════════════════════════════════ */}
      <AnimatePresence>
        {showMetodoModal && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
            onClick={e => e.target === e.currentTarget && setShowMetodoModal(null)}>
            <motion.div initial={{ scale: 0.95 }} animate={{ scale: 1 }} exit={{ scale: 0.95 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-sm p-6 space-y-4">

              <div className="flex items-center justify-between">
                <h3 className="font-black text-gray-800 flex items-center gap-2">
                  <Wallet size={20} className="text-lila"/> Cobrar Reserva
                </h3>
                <button onClick={() => setShowMetodoModal(null)} className="p-1.5 rounded-xl hover:bg-gray-100">
                  <X size={18}/>
                </button>
              </div>

              {/* Resumen */}
              <div className="bg-lila-suave rounded-xl px-4 py-3 space-y-1">
                <p className="font-bold text-gray-800">{showMetodoModal.nombreCliente}</p>
                <p className="text-xs text-gray-500">{showMetodoModal.fecha} · {showMetodoModal.personas} personas</p>
                {showMetodoModal.combo?.nombre && <p className="text-xs text-lila font-bold">{showMetodoModal.combo.nombre}</p>}
                <div className="pt-1 space-y-0.5">
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-600">Total reserva</span>
                    <span className="font-black text-lila-oscuro">Gs {formatGs(showMetodoModal.total)}</span>
                  </div>
                  {(showMetodoModal.senia || 0) > 0 && (
                    <div className="flex justify-between text-xs text-green-600 font-semibold">
                      <span>Seña ya abonada ({showMetodoModal.metodoPagoSenia})</span>
                      <span>- Gs {formatGs(showMetodoModal.senia)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-black text-lila border-t border-lila/20 pt-1 mt-1">
                    <span>Restante a cobrar</span>
                    <span>Gs {formatGs(Math.max((showMetodoModal.total || 0) - (showMetodoModal.senia || 0), 0))}</span>
                  </div>
                </div>
              </div>

              <div>
                <p className="text-xs font-black text-gray-400 uppercase tracking-widest mb-2">Método de pago</p>
                <div className="grid grid-cols-1 gap-2">
                  {METODOS_PAGO.map(m => (
                    <button key={m} onClick={() => handleCobrar(showMetodoModal, m)}
                      className="flex items-center gap-3 px-4 py-3 rounded-xl border-2 border-gray-100 hover:border-lila hover:bg-lila-suave transition-all font-semibold text-gray-700 text-left">
                      <CreditCard size={16} className="text-lila shrink-0"/> {m}
                    </button>
                  ))}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      </>}

      {/* ══ MODAL NUEVO / EDITAR EVENTO ══════════════════════ */}
      <AnimatePresence>
        {showEventoModal && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
            onClick={e => e.target === e.currentTarget && setShowEventoModal(false)}>
            <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">

              <div className="bg-lila text-white px-6 py-4 flex items-center justify-between shrink-0">
                <h2 className="font-black text-lg flex items-center gap-2">
                  <PartyPopper size={20}/> {eventoEditId ? 'Editar Evento' : 'Nuevo Evento'}
                </h2>
                <button onClick={() => setShowEventoModal(false)} className="p-1.5 rounded-lg hover:bg-white/20"><X size={20}/></button>
              </div>

              <div className="overflow-y-auto p-5 space-y-4 flex-1">

                {/* Datos básicos */}
                <Field label="Nombre del evento" required>
                  <input value={eventoForm.nombre}
                    onChange={e => setEventoForm((p: any) => ({ ...p, nombre: e.target.value }))}
                    className="input-base" placeholder="Cumpleaños, Casamiento, etc."/>
                </Field>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Cliente">
                    <input value={eventoForm.clienteNombre}
                      onChange={e => setEventoForm((p: any) => ({ ...p, clienteNombre: e.target.value }))}
                      className="input-base" placeholder="Nombre del cliente"/>
                  </Field>
                  <Field label="Teléfono">
                    <input value={eventoForm.clienteTelefono}
                      onChange={e => setEventoForm((p: any) => ({ ...p, clienteTelefono: e.target.value }))}
                      className="input-base" placeholder="0981 000 000"/>
                  </Field>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <Field label="Fecha" className="col-span-2">
                    <input type="date" value={eventoForm.fecha}
                      onChange={e => setEventoForm((p: any) => ({ ...p, fecha: e.target.value }))}
                      className="input-base"/>
                  </Field>
                  <Field label="Hora">
                    <input type="time" value={eventoForm.hora}
                      onChange={e => setEventoForm((p: any) => ({ ...p, hora: e.target.value }))}
                      className="input-base"/>
                  </Field>
                </div>

                {/* Decoración */}
                <div className="space-y-2">
                  <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">Decoración</label>
                  <div className="flex gap-2">
                    <button onClick={() => setEventoForm((p: any) => ({ ...p, decoracion: false, precioDecoracion: 0 }))}
                      className={`flex-1 py-2 text-sm font-bold rounded-xl border-2 transition-all ${!eventoForm.decoracion ? 'bg-gray-100 border-gray-300 text-gray-700' : 'bg-white border-gray-200 text-gray-400'}`}>
                      Sin decoración
                    </button>
                    <button onClick={() => setEventoForm((p: any) => ({ ...p, decoracion: true }))}
                      className={`flex-1 py-2 text-sm font-bold rounded-xl border-2 transition-all ${eventoForm.decoracion ? 'bg-lila text-white border-lila' : 'bg-white border-gray-200 text-gray-400'}`}>
                      Con decoración
                    </button>
                  </div>
                  {eventoForm.decoracion && (
                    <Field label="Precio de decoración (Gs)">
                      <input type="number" min="0" value={eventoForm.precioDecoracion}
                        onChange={e => setEventoForm((p: any) => ({ ...p, precioDecoracion: e.target.value }))}
                        className="input-base" placeholder="0"/>
                    </Field>
                  )}
                </div>

                {/* Seña (solo al crear — si se edita ya fue enviada a caja) */}
                {!eventoEditId && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label="Seña (Gs)">
                      <input type="number" min="0" value={eventoForm.senia}
                        onChange={e => setEventoForm((p: any) => ({ ...p, senia: e.target.value }))}
                        className="input-base" placeholder="0"/>
                    </Field>
                    <Field label="Método de seña">
                      <select value={eventoForm.metodoPagoSenia}
                        onChange={e => setEventoForm((p: any) => ({ ...p, metodoPagoSenia: e.target.value }))}
                        className="input-base">
                        {METODOS_PAGO.map(m => <option key={m}>{m}</option>)}
                      </select>
                    </Field>
                  </div>
                )}
                {eventoEditId && (eventoForm.senia > 0) && (
                  <div className="bg-green-50 border border-green-200 rounded-xl px-4 py-2.5 flex items-center gap-2">
                    <Tag size={14} className="text-green-600 shrink-0"/>
                    <span className="text-sm font-bold text-green-700">
                      Seña registrada: Gs {formatGs(Number(eventoForm.senia))} ({eventoForm.metodoPagoSenia})
                    </span>
                  </div>
                )}

                {/* Menús */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">Menús</label>
                    <button onClick={addMenuEvento}
                      className="flex items-center gap-1.5 text-xs font-bold text-lila hover:text-lila-oscuro px-3 py-1.5 bg-lila-suave rounded-xl transition-all">
                      <PlusCircle size={14}/> Agregar menú
                    </button>
                  </div>

                  {eventoForm.menus.length === 0 && (
                    <p className="text-xs text-gray-400 italic text-center py-3">No hay menús. Agregá uno arriba.</p>
                  )}

                  {eventoForm.menus.map((menu: any, mi: number) => {
                    const busquedaLower = (menu._busqueda || '').toLowerCase();
                    const productosFiltrados = busquedaLower.length > 0
                      ? productos.filter(p => p.nombre.toLowerCase().includes(busquedaLower)).slice(0, 8)
                      : [];
                    return (
                      <div key={mi} className="border-2 border-gray-100 rounded-2xl p-4 space-y-3 bg-gray-50/50">
                        <div className="flex items-center gap-2">
                          <input value={menu.nombre}
                            onChange={e => updateMenu(mi, 'nombre', e.target.value)}
                            className="input-base flex-1 font-bold" placeholder="Nombre del menú"/>
                          <button onClick={() => removeMenuEvento(mi)}
                            className="p-2 rounded-xl hover:bg-red-100 text-red-400 transition-all shrink-0">
                            <Trash2 size={15}/>
                          </button>
                        </div>

                        {/* Items del menú */}
                        <div className="relative">
                          <div className="flex gap-2">
                            <input value={menu._busqueda || ''}
                              onChange={e => updateMenu(mi, '_busqueda', e.target.value)}
                              className="input-base flex-1 text-sm"
                              placeholder="Buscar producto..."/>
                          </div>
                          {productosFiltrados.length > 0 && (
                            <div className="absolute z-10 top-full mt-1 left-0 right-0 bg-white border border-gray-200 rounded-xl shadow-lg overflow-hidden max-h-44 overflow-y-auto">
                              {productosFiltrados.map((prod: any) => (
                                <button key={prod._id || prod.nombre}
                                  onClick={() => addItemToMenu(mi, prod.nombre)}
                                  className="w-full text-left px-3 py-2.5 hover:bg-lila-suave text-sm font-semibold text-gray-700 flex items-center justify-between border-b border-gray-50 last:border-0 transition-colors">
                                  <span>{prod.nombre}</span>
                                  <Plus size={14} className="text-lila shrink-0"/>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {menu.items.length > 0 && (
                          <div className="space-y-1.5">
                            {menu.items.map((it: any, ii: number) => (
                              <div key={ii} className="flex items-center gap-2 bg-white rounded-xl px-3 py-2 border border-gray-100">
                                <span className="flex-1 text-sm font-semibold text-gray-700 truncate">{it.producto}</span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button onClick={() => updateItemCantidad(mi, ii, -1)}
                                    className="w-6 h-6 rounded-lg bg-gray-100 hover:bg-gray-200 text-sm font-black flex items-center justify-center transition-all">−</button>
                                  <span className="w-6 text-center text-sm font-black">{it.cantidad}</span>
                                  <button onClick={() => updateItemCantidad(mi, ii, 1)}
                                    className="w-6 h-6 rounded-lg bg-lila-suave hover:bg-lila/20 text-lila text-sm font-black flex items-center justify-center transition-all">+</button>
                                  <button onClick={() => removeItemFromMenu(mi, ii)}
                                    className="w-6 h-6 rounded-lg hover:bg-red-100 text-red-400 flex items-center justify-center ml-1 transition-all">
                                    <X size={12}/>
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Precio del menú */}
                        <div className="grid grid-cols-2 gap-2">
                          <Field label="Personas">
                            <input type="number" min="1" value={menu.personas}
                              onChange={e => updateMenu(mi, 'personas', e.target.value)}
                              className="input-base"/>
                          </Field>
                          <Field label="Tipo de precio">
                            <select value={menu.precioTipo} onChange={e => updateMenu(mi, 'precioTipo', e.target.value)}
                              className="input-base">
                              <option value="por-persona">Por persona</option>
                              <option value="por-evento">Por evento</option>
                            </select>
                          </Field>
                        </div>
                        <Field label={menu.precioTipo === 'por-persona' ? 'Precio por persona (Gs)' : 'Precio del evento (Gs)'}>
                          <input type="number" min="0" value={menu.precio}
                            onChange={e => updateMenu(mi, 'precio', e.target.value)}
                            className="input-base" placeholder="0"/>
                        </Field>
                        <div className="text-right">
                          <span className="text-xs text-gray-400">Subtotal: </span>
                          <span className="text-sm font-black text-lila">
                            Gs {formatGs(menu.precioTipo === 'por-persona'
                              ? Number(menu.precio || 0) * Number(menu.personas || 1)
                              : Number(menu.precio || 0))}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Confirmado */}
                <div className="flex items-center gap-3">
                  <button onClick={() => setEventoForm((p: any) => ({ ...p, confirmado: !p.confirmado }))}
                    className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center transition-all ${eventoForm.confirmado ? 'bg-lila border-lila' : 'border-gray-300 bg-white'}`}>
                    {eventoForm.confirmado && <CheckCircle size={14} className="text-white"/>}
                  </button>
                  <span className="text-sm font-semibold text-gray-600">Evento confirmado</span>
                </div>

                {/* Notas */}
                <Field label="Notas">
                  <textarea value={eventoForm.notas}
                    onChange={e => setEventoForm((p: any) => ({ ...p, notas: e.target.value }))}
                    className="input-base min-h-[60px] resize-none" placeholder="Detalles adicionales..."/>
                </Field>

                {/* Total */}
                <div className="bg-lila-suave rounded-xl px-4 py-3 flex justify-between items-center">
                  <span className="font-black text-sm text-gray-600">TOTAL EVENTO</span>
                  <span className="text-2xl font-black text-lila">Gs {formatGs(calcEventoTotal(eventoForm))}</span>
                </div>

              </div>

              <div className="px-5 pb-5 pt-3 border-t border-gray-100 shrink-0">
                <button onClick={handleGuardarEvento}
                  disabled={!eventoForm.nombre.trim()}
                  className="w-full btn-primary py-3.5 text-base disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2">
                  <Save size={18}/> {eventoEditId ? 'Guardar cambios' : 'Crear Evento'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ══ MODAL COBRAR EVENTO ═════════════════════════════ */}
      <AnimatePresence>
        {showEventoPagar && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
            onClick={e => e.target === e.currentTarget && setShowEventoPagar(null)}>
            <motion.div initial={{ scale: 0.95 }} animate={{ scale: 1 }} exit={{ scale: 0.95 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-sm p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-black text-gray-800 flex items-center gap-2">
                  <DollarSign size={20} className="text-lila"/> Cobrar Evento
                </h3>
                <button onClick={() => setShowEventoPagar(null)} className="p-1.5 rounded-xl hover:bg-gray-100"><X size={18}/></button>
              </div>
              <div className="bg-lila-suave rounded-xl px-4 py-3 space-y-1">
                <p className="font-bold text-gray-800">{showEventoPagar.nombre}</p>
                {showEventoPagar.clienteNombre && <p className="text-xs text-gray-500">{showEventoPagar.clienteNombre}</p>}
                {showEventoPagar.fecha && <p className="text-xs text-gray-500">{showEventoPagar.fecha}{showEventoPagar.hora ? ` · ${showEventoPagar.hora}` : ''}</p>}
                <div className="pt-1 space-y-0.5 border-t border-lila/20 mt-1">
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-600">Total evento</span>
                    <span className="font-black text-lila-oscuro">Gs {formatGs(showEventoPagar.total || calcEventoTotal(showEventoPagar))}</span>
                  </div>
                  {(showEventoPagar.senia || 0) > 0 && (
                    <div className="flex justify-between text-xs text-green-600 font-semibold">
                      <span>Seña ya abonada ({showEventoPagar.metodoPagoSenia})</span>
                      <span>- Gs {formatGs(showEventoPagar.senia)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-black text-lila pt-1">
                    <span>Restante a cobrar</span>
                    <span>Gs {formatGs(Math.max((showEventoPagar.total || calcEventoTotal(showEventoPagar)) - (showEventoPagar.senia || 0), 0))}</span>
                  </div>
                </div>
              </div>
              <div>
                <p className="text-xs font-black text-gray-400 uppercase tracking-widest mb-2">Método de pago</p>
                <div className="grid grid-cols-1 gap-2">
                  {METODOS_PAGO.map(m => (
                    <button key={m} onClick={() => handlePagarEvento(showEventoPagar, m)}
                      className="flex items-center gap-3 px-4 py-3 rounded-xl border-2 border-gray-100 hover:border-lila hover:bg-lila-suave transition-all font-semibold text-gray-700 text-left">
                      <CreditCard size={16} className="text-lila shrink-0"/> {m}
                    </button>
                  ))}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
}

// ─── Auxiliares ──────────────────────────────────────────────
function Field({ label, children, required, className = '' }: any) {
  return (
    <div className={`space-y-1 ${className}`}>
      <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">
        {label}{required && <span className="text-red-400 ml-1">*</span>}
      </label>
      {children}
    </div>
  );
}

function ReservaCard({ r, onImprimir, onCobrar, onEliminar }: any) {
  const restante = (r.total || 0) - (r.senia || 0);
  const tieneDeuda = r.total > 0;

  return (
    <div className={`bg-white border-2 rounded-2xl p-4 space-y-2 transition-all ${
      r.pagado ? 'border-green-200 opacity-60' : tieneDeuda ? 'border-lila/20 hover:border-lila/40' : 'border-gray-100'
    }`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="font-black text-gray-800">{r.nombreCliente}</h4>
          {r.telefono && <p className="text-xs text-gray-500 flex items-center gap-1"><Phone size={10}/> {r.telefono}</p>}
          <p className="text-xs text-gray-500 flex items-center gap-1"><Clock size={10}/> {r.fecha}</p>
          <p className="text-xs text-gray-500 flex items-center gap-1"><Users size={10}/> {r.personas} personas</p>
          {r.senia > 0 && (
            <p className="text-xs text-green-600 font-bold flex items-center gap-1">
              <Tag size={10}/> Seña: Gs {formatGs(r.senia)} ({r.metodoPagoSenia})
            </p>
          )}
          {r.combo?.nombre && <p className="text-xs text-lila font-bold">{r.combo.nombre}</p>}
          {r.decoracion?.nombre && <p className="text-xs text-purple-500 font-bold">Deco: {r.decoracion.nombre}</p>}
          {r.notas && <p className="text-xs text-orange-500 italic">📝 {r.notas}</p>}
        </div>
        <div className="text-right shrink-0">
          {r.total > 0
            ? <>
                <p className="text-lg font-black text-lila-oscuro">Gs {formatGs(r.total)}</p>
                {restante > 0 && <p className="text-xs text-lila font-bold">Resta: Gs {formatGs(restante)}</p>}
              </>
            : <span className="text-xs text-gray-400 italic font-semibold">Solo agenda</span>
          }
          {r.pagado && <p className="text-xs text-green-600 font-black">✅ PAGADO</p>}
        </div>
      </div>

      {r.descripcionConsumicion && (
        <details className="text-xs text-gray-600">
          <summary className="cursor-pointer font-bold text-gray-500 hover:text-lila">Ver consumición</summary>
          <pre className="mt-1 whitespace-pre-wrap font-sans bg-gray-50 p-2 rounded-lg text-xs">{r.descripcionConsumicion}</pre>
        </details>
      )}

      <div className="flex gap-2 pt-1">
        <button onClick={onImprimir}
          className="flex-1 py-2 text-xs font-bold rounded-xl bg-gray-100 hover:bg-gray-200 flex items-center justify-center gap-1.5 text-gray-600 transition-all">
          <Printer size={13}/> Imprimir
        </button>
        {tieneDeuda && !r.pagado && (
          <button onClick={onCobrar}
            className="flex-1 py-2 text-xs font-bold rounded-xl bg-green-500 hover:bg-green-600 text-white flex items-center justify-center gap-1.5 transition-all shadow-sm">
            <CheckCircle size={13}/> Cobrar
          </button>
        )}
        <button onClick={onEliminar}
          className="p-2 text-xs font-bold rounded-xl bg-red-50 hover:bg-red-100 text-red-500 transition-all">
          <Trash2 size={13}/>
        </button>
      </div>
    </div>
  );
}
