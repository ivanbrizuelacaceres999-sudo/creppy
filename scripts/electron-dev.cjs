// scripts/electron-dev.cjs
// Orquestador de desarrollo para Electron + Express + Vite
// Funciona en Windows, Mac y Linux sin problemas de shell.
//
// Uso: node scripts/electron-dev.cjs

const { spawn } = require('child_process');
const http      = require('http');
const path      = require('path');

const ROOT = path.join(__dirname, '..');
const isWin = process.platform === 'win32';
const npm   = isWin ? 'pnpm.cmd' : 'pnpm';

// ── Colores para la consola ──────────────────────────────────
const C = {
  reset:  '\x1b[0m',
  blue:   '\x1b[34m',
  green:  '\x1b[32m',
  yellow: '\x1b[33m',
  red:    '\x1b[31m',
};

function tag(label, color) {
  return `${color}[${label}]${C.reset}`;
}

// ── Lanzar proceso hijo con prefijo en consola ───────────────
function launch(label, color, cmd, args, env = {}) {
  const proc = spawn(cmd, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: true,
  });
  const prefix = tag(label, color);
  proc.stdout.on('data', d => process.stdout.write(`${prefix} ${d}`));
  proc.stderr.on('data', d => process.stderr.write(`${prefix} ${d}`));
  proc.on('exit', code => {
    if (code !== 0 && code !== null) {
      console.log(`${prefix} salió con código ${code}`);
    }
  });
  return proc;
}

// ── Esperar a que un servidor HTTP responda ──────────────────
function waitFor(url, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      http.get(url, res => { res.resume(); resolve(); })
        .on('error', () => {
          if (Date.now() - start > timeoutMs) {
            reject(new Error(`Timeout esperando ${url}`));
          } else {
            setTimeout(check, 500);
          }
        });
    };
    check();
  });
}

// ── Main ─────────────────────────────────────────────────────
async function main() {
  console.log(`\n${tag('dev', C.yellow)} Iniciando Creppy en modo desarrollo...\n`);

  // 1. Backend Express en :3000
  const backend = launch('backend', C.blue, npm, ['run', 'dev']);

  // 2. Vite en :5173
  const vite = launch('vite', C.green, npm, ['run', 'vite']);

  // 3. Esperar ambos
  console.log(`${tag('dev', C.yellow)} Esperando backend (:3000) y Vite (:5173)...`);
  try {
    await Promise.all([
      waitFor('http://localhost:3000'),
      waitFor('http://localhost:5173'),
    ]);
  } catch (err) {
    console.error(`${tag('dev', C.red)} ${err.message}`);
    backend.kill();
    vite.kill();
    process.exit(1);
  }

  console.log(`${tag('dev', C.yellow)} Ambos listos → abriendo Electron\n`);

  // 4. Electron
  const electron = launch('electron', C.yellow, 'npx', ['electron', '.']);

  // ── Cleanup al cerrar ──────────────────────────────────────
  const cleanup = () => {
    backend.kill();
    vite.kill();
    electron.kill();
    process.exit(0);
  };

  process.on('SIGINT',  cleanup);
  process.on('SIGTERM', cleanup);
  electron.on('exit', cleanup);
}

main();
