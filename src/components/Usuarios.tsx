import React, { useState, useEffect, useRef } from 'react';
import { Users, Plus, Shield, Trash2, Edit2, X, Eye, EyeOff, Wifi, Printer, QrCode } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import { api, socket, imprimirHTML } from '../api';

interface UserProfile {
  _id: string;
  username: string;
  password: string;
  rol: 'admin' | 'cajero' | 'mozo' | 'cocina';
  active: boolean;
}

const roleColors = {
  admin:   'bg-purple-100 text-purple-700',
  mozo:    'bg-blue-100 text-blue-700',
  cocina:  'bg-orange-100 text-orange-700',
  cajero:  'bg-green-100 text-green-700',
};
const roleLabel = { admin: 'Administrador', cajero: 'Cajero', mozo: 'Mozo', cocina: 'Cocina' };

export default function Usuarios() {
  const [usuarios,       setUsuarios]       = useState<UserProfile[]>([]);
  const [isModalOpen,    setIsModalOpen]    = useState(false);
  const [editingUser,    setEditingUser]    = useState<UserProfile | null>(null);
  const [nuevoUsuario,   setNuevoUsuario]   = useState({ username: '', password: '', rol: 'mozo' as any });
  const [showPassMap,    setShowPassMap]    = useState<Record<string, boolean>>({});
  const [redInfo,        setRedInfo]        = useState<{ ips: { name: string; address: string }[]; port: number } | null>(null);
  const [showQRModal,    setShowQRModal]    = useState(false);
  const [selectedIP,     setSelectedIP]     = useState('');
  const qrRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchUsers();
    fetchRed();
    socket.on('usuarios-actualizados', fetchUsers);
    return () => { socket.off('usuarios-actualizados', fetchUsers); };
  }, []);

  const fetchUsers = async () => {
    try {
      const data = await api.getUsers();
      setUsuarios(Array.isArray(data) ? data : []);
    } catch (err) { console.error(err); }
  };

  const fetchRed = async () => {
    try {
      const data = await api.getRed();
      setRedInfo(data);
      if (data?.ips?.length > 0) setSelectedIP(data.ips[0].address);
    } catch (err) { console.error(err); }
  };

  const handleSave = async () => {
    if (!nuevoUsuario.username) return;
    if (!editingUser && !nuevoUsuario.password) return;
    try {
      if (editingUser) {
        await api.updateUser(editingUser._id, nuevoUsuario);
      } else {
        await api.createUser(nuevoUsuario);
      }
      setIsModalOpen(false);
      setEditingUser(null);
      setNuevoUsuario({ username: '', password: '', rol: 'mozo' });
    } catch (err) { console.error(err); }
  };

  const handleEdit = (u: UserProfile) => {
    setEditingUser(u);
    setNuevoUsuario({ username: u.username, password: '', rol: u.rol });
    setIsModalOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (!confirm('¿Eliminar este usuario?')) return;
    try { await api.deleteUser(id); } catch (err) { console.error(err); }
  };

  const togglePass = (id: string) =>
    setShowPassMap(p => ({ ...p, [id]: !p[id] }));

  const qrUrl = selectedIP && redInfo
    ? `http://${selectedIP}:${redInfo.port}`
    : '';

  const imprimirQR = async () => {
    if (!qrUrl) return;
    const svgEl = qrRef.current?.querySelector('svg');
    const svgString = svgEl ? new XMLSerializer().serializeToString(svgEl) : '';
    const svgBase64 = svgString
      ? `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svgString)))}`
      : '';

    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"/>
<style>
  *{margin:0;padding:0;box-sizing:border-box;}
  body{font-family:Arial,sans-serif;width:80mm;margin:0;padding:8px 0;text-align:center;}
  .logo{display:block;max-width:140px;max-height:70px;object-fit:contain;margin:0 auto 10px;}
  h1{font-size:14px;font-weight:900;margin-bottom:4px;}
  .sub{font-size:11px;color:#555;margin-bottom:12px;}
  .qr{margin:0 auto 10px;display:block;width:160px;height:160px;}
  .url{font-size:10px;color:#555;word-break:break-all;margin-top:6px;padding:4px 8px;background:#f5f5f5;border-radius:6px;}
  hr{border:none;border-top:1px dashed #aaa;margin:10px 0;}
  .nota{font-size:10px;color:#666;margin-top:8px;}
</style></head><body>
  <img src="/logo.png" class="logo" onerror="this.style.display='none'"/>
  <h1>Acceso al Sistema</h1>
  <p class="sub">Escaneá el QR para conectarte</p>
  <hr/>
  ${svgBase64
    ? `<img src="${svgBase64}" class="qr"/>`
    : `<p style="font-size:10px;color:#999;">QR no disponible</p>`}
  <p class="url">${qrUrl}</p>
  <hr/>
  <p class="nota">Conectate a la misma red WiFi del local<br>antes de escanear este código.</p>
</body></html>`;
    await imprimirHTML(html);
  };

  return (
    <div className="space-y-6">

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h2 className="text-xl font-bold text-gray-700 flex items-center gap-2">
          <Shield className="text-lila"/> Gestión de Personal
        </h2>
        <div className="flex items-center gap-2">
          <button onClick={() => setShowQRModal(true)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-500 hover:bg-blue-600 text-white font-bold text-sm transition-all shadow-sm">
            <QrCode size={18}/> Red & QR
          </button>
          <button onClick={() => setIsModalOpen(true)}
            className="btn-primary flex items-center gap-2 px-5 py-2.5">
            <Plus size={18}/> Nuevo Usuario
          </button>
        </div>
      </div>

      {/* Tabla */}
      <div className="card overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-left min-w-[640px]">
            <thead className="bg-gray-50 text-gray-500 text-[10px] uppercase tracking-widest font-black">
              <tr>
                <th className="px-6 py-4">Usuario</th>
                <th className="px-6 py-4">Contraseña</th>
                <th className="px-6 py-4">Rol</th>
                <th className="px-6 py-4">Estado</th>
                <th className="px-6 py-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {usuarios.map(u => (
                <tr key={u._id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-lila-suave flex items-center justify-center text-lila font-black text-lg shadow-inner uppercase">
                        {u.username[0]}
                      </div>
                      <span className="font-bold text-gray-900">{u.username}</span>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm text-gray-700 min-w-[80px]">
                        {showPassMap[u._id] ? (u.password || '—') : '••••••••'}
                      </span>
                      <button onClick={() => togglePass(u._id)}
                        className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition-all">
                        {showPassMap[u._id] ? <EyeOff size={15}/> : <Eye size={15}/>}
                      </button>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <span className={`text-[10px] font-black px-3 py-1 rounded-full uppercase tracking-widest ${roleColors[u.rol] ?? 'bg-gray-100 text-gray-500'}`}>
                      {roleLabel[u.rol] ?? u.rol}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2">
                      <div className={`w-2 h-2 rounded-full ${u.active ? 'bg-green-500' : 'bg-gray-300'}`}/>
                      <span className="text-xs font-bold text-gray-600 uppercase tracking-tight">
                        {u.active ? 'Activo' : 'Inactivo'}
                      </span>
                    </div>
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex justify-end gap-1">
                      <button onClick={() => handleEdit(u)}
                        className="text-gray-400 hover:text-lila hover:bg-lila-suave p-2 rounded-xl transition-all">
                        <Edit2 size={18}/>
                      </button>
                      <button onClick={() => handleDelete(u._id)}
                        className="text-gray-400 hover:text-red-500 hover:bg-red-50 p-2 rounded-xl transition-all">
                        <Trash2 size={18}/>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {usuarios.length === 0 && (
                <tr><td colSpan={5} className="px-6 py-10 text-center text-gray-400 italic text-sm">Sin usuarios</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ══ MODAL RED & QR ══════════════════════════════════ */}
      <AnimatePresence>
        {showQRModal && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
            onClick={e => e.target === e.currentTarget && setShowQRModal(false)}>
            <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-sm overflow-hidden">

              <div className="bg-blue-500 text-white px-6 py-4 flex items-center justify-between">
                <h3 className="font-black text-lg flex items-center gap-2"><Wifi size={20}/> Red & Acceso</h3>
                <button onClick={() => setShowQRModal(false)} className="p-1.5 rounded-lg hover:bg-white/20"><X size={20}/></button>
              </div>

              <div className="p-6 space-y-5">

                {/* Selector de IP */}
                {redInfo && redInfo.ips.length > 0 ? (
                  <div className="space-y-2">
                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">
                      IP de la red
                    </label>
                    {redInfo.ips.length === 1 ? (
                      <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5">
                        <p className="font-black text-blue-700">{redInfo.ips[0].address}</p>
                        <p className="text-[10px] text-blue-400">{redInfo.ips[0].name}</p>
                      </div>
                    ) : (
                      <select value={selectedIP} onChange={e => setSelectedIP(e.target.value)}
                        className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm font-bold text-gray-700 focus:border-blue-400 outline-none bg-white">
                        {redInfo.ips.map(ip => (
                          <option key={ip.address} value={ip.address}>{ip.address} ({ip.name})</option>
                        ))}
                      </select>
                    )}
                    <p className="text-[10px] text-gray-400">Puerto: <strong>{redInfo.port}</strong></p>
                  </div>
                ) : (
                  <p className="text-sm text-gray-400 italic text-center py-2">No se detectaron IPs de red</p>
                )}

                {/* QR */}
                {qrUrl && (
                  <div className="space-y-3">
                    <div ref={qrRef} className="flex justify-center bg-white border-2 border-gray-100 rounded-2xl p-4">
                      <QRCodeSVG value={qrUrl} size={180} level="M"
                        imageSettings={{ src: '/logo.png', height: 30, width: 30, excavate: true }}/>
                    </div>
                    <p className="text-center text-xs font-mono text-gray-500 bg-gray-50 rounded-xl px-3 py-2 break-all">
                      {qrUrl}
                    </p>
                    <p className="text-[10px] text-gray-400 text-center">
                      Conectate a la misma red WiFi del local antes de escanear
                    </p>
                  </div>
                )}

                {/* Botón imprimir */}
                <button onClick={imprimirQR} disabled={!qrUrl}
                  className="w-full flex items-center justify-center gap-2 py-3 bg-blue-500 hover:bg-blue-600 text-white font-black rounded-xl transition-all shadow-sm disabled:opacity-40 disabled:cursor-not-allowed">
                  <Printer size={18}/> Imprimir QR
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ══ MODAL CREAR / EDITAR USUARIO ════════════════════ */}
      <AnimatePresence>
        {isModalOpen && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-md z-[100] flex items-center justify-center p-4">
            <motion.div initial={{ opacity: 0, scale: 0.9, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="card w-full max-w-md space-y-6 p-6 sm:p-8 shadow-2xl">
              <div className="flex justify-between items-center">
                <h3 className="text-2xl font-black text-lila-oscuro">
                  {editingUser ? 'Editar Usuario' : 'Nuevo Usuario'}
                </h3>
                <button onClick={() => { setIsModalOpen(false); setEditingUser(null); setNuevoUsuario({ username: '', password: '', rol: 'mozo' }); }}
                  className="p-2 hover:bg-gray-100 rounded-full">
                  <X size={24}/>
                </button>
              </div>
              <div className="space-y-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 ml-1">Usuario</label>
                  <input type="text" placeholder="Nombre de usuario"
                    className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-lila outline-none"
                    value={nuevoUsuario.username}
                    onChange={e => setNuevoUsuario({ ...nuevoUsuario, username: e.target.value })}/>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 ml-1">
                    Contraseña {editingUser && <span className="normal-case font-normal">(dejar vacío para no cambiar)</span>}
                  </label>
                  <input type="text" placeholder="Contraseña"
                    className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-lila outline-none font-mono"
                    value={nuevoUsuario.password}
                    onChange={e => setNuevoUsuario({ ...nuevoUsuario, password: e.target.value })}/>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 ml-1">Rol</label>
                  <select className="w-full border border-gray-300 rounded-xl p-3 focus:ring-2 focus:ring-lila outline-none bg-white"
                    value={nuevoUsuario.rol}
                    onChange={e => setNuevoUsuario({ ...nuevoUsuario, rol: e.target.value as any })}>
                    <option value="mozo">Mozo</option>
                    <option value="cajero">Cajero</option>
                    <option value="cocina">Cocina</option>
                    <option value="admin">Administrador</option>
                  </select>
                </div>
              </div>
              <div className="flex gap-4 pt-2">
                <button onClick={() => { setIsModalOpen(false); setEditingUser(null); setNuevoUsuario({ username: '', password: '', rol: 'mozo' }); }}
                  className="flex-1 btn-secondary py-4">Cancelar</button>
                <button onClick={handleSave} className="flex-1 btn-primary py-4 shadow-lg active:scale-95 transition-transform">
                  {editingUser ? 'Actualizar' : 'Guardar'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
