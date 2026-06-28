import React, { useState, useEffect, useCallback } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Smartphone, Wifi, Globe, Info, RefreshCw, CheckCircle, Copy } from 'lucide-react';
import { api, socket } from '../api';

interface NetworkIP {
  name: string;
  address: string;
}

export default function AccesoMovil() {
  const [ips, setIps]           = useState<NetworkIP[]>([]);
  const [port, setPort]         = useState<number>(3000);
  const [selected, setSelected] = useState<string>('');
  const [loading, setLoading]   = useState(true);
  const [copied, setCopied]     = useState(false);

  const fetchNetwork = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getNetworkInfo();
      const newIps: NetworkIP[] = data.ips || [];
      setIps(newIps);
      setPort(data.port || 3000);
      // Auto-seleccionar la IP WiFi (wlan/en0/Wi-Fi); si no hay, tomar la primera
      const wifiIP = newIps.find(i => /wlan|wi-fi|en0|wlp|wlo/i.test(i.name)) || newIps[0];
      if (wifiIP) setSelected(wifiIP.address);
    } catch (err) {
      console.error('Error fetching network info:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNetwork();
    // Re-chequear cada 30s por si el router reasigna la IP
    const interval = setInterval(fetchNetwork, 30_000);
    // El servidor puede emitir 'red-actualizada' si detecta un cambio
    socket.on('red-actualizada', fetchNetwork);
    return () => {
      clearInterval(interval);
      socket.off('red-actualizada', fetchNetwork);
    };
  }, [fetchNetwork]);

  const accessUrl = selected ? `http://${selected}:${port}` : '';

  const handleCopy = async () => {
    if (!accessUrl) return;
    try {
      await navigator.clipboard.writeText(accessUrl);
    } catch {
      const el = document.createElement('textarea');
      el.value = accessUrl;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8">

      {/* Título */}
      <div className="text-center space-y-2">
        <h2 className="text-3xl font-black text-gray-800 flex items-center justify-center gap-3">
          <Smartphone className="text-lila" size={32} /> Acceso desde Celulares
        </h2>
        <p className="text-gray-500 font-medium">
          Escaneá el código QR para que los mozos tomen pedidos desde sus dispositivos
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-start">

        {/* ── QR + URL ─────────────────────────────── */}
        <div className="card p-8 flex flex-col items-center space-y-6 shadow-xl border-2 border-lila/10">

          {/* QR */}
          {loading ? (
            <div className="w-60 h-60 flex items-center justify-center bg-gray-50 rounded-3xl border border-gray-100">
              <RefreshCw size={40} className="text-lila animate-spin" />
            </div>
          ) : accessUrl ? (
            <div className="bg-white p-4 rounded-3xl shadow-inner border border-gray-100">
              <QRCodeSVG value={accessUrl} size={224} level="H" includeMargin={true} />
            </div>
          ) : (
            <div className="w-60 h-60 flex flex-col items-center justify-center bg-red-50 rounded-3xl border border-red-100 gap-3 text-center p-6">
              <Wifi size={40} className="text-red-400" />
              <p className="text-sm font-bold text-red-600">
                No se detectó ninguna IP de red.<br />Revisá la conexión WiFi de esta PC.
              </p>
            </div>
          )}

          {/* URL + copiar */}
          <div className="w-full space-y-2">
            <p className="text-xs font-black text-gray-400 uppercase tracking-widest text-center">URL de Acceso</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 bg-gray-100 px-4 py-2 rounded-xl text-lila-oscuro font-bold break-all text-sm">
                {accessUrl || '—'}
              </code>
              <button
                onClick={handleCopy}
                disabled={!accessUrl}
                title="Copiar URL"
                className="p-2 rounded-xl bg-lila-suave text-lila hover:bg-lila hover:text-white transition-all active:scale-95 disabled:opacity-40 shrink-0"
              >
                {copied ? <CheckCircle size={18} /> : <Copy size={18} />}
              </button>
            </div>
          </div>

          {/* Botón refrescar */}
          <button
            onClick={fetchNetwork}
            disabled={loading}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-100 text-gray-600 hover:bg-lila-suave hover:text-lila font-bold text-sm transition-all active:scale-95 disabled:opacity-50"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            Actualizar IP
          </button>
        </div>

        {/* ── Panel derecho ─────────────────────────── */}
        <div className="space-y-5">

          {/* Selector si hay más de una IP */}
          {ips.length > 0 && (
            <div className="card p-5 bg-lila/5 border-lila/20">
              <h3 className="font-bold text-lila-oscuro flex items-center gap-2 mb-3">
                <Globe size={18} /> Interfaces Detectadas
              </h3>
              <div className="space-y-2">
                {ips.map(ip => (
                  <button
                    key={ip.address}
                    onClick={() => setSelected(ip.address)}
                    className={`w-full flex items-center justify-between p-3 rounded-xl border-2 text-sm font-bold transition-all ${
                      selected === ip.address
                        ? 'border-lila bg-lila text-white'
                        : 'border-gray-200 bg-white text-gray-700 hover:border-lila/50'
                    }`}
                  >
                    <span className="font-mono">{ip.address}:{port}</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full ${
                      selected === ip.address
                        ? 'bg-white/20 text-white'
                        : 'bg-gray-100 text-gray-400'
                    }`}>
                      {ip.name}
                    </span>
                  </button>
                ))}
              </div>
              <p className="text-xs text-gray-400 font-medium mt-3">
                Seleccioná la IP de la red WiFi donde están los celulares.
              </p>
            </div>
          )}

          {/* Requisitos */}
          <div className="card p-6 bg-lila/5 border-lila/20">
            <h3 className="font-bold text-lila-oscuro flex items-center gap-2 mb-4">
              <Wifi size={20} /> Requisitos
            </h3>
            <ul className="space-y-3 text-sm text-gray-600 font-medium">
              <li className="flex items-start gap-2">
                <div className="w-5 h-5 rounded-full bg-lila text-white flex items-center justify-center text-[10px] mt-0.5 shrink-0">1</div>
                Los celulares deben estar en la misma red Wi-Fi que esta PC.
              </li>
              <li className="flex items-start gap-2">
                <div className="w-5 h-5 rounded-full bg-lila text-white flex items-center justify-center text-[10px] mt-0.5 shrink-0">2</div>
                El firewall debe permitir conexiones entrantes en el puerto {port}.
              </li>
              <li className="flex items-start gap-2">
                <div className="w-5 h-5 rounded-full bg-lila text-white flex items-center justify-center text-[10px] mt-0.5 shrink-0">3</div>
                La IP se actualiza automáticamente cada 30 segundos si el router reasigna una nueva.
              </li>
            </ul>
          </div>

          {/* Info manual */}
          <div className="card p-5 bg-blue-50 border-blue-100">
            <div className="flex items-start gap-3">
              <Info size={18} className="text-blue-500 shrink-0 mt-0.5" />
              <div className="text-sm text-blue-700 space-y-1">
                <p className="font-bold">Si el QR no funciona</p>
                <p className="leading-relaxed">
                  Ingresá la URL manualmente en el navegador del celular. Usá <strong>http://</strong> (no https).
                </p>
                {accessUrl && (
                  <code className="block mt-2 bg-white/60 px-3 py-1.5 rounded-lg font-mono text-blue-800 font-bold text-xs">
                    {accessUrl}
                  </code>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Tip */}
      <div className="card p-5 bg-amarillo/10 border-amarillo/20 text-center">
        <p className="text-sm font-bold text-lila-oscuro">
          💡 Tip: Podés imprimir este QR y pegarlo en un lugar visible para el personal.
        </p>
      </div>
    </div>
  );
}
