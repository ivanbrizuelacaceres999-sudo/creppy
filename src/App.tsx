import React, { useState, useEffect } from 'react';
import { 
  LayoutDashboard, UtensilsCrossed, ChefHat, Truck, Wallet,
  CalendarDays, Users, QrCode, LogOut, Menu as MenuIcon, X,
  Package, ShoppingBag, BarChart3, Building2,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { api, socket } from './api';
import Mesas from './components/Mesas';
import Cocina from './components/Cocina';
import Delivery from './components/Delivery';
import Caja from './components/Caja';
import Reservas from './components/Reservas';
import Usuarios from './components/Usuarios';
import Stock from './components/Stock';
import Insumos from './components/Insumos';
import Productos from './components/Productos';
import Costos from './components/Costos';
import Estadisticas from './components/Estadisticas';
import AccesoMovil from './components/AccesoMovil';

// ─── Ticket de cocina (compartido entre Mesas y Delivery) ────
// Vive aquí para que el listener siempre esté activo aunque
// el componente Mesas/Delivery esté desmontado.
function generarHTMLCocina(datos: {
  tipo: string;
  referencia: string;
  items: { consumicion: string; cantidad: number; agregados?: string[]; nota?: string }[];
}): string {
  const hora   = new Date().toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' });
  const titulo = datos.tipo === 'delivery' ? `DELIVERY #${datos.referencia}`
              :  datos.tipo === 'retiro'   ? `A RETIRAR #${datos.referencia}`
              :                              `MESA ${datos.referencia}`;

  const itemsHTML = datos.items.map(item => `
    <div class="item">
      <div class="row">
        <span class="cant">${item.cantidad}x</span>
        <span class="prod">${item.consumicion}</span>
      </div>
      ${item.agregados?.length ? `<div class="agr">+ ${item.agregados.join(', ')}</div>` : ''}
      ${item.nota ? `<div class="nota">⚠ NOTA: ${item.nota}</div>` : ''}
    </div>`).join('');

  return `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<style>
  *{margin:0;padding:0;box-sizing:border-box;}
  body{font-family:Arial,sans-serif;width:300px;margin:0 auto;padding:10px;}
  .titulo{font-size:24px;font-weight:900;text-align:center;text-transform:uppercase;
          border-bottom:3px solid #000;padding-bottom:6px;margin-bottom:4px;}
  .hora{text-align:center;font-size:12px;color:#555;margin-bottom:10px;}
  .item{border-bottom:1px dashed #aaa;padding:7px 0;}
  .row{display:flex;align-items:baseline;gap:8px;}
  .cant{font-size:26px;font-weight:900;min-width:40px;}
  .prod{font-size:17px;font-weight:bold;}
  .agr{font-size:12px;color:#444;margin-left:48px;margin-top:2px;}
  .nota{font-size:14px;font-weight:900;background:#FFD600;color:#000;
        margin-left:48px;margin-top:5px;padding:4px 8px;border-radius:4px;
        border-left:4px solid #FF6B00;}
  @media print{body{width:100%;}}
</style></head><body>
  <div class="titulo">${titulo}</div>
  <div class="hora">🕐 ${hora}</div>
  ${itemsHTML}
</body></html>`;
}

type Section = 'mesas' | 'cocina' | 'delivery' | 'caja' | 'reservas' | 'usuarios' | 'insumos' | 'productos' | 'costos' | 'stock' | 'estadisticas' | 'acceso';

export default function App() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [user, setUser] = useState<{ username: string; role: string } | null>(null);
  const [activeSection, setActiveSection] = useState<Section>('mesas');
  const [isSidebarOpen, setIsSidebarOpen] = useState(window.innerWidth > 1024);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [loginForm, setLoginForm] = useState({ username: '', password: '' });
  const [loginError, setLoginError] = useState('');

  // ─── Listeners de impresión silenciosa ─────────────────────
  // Viven en App para estar siempre activos sin importar qué sección
  // esté abierta. Los dispositivos remotos (sin electronAPI) ignoran
  // estos eventos — solo la PC principal con Electron imprime.
  useEffect(() => {
    const win = window as any;

    // Ticket de cocina: emitido por el servidor cuando llega un pedido
    const handleImprimirCocina = (datos: any) => {
      if (!win.electronAPI?.imprimirHTMLDirecto) return;
      win.electronAPI.imprimirHTMLDirecto(generarHTMLCocina(datos));
    };

    // Ticket de cuenta: emitido por el servidor cuando un dispositivo
    // remoto toca "Imprimir" en Mesas o Delivery
    const handleImprimirCuenta = (html: string) => {
      if (!win.electronAPI?.imprimirHTMLDirecto) return;
      win.electronAPI.imprimirHTMLDirecto(html);
    };

    socket.on('imprimir-ticket-cocina', handleImprimirCocina);
    socket.on('imprimir-ticket-cuenta', handleImprimirCuenta);
    return () => {
      socket.off('imprimir-ticket-cocina', handleImprimirCocina);
      socket.off('imprimir-ticket-cuenta', handleImprimirCuenta);
    };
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

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    try {
      const result = await api.login(loginForm.username, loginForm.password);
      if (result.success) {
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
    setIsLoggedIn(false);
    setUser(null);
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

  const allMenuItems = [
    { id: 'mesas',        label: 'Mesas',         icon: UtensilsCrossed, adminOnly: false },
    { id: 'cocina',       label: 'Cocina',         icon: ChefHat,         adminOnly: false },
    { id: 'delivery',     label: 'Delivery',       icon: Truck,           adminOnly: false },
    { id: 'reservas',     label: 'Reservas',       icon: CalendarDays,    adminOnly: false },
    { id: 'caja',         label: 'Caja',           icon: Wallet,          adminOnly: true  },
    { id: 'usuarios',     label: 'Usuarios',       icon: Users,           adminOnly: true  },
    { id: 'insumos',      label: 'Insumos',        icon: Package,         adminOnly: true  },
    { id: 'productos',    label: 'Productos',      icon: ShoppingBag,     adminOnly: true  },
    { id: 'costos',       label: 'Costos',         icon: Building2,       adminOnly: true  },
    { id: 'stock',        label: 'Stock',          icon: LayoutDashboard, adminOnly: true  },
    { id: 'estadisticas', label: 'Estadisticas',   icon: BarChart3,       adminOnly: true  },
    { id: 'acceso',       label: 'Red Movil',      icon: QrCode,          adminOnly: true  },
  ];

  const isAdmin = user?.role === 'admin';
  const menuItems = allMenuItems.filter(item => isAdmin || !item.adminOnly);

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
              <nav className="flex-1 px-4 py-6 space-y-2 overflow-y-auto">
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
        <nav className="flex-1 min-h-0 px-3 py-2 space-y-1 overflow-y-auto">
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
              {activeSection === 'mesas'        && <Mesas userRole={user?.role || 'mozo'} />}
              {activeSection === 'cocina'       && <Cocina />}
              {activeSection === 'delivery'     && <Delivery userRole={user?.role || 'mozo'} />}
              {activeSection === 'caja'         && <Caja />}
              {activeSection === 'reservas'     && <Reservas />}
              {activeSection === 'usuarios'     && <Usuarios />}
              {activeSection === 'insumos'      && <Insumos />}
              {activeSection === 'productos'    && <Productos />}
              {activeSection === 'costos'       && <Costos />}
              {activeSection === 'stock'        && <Stock />}
              {activeSection === 'estadisticas' && <Estadisticas />}
              {activeSection === 'acceso'       && <AccesoMovil />}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
  );
}
