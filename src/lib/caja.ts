import { useEffect, useState } from 'react';
import { api, socket } from '../api';

export const MENSAJE_CAJA_CERRADA = 'La caja está cerrada. Abrila en Caja antes de cobrar.';

// Estado de la caja del local, para deshabilitar "Cobrar" en pantalla.
// null = todavía consultando. Se refresca cuando el server avisa cambios
// de caja y al volver a la ventana.
export function useCajaAbierta(local: string, activo = true): boolean | null {
  const [abierta, setAbierta] = useState<boolean | null>(null);

  useEffect(() => {
    if (!activo) return;
    let vigente = true;
    const cargar = () => { api.cajaAbierta(local).then(a => { if (vigente) setAbierta(a); }); };
    cargar();
    socket.on('caja-actualizada', cargar);
    window.addEventListener('focus', cargar);
    return () => {
      vigente = false;
      socket.off('caja-actualizada', cargar);
      window.removeEventListener('focus', cargar);
    };
  }, [local, activo]);

  return abierta;
}
