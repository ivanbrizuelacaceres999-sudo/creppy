import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ChefHat, CheckCircle, Clock, Utensils, Truck, ShoppingBag, Check } from 'lucide-react';
import { api, socket } from '../api';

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
  tipo: 'mesa' | 'delivery' | 'retiro';
  referencia: string;
  items: KitchenItem[];
  comentarios?: string;
  listo: boolean;
  createdAt: string;
}

const ALERTA_MIN = 17;

const getTipoIcon = (tipo: string) => {
  if (tipo === 'mesa')     return <Utensils />;
  if (tipo === 'delivery') return <Truck />;
  return <ShoppingBag />;
};

const getTipoLabel = (tipo: string, ref: string) => {
  if (tipo === 'mesa')     return `Mesa ${ref}`;
  if (tipo === 'delivery') return `Delivery ${ref}`;
  return `Retiro ${ref}`;
};

const getTipoBadge = (tipo: string) => {
  if (tipo === 'mesa')     return { bg: 'bg-orange-100', text: 'text-orange-700', label: 'Salón' };
  if (tipo === 'delivery') return { bg: 'bg-blue-100',   text: 'text-blue-700',   label: 'Delivery' };
  return                          { bg: 'bg-amarillo',    text: 'text-lila-oscuro', label: 'A Retirar' };
};

const getTipoBorder = (tipo: string) => {
  if (tipo === 'mesa')     return 'border-orange-500';
  if (tipo === 'delivery') return 'border-blue-500';
  return 'border-yellow-500';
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

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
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
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className={`card border-t-4 flex flex-col h-full transition-colors duration-500 ${
                  isLate ? 'border-red-700 bg-red-600 shadow-xl shadow-red-300' : getTipoBorder(order.tipo)
                }`}
              >
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <h3 className={`text-2xl font-black flex items-center gap-2 ${isLate ? 'text-white' : 'text-gray-800'}`}>
                      <span className={isLate ? 'text-white' : 'text-lila'}>{getTipoIcon(order.tipo)}</span>
                      {getTipoLabel(order.tipo, order.referencia)}
                    </h3>
                    <div className="flex items-center gap-3 mt-1">
                      <p className={`text-xs flex items-center gap-1 font-medium ${isLate ? 'text-red-100' : 'text-gray-500'}`}>
                        <Clock size={12} /> {new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </p>
                      <div className={`flex items-center gap-1 px-3 py-1 rounded-full text-sm font-black ${
                        isLate
                          ? 'bg-red-600 text-white text-base px-4 py-1.5 shadow-lg shadow-red-300'
                          : 'bg-gray-100 text-gray-600'
                      }`}>
                        <Clock size={isLate ? 16 : 10} />
                        {isLate ? `⚠ ${elapsed} MIN` : `${elapsed} min`}
                      </div>
                    </div>
                  </div>
                  <span className={`text-[10px] font-black px-2 py-1 rounded-full uppercase tracking-wider ${badge.bg} ${badge.text}`}>
                    {badge.label}
                  </span>
                </div>

                {/* Items con estado individual y botón mark listo */}
                <div className="flex-1 space-y-3">
                  {order.items.map((item, idx) => {
                    const itemListo = item.estado === 'listo' || item.estado === 'entregado';
                    const itemId = item.itemId || item._id || '';
                    return (
                      <div
                        key={idx}
                        className={`p-3 rounded-xl border-2 transition-all ${
                          itemListo
                            ? 'bg-green-50 border-green-300 opacity-70'
                            : 'bg-white border-white/30'
                        }`}
                      >
                        <div className="flex justify-between items-start gap-2">
                          <div className="flex-1 min-w-0">
                            <div className={`font-bold ${isLate && !itemListo ? 'text-gray-900' : 'text-gray-800'} ${itemListo ? 'line-through text-green-700' : ''}`}>
                              {item.cantidad}× {item.consumicion}
                            </div>
                            {item.agregados?.length > 0 && (
                              <div className="text-xs text-lila-oscuro font-bold mt-1 uppercase tracking-tight">
                                + {item.agregados.join(', ')}
                              </div>
                            )}
                            {item.nota && (
                              <div className="text-xs text-orange-600 font-bold italic mt-1">
                                📝 {item.nota}
                              </div>
                            )}
                          </div>
                          {!itemListo && itemId && (
                            <button
                              onClick={() => handleMarkItemListo(order._id, itemId)}
                              className="shrink-0 bg-green-100 hover:bg-green-500 hover:text-white text-green-700 font-bold p-2 rounded-lg transition-all border border-green-300"
                              title="Marcar este ítem como listo"
                            >
                              <Check size={16} />
                            </button>
                          )}
                          {itemListo && (
                            <span className="text-green-600 font-black text-xs px-2 py-1 bg-green-100 rounded-lg flex items-center gap-1">
                              <Check size={12} /> Listo
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {order.comentarios && (
                    <div className="bg-yellow-400 p-2 rounded-lg border border-yellow-300 text-xs text-gray-900 font-bold italic">
                      ⚠ Nota: {order.comentarios}
                    </div>
                  )}
                </div>

                <button
                  onClick={() => handleCompleteOrder(order._id)}
                  className={`mt-6 w-full btn-primary flex items-center justify-center gap-2 py-4 text-lg shadow-lg active:scale-95 transition-transform ${
                    todosListos
                      ? 'bg-green-600 hover:bg-green-700'
                      : 'bg-green-500 hover:bg-green-600'
                  }`}
                >
                  <CheckCircle size={24} /> {todosListos ? 'Cerrar pedido' : 'Pedido Listo'}
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      {orders.length === 0 && (
        <div className="flex flex-col items-center justify-center py-20 text-gray-400 space-y-4">
          <ChefHat size={64} className="opacity-20" />
          <p className="text-xl font-bold italic">No hay pedidos pendientes</p>
        </div>
      )}
    </div>
  );
}
