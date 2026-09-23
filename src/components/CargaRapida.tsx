import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Plus, Minus, X, Check, Search, StickyNote, Trash2, ShoppingCart } from 'lucide-react';
import { MenuItem, OrderItem } from '../types';

export interface AgregadoItem {
  nombre: string;
  precio: number;
  costoInsumos: number;
}

export interface SeleccionItem {
  producto: MenuItem;
  cantidad: number;
  agregados: Record<string, number>;
  nota: string;
  // Agregado vendido suelto, sin producto base (el formulario viejo lo permitía).
  esAgregado?: boolean;
}

const fmtGs = (n: number) => Math.round(n || 0).toLocaleString('es-PY').replace(/,/g, '.');

const DIACRITICOS = new RegExp('[\\u0300-\\u036f]', 'g');
const NO_ALFANUM = new RegExp('[^a-z0-9]+', 'g');
const normalizar = (s: string) => {
  try {
    return (s || '').toString().normalize('NFD').replace(DIACRITICOS, '').toLowerCase().replace(NO_ALFANUM, ' ').trim();
  } catch {
    return (s || '').toString().toLowerCase().replace(NO_ALFANUM, ' ').trim();
  }
};

// ─── Permisos del flujo de pedidos (Mesas / Delivery / A Retirar) ──────
// Son solo de UI: el backend no valida roles en estos endpoints.
export function permisosPedido(userRole: string) {
  const isAdmin = userRole === 'admin';
  const cobra = isAdmin || userRole === 'cajero';
  return {
    isAdmin,
    isMozo: userRole === 'mozo',
    canViewAccountSummary: cobra,
    canManagePayments: cobra,
    // El mozo no tiene impresora: su comanda sale por el puesto de
    // impresión (PC con Electron + admin) de su local.
    imprimeEnPuesto: userRole === 'mozo',
    canDeletePendingItems: isAdmin,
    canDeleteSentItems: isAdmin,
  };
}
export type PermisosPedido = ReturnType<typeof permisosPedido>;

export const puedeEliminarFila = (p: PermisosPedido, fila: { estado: string }) =>
  fila.estado === 'Pendiente' ? p.canDeletePendingItems : p.canDeleteSentItems;

// ─── Helpers de filas ───────────────────────────────────────
export const getEstadoBadgeColor = (estado: string) => {
  switch (estado) {
    case 'Pendiente': return 'bg-purple-100 text-purple-700 border border-purple-300';
    case 'Cocina':    return 'bg-yellow-100 text-yellow-800 border border-yellow-300';
    case 'Listo':     return 'bg-green-100 text-green-700 border border-green-400';
    case 'Entregado': return 'bg-blue-100 text-blue-700 border border-blue-300';
    default:          return 'bg-gray-100 text-gray-500';
  }
};

// Agrupa filas iguales para mostrarlas juntas. El precio del grupo es el
// promedio ponderado: una fila vieja guardada sin el precio de sus
// agregados no debe contaminar el precio de todo el grupo.
export const consolidarVistaFilas = (filas: any[]): any[] => {
  const map = new Map<string, any>();
  filas.forEach(fila => {
    const key = `${fila.producto}||${[...(fila.agregados || [])].sort().join(',')}||${fila.nota || ''}||${fila.clienteId || ''}||${fila.cargadoPor || ''}`;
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

// "Doble crema x2" — mismo formato que ya guardan Mesas/Delivery/Ventas.
const agregadosComoLista = (agregados: Record<string, number>) =>
  Object.entries(agregados)
    .filter(([, c]) => c > 0)
    .map(([nombre, cant]) => (cant > 1 ? `${nombre} x${cant}` : nombre));

const precioDeAgregados = (agregados: Record<string, number>, agregadosItems: AgregadoItem[]) =>
  Object.entries(agregados)
    .filter(([, c]) => c > 0)
    .reduce((sum, [nombre, cant]) => sum + (agregadosItems.find(a => a.nombre === nombre)?.precio || 0) * cant, 0);

// Suma la selección a las filas del pedido. Si ya hay una fila Pendiente
// igual (producto + agregados + nota + cliente + mozo) le suma cantidad en vez de
// duplicarla. La nota va en la clave para no perder una de dos notas
// distintas al imprimir la comanda.
export function sumarSeleccionAFilas(
  filas: OrderItem[],
  entradas: SeleccionItem[],
  agregadosItems: AgregadoItem[],
  clienteId: string | null = null,
  cargadoPor = '',
): OrderItem[] {
  let next = [...filas];
  entradas.forEach(({ producto, cantidad, agregados, nota, esAgregado }) => {
    // Un agregado suelto se guarda igual que en el formulario viejo:
    // producto = nombre del agregado y el agregado en su propia lista, así
    // el cierre (Tickets/Estadísticas) lo desglosa como línea "Agregados".
    const agList = esAgregado ? [producto.nombre] : agregadosComoLista(agregados);
    const precioUnit = esAgregado ? producto.precio : producto.precio + precioDeAgregados(agregados, agregadosItems);
    const agNorm = [...agList].sort().join('|');
    const notaTrim = (nota || '').trim();

    const idx = next.findIndex(f =>
      f.producto === producto.nombre &&
      [...(f.agregados || [])].sort().join('|') === agNorm &&
      (f.nota || '') === notaTrim &&
      (f.clienteId || null) === clienteId &&
      (f.cargadoPor || '') === cargadoPor &&
      f.estado === 'Pendiente'
    );
    if (idx >= 0) {
      next = next.map((f, i) => (i === idx ? { ...f, cantidad: f.cantidad + cantidad, precioUnit } : f));
    } else {
      next = [...next, {
        id: Date.now().toString() + Math.random().toString(36).slice(2, 7),
        producto: producto.nombre,
        cantidad,
        agregados: agList,
        ...(notaTrim ? { nota: notaTrim } : {}),
        precioUnit,
        estado: 'Pendiente' as const,
        ...(clienteId ? { clienteId } : {}),
        ...(cargadoPor ? { cargadoPor } : {}),
      }];
    }
  });
  return next;
}

// ─── Panel lateral / pantalla completa ──────────────────────
// Desktop: drawer a la derecha. Móvil: ocupa toda la pantalla.
// Va por portal a <body>: el contenido de la app vive dentro de un
// motion.div con transform, y ahí adentro `position: fixed` deja de ser
// relativo a la ventana.
const pilaPaneles: object[] = [];
let bloqueosScroll = 0;

export function PanelLateral({
  abierto, onCerrar, titulo, subtitulo, children, pie, capa = 'base', ancho = 'md',
}: {
  abierto: boolean;
  onCerrar: () => void;
  titulo: string;
  subtitulo?: string;
  children: ReactNode;
  pie?: ReactNode;
  capa?: 'base' | 'alta';
  ancho?: 'md' | 'lg';
}) {
  const cerrarRef = useRef(onCerrar);
  cerrarRef.current = onCerrar;
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const entrada = {};
    pilaPaneles.push(entrada);
    bloqueosScroll++;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      // Esc cierra solo el panel de más arriba.
      if (e.key === 'Escape' && pilaPaneles[pilaPaneles.length - 1] === entrada) cerrarRef.current();
    };
    window.addEventListener('keydown', onKey);
    requestAnimationFrame(() => dialogRef.current?.focus());
    return () => {
      window.removeEventListener('keydown', onKey);
      const i = pilaPaneles.indexOf(entrada);
      if (i >= 0) pilaPaneles.splice(i, 1);
      bloqueosScroll--;
      if (bloqueosScroll === 0) document.body.style.overflow = '';
    };
  }, [abierto]);

  const z = capa === 'alta' ? 'z-[80]' : 'z-[70]';
  const maxW = ancho === 'lg' ? 'sm:max-w-xl' : 'sm:max-w-md';

  return createPortal(
    <AnimatePresence>
      {abierto && (
        <>
          <motion.div
            key="fondo"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className={`fixed inset-0 ${z} bg-black/40`}
            onClick={onCerrar}
          />
          <motion.aside
            key="panel"
            ref={dialogRef}
            role="dialog" aria-modal="true" aria-label={titulo} tabIndex={-1}
            initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }}
            transition={{ type: 'tween', duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className={`fixed inset-0 sm:left-auto ${z} w-full ${maxW} bg-white flex flex-col shadow-2xl outline-none`}
          >
            <header className="flex items-center gap-3 px-4 sm:px-5 py-3 border-b border-gray-100 shrink-0">
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-black text-gray-900 truncate">{titulo}</h2>
                {subtitulo && <p className="text-xs font-bold text-gray-400 truncate">{subtitulo}</p>}
              </div>
              <button
                onClick={onCerrar} aria-label="Cerrar"
                className="w-11 h-11 rounded-xl flex items-center justify-center text-gray-500 hover:bg-gray-100 active:scale-95 transition-all shrink-0"
              >
                <X size={22} />
              </button>
            </header>
            <div className="flex-1 overflow-y-auto overscroll-contain custom-scrollbar">{children}</div>
            {pie && (
              <div className="border-t border-gray-100 px-4 sm:px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shrink-0 bg-white">
                {pie}
              </div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
}

// ─── Lista de pedidos ya cargados (va dentro del panel "Pedidos") ──────
const ESTADOS: OrderItem['estado'][] = ['Pendiente', 'Cocina', 'Listo', 'Entregado'];

export function ListaPedidos({
  filas, clientes = [], mostrarPrecios, puedeEliminar, onEliminar,
}: {
  filas: OrderItem[];
  clientes?: { id: string; nombre: string }[];
  mostrarPrecios: boolean;
  puedeEliminar: (item: OrderItem) => boolean;
  onEliminar: (id: string) => void;
}) {
  if (filas.length === 0) {
    return (
      <div className="px-6 py-16 text-center text-gray-400">
        <ShoppingCart size={40} className="mx-auto mb-3 opacity-25" />
        <p className="font-bold">Todavía no hay pedidos cargados</p>
      </div>
    );
  }

  const unidadesPorEstado = ESTADOS.map(est => ({
    est, cant: filas.filter(f => f.estado === est).reduce((s, f) => s + (f.cantidad || 0), 0),
  })).filter(e => e.cant > 0);

  const grupos = clientes.length > 0
    ? [
        { id: '__general', nombre: 'General', items: consolidarVistaFilas(filas.filter(f => !f.clienteId)) },
        ...clientes.map(c => ({ id: c.id, nombre: c.nombre, items: consolidarVistaFilas(filas.filter(f => f.clienteId === c.id)) })),
      ].filter(g => g.items.length > 0)
    : [{ id: '__todos', nombre: '', items: consolidarVistaFilas(filas) }];

  return (
    <div className="pb-2">
      <div className="flex flex-wrap gap-1.5 px-4 sm:px-5 py-3 border-b border-gray-100 bg-gray-50/70">
        {unidadesPorEstado.map(({ est, cant }) => (
          <span key={est} className={`text-[11px] font-black px-2.5 py-1 rounded-full ${getEstadoBadgeColor(est)}`}>
            {cant} {est}
          </span>
        ))}
      </div>

      {grupos.map(g => (
        <section key={g.id}>
          {g.nombre && (
            <div className="flex items-center gap-2 px-4 sm:px-5 pt-4 pb-1">
              <span className="text-[11px] font-black text-gray-500 uppercase tracking-widest">{g.nombre}</span>
              {mostrarPrecios && (
                <span className="ml-auto text-xs font-bold text-gray-400">
                  Gs {fmtGs(g.items.reduce((s: number, f: any) => s + (f.precioUnit || 0) * f.cantidad, 0))}
                </span>
              )}
            </div>
          )}
          <ul className="divide-y divide-gray-100">
            {g.items.map((item: any) => {
              const estados = Object.entries(item.cantPorEstado || { [item.estado]: item.cantidad }) as [string, number][];
              return (
                <li key={item.id} className="flex items-start gap-3 px-4 sm:px-5 py-3">
                  <span className="bg-lila-suave text-lila-oscuro text-sm font-black min-w-[2.5rem] h-8 px-2 rounded-lg flex items-center justify-center shrink-0">
                    {item.cantidad}×
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-gray-900 leading-snug break-words">{item.producto}</p>
                    {item.agregados?.length > 0 && (
                      <div className="text-xs text-gray-500 mt-0.5">
                        {item.agregados.map((ag: string, i: number) => <p key={i} className="break-words">+ {ag}</p>)}
                      </div>
                    )}
                    {item.cargadoPor && (
                      <p className="text-[11px] font-bold text-gray-400 mt-1">Cargó: <span className="text-gray-600">{item.cargadoPor}</span></p>
                    )}
                    {item.nota && (
                      <p className="flex items-start gap-1 text-xs text-orange-600 font-bold mt-1 break-words">
                        <StickyNote size={12} className="shrink-0 mt-0.5" /> {item.nota}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {estados.length === 1
                        ? <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${getEstadoBadgeColor(estados[0][0])}`}>{estados[0][0]}</span>
                        : estados.map(([est, cant]) => (
                            <span key={est} className={`text-[10px] font-black px-2 py-0.5 rounded-full ${getEstadoBadgeColor(est)}`}>
                              {cant}/{item.cantidad} {est}
                            </span>
                          ))}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {mostrarPrecios && (
                      <div className="text-right">
                        <span className="block font-black text-sm text-lila-oscuro whitespace-nowrap">Gs {fmtGs((item.precioUnit || 0) * item.cantidad)}</span>
                        {item.cantidad > 1 && (
                          <span className="block text-[11px] font-semibold text-gray-400 whitespace-nowrap">Gs {fmtGs(item.precioUnit || 0)} c/u</span>
                        )}
                      </div>
                    )}
                    {puedeEliminar(item) && (
                      <button
                        onClick={() => onEliminar(item.id)}
                        aria-label={`Eliminar ${item.producto}`}
                        className="w-10 h-10 rounded-xl text-red-400 hover:bg-red-50 hover:text-red-600 flex items-center justify-center transition-colors"
                      >
                        <Trash2 size={17} />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

// ─── Carga rápida (mismo flujo que Ventas Rápidas) ──────────
// Tocar un producto lo suma a la selección (+1 por toque). "Cargar" (o
// Espacio) abre "Confirmar productos", donde se ajusta cantidad, agregados
// y nota de cada uno; ahí mismo, "Cargar al pedido" (o Espacio otra vez)
// lo pasa a la cuenta.
const CAT_AGREGADOS = 'Agregados';

interface Tile {
  key: string;
  item: MenuItem;
  esAgregado: boolean;
}

const estaEscribiendo = (target: EventTarget | null) => {
  const el = target as HTMLElement | null;
  const tag = el?.tagName?.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || Boolean(el?.isContentEditable);
};

export default function CargaRapida({
  menuItems, agregadosItems, onCargar, bloqueo, destino, encabezado, accionesMovil, lateral,
  onAtajoCuenta, onAtajoPedido, onAtajoVerPedidos, onAtajoClientes,
}: {
  menuItems: MenuItem[];
  agregadosItems: AgregadoItem[];
  onCargar: (entradas: SeleccionItem[]) => Promise<unknown> | void;
  // Motivo por el que no se puede cargar todavía (ej. falta elegir cliente).
  bloqueo?: string | null;
  // A quién se asigna lo cargado (cuenta separada).
  destino?: string | null;
  // Se muestra arriba del buscador (ej. selector de cliente activo).
  encabezado?: ReactNode;
  // Botones extra en la barra flotante de móvil (ej. "Pedidos").
  accionesMovil?: ReactNode;
  // Columna derecha (resumen de cuenta). Sin ella la grilla usa todo el ancho.
  lateral?: ReactNode;
  // Atajos de teclado como en Ventas: F = cuenta, D = pedido.
  onAtajoCuenta?: () => void;
  onAtajoPedido?: () => void;
  // P = abrir/cerrar el panel de pedidos. Se llama aunque haya un panel abierto (para poder cerrarlo).
  onAtajoVerPedidos?: () => void;
  // C = abrir/cerrar el panel de cuenta dividida (mismo criterio que P).
  onAtajoClientes?: () => void;
}) {
  const [categoria, setCategoria] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [seleccion, setSeleccion] = useState<Record<string, SeleccionItem>>({});
  const [modalAbierto, setModalAbierto] = useState(false);
  const [agregadosDe, setAgregadosDe] = useState<string | null>(null);
  const [busquedaAg, setBusquedaAg] = useState('');
  const [cargando, setCargando] = useState(false);

  const tilesPorCategoria = useMemo<Record<string, Tile[]>>(() => {
    const acc: Record<string, Tile[]> = {};
    // Hay productos con el mismo nombre en distintas categorías (ej. "Mixto"):
    // la clave lleva la categoría, y un sufijo si aun así se repite.
    const usadas = new Set<string>();
    menuItems.forEach(item => {
      const cat = item.categoria || 'Otros';
      let key = `p:${cat}:${item.nombre}`;
      for (let i = 2; usadas.has(key); i++) key = `p:${cat}:${item.nombre}#${i}`;
      usadas.add(key);
      (acc[cat] ||= []).push({ key, item, esAgregado: false });
    });
    if (agregadosItems.length > 0) {
      acc[CAT_AGREGADOS] = agregadosItems.map(a => ({
        key: `ag:${a.nombre}`,
        item: { nombre: a.nombre, precio: a.precio, categoria: CAT_AGREGADOS },
        esAgregado: true,
      }));
    }
    return acc;
  }, [menuItems, agregadosItems]);

  const categorias = Object.keys(tilesPorCategoria);
  useEffect(() => {
    if (categorias.length > 0 && !categorias.includes(categoria)) setCategoria(categorias[0]);
  }, [categorias.join('|')]);

  const q = normalizar(busqueda);
  const tilesVisibles = q
    ? (Object.values(tilesPorCategoria) as Tile[][]).flat().filter(t => normalizar(t.item.nombre).includes(q))
    : (tilesPorCategoria[categoria] || []);

  // Tocar un producto nuevo lo elige x1; volver a tocarlo suma +1.
  const sumar = (t: Tile) => setSeleccion(prev => {
    const ex = prev[t.key];
    return {
      ...prev,
      [t.key]: ex
        ? { ...ex, cantidad: ex.cantidad + 1 }
        : { producto: t.item, cantidad: 1, agregados: {}, nota: '', esAgregado: t.esAgregado },
    };
  });

  const setCantidad = (key: string, cant: number) =>
    setSeleccion(prev => (prev[key] ? { ...prev, [key]: { ...prev[key], cantidad: Math.max(1, cant) } } : prev));

  const setNota = (key: string, nota: string) =>
    setSeleccion(prev => (prev[key] ? { ...prev, [key]: { ...prev[key], nota } } : prev));

  const quitar = (key: string) => {
    setSeleccion(prev => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    if (agregadosDe === key) setAgregadosDe(null);
  };

  const cambiarAgregado = (key: string, nombre: string, delta: number) => setSeleccion(prev => {
    const item = prev[key];
    if (!item) return prev;
    const ag = { ...item.agregados };
    const c = (ag[nombre] || 0) + delta;
    if (c <= 0) delete ag[nombre];
    else ag[nombre] = c;
    return { ...prev, [key]: { ...item, agregados: ag } };
  });

  const entradas = Object.entries(seleccion) as [string, SeleccionItem][];
  const totalSeleccionados = entradas.length;
  const puedeCargar = totalSeleccionados > 0 && !bloqueo && !cargando;

  const cargar = async () => {
    if (!puedeCargar) return;
    setCargando(true);
    try {
      await onCargar(entradas.map(([, e]) => e));
      setSeleccion({});
      setModalAbierto(false);
      setAgregadosDe(null);
    } catch (err) {
      console.error(err);
    } finally {
      setCargando(false);
    }
  };

  // ── Atajos: Espacio avanza al siguiente paso, F = cuenta, D = pedido ──
  // Espacio: agregados abiertos → Guardar; modal abierto → cargar;
  // hay productos elegidos → abrir "Confirmar productos". Siempre se hace
  // preventDefault fuera de un input: si no, la barra re-clickea el último
  // cuadrado tocado (tiene foco) y sumaría uno más.
  const atajosRef = useRef({ cargar, onAtajoCuenta, onAtajoPedido, onAtajoVerPedidos, onAtajoClientes, modalAbierto, agregadosDe, totalSeleccionados });
  atajosRef.current = { cargar, onAtajoCuenta, onAtajoPedido, onAtajoVerPedidos, onAtajoClientes, modalAbierto, agregadosDe, totalSeleccionados };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (estaEscribiendo(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const s = atajosRef.current;
      if (e.code === 'KeyP' && !s.modalAbierto && !s.agregadosDe && s.onAtajoVerPedidos) {
        e.preventDefault();
        s.onAtajoVerPedidos();
        return;
      }
      if (e.code === 'KeyC' && !s.modalAbierto && !s.agregadosDe && s.onAtajoClientes) {
        e.preventDefault();
        s.onAtajoClientes();
        return;
      }
      // Con un panel lateral abierto (Pedidos, Clientes) los demás atajos no aplican.
      if (pilaPaneles.length > 0) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (s.agregadosDe) { setAgregadosDe(null); return; }
        if (s.modalAbierto) { s.cargar(); return; }
        if (s.totalSeleccionados > 0) setModalAbierto(true);
        return;
      }
      if ((e.code === 'KeyF' || e.code === 'KeyD') && !s.modalAbierto && !s.agregadosDe) {
        e.preventDefault();
        if (e.code === 'KeyF') s.onAtajoCuenta?.();
        else s.onAtajoPedido?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const textoCargar = totalSeleccionados > 0
    ? `Cargar ${totalSeleccionados} producto${totalSeleccionados !== 1 ? 's' : ''}`
    : 'Elegí productos';

  const productoDelSheet = agregadosDe ? seleccion[agregadosDe] : null;
  const agregadosFiltrados = busquedaAg.trim()
    ? agregadosItems.filter(a => normalizar(a.nombre).includes(normalizar(busquedaAg)))
    : agregadosItems;

  return (
    <>
      <div className={lateral ? 'grid grid-cols-1 xl:grid-cols-3 gap-6' : ''}>
        {/* ── Buscador + categorías + grilla ── */}
        <div className={`${lateral ? 'xl:col-span-2' : ''} space-y-4 min-w-0`}>
          {encabezado}

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input
                type="search" placeholder="Buscar producto..." value={busqueda}
                onChange={e => setBusqueda(e.target.value)}
                aria-label="Buscar producto"
                className="w-full pl-11 pr-4 py-3 border-2 border-gray-100 rounded-2xl font-medium focus:ring-2 focus:ring-lila outline-none bg-white"
              />
            </div>
            {/* Móvil: la categoría se elige con un select compacto — el espacio grande queda para los productos. */}
            <select
              value={categoria}
              onChange={e => { setCategoria(e.target.value); setBusqueda(''); }}
              aria-label="Categoría"
              className="sm:hidden h-12 px-3 border-2 border-gray-100 rounded-2xl font-black text-gray-800 bg-white outline-none focus:border-lila"
            >
              {categorias.map(cat => <option key={cat} value={cat}>{cat}</option>)}
            </select>
            <button
              onClick={() => setModalAbierto(true)} disabled={totalSeleccionados === 0}
              title="Espacio"
              className={`hidden lg:flex font-black text-sm px-4 py-2.5 rounded-2xl active:scale-95 transition-all items-center justify-center gap-1.5 shadow-sm shrink-0 disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 ${
                totalSeleccionados > 0 ? 'bg-lila text-white shadow-md' : 'bg-gray-100 text-gray-400'
              }`}
            >
              {textoCargar} <Plus size={16} />
            </button>
          </div>

          <div className="hidden sm:flex gap-2 overflow-x-auto pb-1 custom-scrollbar" role="tablist" aria-label="Categorías">
            {categorias.map(cat => (
              <button
                key={cat} role="tab" aria-selected={!q && categoria === cat}
                onClick={() => { setCategoria(cat); setBusqueda(''); }}
                className={`shrink-0 px-4 py-2 rounded-xl font-black text-sm transition-all whitespace-nowrap ${
                  !q && categoria === cat
                    ? 'bg-lila text-white shadow-md'
                    : 'bg-white text-gray-500 border-2 border-gray-100 hover:bg-gray-50'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {tilesVisibles.length === 0 ? (
            <div className="card py-16 text-center text-gray-400">
              <ShoppingCart size={40} className="mx-auto mb-2 opacity-20" />
              <p className="font-bold">{q ? 'No se encontraron productos' : 'Sin productos en esta categoría'}</p>
            </div>
          ) : (
            // pt-2 + pr-2: lugar para el badge de cantidad, que sobresale del cuadrado.
            <div className="max-h-[60vh] overflow-y-auto custom-scrollbar pt-2 pr-2 -mt-2 -mr-2">
              <div className={`grid grid-cols-3 sm:grid-cols-4 gap-3 ${lateral ? 'lg:grid-cols-5' : 'lg:grid-cols-6 xl:grid-cols-7'}`}>
                {tilesVisibles.map(t => {
                  const cant = seleccion[t.key]?.cantidad || 0;
                  return (
                    <button
                      key={t.key}
                      onClick={() => sumar(t)}
                      aria-label={`${t.item.nombre}${cant ? `, ${cant} elegidos` : ''}`}
                      className={`relative card p-2.5 text-left transition-all flex flex-col justify-between aspect-square active:scale-95 select-none ${
                        cant > 0 ? 'ring-2 ring-lila bg-lila-suave' : 'hover:shadow-lg hover:border-lila/40'
                      }`}
                    >
                      {cant > 0 && (
                        <span className="absolute -top-2 -right-2 min-w-[22px] h-[22px] px-1 rounded-full bg-lila text-white text-xs font-black flex items-center justify-center shadow-md">
                          {cant}
                        </span>
                      )}
                      <p className="font-black text-gray-900 text-xs leading-tight line-clamp-4 break-words">{t.item.nombre}</p>
                      <p className="text-lila-oscuro font-black text-sm mt-1">Gs {fmtGs(t.item.precio)}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {lateral && <div className="min-w-0">{lateral}</div>}
      </div>

      {/* ── Barra flotante (móvil / tablet): el botón de carga siempre a mano ── */}
      {createPortal(
        <div className="lg:hidden fixed inset-x-0 bottom-0 z-[60] bg-white/95 backdrop-blur border-t border-gray-200 shadow-[0_-8px_24px_rgba(0,0,0,0.08)] px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="flex gap-2">
            {accionesMovil}
            <button
              onClick={() => setModalAbierto(true)} disabled={totalSeleccionados === 0}
              className="flex-1 min-w-0 h-14 rounded-2xl bg-lila text-white font-black text-base flex items-center justify-center gap-2 shadow-lg active:scale-[0.98] transition-transform disabled:bg-gray-200 disabled:text-gray-500 disabled:shadow-none"
            >
              <span className="truncate">{totalSeleccionados > 0 ? textoCargar : 'Tocá productos para elegir'}</span>
              {totalSeleccionados > 0 && <Plus size={20} className="shrink-0" />}
            </button>
          </div>
        </div>,
        document.body,
      )}

      {/* ── Confirmar productos: cantidad + agregados + nota por producto ── */}
      {createPortal(
        <AnimatePresence>
          {modalAbierto && (
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 z-[70] flex items-center justify-center sm:p-4 bg-black/40 backdrop-blur-sm"
              onClick={() => setModalAbierto(false)}
            >
              <motion.div
                role="dialog" aria-modal="true" aria-label="Confirmar productos"
                initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
                onClick={e => e.stopPropagation()}
                className="bg-white shadow-2xl w-full h-full sm:h-auto sm:max-h-[85vh] sm:max-w-2xl sm:rounded-3xl flex flex-col"
              >
                <div className="flex items-center justify-between gap-3 px-5 sm:px-6 pt-5 pb-3 shrink-0">
                  <div className="min-w-0">
                    <h2 className="text-xl font-black text-gray-900">Confirmar productos</h2>
                    {destino && <p className="text-xs font-bold text-lila-oscuro truncate">Se cargan a: {destino}</p>}
                  </div>
                  <button onClick={() => setModalAbierto(false)} aria-label="Cerrar" className="w-11 h-11 flex items-center justify-center hover:bg-gray-100 rounded-xl shrink-0"><X size={20} /></button>
                </div>

                <div className="flex-1 overflow-y-auto custom-scrollbar px-5 sm:px-6 pb-3">
                  {totalSeleccionados === 0 ? (
                    <p className="text-sm text-gray-400 italic text-center py-8">No queda ningún producto seleccionado</p>
                  ) : (
                    <div className="space-y-3">
                      {entradas.map(([key, { producto, cantidad, agregados, nota, esAgregado }]) => {
                        const agList = agregadosComoLista(agregados);
                        const precioUnit = producto.precio + (esAgregado ? 0 : precioDeAgregados(agregados, agregadosItems));
                        return (
                          <div key={key} className="border-2 border-gray-100 rounded-2xl p-4 space-y-3">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-black text-gray-900 break-words">{producto.nombre}</p>
                                <p className="text-lila-oscuro font-bold text-sm">Gs {fmtGs(producto.precio)} c/u</p>
                              </div>
                              <button onClick={() => quitar(key)} aria-label={`Quitar ${producto.nombre}`}
                                className="w-10 h-10 flex items-center justify-center text-red-400 hover:bg-red-50 rounded-xl shrink-0">
                                <X size={18} />
                              </button>
                            </div>

                            <div className="flex items-center justify-between gap-3">
                              <div className="flex items-center gap-3">
                                <button onClick={() => setCantidad(key, cantidad - 1)} aria-label="Restar uno"
                                  className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center hover:bg-gray-200 active:scale-95 transition-all">
                                  <Minus size={16} />
                                </button>
                                <span className="font-black text-lg w-7 text-center">{cantidad}</span>
                                <button onClick={() => setCantidad(key, cantidad + 1)} aria-label="Sumar uno"
                                  className="w-10 h-10 rounded-full bg-lila text-white flex items-center justify-center hover:bg-lila-oscuro active:scale-95 transition-all">
                                  <Plus size={16} />
                                </button>
                              </div>
                              {!esAgregado && agregadosItems.length > 0 && (
                                <button
                                  onClick={() => { setAgregadosDe(key); setBusquedaAg(''); }}
                                  className={`h-10 px-3.5 rounded-xl text-sm font-black transition-all shrink-0 bg-amarillo text-lila-oscuro shadow-sm hover:brightness-95 active:scale-95 ${
                                    agList.length > 0 ? 'ring-2 ring-lila-oscuro/40' : ''
                                  }`}
                                >
                                  {agList.length > 0 ? `${agList.length} agregado${agList.length !== 1 ? 's' : ''}` : '+ Agregados'}
                                </button>
                              )}
                            </div>
                            {agList.length > 0 && <p className="text-xs text-gray-400 break-words">{agList.join(', ')}</p>}
                            <div className="relative">
                              <StickyNote size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                              <input
                                type="text" placeholder="Nota para cocina (opcional)" value={nota}
                                onChange={e => setNota(key, e.target.value)}
                                className="w-full h-11 pl-8 pr-3 text-sm border border-gray-200 rounded-xl outline-none focus:border-lila"
                              />
                            </div>
                            <div className="flex justify-between items-center pt-2 border-t border-gray-100">
                              <span className="text-xs font-bold text-gray-400 uppercase tracking-widest">{cantidad} × Gs {fmtGs(precioUnit)}</span>
                              <span className="font-black text-gray-900">Gs {fmtGs(precioUnit * cantidad)}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="px-5 sm:px-6 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] border-t border-gray-100 shrink-0 space-y-2">
                  {bloqueo && totalSeleccionados > 0 && <p className="text-sm font-bold text-red-500 text-center">{bloqueo}</p>}
                  <button onClick={cargar} disabled={!puedeCargar} title="Espacio"
                    className="btn-primary w-full h-14 font-black text-base shadow-lg flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed">
                    <Plus size={18} className="shrink-0" />
                    <span className="truncate">
                      {cargando ? 'Cargando...' : `Cargar ${totalSeleccionados > 0 ? totalSeleccionados : ''} al pedido${destino ? ` → ${destino}` : ''}`}
                    </span>
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}

      {/* ── Agregados de un producto: pantalla completa en móvil ──
          Cada toque suma uno; los chips de abajo restan o quitan.
          Muestra siempre todos los agregados (son compartidos entre locales). */}
      {createPortal(
        <AnimatePresence>
          {agregadosDe && productoDelSheet && (
            <>
              <motion.div
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                className="fixed inset-0 z-[79] bg-black/50 backdrop-blur-sm"
                onClick={() => setAgregadosDe(null)}
              />
              <motion.div
                role="dialog" aria-modal="true" aria-label={`Agregados de ${agregadosDe}`}
                initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
                transition={{ type: 'spring', damping: 28, stiffness: 300 }}
                className="fixed inset-0 z-[80] bg-white shadow-2xl flex flex-col
                           sm:inset-auto sm:left-1/2 sm:bottom-8 sm:-translate-x-1/2 sm:w-full sm:max-w-2xl sm:max-h-[70vh] sm:rounded-3xl"
              >
                <div className="flex items-center justify-between px-5 sm:px-6 pt-5 pb-3 shrink-0 border-b border-gray-100">
                  <div className="min-w-0">
                    <h3 className="text-lg font-black text-gray-900 truncate">Agregados — {productoDelSheet.producto.nombre}</h3>
                    <p className="text-xs text-gray-400 font-semibold">Cada toque suma uno</p>
                  </div>
                  <button onClick={() => setAgregadosDe(null)} aria-label="Cerrar" className="w-11 h-11 flex items-center justify-center hover:bg-gray-100 rounded-xl shrink-0">
                    <X size={20} />
                  </button>
                </div>

                <div className="px-5 sm:px-6 pt-3 shrink-0">
                  <div className="relative">
                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                    <input
                      type="search" placeholder="Buscar agregado..." value={busquedaAg}
                      onChange={e => setBusquedaAg(e.target.value)}
                      aria-label="Buscar agregado"
                      className="w-full h-11 pl-8 pr-3 text-sm border border-gray-200 rounded-xl outline-none focus:border-lila"
                    />
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto custom-scrollbar px-5 sm:px-6 py-3">
                  {agregadosFiltrados.length === 0 ? (
                    <p className="text-sm text-gray-400 text-center py-8">Sin agregados</p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
                      {agregadosFiltrados.map(ag => {
                        const cant = productoDelSheet.agregados[ag.nombre] || 0;
                        return (
                          <button
                            key={ag.nombre}
                            onClick={() => cambiarAgregado(agregadosDe, ag.nombre, 1)}
                            className={`relative min-h-[68px] p-3 rounded-2xl text-left transition-all select-none active:scale-95 ${
                              cant > 0 ? 'bg-lila text-white shadow-md' : 'bg-gray-50 text-gray-700 hover:bg-lila-suave border-2 border-gray-100'
                            }`}
                          >
                            {cant > 0 && (
                              <span className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-amarillo text-lila-oscuro text-xs font-black flex items-center justify-center shadow-md">
                                {cant}
                              </span>
                            )}
                            <p className="font-bold text-sm leading-tight break-words">{ag.nombre}</p>
                            <p className={`text-xs mt-1 font-semibold ${cant > 0 ? 'text-white/80' : 'text-gray-400'}`}>Gs {fmtGs(ag.precio)}</p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {(Object.entries(productoDelSheet.agregados) as [string, number][]).filter(([, c]) => c > 0).length > 0 && (
                  <div className="px-5 sm:px-6 py-2 flex flex-wrap items-center gap-1.5 border-t border-gray-100 shrink-0">
                    {(Object.entries(productoDelSheet.agregados) as [string, number][]).filter(([, c]) => c > 0).map(([nombre, cant]) => (
                      <span key={nombre} className="flex items-center gap-0.5 bg-lila-suave text-lila-oscuro text-xs font-bold pl-3 pr-1 py-1 rounded-full">
                        {nombre} x{cant}
                        <button onClick={() => cambiarAgregado(agregadosDe, nombre, -1)} aria-label={`Restar uno de ${nombre}`}
                          className="w-7 h-7 rounded-full hover:bg-lila/20 flex items-center justify-center"><Minus size={13} /></button>
                        <button onClick={() => cambiarAgregado(agregadosDe, nombre, -cant)} aria-label={`Quitar ${nombre}`}
                          className="w-7 h-7 rounded-full hover:bg-lila/20 flex items-center justify-center"><X size={13} /></button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="px-5 sm:px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shrink-0 border-t border-gray-100">
                  <button onClick={() => setAgregadosDe(null)} title="Espacio"
                    className="btn-primary w-full h-12 font-black text-base flex items-center justify-center gap-2">
                    <Check size={18} /> Guardar
                  </button>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
