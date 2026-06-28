/**
 * exportarCaja.ts
 * Exporta datos de caja a Excel usando SheetJS (xlsx).
 *
 * Funciones:
 *  - exportarCajaAExcel(caja)           → Excel detallado de un solo día
 *  - exportarResumenPeriodo(dias, tipo) → Excel compacto de semana o mes
 *    Hoja 1 "Resumen"  → 1 fila por día   (muy corto)
 *    Hoja 2 "Mesas"    → todas las mesas del período
 */

import * as XLSX from 'xlsx';

// ── Helpers ──────────────────────────────────────────────────
const gs = (n: number): string =>
  Math.round(n || 0).toLocaleString('es-PY').replace(/,/g, '.');

/** Convierte "dd/mm/yyyy" a Date para ordenar */
const parseFecha = (f: string): Date => {
  if (!f) return new Date(0);
  if (f.includes('/')) {
    const [d, m, y] = f.split('/');
    return new Date(Number(y), Number(m) - 1, Number(d));
  }
  return new Date(f);
};

/** Calcula total de ventas de un registro de caja */
const totalDelDia = (c: any): number =>
  c.totalGeneral || c.totalEfectivo || 0;

/** Calcula total de retiros de un registro de caja */
const totalRetirosDia = (c: any): number =>
  (c.retiros || []).reduce((s: number, r: any) => s + (r.monto || 0), 0);

/** Método de pago de una mesa (normalizado) */
const metodoMesa = (m: any): string => {
  if (Array.isArray(m.pagos) && m.pagos.length > 0)
    return m.pagos.map((p: any) => p.metodo).join(' + ');
  return m.metodoPagoTotal || m.metodoPagoResumen || '—';
};

/** Total de una mesa (normalizado) */
const totalMesa = (m: any): number => {
  if (Array.isArray(m.pagos) && m.pagos.length > 0)
    return m.pagos.reduce((s: number, p: any) => s + (p.monto || 0), 0);
  return m.total || 0;
};

// ── Estilo base de celda encabezado ─────────────────────────
const hdrStyle = {
  font:    { bold: true, color: { rgb: 'FFFFFF' }, sz: 10 },
  fill:    { fgColor: { rgb: '5B21B6' } },   // lila-oscuro
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: {
    top:    { style: 'thin', color: { rgb: 'DDD6FE' } },
    bottom: { style: 'thin', color: { rgb: 'DDD6FE' } },
    left:   { style: 'thin', color: { rgb: 'DDD6FE' } },
    right:  { style: 'thin', color: { rgb: 'DDD6FE' } },
  },
};

const totalStyle = {
  font:    { bold: true, sz: 10 },
  fill:    { fgColor: { rgb: 'EDE9FE' } },
  alignment: { horizontal: 'right' },
};

const numStyle = {
  numFmt:    '#,##0',
  alignment: { horizontal: 'right' },
  font:      { sz: 10 },
};

const dateStyle = {
  alignment: { horizontal: 'center' },
  font:      { bold: true, sz: 10 },
};

/** Aplica estilos a un rango de celdas de una hoja */
function applyStyles(ws: XLSX.WorkSheet, range: XLSX.Range, style: any) {
  for (let R = range.s.r; R <= range.e.r; R++) {
    for (let C = range.s.c; C <= range.e.c; C++) {
      const addr = XLSX.utils.encode_cell({ r: R, c: C });
      if (!ws[addr]) ws[addr] = { t: 'n', v: 0 };
      ws[addr].s = style;
    }
  }
}

// ────────────────────────────────────────────────────────────
// 1. EXPORTAR UN SOLO DÍA  (comportamiento original)
// ────────────────────────────────────────────────────────────
export function exportarCajaAExcel(caja: any) {
  const fecha  = caja.fecha || 'sin-fecha';
  const mesas  = caja.mesas  || [];
  const retiros = caja.retiros || [];

  // ── Hoja principal ──────────────────────────────────────
  const rows: any[][] = [
    ['RESUMEN DEL DÍA', fecha],
    [],
    ['Concepto', 'Monto (Gs)'],
    ['Caja Inicial',              gs(caja.cajaInicial)],
    ['Ventas Efectivo',           gs(caja.totalEfectivo)],
    ['Ventas Tarjeta',            gs(caja.totalTarjeta)],
    ['Ventas Transferencia',      gs(caja.totalTransferencia)],
    ['Ventas QR',                 gs(caja.totalQR)],
    ['Total Ventas',              gs(caja.totalGeneral)],
    ['Total Retiros',             gs(totalRetirosDia(caja))],
    ['Efectivo Neto en Caja',    gs((caja.totalEfectivo||0) + (caja.cajaInicial||0) - totalRetirosDia(caja))],
  ];

  const ws1 = XLSX.utils.aoa_to_sheet(rows);

  // ── Hoja mesas ──────────────────────────────────────────
  const mesaRows: any[][] = [
    ['Mesa / Delivery', 'Cantidad Ítems', 'Método de Pago', 'Total (Gs)'],
    ...mesas.map((m: any) => [
      m.numero === 'delivery' ? 'Delivery' : `Mesa ${m.numero}`,
      (m.filas ?? m.items ?? []).length,
      metodoMesa(m),
      gs(totalMesa(m)),
    ]),
    [],
    ['', '', 'TOTAL DÍA', gs(caja.totalGeneral)],
  ];
  const ws2 = XLSX.utils.aoa_to_sheet(mesaRows);

  // ── Hoja retiros ────────────────────────────────────────
  const retiroRows: any[][] = [
    ['Descripción', 'Monto (Gs)'],
    ...retiros.map((r: any) => [r.descripcion, gs(r.monto)]),
    [],
    ['TOTAL RETIROS', gs(totalRetirosDia(caja))],
  ];
  const ws3 = XLSX.utils.aoa_to_sheet(retiroRows);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws1, 'Resumen');
  XLSX.utils.book_append_sheet(wb, ws2, 'Mesas');
  XLSX.utils.book_append_sheet(wb, ws3, 'Retiros');

  XLSX.writeFile(wb, `caja_${fecha.replace(/\//g, '-')}.xlsx`);
}

// ────────────────────────────────────────────────────────────
// 2. EXPORTAR RESUMEN DE SEMANA O MES  (compacto, profesional)
// ────────────────────────────────────────────────────────────
export function exportarResumenPeriodo(dias: any[], tipo: 'Semana' | 'Mes') {
  if (!dias || dias.length === 0) return;

  // Ordenar los días cronológicamente
  const ordenados = [...dias].sort((a, b) =>
    parseFecha(a.fecha).getTime() - parseFecha(b.fecha).getTime()
  );

  const primerDia = ordenados[0]?.fecha || '';
  const ultimoDia = ordenados[ordenados.length - 1]?.fecha || '';
  const titulo    = tipo === 'Semana'
    ? `Semana del ${primerDia} al ${ultimoDia}`
    : `Mes de ${primerDia.split('/').slice(1).join('/')}`;

  // ────────────────────────────────────────────────────────
  // HOJA 1: RESUMEN   — 1 fila por día
  // ────────────────────────────────────────────────────────
  const COLS_RESUMEN = [
    'Fecha',
    'Efectivo (Gs)',
    'Tarjeta (Gs)',
    'Transf. (Gs)',
    'QR (Gs)',
    'Total Ventas (Gs)',
    'Retiros (Gs)',
    'Efectivo Neto (Gs)',
  ];

  let sumEf = 0, sumTar = 0, sumTrans = 0, sumQR = 0,
      sumTot = 0, sumRet = 0, sumNeto = 0;

  const resumenData: any[][] = [
    [titulo],           // fila de título (se mergea después)
    [],
    COLS_RESUMEN,
    ...ordenados.map(c => {
      const ef    = c.totalEfectivo      || 0;
      const tar   = c.totalTarjeta       || 0;
      const trans = c.totalTransferencia || 0;
      const qr    = c.totalQR            || 0;
      const tot   = c.totalGeneral       || 0;
      const ret   = totalRetirosDia(c);
      const neto  = ef + (c.cajaInicial || 0) - ret;

      sumEf += ef; sumTar += tar; sumTrans += trans; sumQR += qr;
      sumTot += tot; sumRet += ret; sumNeto += neto;

      return [c.fecha, gs(ef), gs(tar), gs(trans), gs(qr), gs(tot), gs(ret), gs(neto)];
    }),
    [],   // fila vacía antes del total
    ['TOTAL PERÍODO', gs(sumEf), gs(sumTar), gs(sumTrans), gs(sumQR), gs(sumTot), gs(sumRet), gs(sumNeto)],
  ];

  const ws1 = XLSX.utils.aoa_to_sheet(resumenData);

  // Anchos de columna
  ws1['!cols'] = [
    { wch: 14 }, // Fecha
    { wch: 16 }, // Efectivo
    { wch: 16 }, // Tarjeta
    { wch: 16 }, // Transf
    { wch: 14 }, // QR
    { wch: 18 }, // Total
    { wch: 14 }, // Retiros
    { wch: 18 }, // Neto
  ];

  // Merge del título (fila 0, columnas 0..7)
  ws1['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 7 } }];

  // Estilos manuales (SheetJS CE soporta styles via xlsx-style o similar)
  // Si usás sheetjs-pro podés aplicar hdrStyle, si no, los datos están igual
  // sin estilos pero correctamente formateados.

  // ────────────────────────────────────────────────────────
  // HOJA 2: MESAS   — todas las mesas del período, agrupadas por día
  // ────────────────────────────────────────────────────────
  const COLS_MESAS = ['Fecha', 'Mesa / Delivery', 'Ítems', 'Método de Pago', 'Total (Gs)'];

  const mesasData: any[][] = [COLS_MESAS];
  let grandTotal = 0;

  for (const caja of ordenados) {
    const mesas = caja.mesas || [];
    for (const m of mesas) {
      const tot = totalMesa(m);
      grandTotal += tot;
      mesasData.push([
        caja.fecha,
        m.numero === 'delivery' ? '🛵 Delivery' : `Mesa ${m.numero}`,
        (m.filas ?? m.items ?? []).length,
        metodoMesa(m),
        gs(tot),
      ]);
    }
  }

  // Fila de total general
  mesasData.push([]);
  mesasData.push(['', '', '', 'TOTAL PERÍODO', gs(grandTotal)]);

  const ws2 = XLSX.utils.aoa_to_sheet(mesasData);
  ws2['!cols'] = [
    { wch: 14 }, // Fecha
    { wch: 18 }, // Mesa
    { wch: 8  }, // Ítems
    { wch: 22 }, // Método
    { wch: 16 }, // Total
  ];

  // ── Armar libro ─────────────────────────────────────────
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws1, 'Resumen');
  XLSX.utils.book_append_sheet(wb, ws2, 'Detalle Mesas');

  // Nombre de archivo
  const slug = tipo === 'Semana'
    ? `semana_${primerDia.replace(/\//g, '-')}_${ultimoDia.replace(/\//g, '-')}`
    : `mes_${primerDia.split('/').slice(1).join('-')}`;

  XLSX.writeFile(wb, `caja_${slug}.xlsx`);
}
