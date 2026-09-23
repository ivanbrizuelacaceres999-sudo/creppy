// ─────────────────────────────────────────────────────────────
// Ajuste de pagos al total real de la venta.
//
// El campo de "monto" al cobrar acepta cualquier valor a propósito: si el
// cliente paga una cuenta de 6.000 con un billete de 10.000, el cajero
// tipea 10.000 y la pantalla le muestra "Vuelto: 4.000". El problema es
// que ese monto BRUTO (10.000) no puede ser el que se persiste, porque los
// totales de Caja lo suman tal cual y terminan contando plata que volvió al
// cliente como vuelto — el efectivo del sistema queda inflado contra el
// efectivo real del cajón.
//
// Esta función recorta ese excedente: reparte el total real entre los pagos
// cargados, en orden, y descarta lo que sobra. El "Vuelto" queda como dato
// informativo en pantalla para el cajero, sin tocar lo que se guarda.
//
// Ej: total 6.000, pagos [Efectivo 10.000]        → [Efectivo 6.000]
//     total 6.000, pagos [Tarjeta 5.000, Efvo 10.000] → [Tarjeta 5.000, Efvo 1.000]
//
// Si los pagos suman MENOS que el total (no debería pasar: el botón de
// cobrar exige cubrirlo), se devuelven tal cual — nunca infla un pago.
// ─────────────────────────────────────────────────────────────
export function ajustarPagosAlTotal<T extends { monto: number }>(pagos: T[], total: number): T[] {
  let restante = Math.max(0, Math.round(Number(total) || 0));
  const ajustados: T[] = [];

  for (const pago of pagos || []) {
    if (restante <= 0) break;
    const monto = Math.min(Number(pago.monto) || 0, restante);
    if (monto <= 0) continue;
    ajustados.push({ ...pago, monto });
    restante -= monto;
  }

  return ajustados;
}
