import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ShoppingCart, Plus, Minus, X, Check, Printer, Send, Trash2, Search, Loader2, Store, StickyNote,
} from 'lucide-react';
import { api, socket, imprimirHTML, invalidarCacheCatalogo } from '../api';
import { MenuItem, OrderItem, Pago, Local } from '../types';
import { LOCAL_LABELS } from '../types';
import { MENU_ITEMS } from '../constants';
import { ajustarPagosAlTotal } from '../lib/pagos';
import { calcularLineasTicket, calcularSubtotal, porcentajesDeConfig } from '../lib/ticket';
import { useCajaAbierta, MENSAJE_CAJA_CERRADA } from '../lib/caja';

// ─── Helpers ────────────────────────────────────────────────
const formatGs = (n: number) =>
  Math.round(n || 0).toLocaleString('es-PY').replace(/,/g, '.');

const DIACRITICOS = new RegExp('[\\u0300-\\u036f]', 'g');
const normalizar = (s: string) =>
  (s || '').toString().normalize('NFD').replace(DIACRITICOS, '').toLowerCase().trim();

// Logo del ticket — Ventas solo existe para Sgt. Pepper's, así que siempre
// es este (a diferencia de Mesas/Delivery, que eligen según el local).
const SGT_PEPPERS_LOGO_HTML = `
  <div style="text-align:center;margin-bottom:6px;">
    <div style="width:130px;height:130px;border-radius:50%;background:#000;border:5px solid #fff;box-shadow:0 0 0 1.5px #000;box-sizing:border-box;display:inline-flex;flex-direction:column;align-items:center;justify-content:center;position:relative;overflow:hidden;">
      <div style="position:absolute;top:16px;left:16px;right:16px;bottom:16px;border-radius:50%;border:2px dotted #fff;"></div>
      <span style="color:#fff;font-weight:900;font-size:16px;letter-spacing:1px;font-family:Arial,sans-serif;">SGT.</span>
      <span style="color:#fff;font-weight:900;font-size:24px;line-height:1.15;font-family:Arial,sans-serif;">PEPPER'S</span>
      <span style="color:#fff;font-weight:600;font-size:8px;letter-spacing:2px;margin-top:4px;font-family:Arial,sans-serif;">VILLARRICA-PY</span>
    </div>
  </div>`;

const fmtInput = (raw: string): { display: string; valor: number } => {
  const digits = raw.replace(/\D/g, '');
  const valor = digits === '' ? 0 : parseInt(digits, 10);
  return { display: digits === '' ? '' : valor.toLocaleString('es-PY'), valor };
};

// Fallback de numeración: solo se usa si el backend no responde. El número
// bueno lo sirve el servidor — ver ensureVentaRef más abajo — porque este
// contador es por navegador y dos dispositivos vendiendo a la vez
// repetirían el mismo "Pedido N".
// La clave del día va en hora de Paraguay, no en UTC: con UTC el contador
// se reiniciaba a media noche UTC, o sea ~21:00 hora local.
const getSiguienteNumeroPedidoLocal = (): string => {
  try {
    const hoy = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Asuncion', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date());
    const key = `creppy_ventas_pedido_num_${hoy}`;
    const actual = parseInt(localStorage.getItem(key) || '0', 10) || 0;
    const siguiente = actual + 1;
    localStorage.setItem(key, String(siguiente));
    return String(siguiente);
  } catch {
    return String(Math.floor(Date.now() / 1000) % 1000);
  }
};

// Un producto "en selección" — juntado en la grilla antes de cargarlo al
// pedido. La cantidad y los agregados se definen recién en el modal de
// revisión, no al tocar el tile (así se pueden juntar varios de una).
interface SeleccionItem {
  producto: MenuItem;
  cantidad: number;
  agregados: Record<string, number>;
  nota: string;
}

// ────────────────────────────────────────────────────────────
// Mostrador rápido (estilo fast-food) — solo para Sgt. Pepper's.
// A diferencia de Mesas/Delivery/Retiro, acá no hay un documento "activo"
// persistido en DB mientras se arma el pedido: el carrito vive en memoria
// del componente y recién se persiste (Ticket + cierre de caja) al cobrar.
// Una venta a la vez — se carga, se cobra, se cierra.
export default function Ventas({ userRole = 'mozo', local = 'senor-mostaza' }: { userRole?: string; local?: Local }) {
  const isAdmin = userRole === 'admin';
  const cajaAbierta = useCajaAbierta(local);

  const [menuItems, setMenuItems] = useState<MenuItem[]>(MENU_ITEMS);
  const [agregadosItems, setAgregadosItems] = useState<{ nombre: string; precio: number; costoInsumos: number }[]>([]);
  const [categoriaActiva, setCategoriaActiva] = useState<string>('');

  // Interruptor de catálogo: ON = solo productos de Sgt. Pepper's, OFF = solo
  // productos de Creppy. Los agregados NUNCA se filtran por local — son
  // compartidos siempre, sin importar el estado del interruptor.
  const [localFiltro, setLocalFiltro] = useState<Local>('senor-mostaza');
  const [busquedaProductos, setBusquedaProductos] = useState('');

  const [carrito, setCarrito] = useState<OrderItem[]>([]);
  const [ventaRef, setVentaRef] = useState<string>('');

  // ── Selección múltiple en la grilla → modal de revisión ──
  // Tocar un tile solo lo marca seleccionado (sin pedir cantidad todavía);
  // "Revisar y cargar" abre el modal donde recién ahí se define cantidad y
  // agregados de cada producto elegido, de a uno.
  const [seleccion, setSeleccion] = useState<Record<string, SeleccionItem>>({});
  const [modalCargaAbierto, setModalCargaAbierto] = useState(false);
  // Nombre del producto (dentro de `seleccion`) cuyo panel de agregados
  // está abierto — null = panel cerrado.
  const [agregadosSheetFor, setAgregadosSheetFor] = useState<string | null>(null);
  const [busquedaAgregados, setBusquedaAgregados] = useState('');

  // ── Pago y descuento ──────────────────────────────────────
  const [pagos, setPagos] = useState<Pago[]>([]);
  const [metodoPago, setMetodoPago] = useState('Efectivo');
  const [montoPagoDisplay, setMontoPagoDisplay] = useState('');
  const [montoPagoValor, setMontoPagoValor] = useState(0);
  const [descuentoDisplay, setDescuentoDisplay] = useState('');
  const [descuentoValor, setDescuentoValor] = useState(0);

  const [cerrando, setCerrando] = useState(false);
  const [imprimiendoPedido, setImprimiendoPedido] = useState(false);

  const fetchProducts = async () => {
    try {
      const data = await api.getProductos();
      const apiItems: MenuItem[] = data
        .filter((p: any) => p.categoria !== 'Agregados')
        .map((p: any) => ({
          nombre:               p.nombre,
          precio:               p.precioVenta || 0,
          categoria:            p.categoria,
          localOrigen:          p.localOrigen || 'creppy',
          costoInsumos:         p.costoInsumos || 0,
          costoTotalProduccion: p.costoTotalProduccion || 0,
          tipo:                 p.tipo || 'simple',
        }));

      // ✅ Merge: API tiene prioridad; MENU_ITEMS cubre lo que no esté en DB
      // (el catálogo hardcodeado no trae localOrigen — se asume 'creppy',
      // mismo default que usa el modelo Product del lado del servidor).
      const merged = [...apiItems];
      MENU_ITEMS.forEach(hc => {
        if (!merged.find(m => m.nombre === hc.nombre)) merged.push({ ...hc, localOrigen: hc.localOrigen || 'creppy' });
      });
      setMenuItems(merged);

      setAgregadosItems(data
        .filter((p: any) => p.categoria === 'Agregados' && p.activo !== false)
        .map((p: any) => ({ nombre: p.nombre, precio: p.precioVenta || 0, costoInsumos: p.costoInsumos || 0 }))
      );
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => { fetchProducts(); }, []);

  // Sync en vivo del catálogo — igual que Mesas/Delivery.
  useEffect(() => {
    const handlerCatalogo = () => { invalidarCacheCatalogo(); fetchProducts(); };
    socket.on('productos-cambiados', handlerCatalogo);
    socket.on('insumos-cambiados', handlerCatalogo);
    return () => {
      socket.off('productos-cambiados', handlerCatalogo);
      socket.off('insumos-cambiados', handlerCatalogo);
    };
  }, []);

  // ─── Filtrar por local + búsqueda, luego agrupar por categoría ──
  const productosFiltrados = menuItems.filter(item => {
    const matchLocal = (item.localOrigen || 'creppy') === localFiltro;
    const matchBusqueda = !busquedaProductos.trim() || normalizar(item.nombre).includes(normalizar(busquedaProductos));
    return matchLocal && matchBusqueda;
  });

  const groupedProducts = productosFiltrados.reduce((acc, item) => {
    const cat = item.categoria || 'Otros';
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(item);
    return acc;
  }, {} as Record<string, MenuItem[]>);

  const categorias = Object.keys(groupedProducts);

  // Si la categoría activa deja de existir (cambió el interruptor de local,
  // la búsqueda, o todavía no hay ninguna elegida), elegir la primera.
  useEffect(() => {
    if (categorias.length > 0 && !categorias.includes(categoriaActiva)) {
      setCategoriaActiva(categorias[0]);
    }
  }, [menuItems, localFiltro, busquedaProductos]);

  const productosCategoria = groupedProducts[categoriaActiva] || [];

  // ─── Selección de productos en la grilla ─────────────────
  // Tocar un tile nuevo lo selecciona en cantidad 1. Volver a tocar el MISMO
  // tile suma +1 más (más práctico que tener que abrir el modal solo para
  // subir la cantidad) — para sacarlo de la selección o bajarle la cantidad
  // están el botón "×" y el "-" del modal de revisión.
  const toggleSeleccionProducto = (item: MenuItem) => {
    setSeleccion(prev => {
      const existente = prev[item.nombre];
      if (existente) {
        return { ...prev, [item.nombre]: { ...existente, cantidad: existente.cantidad + 1 } };
      }
      return { ...prev, [item.nombre]: { producto: item, cantidad: 1, agregados: {}, nota: '' } };
    });
  };

  const quitarSeleccion = (nombre: string) => {
    setSeleccion(prev => { const next = { ...prev }; delete next[nombre]; return next; });
    if (agregadosSheetFor === nombre) setAgregadosSheetFor(null);
  };

  const setNotaSeleccion = (nombre: string, nota: string) => {
    setSeleccion(prev => prev[nombre] ? { ...prev, [nombre]: { ...prev[nombre], nota } } : prev);
  };

  const setCantidadSeleccion = (nombre: string, cant: number) => {
    setSeleccion(prev => prev[nombre] ? { ...prev, [nombre]: { ...prev[nombre], cantidad: Math.max(1, cant) } } : prev);
  };

  const totalSeleccionados = Object.keys(seleccion).length;

  // ─── Helpers de agregados (genéricos: reciben el mapa nombre→cantidad
  // de UN producto puntual de `seleccion`, no un estado global) ──
  const getAgregadosListFor = (agregados: Record<string, number>) =>
    Object.entries(agregados)
      .filter(([, c]) => c > 0)
      .map(([nombre, cant]) => cant > 1 ? `${nombre} x${cant}` : nombre);

  const getPrecioAgregadosFor = (agregados: Record<string, number>) =>
    Object.entries(agregados)
      .filter(([, c]) => c > 0)
      .reduce((sum, [nombre, cant]) => {
        const ag = agregadosItems.find(a => a.nombre === nombre);
        return sum + (ag?.precio || 0) * cant;
      }, 0);

  // Un clic selecciona el agregado (x1, si todavía no estaba) para el
  // producto `productoNombre`. Un doble clic suma +1 más — un doble clic
  // entero sobre un agregado nuevo deja x2 (el navegador dispara
  // click+click+dblclick; el primer click ya lo deja en 1, el segundo no
  // hace nada porque ya está seleccionado, y el dblclick suma el +1 final).
  const handleClickAgregado = (productoNombre: string, agNombre: string) => {
    setSeleccion(prev => {
      const item = prev[productoNombre];
      if (!item || item.agregados[agNombre]) return prev;
      return { ...prev, [productoNombre]: { ...item, agregados: { ...item.agregados, [agNombre]: 1 } } };
    });
  };
  const handleDoubleClickAgregado = (productoNombre: string, agNombre: string) => {
    setSeleccion(prev => {
      const item = prev[productoNombre];
      if (!item) return prev;
      const actual = item.agregados[agNombre] || 1;
      return { ...prev, [productoNombre]: { ...item, agregados: { ...item.agregados, [agNombre]: actual + 1 } } };
    });
  };
  const handleQuitarAgregado = (productoNombre: string, agNombre: string) => {
    setSeleccion(prev => {
      const item = prev[productoNombre];
      if (!item) return prev;
      const next = { ...item.agregados };
      delete next[agNombre];
      return { ...prev, [productoNombre]: { ...item, agregados: next } };
    });
  };

  const agregadosFiltrados = busquedaAgregados.trim()
    ? agregadosItems.filter(a => normalizar(a.nombre).includes(normalizar(busquedaAgregados)))
    : agregadosItems;

  // ─── Cargar todos los productos seleccionados al carrito ──
  const handleCargarSeleccionados = () => {
    const entradas = Object.values(seleccion);
    if (entradas.length === 0) return;

    setCarrito(prev => {
      let next = [...prev];
      entradas.forEach(({ producto, cantidad, agregados, nota }) => {
        const agList = getAgregadosListFor(agregados);
        const agNorm = [...agList].sort().join('|');
        const notaTrim = (nota || '').trim();
        const precioUnit = (producto.precio || 0) + getPrecioAgregadosFor(agregados);

        // La nota entra en la clave de match: dos cargas del mismo producto
        // con notas distintas no deben mezclarse en una sola fila (perderían
        // una de las dos notas al imprimir la comanda).
        const existingIdx = next.findIndex(f =>
          f.producto === producto.nombre &&
          [...(f.agregados || [])].sort().join('|') === agNorm &&
          ((f as any).nota || '') === notaTrim &&
          f.estado === 'Pendiente'
        );
        if (existingIdx >= 0) {
          next = next.map((f, i) => i === existingIdx ? { ...f, cantidad: f.cantidad + cantidad, precioUnit } : f);
        } else {
          next = [...next, {
            id: Date.now().toString() + Math.random().toString(36).slice(2, 5) + Math.random().toString(36).slice(2, 5),
            producto: producto.nombre,
            cantidad,
            agregados: agList,
            nota: notaTrim,
            precioUnit,
            estado: 'Pendiente' as const,
          }];
        }
      });
      return next;
    });

    setSeleccion({});
    setModalCargaAbierto(false);
    setAgregadosSheetFor(null);
  };

  // ─── Atajo de teclado: Espacio avanza al siguiente paso ──────────
  // Dos pasos, uno por cada apretada de Espacio (no salta directo a cargar):
  // 1. Hay productos elegidos en la grilla, modal cerrado → Espacio ABRE
  //    "Confirmar productos" (no carga nada todavía).
  // 2. Con ese modal ya abierto → Espacio recién ahí CARGA todo al pedido.
  // - Panel de agregados abierto → Espacio = Guardar (cierra el panel,
  //   conserva lo elegido para ese producto).
  // Se ignora mientras se está escribiendo en un buscador (no interrumpe al
  // tipear). Siempre se hace preventDefault fuera de un input: la barra
  // espaciadora por default re-clickea el botón que tenga foco (ej. el tile
  // recién tocado), y eso duplicaría la acción si no se lo frena acá.
  useEffect(() => {
    const handleKeydown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select' || Boolean(target?.isContentEditable);
      if (isTyping) return;

      e.preventDefault();

      if (agregadosSheetFor) {
        setAgregadosSheetFor(null);
        return;
      }
      if (modalCargaAbierto) {
        handleCargarSeleccionados();
        return;
      }
      if (totalSeleccionados > 0) {
        setModalCargaAbierto(true);
      }
    };
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  }, [agregadosSheetFor, modalCargaAbierto, totalSeleccionados, seleccion]);

  // El botón eliminar de una línea del pedido solo aparece si todavía no se
  // imprimió (estado 'Pendiente') — una vez impresa, esa línea ya salió
  // hacia cocina y tiene que cobrarse sí o sí. Solo un admin puede saltarse
  // esta regla (para corregir un error real), evitando que cualquiera borre
  // un pedido ya entregado sin cobrarlo.
  const puedeEliminarItem = (item: OrderItem) => item.estado === 'Pendiente' || isAdmin;

  const handleRemoveItem = (id: string) => setCarrito(prev => prev.filter(f => f.id !== id));

  // ─── Totales ──────────────────────────────────────────────
  const calcSubtotal = (items: OrderItem[]) => calcularSubtotal(items, menuItems, agregadosItems);

  const subtotal    = calcSubtotal(carrito);
  const descuento    = Math.max(0, descuentoValor);
  const total        = Math.max(0, subtotal - descuento);
  const totalPagado  = pagos.reduce((a, p) => a + p.monto, 0);
  const vuelto        = Math.max(0, totalPagado - total);

  // ─── Pagos ────────────────────────────────────────────────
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

  // Genera (una sola vez por venta) el número consecutivo "Pedido N" mostrado
  // en la cuenta y la comanda. Como el tipo de pedido es 'venta', el backend
  // no intenta sincronizarlo contra ninguna mesa/delivery/retiro real (ver
  // server.ts, POST /api/cocina/*), así que no importa que no sea un slot.
  // El número lo sirve el backend (contador atómico por local+día), no el
  // navegador: así dos dispositivos vendiendo en paralelo no repiten el
  // mismo número. Si la API no responde se cae al contador local — es
  // preferible un número posiblemente repetido a bloquear la venta.
  //
  // Se guarda la promesa en curso (no solo el resultado) porque entre que
  // se pide el número y vuelve hay un await: sin esto, tocar "Pedido" y
  // "Cuenta" casi al mismo tiempo consumiría dos números para una sola venta.
  const ventaRefPromesa = useRef<Promise<string> | null>(null);

  const ensureVentaRef = (): Promise<string> => {
    if (!ventaRefPromesa.current) {
      ventaRefPromesa.current = (async () => {
        let ref: string;
        try {
          const r = await api.getSiguienteNumeroVenta(local);
          ref = r?.ok && r.numero ? String(r.numero) : getSiguienteNumeroPedidoLocal();
        } catch {
          ref = getSiguienteNumeroPedidoLocal();
        }
        setVentaRef(ref);
        return ref;
      })();
    }
    return ventaRefPromesa.current;
  };

  // Papel térmico usado para imprimir estos pedidos: 75mm (distinto del
  // 80mm que usan Mesas/Delivery en otras impresoras).
  const PAPEL_MM = 75;

  // ─── Imprimir pedido (comanda cocina) ────────────────────
  const imprimirPedido = async () => {
    const pendientes = carrito.filter(f => f.estado === 'Pendiente');
    if (!pendientes.length || imprimiendoPedido) return;
    setImprimiendoPedido(true);
    try {
      const referencia = await ensureVentaRef();
      const hora = new Date().toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });

      const itemsHTML = pendientes.map(item => `
        <div class="item">
          <div class="row">
            <span class="cant">${item.cantidad}x</span>
            <span class="prod">${item.producto}</span>
          </div>
          ${item.agregados?.length ? item.agregados.map((agr: string) => `<div class="agr">+ ${agr}</div>`).join('') : ''}
          ${(item as any).nota ? `<div class="nota">⚠ NOTA: ${(item as any).nota}</div>` : ''}
        </div>`).join('');

      const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<style>
  @page{size:${PAPEL_MM}mm auto;margin:0;}
  *{margin:0;padding:0;box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
  body{font-family:Arial,sans-serif;width:${PAPEL_MM}mm;margin:0;padding:6px 0;}
  .titulo{font-size:15px;font-weight:900;text-align:center;text-transform:uppercase;
          border-bottom:2px solid #000;padding-bottom:4px;margin-bottom:3px;}
  .hora{text-align:center;font-size:10px;color:#555;margin-bottom:8px;}
  .item{border-bottom:1px dashed #ccc;padding:5px 0;}
  .row{display:flex;align-items:baseline;gap:6px;}
  .cant{font-size:15px;font-weight:900;min-width:26px;}
  .prod{font-size:13px;font-weight:bold;}
  .agr{font-size:10px;color:#444;margin-left:32px;margin-top:1px;}
  .nota{font-size:11px;font-weight:700;color:#000;
        margin-left:32px;margin-top:4px;padding:3px 8px;border-radius:3px;
        border:2px solid #000;}
  @media print{body{width:${PAPEL_MM}mm;margin:0;}}
</style></head><body>
  <div class="titulo">PEDIDO ${referencia}</div>
  <div class="hora">🕐 ${hora}</div>
  ${itemsHTML}
</body></html>`;

      try {
        await api.sendToKitchen({
          tipo:      'venta',
          referencia,
          local,
          items: pendientes.map(i => ({
            itemId:      i.id,
            consumicion: i.producto,
            cantidad:    i.cantidad,
            agregados:   i.agregados,
            nota:        (i as any).nota || '',
          })),
        });
      } catch (err) { console.error(err); }

      await imprimirHTML(html);

      const now = new Date().toISOString();
      setCarrito(prev => prev.map(f =>
        f.estado === 'Pendiente' ? { ...f, estado: 'Cocina' as const, enviadoAt: now } : f
      ));
    } finally {
      setImprimiendoPedido(false);
    }
  };

  // ─── Imprimir cuenta ──────────────────────────────────────
  const imprimirCuenta = async () => {
    if (carrito.length === 0) return;
    const referencia = await ensureVentaRef();
    const fecha = new Date().toLocaleString('es-PY');

    const buildItemsHTML = (filas: any[]) => {
      const merged = new Map<string, any>();
      filas.forEach(item => {
        const key = `${item.producto}||${[...(item.agregados || [])].sort().join(',')}||${item.precioUnit || 0}`;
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

    // Se imprime dos veces seguidas: una copia para el cliente y otra para
    // el local (control interno) — solo acá en Ventas, mostrador sin mozo
    // que reparta cuentas, así que las dos copias salen de una.
    const buildHTML = (etiquetaCopia: string) => `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8"/>
  <title>Cuenta — Pedido ${referencia}</title>
  <style>
    @page { size: ${PAPEL_MM}mm auto; margin: 0; }
    * { margin:0; padding:0; box-sizing:border-box; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    body { font-family: Arial, sans-serif; font-size: 12px; color: #111; width: ${PAPEL_MM}mm; margin: 0; padding: 6px 0 20px 0; }
    h1 { font-size: 18px; text-align: center; font-weight: 900; margin-bottom: 2px; }
    .sub { text-align: center; color: #555; font-size: 11px; margin-bottom: 10px; }
    .copia { text-align: center; font-size: 10px; font-weight: 900; letter-spacing: 1px; text-transform: uppercase;
             background: #000; color: #fff; padding: 3px 0; margin-bottom: 8px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    hr { border: none; border-top: 1px dashed #aaa; margin: 8px 0; }
    table { width: 100%; border-collapse: collapse; }
    th { font-size: 10px; text-transform: uppercase; color: #666; padding: 4px 8px; text-align: left; border-bottom: 1px solid #ddd; }
    .total-row td { font-size: 15px; font-weight: 900; padding: 6px 8px; border-top: 1px dashed #aaa; }
    .descuento-row td { color: #27ae60; font-size: 12px; padding: 3px 8px; }
    .gracias { text-align: center; margin-top: 14px; font-size: 12px; color: #666; }
    @media print { body { width: ${PAPEL_MM}mm; margin: 0; } }
  </style>
</head>
<body>
  ${SGT_PEPPERS_LOGO_HTML}
  <div class="copia">${etiquetaCopia}</div>
  <h1>Pedido ${referencia}</h1>
  <p class="sub">Mostrador · ${fecha}</p>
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
    <tbody>${buildItemsHTML(carrito)}</tbody>
  </table>
  <hr/>
  ${descuento > 0 ? `
  <table>
    <tr class="descuento-row"><td>Subtotal</td><td style="text-align:right">Gs ${formatGs(subtotal)}</td></tr>
    <tr class="descuento-row"><td>Descuento</td><td style="text-align:right">-Gs ${formatGs(descuento)}</td></tr>
  </table>` : ''}
  <table>
    <tr class="total-row">
      <td>TOTAL</td>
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
  <p class="gracias">¡Gracias por su compra!</p>
</body>
</html>`;

    // Secuencial (await entre una y otra) para que no se mezclen en la cola
    // de impresión y salgan las dos, una atrás de la otra, en orden.
    await imprimirHTML(buildHTML('Copia Cliente'));
    await imprimirHTML(buildHTML('Copia Local'));
  };

  // ─── Atajos de teclado: F = Cuenta, D = Pedido ───────────────────
  // Mismo criterio que el atajo de Espacio: se ignora mientras se está
  // escribiendo en un buscador, y se frena con modal/panel abiertos para no
  // pisar esos flujos (Espacio ya usa esos estados para otra cosa).
  useEffect(() => {
    const handleKeydown = (e: KeyboardEvent) => {
      if (e.code !== 'KeyF' && e.code !== 'KeyD') return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select' || Boolean(target?.isContentEditable);
      if (isTyping || agregadosSheetFor || modalCargaAbierto) return;

      e.preventDefault();

      if (e.code === 'KeyF') imprimirCuenta();
      else imprimirPedido();
    };
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  }, [agregadosSheetFor, modalCargaAbierto, carrito, pagos, imprimiendoPedido]);

  // ─── Cobrar y cerrar ──────────────────────────────────────
  const handleCobrarYCerrar = async () => {
    if (carrito.length === 0 || subtotal === 0 || totalPagado < total || cerrando) return;
    setCerrando(true);
    try {
      // Sin caja abierta el cobro no tiene dónde sumarse.
      if (!(await api.cajaAbierta(local))) {
        alert(MENSAJE_CAJA_CERRADA);
        return;
      }
      const referencia = await ensureVentaRef();
      const ahora = new Date().toISOString();

      const cfg = await api.getConfigCostos().catch(() => ({ pctFijo: 17, pctOperativo: 13, pctManoObra: 20 }));
      const { lineas, totalCosto } = calcularLineasTicket(carrito, menuItems, agregadosItems, porcentajesDeConfig(cfg));
      const gananciaTotal = total - totalCosto;

      // Lo que se persiste es lo realmente cobrado, sin el vuelto que volvió
      // al cliente — si no, Caja suma de más (ver ajustarPagosAlTotal).
      const pagosCobrados = ajustarPagosAlTotal(pagos, total);

      const ticket = await api.crearTicket({
        canal:       'venta',
        referencia,
        local,
        usuario:     'Admin',
        abiertaEn:   null,
        cerradaEn:   ahora,
        lineas,
        pagos:       pagosCobrados,
        descuento:   descuentoValor,
        subtotal,
        totalCobrado: total,
        totalCosto,
        gananciaTotal,
        configSnapshot: { pctFijo: cfg.pctFijo, pctOperativo: cfg.pctOperativo, pctManoObra: cfg.pctManoObra },
      });
      if (!ticket?.ok) {
        alert(ticket?.code === 'CAJA_CERRADA' ? MENSAJE_CAJA_CERRADA : 'No se pudo registrar el cobro. Probá de nuevo.');
        return;
      }

      await api.cerrarVenta({
        numero:  referencia,
        filas:   carrito,
        pagos:   pagosCobrados,
        usuario: 'Admin',
        local,
        fecha:   ahora,
      }, local);

      // Reset — no hace falta borrar nada de DB, nunca se persistió a mitad de camino.
      setCarrito([]);
      setPagos([]);
      setDescuentoDisplay(''); setDescuentoValor(0);
      setMontoPagoDisplay(''); setMontoPagoValor(0);
      setMetodoPago('Efectivo');
      setVentaRef('');
      // Libera la promesa para que la próxima venta pida un número nuevo.
      ventaRefPromesa.current = null;
    } catch (err) {
      console.error(err);
      alert('No se pudo cerrar la venta. Intentá de nuevo.');
    } finally {
      setCerrando(false);
    }
  };

  const puedeAgregarAgregados = agregadosItems.length > 0;
  const productoDelSheet = agregadosSheetFor ? seleccion[agregadosSheetFor] : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-lila-suave rounded-xl text-lila"><ShoppingCart size={26} /></div>
          <div>
            <h1 className="text-2xl font-black text-gray-900">Ventas</h1>
            <p className="text-xs text-gray-400 font-bold uppercase tracking-widest">Mostrador rápido</p>
          </div>
        </div>

        {/* Interruptor de catálogo: Sgt. Pepper's ⇄ Creppy */}
        <div className="flex items-center gap-3 bg-white rounded-2xl border-2 border-gray-100 px-4 py-2.5 shadow-sm">
          <Store size={16} className="text-gray-400 shrink-0" />
          <span className={`text-sm font-black transition-colors ${localFiltro === 'creppy' ? 'text-lila-oscuro' : 'text-gray-300'}`}>
            {LOCAL_LABELS.creppy}
          </span>
          <button
            onClick={() => setLocalFiltro(f => f === 'senor-mostaza' ? 'creppy' : 'senor-mostaza')}
            className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${localFiltro === 'senor-mostaza' ? 'bg-lila' : 'bg-gray-200'}`}
            title="Mostrar catálogo de Sgt. Pepper's o de Creppy"
          >
            <span className={`absolute top-1 w-5 h-5 rounded-full bg-white shadow-md transition-all ${localFiltro === 'senor-mostaza' ? 'left-6' : 'left-1'}`} />
          </button>
          <span className={`text-sm font-black transition-colors ${localFiltro === 'senor-mostaza' ? 'text-lila-oscuro' : 'text-gray-300'}`}>
            {LOCAL_LABELS['senor-mostaza']}
          </span>
        </div>

        {/* Botón de carga — vive en la cabecera (no entre las tabs y la
            grilla) para que sea fácil de encontrar aunque la lista de
            productos sea larga y haya que desplazarse para verla toda. */}
        <button onClick={() => setModalCargaAbierto(true)} disabled={totalSeleccionados === 0}
          className={`font-black text-sm px-4 py-2.5 rounded-2xl active:scale-95 transition-all flex items-center gap-1.5 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 ${
            totalSeleccionados > 0 ? 'bg-lila text-white shadow-md' : 'bg-gray-100 text-gray-400'
          }`}>
          {totalSeleccionados > 0
            ? `Cargar ${totalSeleccionados} producto${totalSeleccionados !== 1 ? 's' : ''}`
            : 'Elegí productos'}
          <Plus size={16} />
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* ── Columna izquierda: buscador + tabs de categoría + grilla ── */}
        <div className="xl:col-span-2 space-y-4">
          <div className="relative">
            <Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text" placeholder="Buscar producto..." value={busquedaProductos}
              onChange={e => setBusquedaProductos(e.target.value)}
              className="w-full pl-11 pr-4 py-3 border-2 border-gray-100 rounded-2xl font-medium focus:ring-2 focus:ring-lila outline-none bg-white"
            />
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1 custom-scrollbar">
            {categorias.map(cat => (
              <button
                key={cat}
                onClick={() => setCategoriaActiva(cat)}
                className={`shrink-0 px-4 py-2 rounded-xl font-black text-sm transition-all whitespace-nowrap ${
                  categoriaActiva === cat
                    ? 'bg-lila text-white shadow-md'
                    : 'bg-white text-gray-500 border-2 border-gray-100 hover:bg-gray-50'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {productosCategoria.length === 0 ? (
            <div className="card py-16 text-center text-gray-400">
              <ShoppingCart size={40} className="mx-auto mb-2 opacity-20" />
              <p className="font-bold">
                {busquedaProductos ? 'No se encontraron productos' : `Sin productos de ${LOCAL_LABELS[localFiltro]} en esta categoría`}
              </p>
            </div>
          ) : (
            // pt-2 + pr-2: le da lugar al badge de cantidad, que sobresale
            // un poco arriba/a la derecha de cada tile — sin este margen el
            // borde del contenedor con scroll lo recortaba a la mitad.
            <div className="max-h-[60vh] overflow-y-auto custom-scrollbar pt-2 pr-2 -mt-2 -mr-2">
              <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-3">
                {productosCategoria.map(item => {
                  const cantSeleccionada = seleccion[item.nombre]?.cantidad || 0;
                  return (
                    <button
                      key={item.nombre}
                      onClick={() => toggleSeleccionProducto(item)}
                      className={`relative card p-2.5 text-left transition-all flex flex-col justify-between aspect-square active:scale-95 ${
                        cantSeleccionada > 0
                          ? 'ring-2 ring-lila bg-lila-suave'
                          : 'hover:shadow-lg hover:border-lila/40'
                      }`}
                    >
                      {cantSeleccionada > 0 && (
                        <span className="absolute -top-2 -right-2 min-w-[22px] h-[22px] px-1 rounded-full bg-lila text-white text-xs font-black flex items-center justify-center shadow-md">
                          {cantSeleccionada}
                        </span>
                      )}
                      <p className="font-black text-gray-900 text-xs leading-tight">{item.nombre}</p>
                      <p className="text-lila-oscuro font-black text-sm mt-1">Gs {formatGs(item.precio)}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* ── Columna derecha: carrito / resumen / pago ────── */}
        <div className="card p-5 space-y-4 h-fit sticky top-4">
          <div className="flex items-center justify-between">
            <h3 className="font-black text-gray-900 flex items-center gap-2">
              <ShoppingCart size={18} className="text-lila" /> Pedido
            </h3>
            {ventaRef && <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Pedido {ventaRef}</span>}
          </div>

          {carrito.length === 0 ? (
            <p className="text-sm text-gray-400 italic text-center py-8">Tocá un producto para empezar</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto custom-scrollbar pr-1">
              {carrito.map(item => (
                <div key={item.id} className="flex items-start justify-between gap-2 bg-gray-50 rounded-xl p-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-sm text-gray-900">
                      <span className="text-lila-oscuro">{item.cantidad}×</span> {item.producto}
                    </p>
                    {item.agregados?.length > 0 && (
                      <div className="text-xs text-gray-400 mt-0.5">
                        {item.agregados.map((ag: string, agIdx: number) => <p key={agIdx}>+ {ag}</p>)}
                      </div>
                    )}
                    {item.nota && (
                      <p className="flex items-center gap-1 text-xs text-orange-600 font-bold mt-1">
                        <StickyNote size={11} className="shrink-0" /> {item.nota}
                      </p>
                    )}
                    <span className={`inline-block mt-1 text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full ${
                      item.estado === 'Pendiente' ? 'bg-purple-100 text-purple-700'
                      : item.estado === 'Cocina'  ? 'bg-yellow-100 text-yellow-800'
                      : 'bg-green-100 text-green-700'
                    }`}>{item.estado}</span>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="font-black text-sm text-gray-800">Gs {formatGs((item.precioUnit || 0) * item.cantidad)}</span>
                    {puedeEliminarItem(item) && (
                      <button
                        onClick={() => handleRemoveItem(item.id)}
                        className="text-red-400 hover:bg-red-50 p-1 rounded-lg"
                        title={item.estado !== 'Pendiente' ? 'Ya se imprimió — eliminar solo como admin' : 'Quitar'}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="border-t border-gray-100 pt-3 space-y-2">
            <div className="flex justify-between text-sm font-bold text-gray-600">
              <span>Subtotal</span><span>Gs {formatGs(subtotal)}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-gray-600 shrink-0">Descuento</span>
              <input
                type="text" inputMode="numeric" value={descuentoDisplay}
                onChange={e => { const r = fmtInput(e.target.value); setDescuentoDisplay(r.display); setDescuentoValor(r.valor); }}
                placeholder="0"
                className="flex-1 border border-gray-200 rounded-lg px-2 py-1 text-sm text-right font-bold outline-none focus:border-lila"
              />
            </div>
            <div className="flex justify-between text-lg font-black text-lila-oscuro pt-1 border-t border-gray-100">
              <span>TOTAL</span><span>Gs {formatGs(total)}</span>
            </div>
          </div>

          {/* Pago */}
          <div className="border-t border-gray-100 pt-3 space-y-2">
            <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Pago</p>
            <div className="flex gap-2">
              <select value={metodoPago} onChange={e => setMetodoPago(e.target.value)}
                className="flex-1 border border-gray-200 rounded-xl px-2 py-2 text-sm font-semibold outline-none focus:border-lila bg-white">
                <option value="Efectivo">💵 Efectivo</option>
                <option value="Tarjeta Débito">💳 Tarjeta Débito</option>
                <option value="Tarjeta Crédito">💳 Tarjeta Crédito</option>
                <option value="Tarjeta Socio">🎫 Tarjeta Socio</option>
                <option value="Transferencia">📲 Transferencia</option>
                <option value="QR">🔳 QR</option>
              </select>
              <input
                type="text" inputMode="numeric" value={montoPagoDisplay}
                onChange={e => { const r = fmtInput(e.target.value); setMontoPagoDisplay(r.display); setMontoPagoValor(r.valor); }}
                onFocus={e => { if (!montoPagoValor) { const r = Math.max(0, total - totalPagado); setMontoPagoDisplay(r > 0 ? formatGs(r) : ''); setMontoPagoValor(r); } e.target.select(); }}
                onKeyDown={e => e.key === 'Enter' && handleAddPago()}
                placeholder={formatGs(Math.max(0, total - totalPagado))}
                className="w-24 border border-gray-200 rounded-xl px-2 py-2 text-sm font-bold text-right outline-none focus:border-lila"
              />
              <button onClick={handleAddPago} className="btn-primary px-3"><Plus size={16} /></button>
            </div>
            {pagos.map((p, i) => (
              <div key={i} className="flex justify-between items-center text-sm bg-green-50 rounded-lg px-3 py-1.5">
                <span className="font-semibold text-green-700">{p.metodo}</span>
                <div className="flex items-center gap-2">
                  <span className="font-black text-green-700">Gs {formatGs(p.monto)}</span>
                  <button onClick={() => handleRemovePago(i)} className="text-red-400 hover:bg-red-100 rounded-full p-0.5"><X size={13} /></button>
                </div>
              </div>
            ))}
            <div className="flex justify-between text-xs font-bold text-gray-500 pt-1">
              <span>Pagado</span><span>Gs {formatGs(totalPagado)}</span>
            </div>
            {vuelto > 0 && (
              <div className="flex justify-between text-sm font-black text-blue-600">
                <span>Vuelto</span><span>Gs {formatGs(vuelto)}</span>
              </div>
            )}
          </div>

          {/* Acciones */}
          <div className="border-t border-gray-100 pt-3 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button onClick={imprimirPedido} disabled={!carrito.some(f => f.estado === 'Pendiente') || imprimiendoPedido}
                className="btn-secondary py-2.5 font-black text-sm flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed">
                {imprimiendoPedido ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} Pedido
              </button>
              <button onClick={imprimirCuenta} disabled={carrito.length === 0}
                className="btn-secondary py-2.5 font-black text-sm flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed">
                <Printer size={16} /> Cuenta
              </button>
            </div>
            {cajaAbierta === false && (
              <p role="alert" className="text-sm font-bold text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-center">
                {MENSAJE_CAJA_CERRADA}
              </p>
            )}
            <button onClick={handleCobrarYCerrar} disabled={carrito.length === 0 || totalPagado < total || cerrando || cajaAbierta === false}
              className="btn-primary w-full py-3 font-black text-base flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed">
              {cerrando ? <Loader2 size={20} className="animate-spin" /> : <Check size={20} />}
              {cerrando ? 'Cerrando...' : 'Cobrar y Cerrar'}
            </button>
          </div>
        </div>
      </div>

      {/* ── Modal de revisión: cantidad + agregados por producto ── */}
      <AnimatePresence>
        {modalCargaAbierto && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
            onClick={() => setModalCargaAbierto(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl p-6 space-y-4 max-h-[85vh] overflow-y-auto custom-scrollbar"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-black text-gray-900">Confirmar productos</h2>
                <button onClick={() => setModalCargaAbierto(false)} className="p-2 hover:bg-gray-100 rounded-xl"><X size={20} /></button>
              </div>

              {totalSeleccionados === 0 ? (
                <p className="text-sm text-gray-400 italic text-center py-8">No queda ningún producto seleccionado</p>
              ) : (
                <div className="space-y-3">
                  {Object.values(seleccion).map(({ producto, cantidad, agregados, nota }) => {
                    const agList = getAgregadosListFor(agregados);
                    return (
                      <div key={producto.nombre} className="border-2 border-gray-100 rounded-2xl p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-black text-gray-900 truncate">{producto.nombre}</p>
                            <p className="text-lila-oscuro font-bold text-sm">Gs {formatGs(producto.precio)} c/u</p>
                          </div>
                          <button onClick={() => quitarSeleccion(producto.nombre)}
                            className="text-red-400 hover:bg-red-50 p-1.5 rounded-lg shrink-0">
                            <X size={16} />
                          </button>
                        </div>

                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <button onClick={() => setCantidadSeleccion(producto.nombre, cantidad - 1)}
                              className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center hover:bg-gray-200 active:scale-95 transition-all">
                              <Minus size={14} />
                            </button>
                            <span className="font-black text-lg w-6 text-center">{cantidad}</span>
                            <button onClick={() => setCantidadSeleccion(producto.nombre, cantidad + 1)}
                              className="w-8 h-8 rounded-full bg-lila text-white flex items-center justify-center hover:bg-lila-oscuro active:scale-95 transition-all">
                              <Plus size={14} />
                            </button>
                          </div>
                          {puedeAgregarAgregados && (
                            <button
                              onClick={() => { setAgregadosSheetFor(producto.nombre); setBusquedaAgregados(''); }}
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                                agList.length > 0 ? 'bg-lila-suave text-lila-oscuro' : 'bg-gray-50 text-gray-500 hover:bg-lila-suave'
                              }`}
                            >
                              {agList.length > 0 ? `${agList.length} agregado${agList.length !== 1 ? 's' : ''}` : '+ Agregados'}
                            </button>
                          )}
                        </div>
                        {agList.length > 0 && (
                          <p className="text-xs text-gray-400 truncate">{agList.join(', ')}</p>
                        )}
                        <div className="relative">
                          <StickyNote size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                          <input
                            type="text" placeholder="Nota para cocina (opcional)" value={nota}
                            onChange={e => setNotaSeleccion(producto.nombre, e.target.value)}
                            className="w-full pl-8 pr-3 py-2 text-xs border border-gray-200 rounded-xl outline-none focus:border-lila"
                          />
                        </div>
                        <div className="flex justify-between items-center pt-2 border-t border-gray-100">
                          <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">
                            {cantidad} × Gs {formatGs(producto.precio + getPrecioAgregadosFor(agregados))}
                          </span>
                          <span className="font-black text-gray-900">
                            Gs {formatGs((producto.precio + getPrecioAgregadosFor(agregados)) * cantidad)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <button onClick={handleCargarSeleccionados} disabled={totalSeleccionados === 0}
                className="btn-primary w-full py-3.5 font-black text-base shadow-lg active:scale-95 transition-transform flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed">
                <Plus size={18} /> Cargar {totalSeleccionados > 0 ? totalSeleccionados : ''} al pedido
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Panel inferior (BottomSheet) de agregados — por producto ──
          Un clic selecciona (x1), doble clic suma +1. Siempre muestra TODOS
          los agregados, sin importar el interruptor de local (son compartidos). */}
      <AnimatePresence>
        {agregadosSheetFor && productoDelSheet && (
          <>
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 z-[59] bg-black/50 backdrop-blur-sm"
              onClick={() => setAgregadosSheetFor(null)}
            />
            <motion.div
              initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 300 }}
              className="fixed left-0 right-0 bottom-0 z-[60] bg-white rounded-t-3xl shadow-2xl max-h-[65vh] sm:max-h-[55vh] flex flex-col
                         sm:left-1/2 sm:right-auto sm:bottom-8 sm:-translate-x-1/2 sm:w-full sm:max-w-2xl sm:rounded-3xl"
            >
              <div className="flex items-center justify-between px-6 pt-5 pb-3 shrink-0 border-b border-gray-100">
                <div className="min-w-0">
                  <h3 className="text-lg font-black text-gray-900 truncate">Agregados — {agregadosSheetFor}</h3>
                  <p className="text-xs text-gray-400 font-semibold">Un clic agrega x1 · doble clic suma +1</p>
                </div>
                <button onClick={() => setAgregadosSheetFor(null)} className="p-2 hover:bg-gray-100 rounded-xl shrink-0">
                  <X size={20} />
                </button>
              </div>

              <div className="px-6 pt-3 shrink-0">
                <div className="relative">
                  <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text" placeholder="Buscar agregado..." value={busquedaAgregados}
                    onChange={e => setBusquedaAgregados(e.target.value)}
                    autoFocus
                    className="w-full pl-8 pr-3 py-2.5 text-sm border border-gray-200 rounded-xl outline-none focus:border-lila"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto custom-scrollbar px-6 py-3">
                {agregadosFiltrados.length === 0 ? (
                  <p className="text-sm text-gray-400 text-center py-8">Sin agregados</p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {agregadosFiltrados.map(ag => {
                      const cant = productoDelSheet.agregados[ag.nombre] || 0;
                      return (
                        <button
                          key={ag.nombre}
                          onClick={() => handleClickAgregado(agregadosSheetFor, ag.nombre)}
                          onDoubleClick={() => handleDoubleClickAgregado(agregadosSheetFor, ag.nombre)}
                          className={`relative p-3 rounded-2xl text-left transition-all select-none ${
                            cant > 0
                              ? 'bg-lila text-white shadow-md'
                              : 'bg-gray-50 text-gray-700 hover:bg-lila-suave border-2 border-gray-100'
                          }`}
                        >
                          {cant > 0 && (
                            <span className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-amarillo text-lila-oscuro text-xs font-black flex items-center justify-center shadow-md">
                              {cant}
                            </span>
                          )}
                          <p className="font-bold text-sm leading-tight">{ag.nombre}</p>
                          <p className={`text-xs mt-1 font-semibold ${cant > 0 ? 'text-white/80' : 'text-gray-400'}`}>Gs {formatGs(ag.precio)}</p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {(Object.entries(productoDelSheet.agregados) as [string, number][]).filter(([, c]) => c > 0).length > 0 && (
                <div className="px-6 py-2 flex flex-wrap items-center gap-1.5 border-t border-gray-100 shrink-0">
                  {(Object.entries(productoDelSheet.agregados) as [string, number][]).filter(([, c]) => c > 0).map(([nombre, cant]) => (
                    <span key={nombre} className="flex items-center gap-1 bg-lila-suave text-lila-oscuro text-[11px] font-bold pl-2.5 pr-1.5 py-1 rounded-full">
                      {nombre} x{cant}
                      <button onClick={() => handleQuitarAgregado(agregadosSheetFor, nombre)} className="w-4 h-4 rounded-full hover:bg-lila/20 flex items-center justify-center">×</button>
                    </span>
                  ))}
                </div>
              )}

              <div className="px-6 py-4 shrink-0 border-t border-gray-100">
                <button onClick={() => setAgregadosSheetFor(null)}
                  className="btn-primary w-full py-3 font-black text-base flex items-center justify-center gap-2">
                  <Check size={18} /> Guardar
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
