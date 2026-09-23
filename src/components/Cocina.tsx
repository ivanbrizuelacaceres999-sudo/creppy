import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ChefHat, CheckCircle, Clock, Utensils, Truck, ShoppingBag, ShoppingCart, Check, AlertTriangle, StickyNote, Store } from 'lucide-react';
import { api, socket } from '../api';
import { Local, LOCAL_LABELS } from '../types';

interface KitchenItem {
  itemId?: string;
  consumicion: string;
  cantidad: number;
  agregados: string[];
  nota?: string;
  estado: 'pendiente' | 'listo' | 'entregado';
  entregado?: boolean;
  _id?: string;
}

interface KitchenOrder {
  _id: string;
  tipo: 'mesa' | 'delivery' | 'retiro' | 'venta';
  referencia: string;
  // Cocina es compartida entre locales (no se filtra) — este campo es solo
  // para el badge, así los cocineros distinguen "Mesa 5" de un local u otro.
  local?: Local;
  items: KitchenItem[];
  comentarios?: string;
  listo: boolean;
  createdAt: string;
}

const ALERTA_MIN = 17;

const getTipoIcon = (tipo: string) => {
  if (tipo === 'mesa')     return <Utensils size={20} />;
  if (tipo === 'delivery') return <Truck size={20} />;
  if (tipo === 'venta')    return <ShoppingCart size={20} />;
  return <ShoppingBag size={20} />;
};

const getTipoLabel = (tipo: string, ref: string) => {
  if (tipo === 'mesa')     return `Mesa ${ref}`;
  if (tipo === 'delivery') return `Delivery ${ref}`;
  if (tipo === 'venta')    return `Pedido ${ref}`;
  return `Retiro ${ref}`;
};

const getTipoBadge = (tipo: string) => {
  if (tipo === 'mesa')     return { bg: 'bg-orange-100', text: 'text-orange-700', label: 'Salón' };
  if (tipo === 'delivery') return { bg: 'bg-blue-100',   text: 'text-blue-700',   label: 'Delivery' };
  if (tipo === 'venta')    return { bg: 'bg-pink-100',   text: 'text-pink-700',   label: 'Mostrador' };
  return                          { bg: 'bg-amarillo/20',  text: 'text-lila-oscuro', label: 'A Retirar' };
};

export default function Cocina() {
  const [orders, setOrders] = useState<KitchenOrder[]>([]);
  const [now, setNow] = useState(new Date());

  const fetchOrders = async () => {
    try {
      const data = await api.getKitchenOrders();
      setOrders(data);
    } catch (err) {
      console.error('Error fetching kitchen orders:', err);
    }
  };

  useEffect(() => {
    fetchOrders();
    const handler = () => fetchOrders();
    socket.on('cocina-actualizada', handler);
    const timer = setInterval(() => setNow(new Date()), 10000);
    return () => {
      socket.off('cocina-actualizada', handler);
      clearInterval(timer);
    };
  }, []);

  const getElapsedTime = (createdAt: string) =>
    Math.floor((now.getTime() - new Date(createdAt).getTime()) / 60000);

  const handleCompleteOrder = async (orderId: string) => {
    try { await api.updateKitchenOrder(orderId); }
    catch (err) { console.error(err); }
  };

  // Marcar UN ítem como listo (sincroniza con la fila de la mesa/delivery/retiro)
  const handleMarkItemListo = async (orderId: string, itemId: string) => {
    if (!itemId) return;
    try { await api.markItemListo(orderId, itemId); }
    catch (err) { console.error(err); }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h2 className="text-xl font-bold text-gray-700 flex items-center gap-2">
          <ChefHat className="text-lila" /> Monitor de Cocina
        </h2>
        <div className="flex items-center gap-2 bg-white px-4 py-2 rounded-xl shadow-sm border border-gray-100 w-full sm:w-auto justify-center">
          <Clock size={18} className="text-lila" />
          <span className="font-mono font-bold text-gray-600">{new Date().toLocaleTimeString()}</span>
        </div>
      </div>

      {orders.length > 0 && (
        <div
          className="grid gap-4 items-start"
          style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))' }}
        >
          <AnimatePresence>
            {orders.map((order) => {
                const elapsed = getElapsedTime(order.createdAt);
                const isLate  = elapsed >= ALERTA_MIN;
                const badge   = getTipoBadge(order.tipo);
                const todosListos = order.items.every(i => i.estado === 'listo' || i.estado === 'entregado');

                return (
                  <motion.div
                    key={order._id}
                    layout
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className={`flex flex-col rounded-xl border shadow-sm overflow-hidden ${isLate ? 'bg-red-50 border-red-300' : 'bg-white border-gray-300'}`}
                  >
                    {/* ── Encabezado de tarjeta (estilo planilla) ── */}
                    <div className={`px-4 py-3 border-b-2 ${
                      isLate ? 'bg-red-600 border-red-800 text-white' : 'bg-gray-100 border-gray-300 text-gray-800'
                    }`}>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-black text-lg uppercase tracking-tight truncate">
                          {getTipoIcon(order.tipo)} {getTipoLabel(order.tipo, order.referencia)}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {order.local && (
                            <span className={`flex items-center gap-1 text-xs font-black px-2 py-1 rounded uppercase tracking-wider ${
                              isLate ? 'bg-white/20 text-white' : 'bg-lila-suave text-lila-oscuro'
                            }`}>
                              <Store size={11} /> {LOCAL_LABELS[order.local]}
                            </span>
                          )}
                          <span className={`text-xs font-black px-2 py-1 rounded uppercase tracking-wider ${
                            isLate ? 'bg-white/20 text-white' : `${badge.bg} ${badge.text}`
                          }`}>
                            {badge.label}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 mt-1.5 text-sm font-bold">
                        <Clock size={14} />
                        {new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        <span className="opacity-60">·</span>
                        {isLate && <AlertTriangle size={16} />}
                        {elapsed} min
                      </div>
                    </div>

                    {/* ── Filas de ítems (una fila de planilla por ítem) ── */}
                    <div className="flex-1">
                      {order.items.map((item, idx) => {
                        const itemListo = item.estado === 'listo' || item.estado === 'entregado';
                        const itemId = item.itemId || item._id || '';
                        return (
                          <div
                            key={idx}
                            className={`grid grid-cols-[42px_1fr_52px] items-start gap-3 px-4 py-3 border-b border-gray-200 text-base ${
                              itemListo ? 'bg-green-50 opacity-70' : idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/70'
                            }`}
                          >
                            <span className="font-mono font-black text-gray-400 tabular-nums">{item.cantidad}×</span>
                            <div className="min-w-0">
                              <div className={`font-semibold truncate ${itemListo ? 'line-through text-green-700' : 'text-gray-800'}`}>
                                {item.consumicion}
                              </div>
                              {item.agregados?.length > 0 && (
                                <div className="text-sm text-lila-oscuro font-bold mt-1 uppercase tracking-tight">
                                  {item.agregados.map((ag: string, agIdx: number) => (
                                    <div key={agIdx}>+ {ag}</div>
                                  ))}
                                </div>
                              )}
                              {item.nota && (
                                <div className="flex items-start gap-1 text-sm text-orange-600 font-bold mt-1">
                                  <StickyNote size={14} className="shrink-0 mt-0.5" /> {item.nota}
                                </div>
                              )}
                            </div>
                            <div className="flex justify-center">
                              {!itemListo && itemId && (
                                <button
                                  onClick={() => handleMarkItemListo(order._id, itemId)}
                                  className="w-12 h-12 flex items-center justify-center bg-green-100 hover:bg-green-500 hover:text-white text-green-700 font-bold rounded-lg transition-all border border-green-300 cursor-pointer"
                                  title="Marcar este ítem como listo"
                                  aria-label="Marcar ítem como listo"
                                >
                                  <Check size={21} />
                                </button>
                              )}
                              {itemListo && (
                                <Check size={21} className="text-green-600" />
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {order.comentarios && (
                        <div className="flex items-start gap-2 bg-yellow-100 px-4 py-3 border-b border-yellow-200 text-sm text-gray-900 font-bold">
                          <AlertTriangle size={16} className="shrink-0 mt-0.5 text-yellow-700" /> {order.comentarios}
                        </div>
                      )}
                    </div>

                    {/* ── Pie de columna (acción, fija abajo) ── */}
                    <button
                      onClick={() => handleCompleteOrder(order._id)}
                      className={`mt-auto w-full flex items-center justify-center gap-2 py-4 text-base font-black uppercase tracking-tight text-white transition-colors cursor-pointer ${
                        todosListos ? 'bg-green-600 hover:bg-green-700' : 'bg-green-500 hover:bg-green-600'
                      }`}
                    >
                      <CheckCircle size={23} /> {todosListos ? 'Cerrar pedido' : 'Pedido Listo'}
                    </button>
                  </motion.div>
                );
            })}
          </AnimatePresence>
        </div>
      )}

      {orders.length === 0 && (
        <div className="flex flex-col items-center justify-center py-20 text-gray-400 space-y-4">
          <ChefHat size={64} className="opacity-20" />
          <p className="text-xl font-bold italic">No hay pedidos pendientes</p>
        </div>
      )}
    </div>
  );
}
