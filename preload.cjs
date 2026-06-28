// ─────────────────────────────────────────────────────────────
//  Preload — corre en el proceso renderer ANTES de la app web.
//  Expone solo lo necesario al renderer vía contextBridge.
// ─────────────────────────────────────────────────────────────

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  /**
   * Imprime un string HTML directamente en la impresora térmica
   * (silent printing — sin diálogo del navegador).
   *
   * El componente Mesas / Delivery / Retiros llama esto cuando detecta
   * que estamos en Electron:
   *
   *   if (window.electronAPI?.imprimirHTMLDirecto) {
   *     await window.electronAPI.imprimirHTMLDirecto(html);
   *   }
   */
  imprimirHTMLDirecto: (html) => ipcRenderer.invoke('imprimir-html-directo', html),

  /** Devuelve la lista de impresoras del sistema. */
  listarImpresoras: () => ipcRenderer.invoke('listar-impresoras'),

  /** Devuelve el nombre de la impresora configurada (o null si es default). */
  impresoraActual: () => ipcRenderer.invoke('impresora-actual'),

  /** Flag útil para detectar si estamos en Electron. */
  isElectron: true,
});
