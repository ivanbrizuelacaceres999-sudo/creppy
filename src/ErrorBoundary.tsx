import React from 'react';
import { registrarLog } from './api';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
}

// Sin esto, cualquier error de render (ej. el traductor del navegador
// modificando el DOM por fuera de React) desmontaba TODA la app y dejaba
// una pantalla en blanco sin ninguna forma de recuperarse.
//
// NOTA: el proyecto no tiene @types/react instalado, así que TypeScript no
// puede inferir props/state heredados de React.Component (quedan como
// "any" en tiempo de build real — Vite no tipa, así que esto no afecta el
// deploy). Se declaran acá explícitos para que este archivo compile limpio
// con tsc igual.
export default class ErrorBoundary extends React.Component<Props, State> {
  declare props: Props;
  declare state: State;

  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, info?: { componentStack?: string }) {
    console.error('Error de render atrapado por ErrorBoundary:', error);
    const e = error as any;
    registrarLog({
      tipo: 'error', accion: 'ERROR_PANTALLA', mensaje: String(e?.message || e),
      detalle: { stack: String(e?.stack || '').slice(0, 3000), componentes: String(info?.componentStack || '').slice(0, 2000), url: window.location.href },
    });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          minHeight: '100vh', display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center', gap: '16px',
          padding: '24px', textAlign: 'center', fontFamily: 'sans-serif',
        }}>
          <p style={{ fontSize: '18px', fontWeight: 700, color: '#4c1d95' }}>
            Algo salió mal al mostrar esta pantalla.
          </p>
          <p style={{ fontSize: '14px', color: '#6b7280' }}>
            Si el navegador está traduciendo la página, probá desactivar la traducción automática para este sitio.
          </p>
          <button
            onClick={() => window.location.reload()}
            style={{
              background: '#7c3aed', color: 'white', border: 'none',
              borderRadius: '12px', padding: '10px 20px', fontWeight: 700, cursor: 'pointer',
            }}
          >
            Recargar
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
