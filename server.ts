import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import mongoose from 'mongoose';
import cors from 'cors';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
// Vite se importa dinámicamente solo en dev para no romper el bundle de producción
import dotenv from 'dotenv';

// Models
import { User } from './models/User.js';
import { Product } from './models/Product.js';
import { Insumo } from './models/Insumo.js';
import { StockCompra } from './models/StockCompra.js';
import { ConfigCostos, CostoReal } from './models/ConfigCostos.js';
import { Ticket } from './models/Ticket.js';
import { ActiveTable } from './models/Table.js';
import { ActiveDelivery, ActiveRetiro } from './models/Delivery.js';
import { KitchenOrder } from './models/Order.js';
import { Reservation } from './models/Reservation.js';
import { CashRegister } from './models/CashRegister.js';
import { Evento } from './models/Evento.js';

dotenv.config();

// Funciona tanto en ESM (dev con tsx) como en CJS (bundle de producción)
const __filename = (() => {
  try { return fileURLToPath(import.meta.url); }
  catch { return process.argv[1] || ''; }   // en CJS bundle, argv[1] = path del .cjs
})();
const __dirname = path.dirname(__filename || process.cwd());

async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: '*' }
  });

  const PORT = 3001;
  const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/restaurante';

  // ─── Helper de fecha ─────────────────────────────────────
  // CRÍTICO: toLocaleDateString('es-PY') NO garantiza ceros (da "6/5/2026")
  // Usamos esta función en TODO el backend para tener "06/05/2026" siempre.
  const fechaHoy = () => {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  };
  try {
    await mongoose.connect(MONGODB_URI);
    console.log('✅ MongoDB conectado');
    await seedMesas();
    await seedDeliveries();
    await seedRetiros();
    await seedAdmin();
  } catch (err) {
    console.error('❌ Error MongoDB:', err);
  }

  app.use(cors());
  app.use(express.json());

  // Helper: Seed admin user if none exists
  async function seedAdmin() {
    try {
      const adminExists = await User.findOne({ username: 'admin' });
      if (!adminExists) {
        await User.create({
          username: 'admin',
          password: '123',
          rol: 'admin',
          activo: true
        });
        console.log('👤 Usuario admin asegurado (admin/123)');
      }

      const allUsers = await User.find({}, 'username rol');
      if (allUsers.length > 0) {
        console.log('👥 Usuarios disponibles en DB:', allUsers.map(u => u.username).join(', '));
      } else {
        console.log('⚠️ No hay usuarios en la base de datos.');
      }
    } catch (err) {
      console.error('Error en seedAdmin:', err);
    }
  }

  // Helper: Seed mesas fijas 1–40 (1-20 Salón, 21-40 Patio)
  async function seedMesas() {
    for (let i = 1; i <= 40; i++) {
      await ActiveTable.findOneAndUpdate(
        { numero: i },
        {
          $setOnInsert: {
            numero: i,
            estado: "cerrada",
            filas: [],
            pagos: [],
            usuario: "",
            ultimaActualizacion: new Date(),
          },
        },
        { upsert: true }
      );
    }
    console.log('🌱 Mesas inicializadas (1-40)');
  }

  // Helper: Seed deliveries fijos 1-7 (grid fijo)
  async function seedDeliveries() {
    for (let i = 1; i <= 7; i++) {
      await ActiveDelivery.findOneAndUpdate(
        { numero: i },
        {
          $setOnInsert: {
            numero: i,
            filas: [],
            pagos: [],
            usuario: '',
            nombre: '',
            telefono: '',
            direccion: '',
          },
        },
        { upsert: true }
      );
    }
    console.log('🌱 Deliveries inicializados (1-7)');
  }

  // Helper: Seed retiros fijos 1-7 (grid fijo, igual que delivery)
  async function seedRetiros() {
    for (let i = 1; i <= 7; i++) {
      await ActiveRetiro.findOneAndUpdate(
        { numero: i },
        {
          $setOnInsert: {
            numero: i,
            filas: [],
            pagos: [],
            usuario: '',
            clienteNombre: '',
            clienteTelefono: '',
            abiertaEn: null,
          },
        },
        { upsert: true }
      );
    }
    console.log('🌱 Retiros inicializados (1-7)');
  }

  // --- API ROUTES ---

  // Auth
  app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    try {
      if (!username || !password) {
        return res.status(400).json({ success: false, message: 'Usuario y contraseña requeridos' });
      }

      if (mongoose.connection.readyState !== 1) {
        return res.status(503).json({ success: false, message: 'Base de datos no conectada' });
      }

      const user = await User.findOne({ username: username.trim() });
      if (!user) return res.json({ success: false, message: 'Usuario no encontrado' });
      if (user.password !== password) return res.json({ success: false, message: 'Contraseña incorrecta' });
      
      user.activo = true;
      await user.save();
      res.json({ success: true, rol: user.rol, username: user.username });
    } catch (err: any) {
      console.error('Login error:', err);
      res.status(500).json({ success: false, message: `Error interno: ${err.message}` });
    }
  });

  // Users
  app.get('/api/usuarios', async (req, res) => {
    const users = await User.find().lean();
    res.json(users);
  });

  app.post('/api/usuarios', async (req, res) => {
    const { username, password, rol } = req.body;
    try {
      const existe = await User.findOne({ username: username.trim() });
      if (existe) return res.json({ success: false, message: 'El usuario ya existe' });
      await User.create({ username: username.trim(), password: password.trim(), rol });
      io.emit('usuarios-actualizados');
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false });
    }
  });

  app.put('/api/usuarios/:id', async (req, res) => {
    const { username, password, rol, activo } = req.body;
    try {
      const update: any = { username, rol, activo };
      if (password) update.password = password;
      await User.findByIdAndUpdate(req.params.id, update);
      io.emit('usuarios-actualizados');
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false });
    }
  });

  app.delete('/api/usuarios/:id', async (req, res) => {
    try {
      await User.findByIdAndDelete(req.params.id);
      io.emit('usuarios-actualizados');
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false });
    }
  });

  // Products
  app.get('/api/productos', async (req, res) => {
    try {
      const products = await Product.find({ activo: { $ne: false } }).lean();
      res.json(products);
    } catch (err) { res.status(500).json([]); }
  });

  app.post('/api/productos', async (req, res) => {
    try {
      const p = await Product.create(req.body);
      io.emit('productos-cambiados');
      res.json({ ok: true, data: p });
    } catch (err: any) { res.status(500).json({ ok: false, error: err.message }); }
  });

  app.put('/api/productos/:id', async (req, res) => {
    try {
      await Product.findByIdAndUpdate(req.params.id, req.body);
      io.emit('productos-cambiados');
      res.json({ ok: true });
    } catch (err) { res.status(500).json({ ok: false }); }
  });

  app.delete('/api/productos/:id', async (req, res) => {
    try {
      await Product.findByIdAndDelete(req.params.id);
      io.emit('productos-cambiados');
      res.json({ ok: true });
    } catch (err) { res.status(500).json({ ok: false }); }
  });

  // Red / Network info — devuelve las IPs locales reales para el QR de mozos
  app.get('/api/red', (req, res) => {
    const interfaces = os.networkInterfaces();
    const ips: { name: string; address: string }[] = [];
    for (const name of Object.keys(interfaces)) {
      for (const iface of interfaces[name] ?? []) {
        if (iface.family === 'IPv4' && !iface.internal) {
          ips.push({ name, address: iface.address });
        }
      }
    }
    const port = (httpServer.address() as any)?.port ?? PORT;
    res.json({ ips, port });
  });

  // Tables
  app.get('/api/mesas', async (req, res) => {
    try {
      const mesas = await ActiveTable.find({}).lean();
      const map: any = {};
      mesas.forEach((m: any) => (map[m.numero] = m));

      const result = [];
      for (let i = 1; i <= 40; i++) {
        const m = map[i];
        result.push({
          numero: i,
          estado: m?.estado || "cerrada",
          filas: m?.filas || [],
          pagos: m?.pagos || [],
          usuario: m?.usuario || "",
          descuento: m?.descuento || 0,
          clientes: m?.clientes || [],
          cliente: m?.cliente || { nombre: '', telefono: '', ruc: '' },
        });
      }
      res.json(result);
    } catch (err) {
      res.status(500).json([]);
    }
  });

  app.post('/api/mesas', async (req, res) => {
    const { numero, filas, pagos, usuario, descuento, clientes, cliente } = req.body;
    try {
      const num = Number(numero);

      // Buscar la mesa actual para saber si ya tenía abiertaEn
      const mesaActual = await ActiveTable.findOne({ numero: num });
      const yaAbierta  = mesaActual?.abiertaEn != null;
      const tieneFilas = Array.isArray(filas) && filas.length > 0;

      const update: any = {
        $set: {
          estado:               'abierta',
          filas:                filas || [],
          pagos:                pagos || [],
          usuario:              usuario || '',
          descuento:            descuento ?? 0,
          clientes:             clientes  || [],
          ultimaActualizacion:  new Date(),
        },
      };

      if (cliente !== undefined) {
        update.$set.cliente = {
          nombre:   cliente?.nombre || '',
          telefono: cliente?.telefono || '',
          ruc:      cliente?.ruc || '',
        };
      }

      // Setear abiertaEn solo la primera vez que entra un item
      if (!yaAbierta && tieneFilas) {
        update.$set.abiertaEn = new Date();
      }

      const mesa = await ActiveTable.findOneAndUpdate(
        { numero: num },
        update,
        { upsert: true, new: true }
      );

      io.emit('mesas-cambiadas');
      res.json({ ok: true, mesa });
    } catch (err) {
      res.status(500).json({ ok: false });
    }
  });

  app.delete('/api/mesas/:numero', async (req, res) => {
    const numero = parseInt(req.params.numero);
    if (isNaN(numero)) return res.status(400).json({ ok: false, message: 'Número inválido' });

    try {
      // Resetear todo: estado, filas, pagos, usuario, timestamps
      // Si no se resetean abiertaEn/cerradaEn la próxima apertura hereda timestamps viejos
      await ActiveTable.updateOne(
        { numero },
        {
          $set: {
            estado: "cerrada",
            filas: [],
            pagos: [],
            descuento: 0,
            clientes: [],
            cliente: { nombre: '', telefono: '', ruc: '' },
            usuario: "",
            ultimaActualizacion: new Date(),
            abiertaEn: null,
            cerradaEn: new Date(),
          }
        }
      );

      // Cerrar también cualquier KitchenOrder pendiente de esta mesa
      // (pedidos huérfanos en cocina si nunca se marcaron como listos)
      await KitchenOrder.updateMany(
        { tipo: 'mesa', referencia: String(numero), listo: false },
        { $set: { listo: true } }
      );

      io.emit('mesas-cambiadas');
      io.emit('cocina-actualizada');
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ ok: false });
    }
  });

  // Deliveries
  app.get('/api/deliveries', async (req, res) => {
    const deliveries = await ActiveDelivery.find().sort({ numero: 1 }).lean();
    res.json(deliveries);
  });

  app.post('/api/deliveries', async (req, res) => {
    const data = req.body;
    try {
      const delivery = await ActiveDelivery.findOneAndUpdate(
        { numero: data.numero },
        data,
        { upsert: true, new: true }
      );
      io.emit('deliveries-cambiados');
      res.json({ ok: true, delivery });
    } catch (err) {
      res.status(500).json({ ok: false });
    }
  });

  app.delete('/api/deliveries/:numero', async (req, res) => {
    const numero = parseInt(req.params.numero);
    if (isNaN(numero)) return res.status(400).json({ ok: false, message: 'Número inválido' });

    await ActiveDelivery.deleteOne({ numero });

    // Cerrar KitchenOrders huérfanos del delivery
    await KitchenOrder.updateMany(
      { tipo: 'delivery', referencia: String(numero), listo: false },
      { $set: { listo: true } }
    );

    io.emit('deliveries-cambiados');
    io.emit('cocina-actualizada');
    res.json({ ok: true });
  });

  // ── Retiros (pedidos para retirar en local) ────────────────
  // Usan grid fijo de 7 slots (igual que delivery) — seedeados al inicio
  app.get('/api/retiros', async (req, res) => {
    const retiros = await ActiveRetiro.find().sort({ numero: 1 }).lean();
    res.json(retiros);
  });

  app.post('/api/retiros', async (req, res) => {
    const data = req.body;
    try {
      const retiro = await ActiveRetiro.findOneAndUpdate(
        { numero: data.numero },
        data,
        { upsert: true, new: true }
      );
      io.emit('retiros-cambiados');
      res.json({ ok: true, retiro });
    } catch (err) {
      res.status(500).json({ ok: false });
    }
  });

  app.delete('/api/retiros/:numero', async (req, res) => {
    const numero = parseInt(req.params.numero);
    if (isNaN(numero)) return res.status(400).json({ ok: false, message: 'Número inválido' });

    // Vaciar retiro y resetear (NO eliminar — el slot queda libre)
    await ActiveRetiro.findOneAndUpdate(
      { numero },
      {
        $set: {
          filas: [],
          pagos: [],
          usuario: '',
          clienteNombre: '',
          clienteTelefono: '',
          abiertaEn: null,
        }
      }
    );

    // Cerrar KitchenOrders huérfanas del retiro
    await KitchenOrder.updateMany(
      { tipo: 'retiro', referencia: String(numero), listo: false },
      { $set: { listo: true } }
    );

    io.emit('retiros-cambiados');
    io.emit('cocina-actualizada');
    res.json({ ok: true });
  });

  // Kitchen Orders
  app.get('/api/cocina/pedidos', async (req, res) => {
    const orders = await KitchenOrder.find({ listo: false }).sort({ createdAt: 1 }).lean();
    res.json(orders);
  });

  // Recibir items (desde Mesas/Delivery/Retiro al apretar "Enviar a cocina")
  // Solo se mandan los items nuevos (estado 'Pendiente' del lado cliente).
  // Aquí mergeamos con el pedido activo si existe.
  app.post('/api/cocina/recibir', async (req, res) => {
    const { tipo, referencia, items, comentarios } = req.body;
    try {
      const tipoSafe = ['mesa', 'delivery', 'retiro'].includes(tipo) ? tipo : 'mesa';
      const refSafe  = String(referencia);

      // Items normalizados con estado 'pendiente'
      const itemsNuevos = (items || []).map((it: any) => ({
        itemId:      it.itemId      || '',
        consumicion: it.consumicion || it.producto || '',
        cantidad:    Number(it.cantidad) || 1,
        agregados:   it.agregados   || [],
        nota:        it.nota        || '',
        estado:      'pendiente' as const,
        entregado:   false,
      }));

      // Buscar pedido activo
      const existente = await KitchenOrder.findOne({ tipo: tipoSafe, referencia: refSafe, listo: false });

      if (existente) {
        // Mergear: si itemId coincide → reemplazar, si no → agregar
        const itemsMerge = [...(existente.items as any[])];

        for (const nuevo of itemsNuevos) {
          if (nuevo.itemId) {
            const idx = itemsMerge.findIndex((ex: any) => ex.itemId === nuevo.itemId);
            if (idx >= 0) {
              // Mismo itemId — actualizar cantidad/datos pero preservar estado si ya está listo/entregado
              const estadoActual = itemsMerge[idx].estado;
              itemsMerge[idx] = {
                ...itemsMerge[idx],
                ...nuevo,
                // Si ya estaba listo, mantenemos el estado
                estado: estadoActual === 'pendiente' ? 'pendiente' : estadoActual,
              };
              continue;
            }
          }
          // Sin itemId o itemId no coincide — agregar como ítem nuevo
          itemsMerge.push(nuevo);
        }

        existente.items = itemsMerge as any;
        if (comentarios) {
          (existente as any).comentarios = (existente as any).comentarios
            ? (existente as any).comentarios + ' / ' + comentarios
            : comentarios;
        }
        await existente.save();

        // Imprimir SOLO los items nuevos (lo que recién llegó)
        io.emit('imprimir-ticket-cocina', { tipo: tipoSafe, referencia: refSafe, items: itemsNuevos });
        io.emit('cocina-actualizada');
        res.json({ ok: true, pedidoId: existente._id.toString() });
      } else {
        // Crear nuevo pedido
        const order = await KitchenOrder.create({
          tipo: tipoSafe,
          referencia: refSafe,
          items: itemsNuevos,
          comentarios,
        });

        io.emit('imprimir-ticket-cocina', { tipo: tipoSafe, referencia: refSafe, items: itemsNuevos });
        io.emit('cocina-actualizada');
        res.json({ ok: true, pedidoId: order._id.toString() });
      }
    } catch (err: any) {
      console.error('Error en cocina/recibir:', err);
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // Marcar pedido completo como listo (botón "Pedido Listo" en cocina)
  // Sincroniza: actualiza items individuales en la mesa/delivery/retiro a estado 'Listo'
  app.post('/api/cocina/pedido-listo', async (req, res) => {
    const { pedidoId } = req.body;
    try {
      const pedido = await KitchenOrder.findById(pedidoId) as any;
      if (!pedido) return res.status(404).json({ ok: false, message: 'Pedido no encontrado' });

      // Marcar todos los items como 'listo'
      pedido.items.forEach((it: any) => {
        if (it.estado === 'pendiente') it.estado = 'listo';
      });
      pedido.listo = true;
      await pedido.save();

      // Sincronizar con la mesa/delivery/retiro asociado
      // Marcamos los items con estado 'Cocina' como 'Listo'
      const refNum = parseInt(pedido.referencia);
      if (pedido.tipo === 'mesa' && !isNaN(refNum)) {
        const mesa = await ActiveTable.findOne({ numero: refNum }) as any;
        if (mesa && Array.isArray(mesa.filas)) {
          mesa.filas = mesa.filas.map((f: any) =>
            f.estado === 'Cocina' ? { ...f, estado: 'Listo' } : f
          );
          mesa.markModified('filas');
          await mesa.save();
          io.emit('mesas-cambiadas');
        }
      } else if (pedido.tipo === 'delivery' && !isNaN(refNum)) {
        const delivery = await ActiveDelivery.findOne({ numero: refNum }) as any;
        if (delivery && Array.isArray(delivery.filas)) {
          delivery.filas = delivery.filas.map((f: any) =>
            f.estado === 'Cocina' ? { ...f, estado: 'Listo' } : f
          );
          delivery.markModified('filas');
          await delivery.save();
          io.emit('deliveries-cambiados');
        }
      } else if (pedido.tipo === 'retiro' && !isNaN(refNum)) {
        const retiro = await ActiveRetiro.findOne({ numero: refNum }) as any;
        if (retiro && Array.isArray(retiro.filas)) {
          retiro.filas = retiro.filas.map((f: any) =>
            f.estado === 'Cocina' ? { ...f, estado: 'Listo' } : f
          );
          retiro.markModified('filas');
          await retiro.save();
          io.emit('retiros-cambiados');
        }
      }

      io.emit('cocina-actualizada');
      res.json({ ok: true });
    } catch (err: any) {
      console.error('Error en cocina/pedido-listo:', err);
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // Marcar un ítem individual como listo (futuro — botón en cada item de cocina)
  app.post('/api/cocina/item-listo', async (req, res) => {
    const { pedidoId, itemId } = req.body;
    try {
      const pedido = await KitchenOrder.findById(pedidoId) as any;
      if (!pedido) return res.status(404).json({ ok: false });

      const item = pedido.items.find((it: any) =>
        it.itemId === itemId || it._id?.toString() === itemId
      );
      if (item) {
        item.estado = 'listo';
        pedido.markModified('items');

        // Si todos los items están listos → marcar pedido completo como listo
        const todosListos = pedido.items.every((it: any) =>
          it.estado === 'listo' || it.estado === 'entregado'
        );
        if (todosListos) pedido.listo = true;

        await pedido.save();

        // Sincronizar con la fila de la mesa/delivery/retiro
        const refNum = parseInt(pedido.referencia);
        if (!isNaN(refNum) && itemId) {
          const Model: any = pedido.tipo === 'mesa'    ? ActiveTable
                          : pedido.tipo === 'delivery' ? ActiveDelivery
                          : ActiveRetiro;
          const doc = await Model.findOne({ numero: refNum });
          if (doc && Array.isArray(doc.filas)) {
            doc.filas = doc.filas.map((f: any) =>
              f.id === itemId ? { ...f, estado: 'Listo' } : f
            );
            doc.markModified('filas');
            await doc.save();
          }
          io.emit(pedido.tipo === 'mesa' ? 'mesas-cambiadas'
                : pedido.tipo === 'delivery' ? 'deliveries-cambiados'
                : 'retiros-cambiados');
        }
      }

      io.emit('cocina-actualizada');
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // Reservations
  app.get('/api/reservas', async (req, res) => {
    const reservations = await Reservation.find({ pagado: false }).sort({ fecha: 1 }).lean();
    res.json(reservations);
  });

  app.post('/api/reservas', async (req, res) => {
    try {
      const reservation = await Reservation.create(req.body);
      io.emit('reservas-actualizadas');
      res.json(reservation);
    } catch (err) {
      res.status(500).json({ error: 'Error' });
    }
  });

  // Marcar reserva como pagada: cobra total, suma a gananciaReserva en caja
  app.put('/api/reservas/:id/pagar', async (req, res) => {
    try {
      const { metodoPago, total, pagos } = req.body;
      const reserva = await Reservation.findById(req.params.id) as any;
      if (!reserva) return res.status(404).json({ ok: false });

      reserva.pagado = true;
      reserva.metodoPago = metodoPago;
      await reserva.save();

      // Registrar en caja del día
      // Usar caja abierta más reciente
      const cierre = await CashRegister.findOne({ cerrado: false }).sort({ createdAt: -1 });
      if (cierre) {
        const totalNum = Number(total || 0);
        cierre.gananciaReserva  = (cierre.gananciaReserva || 0) + totalNum;
        cierre.totalGeneral     = (cierre.totalGeneral    || 0) + totalNum;

        const metodo = metodoPago || 'Sin definir';
        if      (metodo === 'Efectivo')      cierre.totalEfectivo      = (cierre.totalEfectivo      || 0) + totalNum;
        else if (metodo === 'Tarjeta' || metodo === 'Tarjeta Débito' || metodo === 'Tarjeta Crédito') cierre.totalTarjeta = (cierre.totalTarjeta || 0) + totalNum;
        else if (metodo === 'Transferencia') cierre.totalTransferencia = (cierre.totalTransferencia || 0) + totalNum;
        else if (metodo === 'QR')            cierre.totalQR            = (cierre.totalQR            || 0) + totalNum;
        else                                 cierre.totalSinDefinir    = (cierre.totalSinDefinir    || 0) + totalNum;

        await cierre.save();
      }

      io.emit('reservas-actualizadas');
      io.emit('caja-actualizada');
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.delete('/api/reservas/:id', async (req, res) => {
    await Reservation.findByIdAndDelete(req.params.id);
    io.emit('reservas-actualizadas');
    res.json({ ok: true });
  });

  // ── Eventos ──────────────────────────────────────────────
  app.get('/api/eventos', async (req, res) => {
    try {
      const todos = req.query.todos === '1';
      const query = todos ? {} : { pagado: false };
      const eventos = await Evento.find(query).sort({ fecha: 1 }).lean();
      res.json(eventos);
    } catch { res.json([]); }
  });

  app.post('/api/eventos', async (req, res) => {
    try {
      const evento = await Evento.create(req.body);
      io.emit('eventos-actualizados');
      res.json(evento);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.put('/api/eventos/:id', async (req, res) => {
    try {
      const evento = await Evento.findByIdAndUpdate(req.params.id, req.body, { new: true });
      io.emit('eventos-actualizados');
      res.json(evento);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete('/api/eventos/:id', async (req, res) => {
    try {
      await Evento.findByIdAndDelete(req.params.id);
      io.emit('eventos-actualizados');
      res.json({ ok: true });
    } catch { res.status(500).json({ ok: false }); }
  });

  app.put('/api/eventos/:id/pagar', async (req, res) => {
    try {
      // montoPagado = restante a cobrar ahora (total - senia ya pagada)
      const { metodoPago, total, montoPagado } = req.body;
      const evento = await Evento.findById(req.params.id) as any;
      if (!evento) return res.status(404).json({ ok: false });
      evento.pagado = true;
      evento.metodoPago = metodoPago;
      if (total !== undefined) evento.total = total;
      await evento.save();

      const cierre = await CashRegister.findOne({ cerrado: false }).sort({ createdAt: -1 });
      if (cierre) {
        // Solo registrar el monto que se cobra ahora (no incluye seña ya registrada)
        const cajaNum = Number(montoPagado !== undefined ? montoPagado : total || 0);
        if (cajaNum > 0) {
          (cierre as any).gananciaReserva  = ((cierre as any).gananciaReserva  || 0) + cajaNum;
          (cierre as any).totalGeneral     = ((cierre as any).totalGeneral     || 0) + cajaNum;
          const metodo = metodoPago || 'Sin definir';
          if      (metodo === 'Efectivo')                                                         (cierre as any).totalEfectivo      = ((cierre as any).totalEfectivo      || 0) + cajaNum;
          else if (metodo === 'Tarjeta' || metodo === 'Tarjeta Débito' || metodo === 'Tarjeta Crédito') (cierre as any).totalTarjeta = ((cierre as any).totalTarjeta || 0) + cajaNum;
          else if (metodo === 'Transferencia')                                                    (cierre as any).totalTransferencia = ((cierre as any).totalTransferencia || 0) + cajaNum;
          else if (metodo === 'QR')                                                               (cierre as any).totalQR            = ((cierre as any).totalQR            || 0) + cajaNum;
          else                                                                                    (cierre as any).totalSinDefinir    = ((cierre as any).totalSinDefinir    || 0) + cajaNum;
          await cierre.save();
        }
      }
      io.emit('eventos-actualizados');
      io.emit('caja-actualizada');
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ ok: false, error: err.message }); }
  });

  // Cash Register
  app.get('/api/cierres/historial', async (req, res) => {
    try {
      const cierres = await CashRegister.find({ cerrado: true }).sort({ createdAt: -1 }).lean();
      res.json(cierres);
    } catch (err) {
      res.status(500).json([]);
    }
  });

  app.get('/api/cierres/actual', async (req, res) => {
    try {
      // Buscar la caja abierta más reciente, sin importar fecha.
      // Esto permite que la caja siga abierta después de medianoche
      // hasta que se presione "Cerrar caja" explícitamente.
      const cierre = await CashRegister.findOne({ cerrado: false })
        .sort({ createdAt: -1 }).lean();
      res.json(cierre || null);
    } catch (err) {
      res.status(500).json(null);
    }
  });

  app.post('/api/cierres/inicial', async (req, res) => {
    try {
      // Aceptar tanto cajaInicial como monto (compatibilidad)
      const montoRaw = req.body.cajaInicial ?? req.body.monto;
      const monto    = Number(montoRaw);
      const fecha    = req.body.fecha || fechaHoy();

      if (isNaN(monto) || monto < 0) {
        return res.status(400).json({ success: false, message: 'Monto inválido' });
      }
      if (!fecha || typeof fecha !== 'string') {
        return res.status(400).json({ success: false, message: 'Fecha inválida' });
      }

      // Cerrar cualquier caja abierta previa (evita acumular cajas fantasma)
      let cierre = await CashRegister.findOne({ fecha, cerrado: false }).sort({ createdAt: -1 });
      await CashRegister.updateMany(
        { cerrado: false, ...(cierre ? { _id: { $ne: cierre._id } } : {}) },
        { $set: { cerrado: true } }
      );
      if (cierre) {
        cierre.cajaInicial = monto;
        await cierre.save();
      } else {
        cierre = await CashRegister.create({ fecha, cajaInicial: monto, cerrado: false });
      }
      io.emit('caja-actualizada');
      res.json({ success: true, cierre });
    } catch (err: any) {
      console.error('❌ POST /api/cierres/inicial:', err);
      res.status(500).json({ success: false, message: err.message });
    }
  });

  app.post('/api/cierres/mesa', async (req, res) => {
    const { mesa } = req.body;
    try {
      // Usar caja abierta más reciente (puede ser del día anterior si no se cerró)
      const cierre = await CashRegister.findOne({ cerrado: false }).sort({ createdAt: -1 });
      if (!cierre) return res.status(404).json({ success: false, message: 'Caja no abierta' });

      cierre.mesas.push(mesa);
      
      // Update totals based on payments
      mesa.pagos.forEach((p: any) => {
        const monto = Number(p.monto);
        if (p.metodo === 'Efectivo') cierre.totalEfectivo += monto;
        else if (p.metodo === 'Tarjeta' || p.metodo === 'Tarjeta Débito' || p.metodo === 'Tarjeta Crédito') cierre.totalTarjeta += monto;
        else if (p.metodo === 'Transferencia') cierre.totalTransferencia += monto;
        else if (p.metodo === 'QR') cierre.totalQR += monto;
        else cierre.totalSinDefinir += monto;
        
        cierre.totalGeneral += monto;
      });

      await cierre.save();
      io.emit('caja-actualizada');
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false });
    }
  });

  app.post('/api/cierres/delivery', async (req, res) => {
    const { delivery, total, pagos } = req.body;
    try {
      const cierre = await CashRegister.findOne({ cerrado: false }).sort({ createdAt: -1 });
      if (!cierre) return res.status(404).json({ success: false, message: 'Caja no abierta' });

      cierre.gananciaDelivery += Number(total);

      // Snapshot del delivery — para que aparezca en "Cerrados Hoy"
      if (delivery) {
        cierre.deliveries.push({
          ...delivery,
          tipo: 'delivery',
          numero: delivery.numero,
          total,
          pagos,
          fecha: new Date().toLocaleString('es-PY'),
        });
      }

      pagos.forEach((p: any) => {
        const monto = Number(p.monto);
        if (p.metodo === 'Efectivo') cierre.totalEfectivo += monto;
        else if (p.metodo === 'Tarjeta' || p.metodo === 'Tarjeta Débito' || p.metodo === 'Tarjeta Crédito') cierre.totalTarjeta += monto;
        else if (p.metodo === 'Transferencia') cierre.totalTransferencia += monto;
        else if (p.metodo === 'QR') cierre.totalQR += monto;
        else cierre.totalSinDefinir += monto;

        cierre.totalGeneral += monto;
      });

      cierre.markModified('deliveries');
      await cierre.save();
      io.emit('caja-actualizada');
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false });
    }
  });

  app.post('/api/cierres/retiro', async (req, res) => {
    const { monto, descripcion } = req.body;
    const hora  = new Date().toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });
    try {
      const caja = await CashRegister.findOne({ cerrado: false }).sort({ createdAt: -1 });
      if (!caja) return res.status(404).json({ success: false, error: 'No hay caja abierta' });
      caja.retiros = caja.retiros || [];
      caja.retiros.push({ monto: Number(monto), descripcion, hora } as any);
      await caja.save();
      io.emit('caja-actualizada');
      res.json({ success: true });
    } catch (err) {
      console.error('Error retiro:', err);
      res.status(500).json({ success: false });
    }
  });

  app.post('/api/cierres/ingreso', async (req, res) => {
    const { monto, descripcion } = req.body;
    const hora = new Date().toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });
    try {
      const caja = await CashRegister.findOne({ cerrado: false }).sort({ createdAt: -1 });
      if (!caja) return res.status(404).json({ success: false, error: 'No hay caja abierta' });
      caja.ingresos = caja.ingresos || [];
      caja.ingresos.push({ monto: Number(monto), descripcion, hora } as any);
      await caja.save();
      io.emit('caja-actualizada');
      res.json({ success: true });
    } catch (err) {
      console.error('Error ingreso:', err);
      res.status(500).json({ success: false });
    }
  });

  // Cierre de pedido a retirar — separado de delivery
  app.post('/api/cierres/retiro-pedido', async (req, res) => {
    const { retiro, total, pagos } = req.body;
    try {
      const cierre = await CashRegister.findOne({ cerrado: false }).sort({ createdAt: -1 });
      if (!cierre) return res.status(404).json({ success: false, message: 'Caja no abierta' });

      // Suma a su propio bucket — separado de delivery para estadísticas
      cierre.gananciaRetiro += Number(total);

      // Snapshot del retiro
      if (retiro) {
        cierre.retirosCerrados.push({
          ...retiro,
          tipo: 'retiro',
          numero: retiro.numero,
          total,
          pagos,
          fecha: new Date().toLocaleString('es-PY'),
        });
      }

      pagos.forEach((p: any) => {
        const monto = Number(p.monto);
        if (p.metodo === 'Efectivo') cierre.totalEfectivo += monto;
        else if (p.metodo === 'Tarjeta' || p.metodo === 'Tarjeta Débito' || p.metodo === 'Tarjeta Crédito') cierre.totalTarjeta += monto;
        else if (p.metodo === 'Transferencia') cierre.totalTransferencia += monto;
        else if (p.metodo === 'QR') cierre.totalQR += monto;
        else cierre.totalSinDefinir += monto;
        cierre.totalGeneral += monto;
      });

      cierre.markModified('retirosCerrados');
      await cierre.save();
      io.emit('caja-actualizada');
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false });
    }
  });

  app.post('/api/cierres/cerrar', async (req, res) => {
    try {
      await CashRegister.findOneAndUpdate(
        { cerrado: false },
        { cerrado: true },
        { sort: { createdAt: -1 } }
      );
      io.emit('caja-actualizada');
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ success: false });
    }
  });

  // GET /api/cierres/todos — todos los cierres para stock/estadísticas
  app.get('/api/cierres/todos', async (req, res) => {
    try {
      const cierres = await CashRegister.find({}).lean();
      res.json({ ok: true, cierres });
    } catch (err) { res.status(500).json({ ok: false, cierres: [] }); }
  });

  // ── Insumos ───────────────────────────────────────────────
  app.get('/api/insumos', async (req, res) => {
    try {
      const insumos = await Insumo.find({ activo: { $ne: false } }).lean();
      res.json(insumos);
    } catch (err) { res.status(500).json([]); }
  });

  app.post('/api/insumos', async (req, res) => {
    try {
      const insumo = await Insumo.create(req.body);
      res.json({ ok: true, data: insumo });
    } catch (err: any) { res.status(500).json({ ok: false, error: err.message }); }
  });

  app.put('/api/insumos/:id', async (req, res) => {
    try {
      await Insumo.findByIdAndUpdate(req.params.id, req.body);
      res.json({ ok: true });
    } catch (err) { res.status(500).json({ ok: false }); }
  });

  app.delete('/api/insumos/:id', async (req, res) => {
    try {
      await Insumo.findByIdAndDelete(req.params.id);
      res.json({ ok: true });
    } catch (err) { res.status(500).json({ ok: false }); }
  });

  // ── Stock compras ─────────────────────────────────────────
  app.get('/api/stock/compras', async (req, res) => {
    try {
      const compras = await StockCompra.find({}).sort({ fecha: -1 }).lean();
      const mapa: Record<string, any[]> = {};
      compras.forEach((c: any) => {
        const key = c.insumoId.toString();
        if (!mapa[key]) mapa[key] = [];
        mapa[key].push({ _id: c._id.toString(), fecha: c.fecha, cantidad: c.cantidad, precio: c.precio || 0, proveedor: c.proveedor || '' });
      });
      res.json({ ok: true, compras: mapa });
    } catch (err) { res.status(500).json({ ok: false, compras: {} }); }
  });

  app.post('/api/stock/compra', async (req, res) => {
    const { insumoId, fecha, cantidad, precio, proveedor } = req.body;
    try {
      const ins = await Insumo.findById(insumoId) as any;
      if (!ins) return res.status(404).json({ ok: false, error: 'Insumo no encontrado' });

      const cantNueva    = Number(cantidad);
      const precioNuevo  = Number(precio || 0);

      // ── CPP: Costo Promedio Ponderado ──────────────────────
      // 1. Stock actual = suma de todas las compras previas - consumo
      //    Para simplificar: usamos el precioUnitario actual como referencia
      //    y calculamos el stock desde compras históricas.
      const comprasPrevias = await StockCompra.find({ insumoId }).lean() as any[];
      const stockAnterior  = comprasPrevias.reduce((a: number, c: any) => a + (c.cantidad || 0), 0);
      const precioAnterior = ins.precioUnitario || 0;

      // CPP = ((stockAnterior * precioAnterior) + (cantNueva * precioNuevo))
      //       / (stockAnterior + cantNueva)
      const cppResultante = (stockAnterior + cantNueva) > 0
        ? ((stockAnterior * precioAnterior) + (cantNueva * precioNuevo))
          / (stockAnterior + cantNueva)
        : precioNuevo;

      // 2. Guardar la compra con el snapshot del CPP
      const compra = await StockCompra.create({
        insumoId,
        nombre:    ins.nombre,
        unidad:    ins.unidad,
        fecha:     fecha || new Date().toISOString().split('T')[0],
        cantidad:  cantNueva,
        precio:    precioNuevo,
        proveedor: proveedor || '',
        precioAnterior,
        stockAnterior,
        cppResultante,
      });

      // 3. Actualizar precioUnitario del insumo con el nuevo CPP
      ins.precioUnitario = cppResultante;
      await ins.save();

      // 4. Recalcular costoInsumos de TODOS los productos que usan este insumo
      //    El costo de cada línea = cantidad_usada * nuevo_precioUnitario
      const productosAfectados = await Product.find({
        'insumos.insumoId': insumoId,
        activo: { $ne: false },
      }) as any[];

      for (const prod of productosAfectados) {
        let nuevosCostoInsumos = 0;

        prod.insumos = prod.insumos.map((ins_prod: any) => {
          if (String(ins_prod.insumoId) === String(insumoId)) {
            // Actualizar el costo de esta línea con el nuevo CPP
            ins_prod.costo = (ins_prod.cantidad || 0) * cppResultante;
          }
          nuevosCostoInsumos += ins_prod.costo || 0;
          return ins_prod;
        });

        // Recalcular costos con los % configurados
        const cfg = await ConfigCostos.findOne().lean() as any;
        const pctFijo      = (cfg?.pctFijo      ?? 17) / 100;
        const pctOperativo = (cfg?.pctOperativo ?? 13) / 100;
        const pctManoObra  = (cfg?.pctManoObra  ?? 20) / 100;

        prod.costoInsumos         = nuevosCostoInsumos;
        prod.costoFijo            = nuevosCostoInsumos * pctFijo;
        prod.costoOperativo       = nuevosCostoInsumos * pctOperativo;
        prod.costoManoObra        = nuevosCostoInsumos * pctManoObra;
        prod.costoTotalProduccion = nuevosCostoInsumos * (1 + pctFijo + pctOperativo + pctManoObra);

        prod.markModified('insumos');
        await prod.save();
      }

      console.log(`✅ CPP actualizado: ${ins.nombre} → Gs. ${cppResultante.toFixed(2)} | ${productosAfectados.length} productos recalculados`);

      io.emit('productos-cambiados'); // avisar al frontend que los costos cambiaron

      res.json({
        ok: true,
        _id: (compra as any)._id.toString(),
        cpp: { precioAnterior, stockAnterior, cantNueva, precioNuevo, cppResultante },
        productosActualizados: productosAfectados.length,
      });
    } catch (err: any) {
      console.error('❌ POST /api/stock/compra:', err);
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.delete('/api/stock/compra/:id', async (req, res) => {
    try {
      await StockCompra.findByIdAndDelete(req.params.id);
      res.json({ ok: true });
    } catch (err) { res.status(500).json({ ok: false }); }
  });

  // ── Tickets ───────────────────────────────────────────────

  // POST /api/tickets — crea snapshot inmutable al cerrar mesa/delivery
  app.post('/api/tickets', async (req, res) => {
    try {
      const ticket = await Ticket.create(req.body);
      io.emit('ticket-creado');
      res.json({ ok: true, _id: (ticket as any)._id.toString() });
    } catch (err: any) {
      console.error('❌ POST /api/tickets:', err);
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // GET /api/tickets — para estadísticas (reemplaza lectura de cierres)
  app.get('/api/tickets', async (req, res) => {
    try {
      const { desde, hasta, canal } = req.query;
      const filtro: any = {};
      if (canal) filtro.canal = canal;
      if (desde || hasta) {
        filtro.cerradaEn = {};
        if (desde) filtro.cerradaEn.$gte = new Date(String(desde));
        if (hasta) filtro.cerradaEn.$lte = new Date(String(hasta));
      }
      const tickets = await Ticket.find(filtro).sort({ cerradaEn: -1 }).lean();
      res.json({ ok: true, tickets });
    } catch (err) {
      res.status(500).json({ ok: false, tickets: [] });
    }
  });

  // GET /api/tickets/resumen — KPIs agregados (para dashboard rápido)
  app.get('/api/clientes-frecuentes', async (_req, res) => {
    try {
      const clientes = await Ticket.aggregate([
        {
          $match: {
            $or: [
              { 'cliente.nombre': { $nin: [null, ''] } },
              { 'cliente.telefono': { $nin: [null, ''] } },
              { 'cliente.ruc': { $nin: [null, ''] } },
            ],
          },
        },
        {
          $project: {
            nombre: { $trim: { input: { $ifNull: ['$cliente.nombre', ''] } } },
            telefono: { $trim: { input: { $ifNull: ['$cliente.telefono', ''] } } },
            ruc: { $trim: { input: { $ifNull: ['$cliente.ruc', ''] } } },
            totalCobrado: { $ifNull: ['$totalCobrado', 0] },
            cerradaEn: 1,
          },
        },
        {
          $addFields: {
            key: {
              $cond: [
                { $ne: ['$ruc', ''] },
                { $concat: ['ruc:', '$ruc'] },
                {
                  $cond: [
                    { $ne: ['$telefono', ''] },
                    { $concat: ['tel:', '$telefono'] },
                    { $concat: ['nom:', '$nombre'] },
                  ],
                },
              ],
            },
          },
        },
        {
          $group: {
            _id: '$key',
            nombre: { $last: '$nombre' },
            telefono: { $last: '$telefono' },
            ruc: { $last: '$ruc' },
            visitas: { $sum: 1 },
            totalGastado: { $sum: '$totalCobrado' },
            ultimaVisita: { $max: '$cerradaEn' },
          },
        },
        { $sort: { visitas: -1, totalGastado: -1, ultimaVisita: -1 } },
        { $limit: 100 },
      ]);

      res.json({ ok: true, clientes });
    } catch (err) {
      console.error('GET /api/clientes-frecuentes:', err);
      res.status(500).json({ ok: false, clientes: [] });
    }
  });

  app.get('/api/tickets/resumen', async (req, res) => {
    try {
      const hoy = new Date();
      const inicioMes = new Date(hoy.getFullYear(), hoy.getMonth(), 1);

      const [totalMes, porCanal] = await Promise.all([
        Ticket.aggregate([
          { $match: { cerradaEn: { $gte: inicioMes } } },
          { $group: {
            _id: null,
            facturacion:  { $sum: '$totalCobrado' },
            ganancia:     { $sum: '$gananciaTotal' },
            tickets:      { $sum: 1 },
          }},
        ]),
        Ticket.aggregate([
          { $match: { cerradaEn: { $gte: inicioMes } } },
          { $group: {
            _id: '$canal',
            facturacion: { $sum: '$totalCobrado' },
            ganancia:    { $sum: '$gananciaTotal' },
            tickets:     { $sum: 1 },
          }},
        ]),
      ]);

      res.json({
        ok: true,
        mes: totalMes[0] || { facturacion: 0, ganancia: 0, tickets: 0 },
        porCanal,
      });
    } catch (err) { res.status(500).json({ ok: false }); }
  });

  // ── Mesas: registrar abiertaEn al abrir ──────────────────
  // Se llama desde POST /api/mesas cuando la mesa pasa a "abierta"
  // y aún no tiene abiertaEn seteado (primera vez del día).
  // La lógica ya está en POST /api/mesas — solo hay que asegurarse
  // de que setee abiertaEn si es null.
  app.get('/api/costos/config', async (req, res) => {
    try {
      const cfg = await ConfigCostos.findOne().lean();
      res.json(cfg || { pctFijo: 17, pctOperativo: 13, pctManoObra: 20 });
    } catch (err) { res.status(500).json({ pctFijo: 17, pctOperativo: 13, pctManoObra: 20 }); }
  });

  app.post('/api/costos/config', async (req, res) => {
    try {
      const { pctFijo, pctOperativo, pctManoObra } = req.body;
      await ConfigCostos.findOneAndUpdate(
        {},
        { pctFijo: Number(pctFijo), pctOperativo: Number(pctOperativo), pctManoObra: Number(pctManoObra) },
        { upsert: true, new: true }
      );
      io.emit('costos-actualizados');
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ ok: false, error: err.message }); }
  });

  // ── Costos reales (auditoría) ─────────────────────────────
  app.get('/api/costos/reales', async (req, res) => {
    try {
      const reales = await CostoReal.find({}).sort({ mes: -1, createdAt: -1 }).lean();
      res.json(reales);
    } catch (err) { res.status(500).json([]); }
  });

  app.post('/api/costos/reales', async (req, res) => {
    try {
      const costo = await CostoReal.create(req.body);
      res.json({ ok: true, data: costo });
    } catch (err: any) { res.status(500).json({ ok: false, error: err.message }); }
  });

  app.delete('/api/costos/reales/:id', async (req, res) => {
    try {
      await CostoReal.findByIdAndDelete(req.params.id);
      res.json({ ok: true });
    } catch (err) { res.status(500).json({ ok: false }); }
  });

  // Red / Network info
  app.get('/api/red', (req, res) => {
    const interfaces = os.networkInterfaces();
    const ips: { name: string; address: string }[] = [];
    for (const name of Object.keys(interfaces)) {
      for (const iface of interfaces[name] ?? []) {
        if (iface.family === 'IPv4' && !iface.internal) {
          ips.push({ name, address: iface.address });
        }
      }
    }
    const port = (httpServer.address() as any)?.port ?? PORT;
    res.json({ ips, port });
  });

  // =====================================================
  // 📊 STATS — Endpoints para el nuevo dashboard
  // =====================================================

  // GET /api/stats/inflacion-insumos
  // Devuelve los 3 insumos con mayor variación de CPP,
  // cruzando con los productos que los usan.
  app.get('/api/stats/inflacion-insumos', async (req, res) => {
    try {
      // 1. Traer todos los insumos activos
      const insumos = await Insumo.find({ activo: { $ne: false } }).lean() as any[];

      // 2. Para cada insumo, buscar su historial de compras
      const resultados: any[] = [];

      for (const ins of insumos) {
        const compras = await StockCompra
          .find({ insumoId: ins._id })
          .sort({ createdAt: 1 })
          .lean() as any[];

        if (compras.length < 2) continue; // necesitamos al menos 2 compras para comparar

        const primera = compras[0];
        const ultima  = compras[compras.length - 1];

        const precioAnterior = primera.cppResultante || primera.precio || 0;
        const precioActual   = ultima.cppResultante  || ultima.precio  || 0;

        if (!precioAnterior || precioAnterior === precioActual) continue;

        const variacionPct = ((precioActual - precioAnterior) / precioAnterior) * 100;

        if (variacionPct <= 0) continue; // solo subidas

        // 3. Cruzar con productos que usan este insumo
        const productosAfectados = await Product.find({
          'insumos.insumoId': ins._id,
          activo: { $ne: false },
        }).select('nombre').lean() as any[];

        resultados.push({
          insumoId:           ins._id.toString(),
          nombre:             ins.nombre,
          unidad:             ins.unidad,
          precioAnterior:     Math.round(precioAnterior),
          precioActual:       Math.round(precioActual),
          variacionPct:       Math.round(variacionPct * 10) / 10,
          productosAfectados: productosAfectados.map((p: any) => p.nombre),
        });
      }

      // 4. Ordenar por mayor variación y tomar los 3 peores
      resultados.sort((a, b) => b.variacionPct - a.variacionPct);

      res.json({ ok: true, insumos: resultados.slice(0, 3) });
    } catch (err: any) {
      console.error('❌ GET /api/stats/inflacion-insumos:', err);
      res.status(500).json({ ok: false, insumos: [] });
    }
  });

  // GET /api/stats/equilibrio?mes=YYYY-MM
  // Punto de equilibrio: ganancia real del mes vs gastos fijos reales
  app.get('/api/stats/equilibrio', async (req, res) => {
    try {
      const mes = String(req.query.mes || '');
      const hoy = new Date();
      // Si no viene mes, usar el mes actual
      const mesStr = mes || `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;
      const [anio, mesNum] = mesStr.split('-').map(Number);

      // Rango de fechas del mes
      const inicio = new Date(anio, mesNum - 1, 1);
      const fin    = new Date(anio, mesNum, 1); // primer día del mes siguiente

      // 1. Ganancia real desde Tickets del mes
      const agregacion = await Ticket.aggregate([
        { $match: { cerradaEn: { $gte: inicio, $lt: fin } } },
        { $group: {
          _id: null,
          gananciaReal: { $sum: '$gananciaTotal' },
          facturacion:  { $sum: '$totalCobrado' },
          tickets:      { $sum: 1 },
        }},
      ]);

      const gananciaReal = agregacion[0]?.gananciaReal || 0;
      const facturacion  = agregacion[0]?.facturacion  || 0;
      const tickets      = agregacion[0]?.tickets      || 0;

      // 2. Gastos fijos reales del mes (tipo 'fijo' del módulo CostoReal)
      const gastosFijos = await CostoReal.find({ tipo: 'fijo', mes: mesStr }).lean() as any[];
      const totalGastosFijos = gastosFijos.reduce((a: number, g: any) => a + (g.monto || 0), 0);

      // 3. Calcular diferencia
      const diferencia  = gananciaReal - totalGastosFijos;
      const cubierto    = diferencia >= 0;
      const pctCubierto = totalGastosFijos > 0
        ? Math.min(100, Math.round((gananciaReal / totalGastosFijos) * 100))
        : 100;

      res.json({
        ok: true,
        mes: mesStr,
        gananciaReal:      Math.round(gananciaReal),
        facturacion:       Math.round(facturacion),
        tickets,
        totalGastosFijos:  Math.round(totalGastosFijos),
        diferencia:        Math.round(Math.abs(diferencia)),
        cubierto,
        pctCubierto,
        gastosFijos: gastosFijos.map((g: any) => ({
          descripcion: g.descripcion,
          monto: g.monto,
        })),
      });
    } catch (err: any) {
      console.error('❌ GET /api/stats/equilibrio:', err);
      res.status(500).json({ ok: false });
    }
  });

  // GET /api/stats/productos-rentabilidad?mes=YYYY-MM&limite=20
  // Cards de productos con métricas desde snapshots de Tickets
  app.get('/api/stats/productos-rentabilidad', async (req, res) => {
    try {
      const mes    = String(req.query.mes    || '');
      const limite = Number(req.query.limite || 30);
      const hoy    = new Date();
      const mesStr = mes || `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;
      const [anio, mesNum] = mesStr.split('-').map(Number);

      const inicio = new Date(anio, mesNum - 1, 1);
      const fin    = new Date(anio, mesNum, 1);

      // Agregar por producto desde líneas de tickets
      const agregacion = await Ticket.aggregate([
        { $match: { cerradaEn: { $gte: inicio, $lt: fin } } },
        { $unwind: '$lineas' },
        { $group: {
          _id:               '$lineas.producto',
          cantidad:          { $sum: '$lineas.cantidad' },
          gananciaTotal:     { $sum: '$lineas.gananciaLinea' },
          facturacionTotal:  { $sum: '$lineas.totalLinea' },
          costoTotal:        { $sum: { $multiply: ['$lineas.costoTotalUnitario', '$lineas.cantidad'] } },
          categoria:         { $first: '$lineas.categoria' },
          precioVentaUnit:   { $avg: '$lineas.precioVentaUnitario' },
          costoUnit:         { $avg: '$lineas.costoTotalUnitario' },
        }},
        { $sort: { gananciaTotal: -1 } },
        { $limit: limite },
      ]);

      const productos = agregacion.map((p: any) => {
        const margenPct = p.facturacionTotal > 0
          ? Math.round((p.gananciaTotal / p.facturacionTotal) * 100)
          : 0;

        // Badge de estado
        let badge: string;
        if (margenPct >= 35)                         badge = 'muy_rentable';
        else if (margenPct >= 15)                    badge = 'rentable';
        else if (margenPct >= 0 && p.cantidad >= 10) badge = 'revisar_margen';
        else if (margenPct < 0)                      badge = 'perdida';
        else                                         badge = 'baja_venta';

        // Sugerencia si margen < 15%
        let sugerencia: string | null = null;
        if (margenPct < 15 && margenPct >= 0) {
          const costoUnit = Math.round(p.costoUnit || 0);
          const precioActual = Math.round(p.precioVentaUnit || 0);
          const precioSugerido = Math.round(costoUnit / (1 - 0.30)); // apuntar al 30% de margen
          const diferencia = precioSugerido - precioActual;
          sugerencia = diferencia > 0
            ? `Considerá aumentar el precio en Gs. ${diferencia.toLocaleString('es-PY')} para alcanzar un margen del 30%.`
            : `Este producto aporta poca ganancia. Revisá su precio o considerá retirarlo del menú.`;
        } else if (margenPct < 0) {
          sugerencia = `Este producto genera pérdida por unidad. Revisá su receta de costos urgente.`;
        }

        return {
          nombre:            p._id,
          categoria:         p.categoria || '',
          cantidad:          p.cantidad,
          gananciaTotal:     Math.round(p.gananciaTotal),
          facturacionTotal:  Math.round(p.facturacionTotal),
          costoTotal:        Math.round(p.costoTotal),
          margenPct,
          badge,
          precioVentaUnit:   Math.round(p.precioVentaUnit || 0),
          costoUnit:         Math.round(p.costoUnit || 0),
          sugerencia,
        };
      });

      // Ganadores: top 3 por ganancia total
      const ganadores = [...productos].sort((a, b) => b.gananciaTotal - a.gananciaTotal).slice(0, 3);

      // En riesgo: mucha venta pero margen < 20%
      const enRiesgo = [...productos]
        .filter(p => p.cantidad >= 10 && p.margenPct < 20 && p.margenPct >= 0)
        .sort((a, b) => b.cantidad - a.cantidad)
        .slice(0, 5);

      res.json({ ok: true, productos, ganadores, enRiesgo, mes: mesStr });
    } catch (err: any) {
      console.error('❌ GET /api/stats/productos-rentabilidad:', err);
      res.status(500).json({ ok: false, productos: [], ganadores: [], enRiesgo: [] });
    }
  });

  // Socket.IO logic
  io.on('connection', (socket) => {
    console.log('🔌 Cliente conectado');
    socket.on('disconnect', () => console.log('🔌 Cliente desconectado'));

    // ── Relay de impresión de cuenta ──────────────────────────
    // Un dispositivo remoto (celular/tablet) emite este evento cuando
    // el mozo toca "Imprimir". El servidor lo reemite a todos los
    // clientes conectados; la PC principal con Electron lo recibe
    // y lo imprime silenciosamente. Los demás clientes lo ignoran
    // porque no tienen electronAPI.
    socket.on('solicitar-impresion-cuenta', (html: string) => {
      console.log('🖨️  Solicitud de impresión recibida → relay a Electron');
      io.emit('imprimir-ticket-cuenta', html);
    });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // En producción servir el build de React desde dist/
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
  });
}

startServer();
