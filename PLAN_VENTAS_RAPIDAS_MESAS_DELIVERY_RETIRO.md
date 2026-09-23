# Plan de accion: flujo tipo Ventas Rapidas en Mesas, Delivery y A Retirar

## Objetivo

Aplicar la modalidad de carga de **Ventas Rapidas** a **Mesas**, **Delivery** y **A Retirar**, porque al cliente le gusto ese flujo y a los mozos les resulta mas facil usarlo desde el telefono.

La idea central es que el mozo pueda cargar productos con botones grandes, tocando varias veces el mismo producto para aumentar cantidad, sin depender de inputs pequenos o selectores incomodos para seleccionar pedidos desde el celular.

No se debe implementar codigo todavia. Este documento define el plan antes de tocar archivos.

## Principios del cambio

- La pantalla principal debe estar enfocada en cargar productos rapido.
- El producto se selecciona desde cuadrados grandes, como en Ventas Rapidas.
- Tocar varias veces un cuadrado debe aumentar la cantidad del producto seleccionado.
- La cantidad debe verse claramente en el mismo producto o en una zona fija de seleccion.
- El flujo debe funcionar bien en telefono, que es el caso critico para los mozos.
- El resumen de cuenta no debe estar visible para mozos.
- Los pedidos ya cargados, estados y eliminacion deben quedar en un panel separado, abierto por boton.
- Cuentas divididas y nombres de clientes se mantienen, adaptadas al nuevo layout.
- En movil, la seleccion de agregados debe ocupar toda la pantalla.

## Alcance

Componentes principales a revisar:

- `src/components/Mesas.tsx`
- `src/components/Delivery.tsx`
- `src/components/Ventas.tsx`
- `src/types.ts`
- `src/api.ts`, solo si aparece una necesidad real, no como primera opcion

`Ventas.tsx` sera la referencia de UX para portar el flujo.

## Fuera de alcance por ahora

- No cambiar backend salvo que el frontend lo exija.
- No cambiar modelos de MongoDB.
- No cambiar la logica de tickets/caja/cierres.
- No redisenar la app completa.
- No tocar permisos globales fuera de este flujo.
- No cambiar el sistema de impresion salvo que el nuevo flujo rompa un caso existente.

## Comportamiento esperado

### 1. Entrada a una mesa, delivery o retiro

Al abrir una mesa, un delivery o un retiro, la pantalla debe mostrar primero la experiencia de carga:

- Categorias.
- Grilla de productos grandes.
- Productos seleccionados con cantidad.
- Agregados cuando correspondan.
- Boton para cargar producto o productos seleccionados.

El usuario no deberia caer directamente en una pantalla cargada de resumen, pagos, cuenta, estados y productos al mismo tiempo.

### 2. Productos como cuadrados grandes

El selector de productos debe seguir la logica de Ventas Rapidas:

- Cada producto aparece como un cuadrado/boton grande.
- Un toque selecciona el producto.
- Tocar de nuevo el mismo producto aumenta cantidad.
- La cantidad seleccionada se muestra de forma visible.
- Debe existir una forma clara de bajar cantidad o quitar seleccion.

Propuesta:

- Tap en producto: `+1`.
- Boton pequeno `-` dentro del producto seleccionado o en la bandeja de seleccion: resta una unidad.
- Boton limpiar seleccion para cancelar todo antes de cargar.

En movil, la prioridad es que el mozo pueda operar con el dedo rapido, sin precision fina.

### 3. Categorias

Desktop:

- Se pueden mantener tabs/botones de categoria si entran comodos.
- La grilla debe priorizar lectura rapida y botones grandes.

Movil:

- El cambio de categoria debe hacerse con un `select` o control equivalente compacto.
- El `select` es solo para cambiar categoria, no para elegir productos.
- La seleccion de productos sigue siendo con cuadrados grandes.

Motivo: el selector de categoria ocupa poco espacio; los productos necesitan superficie grande para ser faciles de tocar.

### 4. Agregados

Desktop:

- Los agregados pueden abrirse en un panel lateral, popover amplio o bloque visible segun espacio.
- Deben permitir cantidad.
- Deben reutilizar lo mas posible la logica actual de agregados.

Movil:

- Al apretar para seleccionar agregados, la UI debe ocupar toda la pantalla.
- Debe funcionar como una vista/panel full-screen por encima de la pantalla actual.
- Debe tener boton claro para confirmar y volver.
- Debe tener boton claro para cancelar/cerrar.
- Los agregados tambien deben ser botones grandes, faciles de tocar.
- Si se toca varias veces un agregado, debe aumentar cantidad, igual que productos.

Objetivo movil: evitar popups chicos o listas apretadas donde el mozo tenga que apuntar con precision.

### 5. Boton flotante para cargar en movil

En movil, el boton principal de carga debe estar fijo/flotante abajo:

- Texto sugerido: `Cargar productos` o `Agregar a la cuenta`.
- Debe mostrar cantidad seleccionada si ayuda, por ejemplo `Cargar 4 items`.
- Debe quedar por encima del contenido.
- No debe tapar elementos importantes.
- La pantalla debe tener padding inferior suficiente para que el contenido no quede oculto detras del boton.
- Si no hay productos seleccionados, el boton debe estar deshabilitado o visualmente apagado.

En desktop, el boton puede estar dentro del panel de seleccion, sin necesidad de flotar.

### 6. Panel de pedidos cargados

Los pedidos ya cargados no deben estar siempre visibles en la pantalla principal.

Agregar un boton para abrir/cerrar el panel:

- Texto posible: `Ver pedidos`
- Alternativas: `Pedidos cargados`, `Cuenta`, `Detalle`
- Debe mostrar contador si hay items, por ejemplo `Ver pedidos (6)`.
- El mismo boton abre y cierra.

El panel aparece encima de la pantalla, con prioridad visual alta:

- Overlay o drawer grande.
- Debe quedar por encima de la carga de productos.
- Debe permitir cerrar facilmente.
- Debe mostrar los items como hoy: producto, cantidad, agregados, nota, estado.
- Debe permitir eliminar segun permisos.
- Debe mostrar estado del producto: Pendiente, Cocina, Listo, Entregado.

Desktop:

- Puede ser drawer lateral derecho o panel modal amplio.

Movil:

- Debe ocupar casi toda la pantalla o pantalla completa.
- Debe evitar tablas estrechas.
- Cada item deberia verse como fila/tarjeta compacta con acciones claras.

### 7. Permisos para mozos

Para rol `mozo`:

- No mostrar resumen de cuenta principal.
- No mostrar totales de caja/cobro como experiencia principal.
- No permitir acceso directo al resumen completo si no corresponde.
- Si necesita ver pedidos cargados, lo hace desde el boton `Ver pedidos`.
- Acciones permitidas:
  - cargar productos;
  - agregar notas/agregados;
  - ver estado de productos si el negocio lo permite;
  - eliminar solo lo que actualmente este permitido por reglas existentes.

Para rol `admin` u otro rol autorizado:

- Puede ver resumen/cuenta/cobro segun el comportamiento actual.
- Puede tener acceso a paneles de pagos y cierre.
- Puede conservar controles avanzados que no deben molestar al mozo.

Pendiente a confirmar antes de implementar:

- Si el mozo puede ver total parcial dentro de `Ver pedidos`.
- Si el mozo puede eliminar items enviados a cocina.
- Si el mozo puede ver pagos o solo productos.

### 8. Cuentas divididas y nombres de clientes

La funcionalidad actual debe conservarse:

- Crear clientes/nombres dentro de la mesa.
- Seleccionar cliente activo.
- Cargar productos asignados al cliente seleccionado.
- Mantener division de cuenta como hoy.

Adaptacion propuesta:

- En la pantalla principal, mostrar un selector compacto de cliente activo cuando cuenta dividida esta activa.
- Boton para gestionar clientes: `Clientes` o icono de usuarios.
- En movil, gestion de clientes puede abrir panel full-screen o bottom sheet amplio.
- Al cargar productos, se asignan al cliente seleccionado igual que ahora.

El objetivo es no perder funcionalidad, pero evitar que la division de cuenta sobrecargue la pantalla principal.

## Plan por fases

### Fase 1: Analisis fino del flujo actual

Revisar:

- Como `Ventas.tsx` maneja seleccion de productos, cantidades y agregados.
- Como `Mesas.tsx` maneja cuenta separada, pedidos existentes y estados.
- Como `Delivery.tsx` maneja tabs Delivery/A Retirar, agregados y pagos.
- Que partes se pueden extraer como componentes comunes.

Resultado esperado:

- Lista de funciones reutilizables.
- Lista de diferencias inevitables entre Mesa, Delivery y Retiro.

### Fase 2: Definir componentes reutilizables

Crear o planificar componentes comunes:

- `ProductQuickGrid`: grilla de productos grandes.
- `CategorySelector`: tabs desktop y select movil.
- `SelectedItemsBar`: productos seleccionados antes de cargar.
- `AddonsPanel`: agregados, con modo full-screen en movil.
- `OrdersOverlay`: panel de pedidos cargados.
- `CustomerSplitSelector`: selector/gestion de clientes para cuenta dividida.

No es obligatorio que esos sean los nombres finales, pero conviene separar responsabilidades para no duplicar toda la logica en Mesas y Delivery.

### Fase 3: Portar flujo a Mesas

Prioridad alta, porque es donde mas se usa el mozo.

Cambios previstos:

- Reemplazar la carga actual por grilla tipo Ventas Rapidas.
- Mantener apertura/cierre de mesa.
- Mantener cuenta dividida.
- Mover pedidos cargados a overlay.
- Ocultar resumen principal para mozos.
- Adaptar desktop y movil.

Validar:

- Cargar producto simple.
- Cargar varios toques del mismo producto.
- Cargar producto con agregados.
- Cargar producto a cliente especifico.
- Enviar a cocina.
- Ver estado desde overlay.
- Eliminar segun permisos.

### Fase 4: Portar flujo a Delivery

Cambios previstos:

- Usar la misma grilla de productos grandes.
- Mantener datos de cliente delivery: nombre, telefono, direccion.
- Mantener pagos y cierre para roles autorizados.
- Mover pedidos cargados a overlay.
- Adaptar agregados full-screen en movil.

Validar:

- Carga de delivery.
- Datos de cliente.
- Envio a cocina.
- Cierre a caja.
- Tickets.

### Fase 5: Portar flujo a A Retirar

Cambios previstos:

- Usar la misma grilla de productos grandes.
- Mantener clienteNombre y clienteTelefono.
- Mantener cierre a caja como retiro.
- Panel de pedidos via overlay.
- Agregados full-screen en movil.

Validar:

- Carga de retiro.
- Cliente que pasa a buscar.
- Envio a cocina.
- Cierre de retiro.
- Ticket creado correctamente.

### Fase 6: Ajustes responsive

Breakpoints a revisar:

- Movil chico: 360-390px.
- Movil normal: 414-430px.
- Tablet: 768px.
- Desktop: 1024px en adelante.

En movil:

- Productos en grilla de 2 columnas, o 1 columna si el texto es largo.
- Touch targets minimo 44px, idealmente mas grandes.
- Boton flotante inferior con espacio reservado.
- Agregados full-screen.
- Pedidos overlay full-screen.
- Categoria con select.

En desktop:

- Grilla amplia.
- Panel de seleccion visible.
- Pedidos en drawer/modal amplio.
- Categoria con tabs si funciona mejor.

### Fase 7: Reglas de rol y visibilidad

Centralizar condiciones para evitar inconsistencias:

- `isAdmin`
- `isMozo`
- `canViewAccountSummary`
- `canManagePayments`
- `canDeleteSentItems`

Objetivo:

- Que Mesas, Delivery y Retiro respeten las mismas reglas.
- Que el mozo tenga una UI simple.
- Que el admin no pierda herramientas necesarias.

### Fase 8: Pruebas manuales

Casos principales:

- Mozo en movil carga 1 producto con 3 toques.
- Mozo carga producto con agregados en pantalla completa.
- Mozo cambia categoria desde select.
- Mozo abre y cierra `Ver pedidos`.
- Mozo no ve resumen de cuenta principal.
- Admin abre mesa y puede ver/cobrar como corresponde.
- Mesa con cuenta dividida asigna items al cliente correcto.
- Delivery mantiene datos de direccion.
- A Retirar mantiene nombre/telefono.
- Cocina recibe items con estados correctos.
- Tickets y caja no cambian resultados.

## Riesgos

- Duplicar demasiada logica entre Mesas y Delivery si no se extraen componentes.
- Romper cuenta dividida al mover la carga a otro layout.
- Ocultar demasiado para mozos y bloquear un dato que si necesitan operar.
- El boton flotante podria tapar contenido si no se agrega padding inferior.
- Agregados full-screen debe conservar estado al cerrar/confirmar.
- Los productos con nombres largos pueden romper cuadrados si no se controla el texto.

## Decisiones pendientes antes de implementar

- Nombre final del boton: `Ver pedidos`, `Pedidos cargados` o `Detalle`.
- Si el panel de pedidos en desktop sera drawer lateral o modal centrado.
- Si el mozo puede ver total parcial dentro del overlay.
- Si el mozo puede eliminar productos en estado `Cocina`.
- Si se permite restar cantidad tocando un boton `-` o con otra interaccion.

## Resultado esperado

Mesas, Delivery y A Retirar deben sentirse como Ventas Rapidas:

- mas rapido;
- mas tactil;
- mas facil para telefono;
- menos saturado visualmente;
- con pedidos y estados disponibles, pero guardados detras de un boton;
- con agregados comodos en pantalla completa en movil;
- manteniendo cuentas divididas, cocina, caja, tickets y permisos.
