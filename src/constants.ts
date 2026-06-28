import { MenuItem } from './types';

export const MENU_ITEMS: MenuItem[] = [
  // Creppes Dulces
  { nombre: "Creppe Chocolatoso", precio: 30000, categoria: "Creppes Dulces" },
  { nombre: "Creppe DDL", precio: 25000, categoria: "Creppes Dulces" },
  { nombre: "Creppe Frozen", precio: 18000, categoria: "Creppes Dulces" },
  { nombre: "Creppe Kids", precio: 15000, categoria: "Creppes Dulces" },
  { nombre: "Creppe Fit", precio: 25000, categoria: "Creppes Dulces" },
  { nombre: "Creppe Para armar dulce", precio: 12000, categoria: "Creppes Dulces" },
  
  // Creppes Salados
  { nombre: "Creppe Pollo con katupiry", precio: 25000, categoria: "Creppes Salados" },
  { nombre: "Creppe 4Q", precio: 26000, categoria: "Creppes Salados" },
  { nombre: "Creppe La Ferrer", precio: 26000, categoria: "Creppes Salados" },
  { nombre: "Creppe Napolitano", precio: 20000, categoria: "Creppes Salados" },
  { nombre: "Creppe Jamón y Queso", precio: 18000, categoria: "Creppes Salados" },
  { nombre: "Creppe Para armar salado", precio: 12000, categoria: "Creppes Salados" },

  // Waffles Dulces
  { nombre: "WF Chocolatoso", precio: 30000, categoria: "Waffles Dulces" },
  { nombre: "WF DDL", precio: 25000, categoria: "Waffles Dulces" },
  { nombre: "WF Frozen", precio: 18000, categoria: "Waffles Dulces" },
  { nombre: "WF Kids", precio: 15000, categoria: "Waffles Dulces" },
  { nombre: "WF Fit", precio: 25000, categoria: "Waffles Dulces" },
  { nombre: "WF Para armar", precio: 12000, categoria: "Waffles Dulces" },

  // Waffles Salados
  { nombre: "WF Pollo con katupiry", precio: 25000, categoria: "Waffles Salados" },
  { nombre: "WF 4Q", precio: 26000, categoria: "Waffles Salados" },
  { nombre: "WF La Ferrer", precio: 26000, categoria: "Waffles Salados" },
  { nombre: "WF Napolitano", precio: 20000, categoria: "Waffles Salados" },
  { nombre: "WF Jamón y Queso", precio: 18000, categoria: "Waffles Salados" },
  { nombre: "WF Para armar ", precio: 12000, categoria: "Waffles Salados" },

  // Bebidas
  { nombre: "Agua sin gas 500ml", precio: 6000, categoria: "Bebidas" },
  { nombre: "Agua con gas 500ml", precio: 6000, categoria: "Bebidas" },
  { nombre: "Coca-Cola 250ml", precio: 4000, categoria: "Bebidas" },
  { nombre: "Sprite 250ml", precio: 4000, categoria: "Bebidas" },
  { nombre: "Fanta 250ml", precio: 4000, categoria: "Bebidas" },
];

export const AGREGADOS = [
  { nombre: "Dulce de leche", precio: 5000, categoria: "Dulces" },
  { nombre: "Leche condensada", precio: 5000, categoria: "Dulces" },
  { nombre: "Nutella", precio: 7000, categoria: "Dulces Premium" },
  { nombre: "Ferrero Rocher", precio: 7000, categoria: "Dulces Premium" },
  { nombre: "Queso muzarella", precio: 5000, categoria: "Salados" },
  { nombre: "Panceta", precio: 4000, categoria: "Otros" },
];

export const METODOS_PAGO = ["Efectivo", "Tarjeta", "Transferencia", "QR"];
