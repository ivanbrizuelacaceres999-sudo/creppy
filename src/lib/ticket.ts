// Cálculo de cuenta y ticket — única fuente para Mesas, Delivery, A Retirar
// y Ventas (antes cada pantalla tenía su copia, con pequeñas diferencias al
// leer los agregados).

export interface ProductoCatalogo {
  nombre: string;
  precio: number;
  categoria?: string;
  costoInsumos?: number;
  costoTotalProduccion?: number;
  tipo?: 'simple' | 'combo';
}

export interface AgregadoCatalogo {
  nombre: string;
  precio: number;
  costoInsumos?: number;
}

export interface FilaPedido {
  producto: string;
  cantidad: number;
  agregados?: string[];
  nota?: string;
  precioUnit?: number;
  // Nombres viejos del mismo dato, en pedidos guardados hace tiempo.
  precioUnitario?: number;
  precioVenta?: number;
  cargadoPor?: string;
}

export interface PorcentajesCosto {
  pctFijo: number;      // fracción (0.17), no porcentaje
  pctOperativo: number;
  pctManoObra: number;
}

// "Doble crema x2" → { nombre: 'Doble crema', cant: 2 }; "Jalapeño" → cant 1.
export const parsearAgregado = (agregado: string): { nombre: string; cant: number } => {
  const texto = String(agregado);
  const m = texto.match(/^(.+?)\s+x(\d+)$/i);
  return m ? { nombre: m[1].trim(), cant: parseInt(m[2], 10) } : { nombre: texto.trim(), cant: 1 };
};

// Precio de los agregados de UNA unidad del producto.
export const precioAgregadosPorUnidad = (agregados: string[] = [], agregadosItems: AgregadoCatalogo[]) =>
  agregados.reduce((suma, a) => {
    const { nombre, cant } = parsearAgregado(a);
    return suma + (agregadosItems.find(ag => ag.nombre === nombre)?.precio || 0) * cant;
  }, 0);

// Precio unitario de la fila: el guardado al cargarla (ya incluye agregados y
// es el precio real al que se vendió). Solo si una fila vieja no lo tiene se
// reconstruye con el catálogo actual.
export const precioUnitarioFila = (fila: FilaPedido, menuItems: ProductoCatalogo[], agregadosItems: AgregadoCatalogo[]) => {
  const guardado = Number(fila.precioUnit || fila.precioUnitario || fila.precioVenta || 0);
  if (guardado > 0) return guardado;
  const base = menuItems.find(m => m.nombre === fila.producto)?.precio || 0;
  return base + precioAgregadosPorUnidad(fila.agregados, agregadosItems);
};

export const calcularSubtotal = (filas: FilaPedido[], menuItems: ProductoCatalogo[], agregadosItems: AgregadoCatalogo[]) =>
  filas.reduce((suma, f) => suma + precioUnitarioFila(f, menuItems, agregadosItems) * (f.cantidad || 0), 0);

// Líneas del ticket. Cada agregado va en su propia línea (para que
// Estadísticas lo cuente aparte), y se le resta a la línea del producto base
// para no facturarlo dos veces: la suma de totalLinea siempre da el subtotal.
export function calcularLineasTicket(
  filas: FilaPedido[],
  menuItems: ProductoCatalogo[],
  agregadosItems: AgregadoCatalogo[],
  pct: PorcentajesCosto,
) {
  const recargo = 1 + pct.pctFijo + pct.pctOperativo + pct.pctManoObra;

  const lineas = filas.flatMap(item => {
    const precioVentaUnitario = precioUnitarioFila(item, menuItems, agregadosItems);
    const prodDB = menuItems.find(m => m.nombre === item.producto);
    const costoInsumosUnitario = Number(prodDB?.costoInsumos || 0);
    // Combos: costoTotalProduccion ya trae los costos de sus productos con
    // los porcentajes aplicados — no se vuelve a multiplicar.
    const costoTotalUnitario = prodDB?.tipo === 'combo'
      ? Number(prodDB?.costoTotalProduccion || 0)
      : costoInsumosUnitario * recargo;

    const agregados = (item.agregados || []).map(parsearAgregado);
    const agregadosAhora = precioAgregadosPorUnidad(item.agregados, agregadosItems);
    const precioBaseUnitario = Math.max(0, precioVentaUnitario - agregadosAhora);
    // Si un agregado subió de precio después de cargar el pedido y ya supera
    // lo cobrado, se prorratea: las líneas nunca pueden sumar más de lo vendido.
    const factorAgregados = agregadosAhora > precioVentaUnitario && agregadosAhora > 0
      ? precioVentaUnitario / agregadosAhora
      : 1;
    const gananciaUnitaria = precioBaseUnitario - costoTotalUnitario;

    const lineaPrincipal = {
      producto:             item.producto,
      cantidad:             item.cantidad,
      agregados:            item.agregados || [],
      nota:                 item.nota || '',
      precioVentaUnitario:  precioBaseUnitario,
      costoInsumosUnitario,
      pctFijoAplicado:      pct.pctFijo,
      pctOperativoAplicado: pct.pctOperativo,
      pctManoObraAplicado:  pct.pctManoObra,
      costoTotalUnitario,
      gananciaUnitaria,
      categoria:            prodDB?.categoria || '',
      totalLinea:           precioBaseUnitario * item.cantidad,
      gananciaLinea:        gananciaUnitaria * item.cantidad,
      cargadoPor:           item.cargadoPor || '',
    };

    const lineasAgregados = agregados.map(a => {
      const agDB           = agregadosItems.find(ag => ag.nombre === a.nombre);
      const precioAg       = (agDB?.precio || 0) * factorAgregados;
      const costoInsumosAg = Number(agDB?.costoInsumos || 0);
      const costoTotalAg   = costoInsumosAg * recargo;
      const gananciaAg     = precioAg - costoTotalAg;
      const cantidadAg     = a.cant * item.cantidad;
      return {
        producto:             a.nombre,
        cantidad:             cantidadAg,
        agregados:            [] as string[],
        nota:                 '',
        precioVentaUnitario:  precioAg,
        costoInsumosUnitario: costoInsumosAg,
        pctFijoAplicado:      pct.pctFijo,
        pctOperativoAplicado: pct.pctOperativo,
        pctManoObraAplicado:  pct.pctManoObra,
        costoTotalUnitario:   costoTotalAg,
        gananciaUnitaria:     gananciaAg,
        categoria:            'Agregados',
        totalLinea:           precioAg * cantidadAg,
        gananciaLinea:        gananciaAg * cantidadAg,
      };
    });

    return [lineaPrincipal, ...lineasAgregados];
  });

  const totalCosto = lineas.reduce((suma, l) => suma + l.costoTotalUnitario * l.cantidad, 0);
  return { lineas, totalCosto };
}

// Config de costos del server (en porcentaje) → fracciones.
export const porcentajesDeConfig = (cfg: { pctFijo?: number; pctOperativo?: number; pctManoObra?: number }): PorcentajesCosto => ({
  pctFijo:      (cfg.pctFijo      ?? 17) / 100,
  pctOperativo: (cfg.pctOperativo ?? 13) / 100,
  pctManoObra:  (cfg.pctManoObra  ?? 20) / 100,
});
