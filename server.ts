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
import { VentaContador } from './models/VentaContador.js';
import { Log } from './models/Log.js';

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

  const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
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
  // ─── Locales ─────────────────────────────────────────────
  const LOCALES = ['creppy', 'senor-mostaza'] as const;

  try {
    await mongoose.connect(MONGODB_URI);
    console.log('✅ MongoDB conectado');
    await migrateLocalField();
    await ActiveTable.syncIndexes();
    await ActiveDelivery.syncIndexes();
    await ActiveRetiro.syncIndexes();
    await seedMesas();
    await seedDeliveries();
    await seedRetiros();
    await seedAdmin();
  } catch (err) {
    console.error('❌ Error MongoDB:', err);
  }

  app.use(cors());
  app.use(express.json());

  // ─── Logs: errores y auditoría (colección "logs") ────────
  // Quién hizo cada pedido viene en los headers X-Usuario / X-Rol que manda
  // la app (ver apiFetch en src/api.ts). Registrar un log nunca rompe ni
  // demora la respuesta: se guarda en segundo plano y si falla solo avisa
  // por consola.
  const DIAS_LOG_ERROR = 180;
  const recortar = (v: any, max = 4000) => {
    try {
      const s = JSON.stringify(v);
      return s && s.length > max ? s.slice(0, max) + '…' : v;
    } catch { return '[no serializable]'; }
  };
  const sinPassword = (b: any) => {
    if (!b || typeof b !== 'object') return b;
    const { password, ...resto } = b;
    return resto;
  };
  const headerTexto = (req: any, nombre: string) => {
    try { return decodeURIComponent(req?.get?.(nombre) || ''); } catch { return ''; }
  };
  const registrarLog = (req: any, datos: Record<string, any>) => {
    const esError = datos.tipo === 'error';
    Log.create({
      usuario:   headerTexto(req, 'x-usuario'),
      rol:       headerTexto(req, 'x-rol'),
      metodo:    req?.method || '',
      ruta:      String(req?.originalUrl || '').split('?')[0],
      ip:        req?.ip || '',
      userAgent: req?.get?.('user-agent') || '',
      ...datos,
      expiraEn:  esError ? new Date(Date.now() + DIAS_LOG_ERROR * 86400000) : null,
    }).catch((e: any) => console.error('⚠️  No se pudo guardar el log:', e?.message));
  };

  // Acciones que quedan en auditoría cuando salen bien. El id de la URL se
  // saca del path: este middleware corre antes del router (no hay req.params).
  const idDeRuta = (req: any) => String(req.path).split('/').pop() || '';
  const AUDITORIA: { metodo: string; ruta: RegExp; accion: string; detalle?: (req: any, resp: any) => any; referencia?: (req: any) => string }[] = [
    { metodo: 'POST',   ruta: /^\/api\/usuarios$/,         accion: 'USUARIO_CREADO',     detalle: r => ({ username: r.body?.username, rol: r.body?.rol }) },
    { metodo: 'PUT',    ruta: /^\/api\/usuarios\/[^/]+$/,  accion: 'USUARIO_MODIFICADO', detalle: r => ({ id: idDeRuta(r), username: r.body?.username, rol: r.body?.rol, activo: r.body?.activo, cambioPassword: Boolean(r.body?.password) }) },
    { metodo: 'DELETE', ruta: /^\/api\/usuarios\/[^/]+$/,  accion: 'USUARIO_ELIMINADO',  detalle: r => ({ id: idDeRuta(r) }) },
    { metodo: 'POST',   ruta: /^\/api\/productos$/,        accion: 'PRODUCTO_CREADO',    detalle: r => ({ producto: r.body?.nombre, categoria: r.body?.categoria, precioVenta: r.body?.precioVenta }), referencia: r => String(r.body?.nombre || '') },
    { metodo: 'POST',   ruta: /^\/api\/cierres\/inicial$/, accion: 'CAJA_ABIERTA',       detalle: r => ({ montoInicial: Number(r.body?.cajaInicial ?? r.body?.monto) }) },
    { metodo: 'POST',   ruta: /^\/api\/cierres\/cerrar$/,  accion: 'CAJA_CERRADA' },
    { metodo: 'POST',   ruta: /^\/api\/cierres\/retiro$/,  accion: 'RETIRO_DINERO',      detalle: r => ({ monto: Number(r.body?.monto), descripcion: r.body?.descripcion }) },
    { metodo: 'POST',   ruta: /^\/api\/cierres\/ingreso$/, accion: 'INGRESO_DINERO',     detalle: r => ({ monto: Number(r.body?.monto), descripcion: r.body?.descripcion }) },
    { metodo: 'POST',   ruta: /^\/api\/costos\/config$/,   accion: 'CONFIG_COSTOS_MODIFICADA', detalle: r => recortar(r.body) },
    { metodo: 'POST',   ruta: /^\/api\/tickets$/,          accion: 'COBRO_REGISTRADO',
      referencia: r => String(r.body?.referencia ?? ''),
      detalle: (r, resp) => ({
        ticketId: resp?._id, canal: r.body?.canal, subtotal: r.body?.subtotal, descuento: r.body?.descuento,
        totalCobrado: r.body?.totalCobrado, pagos: r.body?.pagos, lineas: (r.body?.lineas || []).length,
        cliente: r.body?.cliente?.nombre || '',
      }) },
  ];

  app.use((req: any, res: any, next: any) => {
    if (!String(req.path).startsWith('/api/') || req.path === '/api/logs') return next();
    let respuesta: any;
    const jsonOriginal = res.json.bind(res);
    res.json = (body: any) => { respuesta = body; return jsonOriginal(body); };

    res.on('finish', () => {
      const status = res.statusCode;
      const local = String(req.body?.local || req.query?.local || '');

      if (status >= 500) {
        if (res.locals.errorRegistrado) return;
        registrarLog(req, {
          tipo: 'error', nivel: 'error', accion: 'ERROR_SERVIDOR', status, local,
          mensaje: String(respuesta?.error || respuesta?.message || `HTTP ${status}`),
          detalle: { respuesta: recortar(respuesta), body: recortar(sinPassword(req.body)) },
        });
        return;
      }
      if (req.method === 'POST' && req.path === '/api/login') {
        const exito = Boolean(respuesta?.success);
        registrarLog(req, {
          tipo: 'auditoria', accion: exito ? 'LOGIN' : 'LOGIN_FALLIDO', nivel: exito ? 'info' : 'warn', status,
          usuario: String(req.body?.username || ''), rol: exito ? String(respuesta?.rol || '') : '',
          mensaje: exito ? '' : String(respuesta?.message || ''),
        });
        return;
      }
      if (req.method === 'POST' && req.path === '/api/tickets' && respuesta?.code === 'CAJA_CERRADA') {
        registrarLog(req, {
          tipo: 'auditoria', accion: 'COBRO_RECHAZADO_CAJA_CERRADA', nivel: 'warn', status, local,
          referencia: String(req.body?.referencia ?? ''), detalle: { canal: req.body?.canal, totalCobrado: req.body?.totalCobrado },
        });
        return;
      }
      if (req.method === 'POST' && req.path === '/api/imprimir-remoto' && respuesta?.ok === false) {
        registrarLog(req, { tipo: 'auditoria', accion: 'COMANDA_SIN_IMPRESORA', nivel: 'warn', status, mensaje: String(respuesta?.motivo || '') });
        return;
      }
      if (status >= 400 || respuesta?.ok === false || respuesta?.success === false) return;

      const regla = AUDITORIA.find(a => a.metodo === req.method && a.ruta.test(req.path));
      if (!regla) return;
      registrarLog(req, {
        tipo: 'auditoria', accion: regla.accion, status, local,
        referencia: regla.referencia ? regla.referencia(req) : '',
        detalle: regla.detalle ? regla.detalle(req, respuesta) : {},
      });
    });
    next();
  });

  // Errores que no atrapó ningún try/catch.
  process.on('unhandledRejection', (razon: any) => {
    console.error('❌ Promesa rechazada sin manejar:', razon);
    registrarLog(null, {
      tipo: 'error', nivel: 'error', accion: 'ERROR_NO_CONTROLADO',
      mensaje: String(razon?.message || razon), detalle: { stack: String(razon?.stack || '').slice(0, 4000) },
    });
  });
  process.on('uncaughtException', (err: any) => {
    console.error('❌ Excepción no controlada:', err);
    registrarLog(null, {
      tipo: 'error', nivel: 'error', accion: 'EXCEPCION_NO_CONTROLADA',
      mensaje: String(err?.message || err), detalle: { stack: String(err?.stack || '').slice(0, 4000) },
    });
    // Igual que sin este handler el proceso termina, pero dando tiempo a
    // que el log llegue a la base.
    setTimeout(() => process.exit(1), 1000);
  });

  // Eventos que registra la app (ítems eliminados, errores de pantalla).
  app.post('/api/logs', (req, res) => {
    const b = req.body || {};
    const tipo = b.tipo === 'error' ? 'error' : 'auditoria';
    const accion = String(b.accion || '').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 60);
    if (!accion) return res.status(400).json({ ok: false });
    registrarLog(req, {
      tipo, accion, origen: 'cliente',
      nivel: tipo === 'error' ? 'error' : (b.nivel === 'warn' ? 'warn' : 'info'),
      mensaje: String(b.mensaje || '').slice(0, 1000),
      local: String(b.local || '').slice(0, 30),
      referencia: String(b.referencia ?? '').slice(0, 100),
      detalle: recortar(b.detalle ?? {}),
    });
    res.json({ ok: true });
  });

  // Consulta para auditoría. Los filtros se fuerzan a texto: evita que un
  // query string arme operadores de Mongo (ej. ?usuario[$ne]=x).
  app.get('/api/logs', async (req, res) => {
    try {
      const q: any = req.query;
      const filtro: any = {};
      for (const campo of ['tipo', 'accion', 'usuario', 'local', 'referencia']) {
        if (q[campo] !== undefined && q[campo] !== '') filtro[campo] = String(q[campo]);
      }
      if (q.desde || q.hasta) {
        filtro.createdAt = {};
        if (q.desde) filtro.createdAt.$gte = new Date(String(q.desde));
        if (q.hasta) filtro.createdAt.$lte = new Date(String(q.hasta));
      }
      const limite = Math.min(500, Math.max(1, Number(q.limite) || 100));
      const logs = await Log.find(filtro).sort({ createdAt: -1 }).limit(limite).lean();
      res.json({ ok: true, logs });
    } catch {
      res.status(500).json({ ok: false, logs: [] });
    }
  });

  // Helper: atribuir todo lo que no tenga "local" (datos históricos, de
  // antes de que existiera el multi-local) al local original, Creppy.
  // Idempotente — se puede correr en cada boot sin duplicar nada.
  async function migrateLocalField() {
    try {
      await Promise.all([
        ActiveTable.updateMany({ local: { $exists: false } }, { $set: { local: 'creppy' } }),
        ActiveDelivery.updateMany({ local: { $exists: false } }, { $set: { local: 'creppy' } }),
        ActiveRetiro.updateMany({ local: { $exists: false } }, { $set: { local: 'creppy' } }),
        CashRegister.updateMany({ local: { $exists: false } }, { $set: { local: 'creppy' } }),
        Ticket.updateMany({ local: { $exists: false } }, { $set: { local: 'creppy' } }),
        KitchenOrder.updateMany({ local: { $exists: false } }, { $set: { local: 'creppy' } }),
        Product.updateMany({ localOrigen: { $exists: false } }, { $set: { localOrigen: 'creppy' } }),
      ]);
      console.log('🏷️  Migración de "local" completada (datos viejos → creppy)');
    } catch (err) {
      console.error('Error en migrateLocalField:', err);
    }
  }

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

  // Helper: Seed mesas fijas 1–40 por local (1-20 Salón, 21-40 Patio)
  async function seedMesas() {
    for (const local of LOCALES) {
      for (let i = 1; i <= 40; i++) {
        await ActiveTable.findOneAndUpdate(
          { numero: i, local },
          {
            $setOnInsert: {
              numero: i,
              local,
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
    }
    console.log('🌱 Mesas inicializadas (1-40) para cada local');
  }

  // Helper: Seed deliveries fijos 1-7 por local (grid fijo)
  async function seedDeliveries() {
    for (const local of LOCALES) {
      for (let i = 1; i <= 7; i++) {
        await ActiveDelivery.findOneAndUpdate(
          { numero: i, local },
          {
            $setOnInsert: {
              numero: i,
              local,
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
    }
    console.log('🌱 Deliveries inicializados (1-7) para cada local');
  }

  // Helper: Seed retiros fijos 1-7 por local (grid fijo, igual que delivery)
  async function seedRetiros() {
    for (const local of LOCALES) {
      for (let i = 1; i <= 7; i++) {
        await ActiveRetiro.findOneAndUpdate(
          { numero: i, local },
          {
            $setOnInsert: {
              numero: i,
              local,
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
    }
    console.log('🌱 Retiros inicializados (1-7) para cada local');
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
      // findByIdAndUpdate devuelve el documento de ANTES del cambio.
      const antes: any = await Product.findByIdAndUpdate(req.params.id, req.body);
      if (antes) {
        const cambioPrecio = req.body?.precioVenta !== undefined && Number(req.body.precioVenta) !== Number(antes.precioVenta);
        registrarLog(req, {
          tipo: 'auditoria', accion: cambioPrecio ? 'PRECIO_MODIFICADO' : 'PRODUCTO_MODIFICADO', referencia: antes.nombre,
          detalle: {
            producto: antes.nombre,
            campos: Object.keys(req.body || {}),
            ...(cambioPrecio ? { precioAntes: antes.precioVenta, precioDespues: Number(req.body.precioVenta) } : {}),
          },
        });
      }
      io.emit('productos-cambiados');
      res.json({ ok: true });
    } catch (err) { res.status(500).json({ ok: false }); }
  });

  app.delete('/api/productos/:id', async (req, res) => {
    try {
      const borrado: any = await Product.findByIdAndDelete(req.params.id);
      if (borrado) {
        registrarLog(req, {
          tipo: 'auditoria', accion: 'PRODUCTO_ELIMINADO', referencia: borrado.nombre,
          detalle: { producto: borrado.nombre, categoria: borrado.categoria, precioVenta: borrado.precioVenta },
        });
      }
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
  // Helper: local desde query/body, con fallback a 'creppy' (retrocompatible)
  const localDe = (v: any): 'creppy' | 'senor-mostaza' => (v === 'senor-mostaza' ? 'senor-mostaza' : 'creppy');

  // Caja abierta = sin cerrar Y con monto inicial cargado (cajaInicial null
  // significa que todavía no se abrió — mismo criterio que la pantalla Caja).
  // Sin caja abierta no se puede cobrar: el pago no tendría dónde sumarse.
  const filtroCajaAbierta = (local: string): any => ({ cerrado: false, local, cajaInicial: { $ne: null } });
  const CANALES_CON_COBRO = ['mesa', 'delivery', 'retiro', 'venta'];

  app.get('/api/mesas', async (req, res) => {
    try {
      const local = localDe(req.query.local);
      const mesas = await ActiveTable.find({ local }).lean();
      const map: any = {};
      mesas.forEach((m: any) => (map[m.numero] = m));

      const result = [];
      for (let i = 1; i <= 40; i++) {
        const m = map[i];
        result.push({
          numero: i,
          local,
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
    const local = localDe(req.body.local);
    try {
      const num = Number(numero);

      // Buscar la mesa actual para saber si ya tenía abiertaEn
      const mesaActual = await ActiveTable.findOne({ numero: num, local });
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
        { numero: num, local },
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
    const local  = localDe(req.query.local);
    if (isNaN(numero)) return res.status(400).json({ ok: false, message: 'Número inválido' });

    try {
      // Resetear todo: estado, filas, pagos, usuario, timestamps
      // Si no se resetean abiertaEn/cerradaEn la próxima apertura hereda timestamps viejos
      await ActiveTable.updateOne(
        { numero, local },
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
        { tipo: 'mesa', referencia: String(numero), local, listo: false },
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
    const local = localDe(req.query.local);
    const deliveries = await ActiveDelivery.find({ local }).sort({ numero: 1 }).lean();
    res.json(deliveries);
  });

  app.post('/api/deliveries', async (req, res) => {
    const data = req.body;
    const local = localDe(data.local);
    try {
      const delivery = await ActiveDelivery.findOneAndUpdate(
        { numero: data.numero, local },
        { ...data, local },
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
    const local  = localDe(req.query.local);
    if (isNaN(numero)) return res.status(400).json({ ok: false, message: 'Número inválido' });

    await ActiveDelivery.deleteOne({ numero, local });

    // Cerrar KitchenOrders huérfanos del delivery
    await KitchenOrder.updateMany(
      { tipo: 'delivery', referencia: String(numero), local, listo: false },
      { $set: { listo: true } }
    );

    io.emit('deliveries-cambiados');
    io.emit('cocina-actualizada');
    res.json({ ok: true });
  });

  // ── Retiros (pedidos para retirar en local) ────────────────
  // Usan grid fijo de 7 slots (igual que delivery) — seedeados al inicio
  app.get('/api/retiros', async (req, res) => {
    const local = localDe(req.query.local);
    const retiros = await ActiveRetiro.find({ local }).sort({ numero: 1 }).lean();
    res.json(retiros);
  });

  app.post('/api/retiros', async (req, res) => {
    const data = req.body;
    const local = localDe(data.local);
    try {
      const retiro = await ActiveRetiro.findOneAndUpdate(
        { numero: data.numero, local },
        { ...data, local },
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
    const local  = localDe(req.query.local);
    if (isNaN(numero)) return res.status(400).json({ ok: false, message: 'Número inválido' });

    // Vaciar retiro y resetear (NO eliminar — el slot queda libre)
    await ActiveRetiro.findOneAndUpdate(
      { numero, local },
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
      { tipo: 'retiro', referencia: String(numero), local, listo: false },
      { $set: { listo: true } }
    );

    io.emit('retiros-cambiados');
    io.emit('cocina-actualizada');
    res.json({ ok: true });
  });

  // ── Ventas (mostrador) ─────────────────────────────────────
  // Siguiente "Pedido N" del día para un local. El contador vive en Mongo
  // y se incrementa con $inc (atómico), así dos dispositivos vendiendo a la
  // vez nunca reciben el mismo número — antes cada navegador contaba por su
  // cuenta en localStorage y se repetían.
  app.post('/api/ventas/siguiente-numero', async (req, res) => {
    try {
      const local = localDe(req.body.local);
      const doc = await VentaContador.findOneAndUpdate(
        { local, fecha: fechaHoy() },
        { $inc: { ultimo: 1 } },
        { new: true, upsert: true, setDefaultsOnInsert: true },
      );
      res.json({ ok: true, numero: doc.ultimo });
    } catch (err: any) {
      console.error('Error en ventas/siguiente-numero:', err);
      res.status(500).json({ ok: false, error: err.message });
    }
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
      const tipoSafe = ['mesa', 'delivery', 'retiro', 'venta'].includes(tipo) ? tipo : 'mesa';
      const refSafe  = String(referencia);
      const local    = localDe(req.body.local);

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

      // Buscar pedido activo (scoped por local: "Mesa 5" de un local no debe
      // mezclarse con "Mesa 5" del otro si coincide el número)
      const existente = await KitchenOrder.findOne({ tipo: tipoSafe, referencia: refSafe, local, listo: false });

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

        // Actualiza el tablero de Cocina en todos los dispositivos. La
        // impresión del ticket ya la hizo (o no) el dispositivo que originó
        // el pedido, con su propia impresora local — no se reemite acá para
        // que otros dispositivos no intenten imprimir una copia ajena.
        io.emit('cocina-actualizada');
        res.json({ ok: true, pedidoId: existente._id.toString() });
      } else {
        // Crear nuevo pedido
        const order = await KitchenOrder.create({
          tipo: tipoSafe,
          referencia: refSafe,
          local,
          items: itemsNuevos,
          comentarios,
        });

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

        // Sincronizar con la fila de la mesa/delivery/retiro — 'venta' no tiene
        // documento activo asociado (se cobra y cierra al toque), así que no
        // hay nada que sincronizar; Model queda null y se saltea todo el bloque
        // (antes esto caía por default a ActiveRetiro, pudiendo pisar un
        // retiro real si la referencia coincidía numéricamente).
        const refNum = parseInt(pedido.referencia);
        if (!isNaN(refNum) && itemId) {
          const Model: any = pedido.tipo === 'mesa'     ? ActiveTable
                          : pedido.tipo === 'delivery'  ? ActiveDelivery
                          : pedido.tipo === 'retiro'    ? ActiveRetiro
                          : null;
          const doc = Model ? await Model.findOne({ numero: refNum }) : null;
          if (doc && Array.isArray(doc.filas)) {
            doc.filas = doc.filas.map((f: any) =>
              f.id === itemId ? { ...f, estado: 'Listo' } : f
            );
            doc.markModified('filas');
            await doc.save();
            io.emit(pedido.tipo === 'mesa' ? 'mesas-cambiadas'
                  : pedido.tipo === 'delivery' ? 'deliveries-cambiados'
                  : 'retiros-cambiados');
          }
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
        else if (metodo === 'Tarjeta Socio') cierre.totalTarjetaSocio  = (cierre.totalTarjetaSocio  || 0) + totalNum;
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
          else if (metodo === 'Tarjeta Socio')                                                    (cierre as any).totalTarjetaSocio  = ((cierre as any).totalTarjetaSocio  || 0) + cajaNum;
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
      const local = localDe(req.query.local);
      const cierres = await CashRegister.find({ cerrado: true, local }).sort({ createdAt: -1 }).lean();
      res.json(cierres);
    } catch (err) {
      res.status(500).json([]);
    }
  });

  app.get('/api/cierres/estado', async (req, res) => {
    try {
      const caja = await CashRegister.findOne(filtroCajaAbierta(localDe(req.query.local))).lean();
      res.json({ abierta: Boolean(caja) });
    } catch {
      res.status(500).json({ abierta: false });
    }
  });

  app.get('/api/cierres/actual', async (req, res) => {
    try {
      const local = localDe(req.query.local);
      // Buscar la caja abierta más reciente de este local, sin importar fecha.
      // Esto permite que la caja siga abierta después de medianoche
      // hasta que se presione "Cerrar caja" explícitamente.
      const cierre = await CashRegister.findOne({ cerrado: false, local })
        .sort({ createdAt: -1 }).lean();
      res.json(cierre || null);
    } catch (err) {
      res.status(500).json(null);
    }
  });

  app.post('/api/cierres/inicial', async (req, res) => {
    try {
      const local = localDe(req.body.local);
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

      // Cerrar cualquier caja abierta previa DE ESTE LOCAL (evita acumular
      // cajas fantasma) — no toca la caja del otro local si está abierta.
      let cierre = await CashRegister.findOne({ fecha, local, cerrado: false }).sort({ createdAt: -1 });
      await CashRegister.updateMany(
        { local, cerrado: false, ...(cierre ? { _id: { $ne: cierre._id } } : {}) },
        { $set: { cerrado: true } }
      );
      if (cierre) {
        cierre.cajaInicial = monto;
        await cierre.save();
      } else {
        cierre = await CashRegister.create({ fecha, local, cajaInicial: monto, cerrado: false });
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
    const local = localDe(req.body.local);
    try {
      // Usar caja abierta más reciente de este local (puede ser del día
      // anterior si no se cerró)
      const cierre = await CashRegister.findOne(filtroCajaAbierta(local)).sort({ createdAt: -1 });
      if (!cierre) return res.status(404).json({ success: false, message: 'Caja no abierta' });

      cierre.mesas.push(mesa);

      // Update totals based on payments
      mesa.pagos.forEach((p: any) => {
        const monto = Number(p.monto);
        if (p.metodo === 'Efectivo') cierre.totalEfectivo += monto;
        else if (p.metodo === 'Tarjeta' || p.metodo === 'Tarjeta Débito' || p.metodo === 'Tarjeta Crédito') cierre.totalTarjeta += monto;
        else if (p.metodo === 'Tarjeta Socio') cierre.totalTarjetaSocio += monto;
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

  // Cierre de venta de mostrador (Sgt. Pepper's) — se cobra y cierra al
  // toque, no hay documento activo previo como en mesas/delivery/retiro.
  app.post('/api/cierres/venta', async (req, res) => {
    const { venta } = req.body;
    const local = localDe(req.body.local);
    try {
      const cierre = await CashRegister.findOne(filtroCajaAbierta(local)).sort({ createdAt: -1 });
      if (!cierre) return res.status(404).json({ success: false, message: 'Caja no abierta' });

      cierre.ventas.push(venta);

      (venta.pagos || []).forEach((p: any) => {
        const monto = Number(p.monto);
        if (p.metodo === 'Efectivo') cierre.totalEfectivo += monto;
        else if (p.metodo === 'Tarjeta' || p.metodo === 'Tarjeta Débito' || p.metodo === 'Tarjeta Crédito') cierre.totalTarjeta += monto;
        else if (p.metodo === 'Tarjeta Socio') cierre.totalTarjetaSocio += monto;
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
    const local = localDe(req.body.local);
    try {
      const cierre = await CashRegister.findOne(filtroCajaAbierta(local)).sort({ createdAt: -1 });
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
        else if (p.metodo === 'Tarjeta Socio') cierre.totalTarjetaSocio += monto;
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
    const local = localDe(req.body.local);
    const hora  = new Date().toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });
    try {
      const caja = await CashRegister.findOne({ cerrado: false, local }).sort({ createdAt: -1 });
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
    const local = localDe(req.body.local);
    const hora = new Date().toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });
    try {
      const caja = await CashRegister.findOne({ cerrado: false, local }).sort({ createdAt: -1 });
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
    const local = localDe(req.body.local);
    try {
      const cierre = await CashRegister.findOne(filtroCajaAbierta(local)).sort({ createdAt: -1 });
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
        else if (p.metodo === 'Tarjeta Socio') cierre.totalTarjetaSocio += monto;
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
      const local = localDe(req.body.local);
      await CashRegister.findOneAndUpdate(
        { cerrado: false, local },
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
      const filtro: any = {};
      if (req.query.local) filtro.local = localDe(req.query.local);
      const cierres = await CashRegister.find(filtro).lean();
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
      io.emit('insumos-cambiados');
      res.json({ ok: true, data: insumo });
    } catch (err: any) { res.status(500).json({ ok: false, error: err.message }); }
  });

  app.put('/api/insumos/:id', async (req, res) => {
    try {
      await Insumo.findByIdAndUpdate(req.params.id, req.body);
      io.emit('insumos-cambiados');
      res.json({ ok: true });
    } catch (err) { res.status(500).json({ ok: false }); }
  });

  app.delete('/api/insumos/:id', async (req, res) => {
    try {
      await Insumo.findByIdAndDelete(req.params.id);
      io.emit('insumos-cambiados');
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
      if (CANALES_CON_COBRO.includes(req.body?.canal)) {
        const caja = await CashRegister.findOne(filtroCajaAbierta(localDe(req.body?.local))).lean();
        if (!caja) return res.status(409).json({ ok: false, code: 'CAJA_CERRADA', message: 'La caja no está abierta' });
      }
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
      const { desde, hasta, canal, local } = req.query;
      const filtro: any = {};
      if (canal) filtro.canal = canal;
      if (local) filtro.local = local;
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
            direccion: { $trim: { input: { $ifNull: ['$cliente.direccion', ''] } } },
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
            direccion: { $last: '$direccion' },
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

      // 2. Una sola consulta con TODAS las compras de TODOS los insumos (en
      //    vez de un find() por insumo dentro de un for — con 72 insumos
      //    eso eran 72 round-trips secuenciales a Mongo), agrupadas en
      //    memoria para sacar primera/última compra de cada uno.
      const insumoIds = insumos.map((ins: any) => ins._id);
      const todasLasCompras = await StockCompra
        .find({ insumoId: { $in: insumoIds } })
        .sort({ createdAt: 1 })
        .lean() as any[];

      const comprasPorInsumo = new Map<string, any[]>();
      for (const c of todasLasCompras) {
        const key = c.insumoId.toString();
        if (!comprasPorInsumo.has(key)) comprasPorInsumo.set(key, []);
        comprasPorInsumo.get(key)!.push(c);
      }

      // 3. Para cada insumo con al menos 2 compras, comparar primera vs última
      const resultados: any[] = [];

      for (const ins of insumos) {
        const compras = comprasPorInsumo.get(ins._id.toString()) || [];

        if (compras.length < 2) continue; // necesitamos al menos 2 compras para comparar

        const primera = compras[0];
        const ultima  = compras[compras.length - 1];

        const precioAnterior = primera.cppResultante || primera.precio || 0;
        const precioActual   = ultima.cppResultante  || ultima.precio  || 0;

        if (!precioAnterior || precioAnterior === precioActual) continue;

        const variacionPct = ((precioActual - precioAnterior) / precioAnterior) * 100;

        if (variacionPct <= 0) continue; // solo subidas

        // 4. Cruzar con productos que usan este insumo (solo para los que
        //    pasaron los filtros de arriba — típicamente pocos)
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

      // 5. Ordenar por mayor variación y tomar los 3 peores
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

      // 1. Ganancia real desde Tickets del mes, y 2. Gastos fijos reales del
      // mes (tipo 'fijo' del módulo CostoReal) — son independientes entre
      // sí, así que se piden en paralelo en vez de uno atrás del otro.
      const matchEquilibrio: any = { cerradaEn: { $gte: inicio, $lt: fin } };
      if (req.query.local) matchEquilibrio.local = localDe(req.query.local);
      const [agregacion, gastosFijos] = await Promise.all([
        Ticket.aggregate([
          { $match: matchEquilibrio },
          { $group: {
            _id: null,
            gananciaReal: { $sum: '$gananciaTotal' },
            facturacion:  { $sum: '$totalCobrado' },
            tickets:      { $sum: 1 },
          }},
        ]),
        CostoReal.find({ tipo: 'fijo', mes: mesStr }).lean() as Promise<any[]>,
      ]);

      const gananciaReal = agregacion[0]?.gananciaReal || 0;
      const facturacion  = agregacion[0]?.facturacion  || 0;
      const tickets      = agregacion[0]?.tickets      || 0;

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
      const matchFecha: any = { cerradaEn: { $gte: inicio, $lt: fin } };
      if (req.query.local) matchFecha.local = localDe(req.query.local);

      // Agregar por producto desde líneas de tickets
      const agregacion = await Ticket.aggregate([
        { $match: matchFecha },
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

  // GET /api/stats/venta-cruzada?desde=&hasta=
  // Productos "originarios" de un local que terminaron vendidos por el otro
  // (posible porque el catálogo y el stock son compartidos). Sin filtro de
  // local — siempre reporta ambas direcciones a la vez.
  app.get('/api/stats/venta-cruzada', async (req, res) => {
    try {
      const { desde, hasta } = req.query;
      const matchFecha: any = {};
      if (desde || hasta) {
        matchFecha.cerradaEn = {};
        if (desde) matchFecha.cerradaEn.$gte = new Date(String(desde));
        if (hasta) matchFecha.cerradaEn.$lte = new Date(String(hasta));
      }

      const DIACRITICOS = new RegExp('[\\u0300-\\u036f]', 'g');
      const norm = (s: any) => String(s || '').toLowerCase().normalize('NFD').replace(DIACRITICOS, '').trim();

      // Mapa nombre-normalizado → localOrigen (TicketLinea.producto es un
      // string, no hay productoId para hacer un $lookup limpio) y la
      // agregación de ventas por producto/local — son independientes entre
      // sí, se piden en paralelo en vez de uno atrás del otro.
      const [productos, grupos] = await Promise.all([
        Product.find({}, 'nombre localOrigen').lean() as Promise<any[]>,
        Ticket.aggregate([
          { $match: matchFecha },
          { $unwind: '$lineas' },
          { $group: {
            _id: { local: '$local', producto: '$lineas.producto' },
            cantidad:     { $sum: '$lineas.cantidad' },
            facturacion:  { $sum: '$lineas.totalLinea' },
          }},
        ]),
      ]);

      const origenPorNombre = new Map<string, string>();
      productos.forEach((p: any) => origenPorNombre.set(norm(p.nombre), p.localOrigen || 'creppy'));

      const cruces = grupos
        .map((g: any) => {
          const localOrigen = origenPorNombre.get(norm(g._id.producto));
          if (!localOrigen || localOrigen === g._id.local) return null;
          return {
            localVendedor: g._id.local,
            localOrigen,
            producto:      g._id.producto,
            cantidad:      g.cantidad,
            facturacion:   Math.round(g.facturacion),
          };
        })
        .filter(Boolean)
        .sort((a: any, b: any) => b.cantidad - a.cantidad);

      res.json({ ok: true, cruces });
    } catch (err: any) {
      console.error('❌ GET /api/stats/venta-cruzada:', err);
      res.status(500).json({ ok: false, cruces: [] });
    }
  });

  // ─── Puesto de impresión ─────────────────────────────────
  // La PC con Electron es el servidor y el único puesto de impresión. Las
  // comandas de los mozos (sin impresora propia) se imprimen SOLO ahí —
  // nunca en todos los dispositivos, que era lo que hacía el relay viejo
  // (ver nota más abajo).
  // - Instalado: Electron arranca este server con fork(), así que se le
  //   pasa la comanda directo por IPC (no depende de ninguna sesión).
  // - Desarrollo (server y Electron por separado): la ventana de Electron
  //   se registra por socket y se le reenvía por ahí.
  let puestoImpresionId: string | null = null;

  app.post('/api/imprimir-remoto', (req, res) => {
    const html = typeof req.body?.html === 'string' ? req.body.html : '';
    if (!html) return res.status(400).json({ ok: false, motivo: 'sin-html' });
    if (typeof process.send === 'function' && process.connected) {
      process.send({ tipo: 'imprimir-comanda', html });
      return res.json({ ok: true });
    }
    const destino = puestoImpresionId ? io.sockets.sockets.get(puestoImpresionId) : undefined;
    if (!destino?.connected) return res.json({ ok: false, motivo: 'sin-puesto' });
    destino.emit('imprimir-remoto', { html });
    res.json({ ok: true });
  });

  // Socket.IO logic
  io.on('connection', (socket) => {
    console.log('🔌 Cliente conectado');

    socket.on('registrar-puesto-impresion', () => {
      puestoImpresionId = socket.id;
      console.log('🖨️  Puesto de impresión registrado');
    });

    socket.on('baja-puesto-impresion', () => {
      if (puestoImpresionId === socket.id) puestoImpresionId = null;
    });

    socket.on('disconnect', () => {
      if (puestoImpresionId === socket.id) puestoImpresionId = null;
      console.log('🔌 Cliente desconectado');
    });

    // Nota: hasta acá existía un relay de impresión de cuenta
    // ('solicitar-impresion-cuenta' → 'imprimir-ticket-cuenta') pensado para
    // un puesto de impresión compartido (una PC con Electron que imprimía
    // una copia de cualquier cuenta cobrada en otro dispositivo). Se sacó:
    // en un local con una impresora por dispositivo, ese relay hacía que un
    // pedido cobrado en un celular terminara encolado en la impresora de
    // Electron (Windows guarda en cola los trabajos de una impresora
    // desconectada y los larga solo al reconectarla), imprimiendo ahí
    // tickets ajenos sin que nadie lo pidiera. Cada dispositivo imprime
    // ahora solo lo suyo, en su propia impresora — ver imprimirHTML en
    // src/api.ts.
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

  // Errores que llegan a Express sin atrapar dentro de una ruta.
  app.use((err: any, req: any, res: any, _next: any) => {
    res.locals.errorRegistrado = true;
    registrarLog(req, {
      tipo: 'error', nivel: 'error', accion: 'ERROR_SERVIDOR', status: 500,
      mensaje: String(err?.message || err), detalle: { stack: String(err?.stack || '').slice(0, 4000), body: recortar(sinPassword(req.body)) },
    });
    if (!res.headersSent) res.status(500).json({ ok: false, error: 'Error interno' });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
  });
}

startServer();
