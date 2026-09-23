import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import ErrorBoundary from './ErrorBoundary.tsx';
import { registrarLog } from './api';
import './index.css';

// Errores de la app que no atrapó nadie → colección de logs. El mismo error
// repetido (ej. dentro de un intervalo) se registra una vez cada 30s.
const ultimosErrores = new Map<string, number>();
const registrarErrorPantalla = (mensaje: string, stack: string) => {
  const ahora = Date.now();
  if (ahora - (ultimosErrores.get(mensaje) || 0) < 30000) return;
  ultimosErrores.set(mensaje, ahora);
  registrarLog({ tipo: 'error', accion: 'ERROR_PANTALLA', mensaje, detalle: { stack: stack.slice(0, 3000), url: window.location.href } });
};
window.addEventListener('error', (e) => registrarErrorPantalla(String(e.message), String(e.error?.stack || `${e.filename}:${e.lineno}`)));
window.addEventListener('unhandledrejection', (e) => registrarErrorPantalla(String(e.reason?.message || e.reason), String(e.reason?.stack || '')));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
