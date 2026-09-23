// Locales físicos — comparten menú y stock, pero caja/ganancias/historial
// son separados por local. El valor 'senor-mostaza' es interno (así queda
// guardado en la base) — el nombre que ve el usuario es solo LOCAL_LABELS,
// que cambió de "Señor Mostaza" a "Sgt. Pepper's" sin tocar el dato.
export type Local = 'creppy' | 'senor-mostaza';
export const LOCAL_LABELS: Record<Local, string> = {
  creppy: 'Creppy',
  'senor-mostaza': "Sgt. Pepper's",
};

export interface MenuItem {
  nombre: string;
  precio: number;
  categoria: string;
  localOrigen?: Local;
  // Costos del producto — necesarios para calcular la ganancia real al
  // cerrar un pedido (ver "lineas" en handleEnviarAlCierre de Mesas/Delivery).
  // Sin estos campos, costoInsumosUnitario siempre da 0 y toda venta se
  // registra con ganancia = precio de venta completo.
  costoInsumos?: number;
  costoTotalProduccion?: number;
  tipo?: 'simple' | 'combo';
}

export interface OrderItem {
  id: string;
  producto: string;
  cantidad: number;
  agregados: string[];
  nota?: string;
  precioUnit: number;
  estado: 'Pendiente' | 'Cocina' | 'Listo' | 'Entregado';
  enviadoAt?: string;
  // Usuario (mozo) que cargó el ítem.
  cargadoPor?: string;
  // Cuentas separadas
  clienteId?: string;
  itemPadreId?: string;
}

export interface Pago {
  id?: string;
  metodo: string;
  monto: number;
}

export interface Mesa {
  numero: number;
  estado: 'abierta' | 'cerrada';
  filas: OrderItem[];
  pagos: Pago[];
  usuario: string;
  descuento?: number;
  clientes?: { id: string; nombre: string }[];
  cliente?: { nombre?: string; telefono?: string; ruc?: string };
  enviadoAt?: string;
  abiertaEn?: string | null;
  cerradaEn?: string | null;
}

export interface Delivery {
  numero: number;
  nombre?: string;
  telefono?: string;
  direccion?: string;
  filas: OrderItem[];
  pagos: Pago[];
  usuario: string;
}

export interface Retiro {
  numero: number;
  clienteNombre?: string;
  clienteTelefono?: string;
  filas: OrderItem[];
  pagos: Pago[];
  usuario: string;
  abiertaEn?: string | null;
}

export interface KitchenOrder {
  _id: string;
  tipo: 'mesa' | 'delivery' | 'retiro' | 'venta';
  referencia: string;
  items: {
    itemId?: string;
    consumicion: string;
    cantidad: number;
    agregados: string[];
    nota?: string;
    estado: 'pendiente' | 'listo' | 'entregado';
    entregado?: boolean;
  }[];
  comentarios?: string;
  listo: boolean;
  createdAt: string;
}

export interface CashRegisterRecord {
  _id: string;
  fecha: string;
  cajaInicial: number | null;
  totalEfectivo: number;
  totalTransferencia: number;
  totalTarjeta: number;
  totalTarjetaSocio: number;
  totalQR: number;
  totalSinDefinir: number;
  totalGeneral: number;
  gananciaDelivery: number;
  gananciaRetiro: number;
  gananciaReserva: number;
  cerrado: boolean;
  mesas: any[];
  deliveries: any[];
  retirosCerrados: any[];
  retiros: { monto: number; descripcion: string; hora?: string }[];
  createdAt: string;
}
