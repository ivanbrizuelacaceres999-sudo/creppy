// ─────────────────────────────────────────────────────────────
//  Creppy - Electron Main Process
//  ────────────────────────────────────────────────────────────
//  Crea una BrowserWindow y expone, vía preload.js + contextBridge,
//  el método window.electronAPI.imprimirHTMLDirecto(html) que
//  imprime SIN mostrar el diálogo del navegador (silent printing).
//
//  Si IMPRESORA_NOMBRE está vacío, se usa la impresora por defecto
//  del sistema. Para forzar una impresora térmica específica, editar
//  la constante o pasarla por variable de entorno.
//
//  Scripts esperados en package.json:
//    "electron":        "electron .",
//    "electron:dev":    "concurrently \"npm run dev\" \"wait-on http://localhost:5173 && electron .\""
// ─────────────────────────────────────────────────────────────

const { app, BrowserWindow, ipcMain, Menu, shell } = require('electron');
const path   = require('path');
const url    = require('url');
const http   = require('http');

// ── Config impresión ─────────────────────────────────────────
const IMPRESORA_NOMBRE = process.env.CREPPY_IMPRESORA || '';
const PAPER_WIDTH      = 80; // mm

// ── URL de la app ────────────────────────────────────────────
// En producción, server.ts sirve el build de React (dist/) como estáticos
// en el mismo puerto que la API (3000, su default — ver server.ts:42) — no
// hay un puerto 3001 separado. Antes esto apuntaba a :3001, que nadie
// escuchaba nunca: la ventana cargaba una URL muerta y quedaba en blanco.
const isDev = !app.isPackaged;
const APP_URL = isDev
  ? 'http://localhost:5173'
  : 'http://localhost:3000';

// ── Backend integrado ─────────────────────────────────────────
let serverProcess = null;

function waitForServer(serverUrl, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      http.get(serverUrl, res => { res.resume(); resolve(); })
        .on('error', () => {
          if (Date.now() - start > timeoutMs) reject(new Error('Backend timeout'));
          else setTimeout(check, 400);
        });
    };
    check();
  });
}

async function startBackend() {
  const { fork } = require('child_process');
  const serverPath = path.join(__dirname, 'server.bundle.cjs');
  serverProcess = fork(serverPath, [], {
    execPath: process.execPath,
    env: { ...process.env, NODE_ENV: 'production', ELECTRON_RUN_AS_NODE: '1' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  serverProcess.stdout?.on('data', d => console.log('[server]', d.toString().trim()));
  serverProcess.stderr?.on('data', d => console.error('[server]', d.toString().trim()));
  serverProcess.on('error', err => console.error('[server] error:', err));
  // Esta PC es el servidor y el puesto de impresión: las comandas que
  // mandan los mozos (sin impresora propia) llegan acá y se imprimen sin
  // diálogo, sin depender de que haya una sesión abierta en la ventana.
  serverProcess.on('message', (msg) => {
    if (msg && msg.tipo === 'imprimir-comanda' && typeof msg.html === 'string') {
      imprimirHTMLSilencioso(msg.html).catch(err => console.error('❌ Comanda remota:', err));
    }
  });
  await waitForServer('http://localhost:3000');
}

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width:  1400,
    height: 900,
    minWidth:  1024,
    minHeight: 600,
    title: 'Creppy - Gestión de Restaurante',
    backgroundColor: '#faf6ff',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  // Quitar el menú nativo (Archivo / Editar / etc.)
  Menu.setApplicationMenu(null);

  mainWindow.loadURL(APP_URL);

  // Abrir devtools siempre para ver errores
  mainWindow.webContents.openDevTools({ mode: 'detach' });

  // Abrir links externos en el navegador del sistema
  mainWindow.webContents.setWindowOpenHandler(({ url: linkUrl }) => {
    shell.openExternal(linkUrl);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

// ─────────────────────────────────────────────────────────────
//  Silent printing handler
//  El renderer llama a window.electronAPI.imprimirHTMLDirecto(html)
//  que invoca el canal IPC 'imprimir-html-directo'.
//  Acá creamos una BrowserWindow oculta, cargamos el HTML, y
//  disparamos webContents.print({ silent: true }).
// ─────────────────────────────────────────────────────────────
function imprimirHTMLSilencioso(html) {
  return new Promise((resolve) => {

    // ── Inyectar CSS directamente en el HTML ANTES de cargarlo ──
    // @page { size: auto } le dice al motor de impresión de Chromium
    // que ajuste la altura de página al contenido automáticamente.
    // Esto es más confiable que pasar pageSize en JS, que Electron
    // puede ignorar para la altura.
    const injectCss = `<style>
      @page { size: ${PAPER_WIDTH}mm auto; margin: 0; }
      html {
        zoom: 0.88 !important;
      }
      html, body {
        height: auto !important;
        min-height: 0 !important;
        overflow: visible !important;
        width: ${PAPER_WIDTH}mm !important;
        margin: 0 !important;
        box-sizing: border-box !important;
        padding-left: 4mm !important;
        padding-right: 1mm !important;
        font-size: 11px !important;
      }
    </style>`;

    // En producción el logo se sirve desde http://localhost:3000/logo.png
    const htmlSrc = !isDev
      ? html.replace(/src="\/logo\.png"/g, 'src="http://localhost:3000/logo.png"')
      : html;

    const htmlFixed = htmlSrc.includes('</head>')
      ? htmlSrc.replace('</head>', injectCss + '</head>')
      : injectCss + htmlSrc;

    // ── OPCIÓN A: ventana oculta ──────────────────────────────
    const printWin = new BrowserWindow({
      show: false,
      width: Math.round(PAPER_WIDTH * 96 / 25.4) + 20,
      height: 1200, // alto suficiente para que el layout se renderice completo antes de medir
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        javascript: true,
      },
    });

    // ── OPCIÓN B: visible off-screen (descomentar si A da blank) ─
    // const printWin = new BrowserWindow({
    //   show: true, x: -2000, y: 0, frame: false, skipTaskbar: true,
    //   width: Math.round(PAPER_WIDTH * 96 / 25.4) + 20, height: 800,
    //   webPreferences: { nodeIntegration: false, contextIsolation: true, javascript: true },
    // });

    // 'did-finish-load' puede dispararse más de una vez para una misma
    // navegación a una URL data: (ej. si Chromium hace un commit interno
    // extra) — sin este flag, doPrint() corría dos veces y salían dos
    // tickets impresos por un solo click.
    let impreso = false;
    const doPrint = async () => {
      if (impreso) return;
      impreso = true;

      // Igual que el sistema anterior: no pasamos pageSize.
      // La impresora térmica usa su propio driver para cortar el papel.
      // Solo esperamos que el contenido renderice antes de imprimir.
      await new Promise(r => setTimeout(r, 800));

      const printOptions = {
        silent:          true,
        printBackground: true,
        ...(IMPRESORA_NOMBRE ? { deviceName: IMPRESORA_NOMBRE } : {}),
        margins: { marginType: 'none' },
        copies: 1,
      };

      console.log('🖨️  Enviando a impresora:', JSON.stringify(printOptions));
      try {
        printWin.webContents.print(printOptions, (success, err) => {
          console.log('🖨️  Resultado:', success, '| Error:', err);
          if (!success) console.error('❌ Impresión fallida:', err);
          printWin.close();
          resolve({ success, errorType: err || null });
        });
      } catch (ex) {
        console.error('❌ EXCEPCION al imprimir:', ex);
        printWin.close();
        resolve({ success: false, errorType: String(ex) });
      }
    };

    printWin.webContents.on('did-finish-load', doPrint);
    printWin.webContents.on('did-fail-load', (_e, code, desc) => {
      console.error('❌ Print window fail-load:', code, desc);
      printWin.close();
      resolve({ success: false, errorType: desc });
    });

    const encoded = Buffer.from(htmlFixed, 'utf-8').toString('base64');
    printWin.loadURL(`data:text/html;base64,${encoded}`);
  });
}

ipcMain.handle('imprimir-html-directo', (_event, html) => imprimirHTMLSilencioso(html));

// ── Listar impresoras (útil para configurar) ────────────────
ipcMain.handle('listar-impresoras', async () => {
  if (!mainWindow) return [];
  try {
    // En Electron 28+ es async getPrintersAsync()
    if (typeof mainWindow.webContents.getPrintersAsync === 'function') {
      return await mainWindow.webContents.getPrintersAsync();
    }
    // Fallback antiguo
    return mainWindow.webContents.getPrinters();
  } catch (err) {
    console.error('❌ listar-impresoras:', err);
    return [];
  }
});

// ── Obtener impresora configurada actualmente ───────────────
ipcMain.handle('impresora-actual', () => IMPRESORA_NOMBRE || null);

// ─────────────────────────────────────────────────────────────
//  Lifecycle
// ─────────────────────────────────────────────────────────────
app.whenReady().then(async () => {
  // En producción: arrancar el backend Express antes de mostrar la ventana
  if (!isDev) {
    try {
      console.log('[main] Iniciando backend...');
      await startBackend();
      console.log('[main] Backend listo en :3000');
    } catch (err) {
      console.error('[main] No se pudo iniciar el backend:', err);
    }
  }

  createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

app.on('before-quit', () => {
  if (serverProcess) {
    serverProcess.kill();
    serverProcess = null;
  }
});
