import React, { useState, useEffect, useRef } from 'react';
import {
  LayoutDashboard, UtensilsCrossed, ChefHat, Truck, Wallet,
  CalendarDays, Users, QrCode, LogOut, Menu as MenuIcon, X,
  Package, ShoppingBag, ShoppingCart, BarChart3, Building2, Store, ChevronDown, Receipt,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { api, socket, imprimirHTML, setSesion, registrarLog } from './api';
import { Local, LOCAL_LABELS } from './types';
import Mesas from './components/Mesas';
import Cocina from './components/Cocina';
import Delivery from './components/Delivery';
import Ventas from './components/Ventas';
import Caja from './components/Caja';
import Tickets from './components/Tickets';
import Reservas from './components/Reservas';
import Usuarios from './components/Usuarios';
import Stock from './components/Stock';
import Insumos from './components/Insumos';
import Productos from './components/Productos';
import Costos from './components/Costos';
import Estadisticas from './components/Estadisticas';
import AccesoMovil from './components/AccesoMovil';

type Section = 'mesas' | 'cocina' | 'delivery' | 'ventas' | 'caja' | 'tickets' | 'reservas' | 'usuarios' | 'insumos' | 'productos' | 'costos' | 'stock' | 'estadisticas' | 'acceso';

export default function App() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [user, setUser] = useState<{ username: string; role: string } | null>(null);
  // Local elegido tras loguearse (Creppy / Señor Mostaza). null = todavía no eligió.
  const [local, setLocal] = useState<Local | null>(null);
  const [showLocalMenu, setShowLocalMenu] = useState(false);
  const [activeSection, setActiveSection] = useState<Section>('mesas');
  const [isSidebarOpen, setIsSidebarOpen] = useState(window.innerWidth > 1024);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [loginForm, setLoginForm] = useState({ username: '', password: '' });
  const [loginError, setLoginError] = useState('');
  const localMenuRef = useRef<HTMLDivElement>(null);

  // Declarado acá arriba (antes de los `return` tempranos de login/selección
  // de local) a propósito: los hooks de más abajo lo referencian, y en esos
  // renders tempranos la función nunca llega a la parte de abajo del
  // componente — si `allMenuItems` se declarara ahí, sería un ReferenceError
  // de "acceso antes de inicialización" en la pantalla de login.
  const allMenuItems = [
    { id: 'mesas',        label: 'Mesas',         icon: UtensilsCrossed, adminOnly: false },
    { id: 'cocina',       label: 'Cocina',         icon: ChefHat,         adminOnly: false },
    { id: 'delivery',     label: 'Delivery',       icon: Truck,           adminOnly: false },
    // Mostrador rápido — solo tiene sentido en Sgt. Pepper's (local 2)
    { id: 'ventas',       label: 'Ventas',         icon: ShoppingCart,    adminOnly: false, onlyLocal: 'senor-mostaza' as Local },
    { id: 'reservas',     label: 'Reservas',       icon: CalendarDays,    adminOnly: false },
    { id: 'caja',         label: 'Caja',           icon: Wallet,          adminOnly: true  },
    { id: 'tickets',       label: 'Tickets',        icon: Receipt,         adminOnly: true  },
    { id: 'usuarios',     label: 'Usuarios',       icon: Users,           adminOnly: true  },
    { id: 'insumos',      label: 'Insumos',        icon: Package,         adminOnly: true  },
    { id: 'productos',    label: 'Productos',      icon: ShoppingBag,     adminOnly: true  },
    { id: 'costos',       label: 'Costos',         icon: Building2,       adminOnly: true  },
    { id: 'stock',        label: 'Stock',          icon: LayoutDashboard, adminOnly: true  },
    { id: 'estadisticas', label: 'Estadisticas',   icon: BarChart3,       adminOnly: true  },
    { id: 'acceso',       label: 'Red Movil',      icon: QrCode,          adminOnly: true  },
  ];

  const isAdmin = user?.role === 'admin';
  const menuItems = allMenuItems.filter(item =>
    (isAdmin || !item.adminOnly) && (!item.onlyLocal || item.onlyLocal === local)
  );

  // Nota: acá vivían los listeners globales de impresión por relay
  // ('imprimir-ticket-cocina' / 'imprimir-ticket-cuenta'), que hacían que
  // esta PC (o cualquier pestaña abierta) imprimiera una copia de pedidos
  // generados en OTRO dispositivo. Se sacaron: con una impresora por
  // dispositivo, cada componente (Mesas/Delivery/Ventas) ya imprime
  // localmente lo suyo vía imprimirHTML() en api.ts — no hace falta ningún
  // listener acá arriba.
  //
  // Excepción acotada: la PC con Electron es el servidor y el "puesto de
  // impresión" de las comandas de los mozos (que no tienen impresora). En
  // el instalado el server le pasa la comanda directo al proceso de
  // Electron; este registro por socket es el respaldo para desarrollo,
  // donde server y Electron corren por separado. No depende del usuario.
  const esPuestoImpresion = Boolean((window as any).electronAPI?.imprimirHTMLDirecto);

  useEffect(() => {
    if (!esPuestoImpresion) return;
    const registrar = () => socket.emit('registrar-puesto-impresion');
    const imprimir = ({ html }: { html: string }) => {
      imprimirHTML(html).catch(err => console.error('Error imprimiendo comanda remota:', err));
    };
    registrar();
    // Si se corta la conexión, el server olvida el puesto: re-registrar al volver.
    socket.on('connect', registrar);
    socket.on('imprimir-remoto', imprimir);
    return () => {
      socket.off('connect', registrar);
      socket.off('imprimir-remoto', imprimir);
      socket.emit('baja-puesto-impresion');
    };
  }, [esPuestoImpresion]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (localMenuRef.current && !localMenuRef.current.contains(e.target as Node)) {
        setShowLocalMenu(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth > 1024) {
        setIsSidebarOpen(true);
      } else {
        setIsSidebarOpen(false);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Si el cajero cambia de local estando parado en una sección que solo
  // aplica a otro local (ej. "Ventas", exclusiva de Sgt. Pepper's), volver
  // a "Mesas" para no quedar en una pantalla que ya no corresponde.
  useEffect(() => {
    const seccionActual = allMenuItems.find(item => item.id === activeSection);
    if (seccionActual?.onlyLocal && seccionActual.onlyLocal !== local) {
      setActiveSection('mesas');
    }
  }, [local]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    try {
      const result = await api.login(loginForm.username, loginForm.password);
      if (result.success) {
        setSesion(result.username, result.rol);
        setIsLoggedIn(true);
        setUser({ username: result.username, role: result.rol });
      } else {
        setLoginError(result.message || 'Error al iniciar sesión');
      }
    } catch (err: any) {
      console.error('Login error:', err);
      // If the error is a JSON string (from handleFirestoreError or similar), parse it
      try {
        const parsed = JSON.parse(err.message);
        setLoginError(parsed.error || 'Error de conexión');
      } catch {
        setLoginError('Error de conexión con el servidor');
      }
    }
  };

  const handleLogout = () => {
    registrarLog({ tipo: 'auditoria', accion: 'LOGOUT' });
    setSesion('', '');
    setIsLoggedIn(false);
    setUser(null);
    setLocal(null);
  };

  if (!isLoggedIn) {
    return (
      <div className="min-h-screen bg-amarillo flex items-center justify-center p-4">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-lila p-8 rounded-3xl shadow-2xl w-full max-w-md text-white border-4 border-lila-oscuro"
        >
          <h1 className="font-display text-6xl text-center mb-8 text-amarillo drop-shadow-lg">Creppy</h1>
          <form onSubmit={handleLogin} className="space-y-6">
            <div>
              <label className="block text-sm font-medium mb-2">Usuario</label>
              <input 
                type="text" 
                className="w-full bg-white text-gray-900 rounded-xl px-4 py-3 focus:ring-4 focus:ring-amarillo/50 outline-none transition-all"
                placeholder="Ingresa tu usuario"
                value={loginForm.username}
                onChange={(e) => setLoginForm({ ...loginForm, username: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-2">Contraseña</label>
              <input 
                type="password" 
                className="w-full bg-white text-gray-900 rounded-xl px-4 py-3 focus:ring-4 focus:ring-amarillo/50 outline-none transition-all"
                placeholder="••••••••"
                value={loginForm.password}
                onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                required
              />
            </div>
            {loginError && (
              <p className="text-red-200 text-sm font-bold text-center bg-red-500/20 py-2 rounded-lg">
                {loginError}
              </p>
            )}
            <button type="submit" className="w-full bg-amarillo text-lila-oscuro font-bold py-4 rounded-xl text-xl hover:bg-white transition-colors shadow-lg active:scale-95">
              Ingresar
            </button>
          </form>
        </motion.div>
      </div>
    );
  }

  // ── Elegir local (obligatorio tras loguearse) ────────────────
  if (local === null) {
    const LOCALES: Local[] = ['creppy', 'senor-mostaza'];
    return (
      <div className="min-h-screen bg-amarillo flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-lila p-8 rounded-3xl shadow-2xl w-full max-w-md text-white border-4 border-lila-oscuro space-y-6"
        >
          <div className="text-center">
            <Store size={40} className="mx-auto mb-2 text-amarillo" />
            <h1 className="font-display text-4xl text-amarillo drop-shadow-lg">¿En qué local trabajás hoy?</h1>
            <p className="text-white/70 text-sm mt-1">Hola, {user?.username} — elegí tu local para continuar</p>
          </div>
          <div className="space-y-3">
            {LOCALES.map((l) => (
              <button
                key={l}
                onClick={() => setLocal(l)}
                className="w-full bg-white text-lila-oscuro font-black py-4 rounded-xl text-xl hover:bg-amarillo transition-colors shadow-lg active:scale-95 flex items-center justify-center gap-2"
              >
                <Store size={20} /> {LOCAL_LABELS[l]}
              </button>
            ))}
          </div>
          <button onClick={handleLogout} className="w-full text-white/60 text-sm font-medium hover:text-white transition-colors">
            Cerrar sesión
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col lg:flex-row">
      {/* Mobile Header */}
      <header className="lg:hidden bg-lila text-white p-4 flex justify-between items-center sticky top-0 z-50 shadow-md">
        <h2 className="font-display text-3xl text-amarillo">Creppy</h2>
        <button 
          onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          className="p-2 hover:bg-white/10 rounded-lg transition-colors"
        >
          {isMobileMenuOpen ? <X size={28} /> : <MenuIcon size={28} />}
        </button>
      </header>

      {/* Mobile Sidebar Overlay */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsMobileMenuOpen(false)}
              className="fixed inset-0 bg-black/50 z-[60] lg:hidden"
            />
            <motion.aside 
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="fixed inset-y-0 left-0 w-56 bg-lila text-white z-[70] lg:hidden flex flex-col shadow-2xl"
            >
              <div className="p-6 flex items-center justify-between border-b border-white/10">
                <h2 className="font-display text-4xl text-amarillo">Creppy</h2>
                <button onClick={() => setIsMobileMenuOpen(false)} className="p-2">
                  <X size={24} />
                </button>
              </div>
              {/* Selector de local */}
              <div className="px-4 pt-4">
                <p className="text-[10px] font-black text-white/50 uppercase tracking-widest mb-1.5">Local</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['creppy', 'senor-mostaza'] as Local[]).map((l) => (
                    <button
                      key={l}
                      onClick={() => setLocal(l)}
                      className={`py-2 rounded-xl text-xs font-black transition-all ${
                        local === l ? 'bg-amarillo text-lila-oscuro' : 'bg-white/10 text-white/70 hover:bg-white/20'
                      }`}
                    >
                      {LOCAL_LABELS[l]}
                    </button>
                  ))}
                </div>
              </div>
              <nav className="flex-1 px-4 py-6 space-y-2 overflow-y-auto sidebar-scrollbar">
                {menuItems.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveSection(item.id as Section);
                      setIsMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-4 p-4 rounded-2xl transition-all ${
                      activeSection === item.id 
                        ? 'bg-amarillo text-lila-oscuro font-bold shadow-lg' 
                        : 'hover:bg-white/10 text-white/80'
                    }`}
                  >
                    <item.icon size={24} />
                    <span className="text-lg">{item.label}</span>
                  </button>
                ))}
              </nav>
              <div className="p-4 border-t border-white/10">
                <button 
                  onClick={handleLogout}
                  className="w-full flex items-center gap-4 p-4 rounded-2xl hover:bg-red-500/20 text-red-200 transition-all"
                >
                  <LogOut size={24} />
                  <span className="text-lg">Cerrar Sesión</span>
                </button>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Desktop Sidebar */}
      <motion.aside
        initial={false}
        animate={{ width: isSidebarOpen ? 220 : 72 }}
        className="hidden lg:flex bg-lila text-white flex-col shadow-2xl z-50 sticky top-0 h-screen overflow-hidden"
      >
        {/* Header */}
        <div className="p-5 flex items-center justify-between shrink-0">
          {isSidebarOpen && <h2 className="font-display text-3xl text-amarillo">Creppy</h2>}
          <button onClick={() => setIsSidebarOpen(!isSidebarOpen)} className="p-2 hover:bg-white/10 rounded-lg transition-colors ml-auto">
            {isSidebarOpen ? <X size={24} /> : <MenuIcon size={24} />}
          </button>
        </div>

        {/* Nav — min-h-0 permite que flex shrink y el overflow-y-auto funcione */}
        <nav className="flex-1 min-h-0 px-3 py-2 space-y-1 overflow-y-auto sidebar-scrollbar">
          {menuItems.map((item) => (
            <button
              key={item.id}
              onClick={() => setActiveSection(item.id as Section)}
              title={!isSidebarOpen ? item.label : undefined}
              className={`w-full flex items-center rounded-2xl transition-all ${
                isSidebarOpen ? 'gap-3 p-3' : 'justify-center p-3'
              } ${
                activeSection === item.id
                  ? 'bg-amarillo text-lila-oscuro font-bold shadow-lg scale-105'
                  : 'hover:bg-white/10 text-white/80'
              }`}
            >
              <item.icon size={22} className="shrink-0" />
              {isSidebarOpen && <span className="text-sm font-medium truncate">{item.label}</span>}
            </button>
          ))}
        </nav>

        {/* Footer */}
        <div className="p-3 border-t border-white/10 shrink-0">
          <button
            onClick={handleLogout}
            title={!isSidebarOpen ? 'Cerrar Sesion' : undefined}
            className={`w-full flex items-center gap-3 p-3 rounded-2xl hover:bg-red-500/20 text-red-200 transition-all ${
              !isSidebarOpen ? 'justify-center' : ''
            }`}
          >
            <LogOut size={22} className="shrink-0" />
            {isSidebarOpen && <span className="text-sm font-medium">Cerrar Sesion</span>}
          </button>
        </div>
      </motion.aside>

      {/* Main Content */}
      <main className="flex-1 overflow-x-hidden relative">
        <header className="hidden lg:flex bg-white border-b border-gray-200 p-6 justify-between items-center sticky top-0 z-40">
          <h1 className="text-2xl font-bold text-gray-800 capitalize">
            {menuItems.find(i => i.id === activeSection)?.label}
          </h1>
          <div className="flex items-center gap-4">
            {/* Selector de local */}
            <div className="relative" ref={localMenuRef}>
              <button
                onClick={() => setShowLocalMenu(v => !v)}
                className="flex items-center gap-2 bg-lila-suave text-lila-oscuro font-bold px-3 py-2 rounded-xl hover:bg-lila hover:text-white transition-colors text-sm"
              >
                <Store size={16} /> {LOCAL_LABELS[local]} <ChevronDown size={14} />
              </button>
              {showLocalMenu && (
                <div className="absolute right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden z-50 min-w-[160px]">
                  {(['creppy', 'senor-mostaza'] as Local[]).map((l) => (
                    <button
                      key={l}
                      onClick={() => { setLocal(l); setShowLocalMenu(false); }}
                      className={`w-full text-left px-4 py-2.5 text-sm font-bold transition-colors ${
                        local === l ? 'bg-lila-suave text-lila-oscuro' : 'text-gray-600 hover:bg-gray-50'
                      }`}
                    >
                      {LOCAL_LABELS[l]}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="text-right hidden sm:block">
              <p className="text-sm font-bold text-gray-900">{user?.username}</p>
              <p className="text-xs text-gray-500 uppercase tracking-wider">{user?.role}</p>
            </div>
            <div className="w-10 h-10 rounded-full bg-lila-suave flex items-center justify-center text-lila-oscuro font-bold border-2 border-lila">
              {user?.username[0]}
            </div>
          </div>
        </header>

        <div className="p-4 sm:p-6 max-w-7xl mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeSection}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
            >
              {activeSection === 'mesas'        && <Mesas userRole={user?.role || 'mozo'} usuario={user?.username || ''} local={local} />}
              {activeSection === 'cocina'       && <Cocina />}
              {activeSection === 'delivery'     && <Delivery userRole={user?.role || 'mozo'} usuario={user?.username || ''} local={local} />}
              {activeSection === 'ventas' && local === 'senor-mostaza' && <Ventas userRole={user?.role || 'mozo'} local={local} />}
              {activeSection === 'caja'         && <Caja local={local} />}
              {activeSection === 'tickets'      && <Tickets local={local} />}
              {activeSection === 'reservas'     && <Reservas />}
              {activeSection === 'usuarios'     && <Usuarios />}
              {activeSection === 'insumos'      && <Insumos />}
              {activeSection === 'productos'    && <Productos localActivo={local} />}
              {activeSection === 'costos'       && <Costos />}
              {activeSection === 'stock'        && <Stock />}
              {activeSection === 'estadisticas' && <Estadisticas local={local} />}
              {activeSection === 'acceso'       && <AccesoMovil />}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}
