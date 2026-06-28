# 🍽️ Creppy — Sistema de Gestión de Restaurante (v2)

Aplicación de escritorio (**Electron**) y web para la gestión integral de un restaurante: mesas, delivery, pedidos para retirar, cocina en tiempo real, caja y reportes. Versión 2 reescrita en **React + TypeScript** sobre un backend **Express + MongoDB**.

> Evolución del proyecto: la **v1** eran dos aplicaciones separadas en JavaScript plano (ver repo [`creppy-v1`](https://github.com/ivanbrizuelacaceres999-sudo/creppy-v1)). La **v2** unifica todo en una sola app moderna, tipada y empaquetable como ejecutable.

## ✨ Funcionalidades

- 🪑 **Mesas** — gestión de pedidos por mesa, cuentas separadas y división de ítems
- 🛵 **Delivery y A Retirar** — grids de slots con estadísticas independientes
- 👨‍🍳 **Cocina en tiempo real** — sincronización bidireccional de estados (Pendiente → Cocina → Listo → Entregado)
- 💰 **Caja** — apertura/cierre de turno, retiros de efectivo y reportes de ganancia
- 🖨️ **Impresión térmica silenciosa** — comandas de cocina y cuentas vía Electron (sin diálogos)
- 📦 **Stock e insumos** — modelos de productos, insumos y compras

## 🛠️ Stack Tecnológico

| Capa | Tecnologías |
|------|-------------|
| **Frontend** | React, TypeScript, Vite |
| **Backend** | Node.js, Express, TypeScript |
| **Base de datos** | MongoDB (Mongoose) |
| **Escritorio** | Electron (empaquetado con electron-builder) |

---

# Creppy — Sistema de Gestión de Restaurante (v2)

Refactor v2 — Cambios principales aplicados en esta versión:

## 🆕 Cambios v2

### 1. Módulo "A Retirar" (Pick-up)
- Grid fijo de **7 slots** (igual que Delivery), seedeados al inicio del backend.
- Estadísticas separadas: ahora la caja distingue **Delivery** vs **A Retirar** con campos `gananciaDelivery` y `gananciaRetiro` independientes.
- Comparte UI (mismo componente `Delivery.tsx` con tabs internos), pero estado y datos totalmente independientes.

### 2. Mesas
- ✅ Botones de impresión corregidos: "Imprimir Comanda" (cocina) en panel Pedidos, "Imprimir Cuenta" (cliente) en Resumen.
- ✅ Cuentas separadas:
  - **Flujo A**: Si hay cliente seleccionado → "Agregar Pedido" lo asigna automáticamente.
  - **Flujo B**: Asignar ítem ya cargado → ahora REDUCE la cantidad del padre y crea sub-ítem (sin doble cobro).
- ✅ Botón "Separar" duplicado del Resumen → eliminado.

### 3. Sincronización Global de Estados (Cocina ↔ Mesas/Delivery/Retiro)
**Paleta de colores unificada** en grids y badges individuales:

| Color       | Estado     | Significado                |
|-------------|-----------|----------------------------|
| 🟣 Lila     | Pendiente  | Recién cargado en la mesa  |
| 🟡 Amarillo | Cocina     | Enviado a cocina           |
| 🟢 Verde    | Listo      | Marcado listo en cocina    |
| 🔵 Azul     | Entregado  | Entregado al cliente       |

- ✅ Solo se mandan los items NUEVOS a cocina (estado `Pendiente`).
- ✅ Cada item lleva su `itemId` para sincronización bidireccional.
- ✅ Al marcar "Pedido Listo" en cocina, los items vuelven a la mesa con estado `Listo` automáticamente.
- ✅ Botón ✓ por item individual en Cocina.

### 4. Electron — Impresión silenciosa
- `main.cjs` y `preload.cjs` listos para empaquetar.
- `window.electronAPI.imprimirHTMLDirecto(html)` imprime sin diálogo.
- Por default usa la impresora del sistema; configurable vía variable `CREPPY_IMPRESORA`.

### 5. Caja
- ✅ Apertura de turno con validación robusta + mensajes de error visibles.
- ✅ Tarjeta "A Retirar" separada en stats.
- Hora registrada en cada retiro de efectivo.

### 6. Otros bugs arreglados
- KitchenOrders huérfanas se cierran al cerrar mesa/delivery/retiro.
- `abiertaEn`/`cerradaEn` se resetean correctamente al cerrar mesa.
- `api.crearTicket` (antes era `createTicket` que no existe).
- Snapshots de delivery y retiro se guardan en arrays separados de `cierres`.

---

## 🚀 Cómo correr

### Desarrollo (web)
```bash
npm install
npm run dev   # backend Express + Mongo en :8080
npm run vite  # frontend en :5173
```

### Desarrollo (Electron)
```bash
npm install
npm run dev          # en terminal 1
npm run electron:dev # en terminal 2 — abre la ventana
```

### Build producción Electron
```bash
npm run build
npm run electron     # corre build directamente
# o
npm run build:electron  # genera .exe / .AppImage / .dmg en ./release
```

## ⚙️ Configurar impresora térmica

Por default Electron usa la impresora **predeterminada** del sistema operativo (configurable desde Configuración del SO).

Para forzar una impresora específica:
```bash
# Windows
set CREPPY_IMPRESORA=POS-80
npm run electron

# Linux/Mac
CREPPY_IMPRESORA="EPSON TM-T20II" npm run electron
```

Para ver impresoras disponibles desde la app, abrir DevTools y ejecutar:
```js
await window.electronAPI.listarImpresoras()
```
