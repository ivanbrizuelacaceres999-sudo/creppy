import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Receipt, Calendar, X, Printer, Loader2, Utensils, Truck, ShoppingBag, ShoppingCart } from 'lucide-react';
import { api, imprimirHTML } from '../api';
import { Local } from '../types';

// ─── Helpers ────────────────────────────────────────────────
const formatGs = (n: number) =>
  Math.round(n || 0).toLocaleString('es-PY').replace(/,/g, '.');

// Fecha local (no UTC) en formato YYYY-MM-DD, para el input type="date".
const hoyISO = () => {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
};

// Mismos logos que usan Mesas/Delivery/Ventas al imprimir — se duplican acá
// (igual que en cada uno de esos archivos) porque el HTML de impresión no
// puede depender de imports de imagen: se abre en su propia ventana/iframe
// sin el resto de la app.
const SGT_PEPPERS_LOGO_HTML = `
  <div style="text-align:center;margin-bottom:6px;">
    <div style="width:130px;height:130px;border-radius:50%;background:#000;border:5px solid #fff;box-shadow:0 0 0 1.5px #000;box-sizing:border-box;display:inline-flex;flex-direction:column;align-items:center;justify-content:center;position:relative;overflow:hidden;">
      <div style="position:absolute;top:16px;left:16px;right:16px;bottom:16px;border-radius:50%;border:2px dotted #fff;"></div>
      <span style="color:#fff;font-weight:900;font-size:16px;letter-spacing:1px;font-family:Arial,sans-serif;">SGT.</span>
      <span style="color:#fff;font-weight:900;font-size:24px;line-height:1.15;font-family:Arial,sans-serif;">PEPPER'S</span>
      <span style="color:#fff;font-weight:600;font-size:8px;letter-spacing:2px;margin-top:4px;font-family:Arial,sans-serif;">VILLARRICA-PY</span>
    </div>
  </div>`;

const CREPPY_LOGO_HTML = `
  <div style="text-align:center;margin-bottom:4px;">
    <svg viewBox="215 35 250 250" width="140" height="140" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <path id="arcTopTk" d="M 230,160 A 110,110 0 0,1 450,160"/>
        <path id="arcBotTk" d="M 248,160 A 92,92 0 0,0 432,160"/>
      </defs>
      <circle cx="340" cy="160" r="118" fill="none" stroke="#000" stroke-width="5"/>
      <circle cx="340" cy="160" r="110" fill="none" stroke="#000" stroke-width="1.5"/>
      <text font-size="15" font-family="Arial,sans-serif" fill="#000" font-style="italic" font-weight="bold" letter-spacing="1">
        <textPath href="#arcTopTk" startOffset="50%" text-anchor="middle" dy="13">waffles &amp; crepes</textPath>
      </text>
      <text x="340" y="178" text-anchor="middle" font-size="72" font-weight="900" font-style="italic" font-family="'Brush Script MT','Segoe Script',cursive" fill="#000">Creppy</text>
      <text font-size="14" font-family="Arial,sans-serif" fill="#000" font-style="italic" font-weight="bold" letter-spacing="2">
        <textPath href="#arcBotTk" startOffset="50%" text-anchor="middle" dy="-6">est. 2022</textPath>
      </text>
    </svg>
  </div>`;

const TITULO_POR_CANAL: Record<string, (ref: any) => string> = {
  mesa:     (ref) => `Mesa ${ref}`,
  delivery: (ref) => `Delivery #${ref}`,
  retiro:   (ref) => `A Retirar #${ref}`,
  venta:    (ref) => `Pedido ${ref}`,
};

const ICONO_POR_CANAL: Record<string, any> = {
  mesa: Utensils, delivery: Truck, retiro: ShoppingBag, venta: ShoppingCart,
};

const LABEL_POR_CANAL: Record<string, string> = {
  mesa: 'Mesa', delivery: 'Delivery', retiro: 'A Retirar', venta: 'Venta Rápida',
};

// Reconstruye el HTML del ticket EXACTAMENTE como salió impreso — a partir
// del snapshot ya guardado en la base (lineas/pagos/descuento/etc.), no del
// estado en memoria de ninguna sección (el ticket puede tener meses).
const construirHTMLTicket = (ticket: any): string => {
  const logo = ticket.local === 'senor-mostaza' ? SGT_PEPPERS_LOGO_HTML : CREPPY_LOGO_HTML;
  const titulo = (TITULO_POR_CANAL[ticket.canal] || ((r: any) => `#${r}`))(ticket.referencia);
  const fecha = ticket.cerradaEn ? new Date(ticket.cerradaEn).toLocaleString('es-PY') : '';

  const itemsHTML = (ticket.lineas || []).map((item: any) => `<tr>
    <td style="padding:4px 8px;text-align:center;">${item.cantidad}</td>
    <td style="padding:4px 8px;">
      ${item.producto}
      ${item.agregados?.length ? item.agregados.map((agr: string) => `<br/><small style="color:#888">+ ${agr}</small>`).join('') : ''}
      ${item.nota ? `<br/><small style="color:#b45309;font-weight:700;">⚠ ${item.nota}</small>` : ''}
    </td>
    <td style="padding:4px 8px;text-align:right;">Gs ${formatGs(item.precioVentaUnitario)}</td>
    <td style="padding:4px 8px;text-align:right;font-weight:bold;">Gs ${formatGs(item.totalLinea)}</td>
  </tr>`).join('');

  const pagosHTML = (ticket.pagos || []).map((p: any) => `<tr>
    <td style="padding:3px 8px;">${p.metodo}</td>
    <td style="padding:3px 8px;text-align:right;font-weight:bold;">Gs ${formatGs(p.monto)}</td>
  </tr>`).join('');

  const clienteLinea = [ticket.cliente?.nombre, ticket.cliente?.telefono, ticket.cliente?.ruc]
    .filter(Boolean).join(' · ');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8"/>
  <title>${titulo}</title>
  <style>
    @page { size: 80mm auto; margin: 0; }
    * { margin:0; padding:0; box-sizing:border-box; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    body { font-family: Arial, sans-serif; font-size: 12px; color: #111; width: 80mm; margin: 0; padding: 6px 0 20px 0; }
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
  ${logo}
  <h1>${titulo}</h1>
  <p class="sub">${fecha}</p>
  ${clienteLinea ? `<p class="sub">${clienteLinea}</p>` : ''}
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
    <tbody>${itemsHTML}</tbody>
  </table>
  <hr/>
  ${ticket.descuento > 0 ? `
  <table>
    <tr class="descuento-row"><td>Subtotal</td><td style="text-align:right">Gs ${formatGs(ticket.subtotal)}</td></tr>
    <tr class="descuento-row"><td>Descuento</td><td style="text-align:right">-Gs ${formatGs(ticket.descuento)}</td></tr>
  </table>` : ''}
  <table>
    <tr class="total-row">
      <td>TOTAL</td>
      <td style="text-align:right">Gs ${formatGs(ticket.totalCobrado)}</td>
    </tr>
  </table>
  ${ticket.pagos?.length ? `
  <hr/>
  <table>
    <thead><tr><th>Pago</th><th style="text-align:right">Monto</th></tr></thead>
    <tbody>${pagosHTML}</tbody>
  </table>` : ''}
  <hr/>
  <p class="gracias">¡Gracias por su compra!</p>
</body>
</html>`;
};

// ────────────────────────────────────────────────────────────
// Historial de tickets — elegís una fecha y ves la copia de cada ticket
// tal cual salió impreso (misma plantilla que usa cada sección al
// imprimir la cuenta), sin tener que buscar el papel físico.
export default function Tickets({ local }: { local?: Local }) {
  const [fecha, setFecha] = useState(hoyISO());
  const [tickets, setTickets] = useState<any[]>([]);
  const [cargando, setCargando] = useState(false);
  const [seleccionado, setSeleccionado] = useState<any | null>(null);
  const [reimprimiendo, setReimprimiendo] = useState(false);

  const fetchTickets = async () => {
    setCargando(true);
    try {
      // Rango del día completo en hora local, no UTC — si no, los tickets
      // de la noche (después de las 21hs en Paraguay) quedan fechados al
      // día siguiente y no aparecen al elegir "hoy".
      const desde = new Date(`${fecha}T00:00:00`);
      const hasta = new Date(`${fecha}T23:59:59.999`);
      const r = await api.getTickets({ desde: desde.toISOString(), hasta: hasta.toISOString(), local });
      setTickets(r?.ok ? r.tickets : []);
    } catch (err) {
      console.error(err);
      setTickets([]);
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => { fetchTickets(); }, [fecha, local]);

  const handleReimprimir = async (ticket: any) => {
    if (reimprimiendo) return;
    setReimprimiendo(true);
    try {
      await imprimirHTML(construirHTMLTicket(ticket));
    } finally {
      setReimprimiendo(false);
    }
  };

  const totalDelDia = tickets.reduce((a, t) => a + (t.totalCobrado || 0), 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-lila-suave rounded-xl text-lila"><Receipt size={26} /></div>
          <div>
            <h1 className="text-2xl font-black text-gray-900">Tickets</h1>
            <p className="text-xs text-gray-400 font-bold uppercase tracking-widest">Historial de comprobantes</p>
          </div>
        </div>

        <div className="flex items-center gap-2 bg-white rounded-2xl border-2 border-gray-100 px-4 py-2.5 shadow-sm">
          <Calendar size={16} className="text-gray-400 shrink-0" />
          <input
            type="date" value={fecha}
            onChange={e => setFecha(e.target.value)}
            className="text-sm font-bold text-gray-700 outline-none bg-transparent"
          />
        </div>
      </div>

      {/* Resumen del día */}
      {!cargando && tickets.length > 0 && (
        <div className="card p-4 flex items-center justify-between">
          <p className="text-sm font-bold text-gray-500">
            {tickets.length} ticket{tickets.length !== 1 ? 's' : ''} este día
          </p>
          <p className="text-lg font-black text-lila-oscuro">Gs {formatGs(totalDelDia)}</p>
        </div>
      )}

      {/* Lista */}
      {cargando ? (
        <div className="card py-16 text-center text-gray-400">
          <Loader2 size={32} className="mx-auto mb-2 animate-spin" />
          <p className="font-bold">Buscando tickets...</p>
        </div>
      ) : tickets.length === 0 ? (
        <div className="card py-16 text-center text-gray-400">
          <Receipt size={40} className="mx-auto mb-2 opacity-20" />
          <p className="font-bold">Sin tickets en esta fecha</p>
        </div>
      ) : (
        <div className="space-y-2">
          {tickets.map((t) => {
            const Icono = ICONO_POR_CANAL[t.canal] || Receipt;
            const hora = t.cerradaEn ? new Date(t.cerradaEn).toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' }) : '';
            return (
              <button
                key={t._id}
                onClick={() => setSeleccionado(t)}
                className="w-full flex items-center justify-between gap-3 bg-white rounded-2xl border-2 border-gray-100 p-3.5 hover:border-lila/40 hover:shadow-md transition-all text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2 bg-lila-suave rounded-xl text-lila shrink-0"><Icono size={18} /></div>
                  <div className="min-w-0">
                    <p className="font-black text-gray-900 truncate">
                      {LABEL_POR_CANAL[t.canal] || t.canal} {t.referencia}
                    </p>
                    <p className="text-xs text-gray-400 font-semibold">
                      {hora} · {(t.lineas || []).length} producto{(t.lineas || []).length !== 1 ? 's' : ''}
                      {t.cliente?.nombre ? ` · ${t.cliente.nombre}` : ''}
                    </p>
                  </div>
                </div>
                <p className="font-black text-lila-oscuro shrink-0">Gs {formatGs(t.totalCobrado)}</p>
              </button>
            );
          })}
        </div>
      )}

      {/* ── Modal: vista del ticket como salió impreso ── */}
      <AnimatePresence>
        {seleccionado && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
            onClick={() => setSeleccionado(null)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-sm max-h-[90vh] flex flex-col overflow-hidden"
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 shrink-0">
                <h2 className="font-black text-gray-900">
                  {LABEL_POR_CANAL[seleccionado.canal] || seleccionado.canal} {seleccionado.referencia}
                </h2>
                <button onClick={() => setSeleccionado(null)} className="p-2 hover:bg-gray-100 rounded-xl"><X size={20} /></button>
              </div>

              {/* La "foto del papel": el mismo HTML que se manda a imprimir,
                  renderizado adentro de un iframe aislado (así el <style>
                  del ticket, pensado para 80mm de ancho, no choca con el
                  del resto de la app). */}
              <div className="flex-1 overflow-y-auto bg-gray-100 p-4 flex justify-center">
                <div className="bg-white shadow-lg" style={{ width: '80mm' }}>
                  <iframe
                    title="ticket"
                    srcDoc={construirHTMLTicket(seleccionado)}
                    style={{ width: '100%', height: '70vh', border: 'none', display: 'block' }}
                  />
                </div>
              </div>

              <div className="p-4 border-t border-gray-100 shrink-0">
                <button
                  onClick={() => handleReimprimir(seleccionado)}
                  disabled={reimprimiendo}
                  className="btn-primary w-full py-3 font-black flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {reimprimiendo ? <Loader2 size={18} className="animate-spin" /> : <Printer size={18} />}
                  {reimprimiendo ? 'Imprimiendo...' : 'Reimprimir'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
