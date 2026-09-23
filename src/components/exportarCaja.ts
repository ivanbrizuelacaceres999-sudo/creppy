/**
 * exportarCaja.ts — Exportación a Excel del registro de caja (día, semana o mes).
 *
 * Un solo libro por período:
 *  - Hoja "Resumen": ventas, costo, GANANCIA REAL, totales por método de
 *    pago y por canal, desglose por día (semana/mes), movimientos de caja y
 *    lista de tickets con enlace a su hoja.
 *  - Una hoja por ticket: copia del ticket con sus productos, precio de
 *    costo, pagos y la ganancia de ese ticket.
 *
 * Los montos se escriben como números (formato #.##0), así se pueden sumar
 * y filtrar en Excel.
 */

import * as XLSX from 'xlsx';
import { ajustarPagosAlTotal } from '../lib/pagos';

type Celda = string | number | null;
type Fila = Celda[];

const FORMATO_GS = '#,##0';

const CANAL_LABEL: Record<string, string> = {
  mesa: 'Mesa',
  delivery: 'Delivery',
  retiro: 'A Retirar',
  venta: 'Venta rápida',
};
const canalLabel = (canal: string) => CANAL_LABEL[canal] || canal || '—';

const fecha = (d: any) => (d ? new Date(d).toLocaleDateString('es-PY') : '—');
const hora = (d: any) => (d ? new Date(d).toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' }) : '—');
const pct = (parte: number, total: number) => (total > 0 ? `${((parte / total) * 100).toFixed(1)}%` : '0%');
const suma = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + (Number(f(x)) || 0), 0);

// Nombre de hoja: único, sin caracteres prohibidos y de 31 caracteres como máximo.
const nombreHojaTicket = (t: any, i: number) =>
  `${String(i + 1).padStart(3, '0')} ${canalLabel(t.canal)} ${t.referencia ?? ''}`
    .replace(/[\\/?*[\]:]/g, '')
    .slice(0, 31)
    .trim();

// Arma la hoja y aplica: formato de guaraníes a los números, anchos de
// columna y enlaces internos.
function crearHoja(filas: Fila[], anchos: number[], enlaces: { fila: number; col: number; hoja: string }[] = []) {
  const ws = XLSX.utils.aoa_to_sheet(filas);
  const rango = XLSX.utils.decode_range(ws['!ref'] || 'A1');
  for (let R = rango.s.r; R <= rango.e.r; R++) {
    for (let C = rango.s.c; C <= rango.e.c; C++) {
      const celda = ws[XLSX.utils.encode_cell({ r: R, c: C })];
      if (celda && celda.t === 'n') celda.z = FORMATO_GS;
    }
  }
  enlaces.forEach(({ fila, col, hoja }) => {
    const celda = ws[XLSX.utils.encode_cell({ r: fila, c: col })];
    if (celda) celda.l = { Target: `#'${hoja}'!A1`, Tooltip: `Ir a ${hoja}` };
  });
  ws['!cols'] = anchos.map(wch => ({ wch }));
  return ws;
}

export interface ExportacionPeriodo {
  tipo: 'Día' | 'Semana' | 'Mes';
  etiqueta: string;          // ej. "23/09/2026", "22/09 al 28/09", "septiembre de 2026"
  local: string;             // nombre visible del local
  tickets: any[];            // tickets del período (ya filtrados por local)
  cajas: any[];              // registros de caja del período (movimientos, caja inicial)
}

export function exportarPeriodoExcel({ tipo, etiqueta, local, tickets, cajas }: ExportacionPeriodo) {
  const ts = [...tickets].sort((a, b) => new Date(a.cerradaEn).getTime() - new Date(b.cerradaEn).getTime());
  const hojasTicket = ts.map(nombreHojaTicket);

  // ── Totales de ventas (desde los tickets: son lo realmente cobrado) ──
  const subtotal   = suma(ts, t => t.subtotal);
  const descuentos = suma(ts, t => t.descuento);
  const cobrado    = suma(ts, t => t.totalCobrado);
  const costo      = suma(ts, t => t.totalCosto);
  const ganancia   = suma(ts, t => t.gananciaTotal);

  // Tickets viejos pueden tener pagos por encima de lo cobrado (vuelto que se
  // guardó como pago): se ajustan a lo realmente cobrado para no inflar el resumen.
  const porMetodo = new Map<string, number>();
  ts.forEach(t => ajustarPagosAlTotal(t.pagos || [], Number(t.totalCobrado) || 0).forEach((p: any) => {
    const metodo = p.metodo || 'Sin definir';
    porMetodo.set(metodo, (porMetodo.get(metodo) || 0) + (Number(p.monto) || 0));
  }));

  // ── Movimientos de caja (desde los registros de caja) ──
  const movimientos = cajas.flatMap(c => [
    ...(c.retiros || []).map((r: any) => ({ fecha: c.fecha, hora: r.hora || '', tipo: 'Retiro', descripcion: r.descripcion || '', monto: -(Number(r.monto) || 0) })),
    ...(c.ingresos || []).map((r: any) => ({ fecha: c.fecha, hora: r.hora || '', tipo: 'Ingreso', descripcion: r.descripcion || '', monto: Number(r.monto) || 0 })),
  ]);
  const totalRetiros  = -suma(movimientos.filter(m => m.monto < 0), m => m.monto);
  const totalIngresos = suma(movimientos.filter(m => m.monto > 0), m => m.monto);

  // ── Hoja Resumen ─────────────────────────────────────────
  const R: Fila[] = [];
  const enlaces: { fila: number; col: number; hoja: string }[] = [];
  R.push([`${local} — Registro de caja`]);
  R.push([`${tipo}: ${etiqueta}`]);
  R.push([`Generado: ${new Date().toLocaleString('es-PY')}`]);
  R.push([]);
  R.push(['VENTAS', 'Gs']);
  R.push(['Tickets', ts.length]);
  R.push(['Facturación (antes de descuentos)', subtotal]);
  R.push(['Descuentos', -descuentos]);
  R.push(['Total cobrado', cobrado]);
  R.push(['Costo de lo vendido', -costo]);
  R.push(['★ GANANCIA REAL', ganancia]);
  R.push(['Margen sobre lo cobrado', pct(ganancia, cobrado)]);
  R.push([]);

  R.push(['POR MÉTODO DE PAGO', 'Gs', '% del total']);
  [...porMetodo.entries()].sort((a, b) => b[1] - a[1]).forEach(([metodo, monto]) => R.push([metodo, monto, pct(monto, cobrado)]));
  if (porMetodo.size === 0) R.push(['Sin pagos registrados']);
  R.push([]);

  R.push(['POR CANAL', 'Tickets', 'Cobrado', 'Costo', 'Ganancia', 'Margen']);
  Object.keys(CANAL_LABEL).forEach(canal => {
    const delCanal = ts.filter(t => t.canal === canal);
    if (!delCanal.length) return;
    const cob = suma(delCanal, t => t.totalCobrado);
    const gan = suma(delCanal, t => t.gananciaTotal);
    R.push([canalLabel(canal), delCanal.length, cob, suma(delCanal, t => t.totalCosto), gan, pct(gan, cob)]);
  });
  R.push([]);

  if (tipo !== 'Día') {
    R.push(['POR DÍA', 'Tickets', 'Cobrado', 'Costo', 'Ganancia', 'Margen']);
    const porDia = new Map<string, any[]>();
    ts.forEach(t => { const f = fecha(t.cerradaEn); porDia.set(f, [...(porDia.get(f) || []), t]); });
    porDia.forEach((delDia, f) => {
      const cob = suma(delDia, t => t.totalCobrado);
      const gan = suma(delDia, t => t.gananciaTotal);
      R.push([f, delDia.length, cob, suma(delDia, t => t.totalCosto), gan, pct(gan, cob)]);
    });
    R.push([]);
  }

  R.push(['MOVIMIENTOS DE CAJA', 'Gs']);
  if (tipo === 'Día' && cajas[0]) {
    const cajaInicial = Number(cajas[0].cajaInicial) || 0;
    R.push(['Caja inicial', cajaInicial]);
    R.push(['Ventas en efectivo', porMetodo.get('Efectivo') || 0]);
    R.push(['Retiros de dinero', -totalRetiros]);
    R.push(['Ingresos de dinero', totalIngresos]);
    R.push(['Efectivo que debería haber en caja', cajaInicial + (porMetodo.get('Efectivo') || 0) - totalRetiros + totalIngresos]);
  } else {
    R.push(['Retiros de dinero', -totalRetiros]);
    R.push(['Ingresos de dinero', totalIngresos]);
  }
  if (movimientos.length) {
    R.push(['Fecha', 'Hora', 'Tipo', 'Descripción', 'Monto']);
    movimientos.forEach(m => R.push([m.fecha || '—', m.hora || '—', m.tipo, m.descripcion || '—', m.monto]));
  }
  R.push([]);

  R.push(['TICKETS', 'Fecha', 'Hora', 'Canal', 'Ref.', 'Cliente', 'Pagos', 'Cobrado', 'Costo', 'Ganancia', 'Ver']);
  ts.forEach((t, i) => {
    R.push([
      i + 1, fecha(t.cerradaEn), hora(t.cerradaEn), canalLabel(t.canal), t.referencia ?? '',
      t.cliente?.nombre || '',
      (t.pagos || []).map((p: any) => p.metodo).join(' + ') || '—',
      Number(t.totalCobrado) || 0, Number(t.totalCosto) || 0, Number(t.gananciaTotal) || 0,
      'Ver ticket →',
    ]);
    enlaces.push({ fila: R.length - 1, col: 10, hoja: hojasTicket[i] });
  });
  if (!ts.length) R.push(['No hay tickets en este período']);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, crearHoja(R, [34, 14, 14, 14, 14, 20, 26, 14, 14, 14, 13], enlaces), 'Resumen');

  // ── Una hoja por ticket ──────────────────────────────────
  ts.forEach((t, i) => {
    const T: Fila[] = [];
    const cliente = [t.cliente?.nombre, t.cliente?.telefono, t.cliente?.direccion, t.cliente?.ruc && `RUC ${t.cliente.ruc}`]
      .filter(Boolean).join(' · ');
    T.push([`${local} — ${canalLabel(t.canal)} ${t.referencia ?? ''}`]);
    T.push(['Fecha', `${fecha(t.cerradaEn)} ${hora(t.cerradaEn)}`]);
    if (t.abiertaEn) T.push(['Abierta', `${fecha(t.abiertaEn)} ${hora(t.abiertaEn)}`]);
    T.push(['Usuario', t.usuario || '—']);
    if (cliente) T.push(['Cliente', cliente]);
    T.push([]);

    T.push(['Cant.', 'Producto', 'Detalle', 'Precio unit.', 'Total', 'Costo unit.', 'Costo total', 'Ganancia', 'Cargó']);
    (t.lineas || []).forEach((l: any) => {
      const esAgregado = l.categoria === 'Agregados' && !(l.agregados || []).length;
      T.push([
        Number(l.cantidad) || 0,
        esAgregado ? `   + ${l.producto}` : l.producto,
        [l.nota && `Nota: ${l.nota}`].filter(Boolean).join(' '),
        Number(l.precioVentaUnitario) || 0,
        Number(l.totalLinea) || 0,
        Math.round(Number(l.costoTotalUnitario) || 0),
        Math.round((Number(l.costoTotalUnitario) || 0) * (Number(l.cantidad) || 0)),
        Math.round(Number(l.gananciaLinea) || 0),
        l.cargadoPor || '',
      ]);
    });
    T.push([]);
    T.push(['', 'Subtotal', '', '', Number(t.subtotal) || 0]);
    if (Number(t.descuento) > 0) T.push(['', 'Descuento', '', '', -Number(t.descuento)]);
    T.push(['', 'TOTAL COBRADO', '', '', Number(t.totalCobrado) || 0]);
    T.push([]);
    T.push(['', 'PAGOS', 'Método', '', 'Monto']);
    (t.pagos || []).forEach((p: any) => T.push(['', '', p.metodo || 'Sin definir', '', Number(p.monto) || 0]));
    if (!(t.pagos || []).length) T.push(['', '', 'Sin pagos registrados']);
    const excedente = suma(t.pagos || [], (p: any) => p.monto) - (Number(t.totalCobrado) || 0);
    if (excedente > 0) T.push(['', '', 'Excedente (vuelto) no cobrado', '', -excedente]);
    T.push([]);
    T.push(['', 'Costo total', '', '', -Math.round(Number(t.totalCosto) || 0)]);
    T.push(['', '★ GANANCIA DEL TICKET', '', '', Math.round(Number(t.gananciaTotal) || 0)]);
    T.push(['', 'Margen', '', '', pct(Number(t.gananciaTotal) || 0, Number(t.totalCobrado) || 0)]);
    T.push([]);
    T.push(['← Volver al resumen']);

    XLSX.utils.book_append_sheet(
      wb,
      crearHoja(T, [8, 30, 22, 13, 13, 13, 13, 13, 14], [{ fila: T.length - 1, col: 0, hoja: 'Resumen' }]),
      hojasTicket[i],
    );
  });

  const slug = `${local}_${tipo}_${etiqueta}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_');
  XLSX.writeFile(wb, `caja_${slug}.xlsx`);
}
