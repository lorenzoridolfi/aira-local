#!/usr/bin/env node
/**
 * Libera as portas de dev e mata watchers órfãos antes de subir o `pnpm dev`.
 *
 * Por que existe: no Windows (e às vezes no Unix) quando um `turbo run dev` falha
 * ou é interrompido com Ctrl+C, os processos "netos" de watch (vite, uvicorn, nest,
 * tsx, astro, turbo) nem sempre morrem — ficam órfãos segurando as portas. A tentativa
 * seguinte então falha com "port already in use" e, como os tasks são `persistent`, o
 * turbo derruba todos os 7 e marca tudo como Failed. Este script limpa esse lixo.
 *
 * Best-effort: nunca lança; sempre sai 0 para o `&& turbo run dev` seguir.
 * Uso: node scripts/dev/clean-dev-ports.mjs
 */
import { execSync } from 'node:child_process';
import { platform } from 'node:os';

const isWindows = platform() === 'win32';
const SELF_PID = String(process.pid);

// Portas fixas de cada app em dev (ver os scripts `dev` de cada package).
const PORTS = [
  3000, // api-gateway (tsx watch)
  3001, // api-app (nest start --watch)
  3002, // api-auth (nest start --watch)
  5173, // web (vite)
  5803, // api-ai-squad (python -m app.main) — o api-ai-squad-old saiu do `pnpm dev`
  5811, // docs (astro)
  8000, // api-personas-sinteticas-quali (uvicorn)
];

// Watchers de dev, para o "pattern pass" (pega órfãos que não estão mais escutando,
// como o processo pai do reloader do uvicorn que respawna o filho).
const PROCESS_PATTERNS = [
  'nest start',
  'tsx watch',
  'vite --port',
  'astro dev',
  'scripts\\dev.mjs', // node scripts/dev.mjs (personas / ai-squad)
  'scripts/dev.mjs',
  'uvicorn',
  'turbo run dev',
];

function log(msg) {
  console.log(`[dev:clean] ${msg}`);
}

/** Executa um comando e devolve o stdout (string vazia em erro). */
function sh(cmd) {
  try {
    return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'], shell: true }).toString();
  } catch {
    return '';
  }
}

/** Mata a árvore de um PID, cross-platform. */
function killTree(pid) {
  if (!pid || pid === '0' || pid === SELF_PID) return;
  if (isWindows) {
    sh(`taskkill /F /T /PID ${pid}`);
  } else {
    // `kill -9 pid` sozinho não pega os filhos (ex.: o worker do uvicorn --reload,
    // que o supervisor respawna). `pkill -P` mata os filhos diretos antes do pai.
    // O pattern pass depois varre o que sobrar por linha de comando.
    sh(`pkill -9 -P ${pid} 2>/dev/null`);
    sh(`kill -9 ${pid} 2>/dev/null`);
  }
}

/** PIDs escutando nas portas de dev. */
function pidsOnPorts() {
  const found = new Map(); // pid -> Set(portas)
  const add = (pid, port) => {
    if (!pid || pid === '0') return;
    if (!found.has(pid)) found.set(pid, new Set());
    found.get(pid).add(port);
  };

  if (isWindows) {
    const out = sh('netstat -ano -p TCP');
    for (const line of out.split(/\r?\n/)) {
      if (!/LISTENING/i.test(line)) continue;
      const parts = line.trim().split(/\s+/); // proto local foreign state pid
      if (parts.length < 5) continue;
      const port = Number((parts[1].match(/:(\d+)$/) || [])[1]);
      if (PORTS.includes(port)) add(parts[4], port);
    }
    return found;
  }

  // Unix: lsof é nativo no macOS e comum no Linux.
  for (const port of PORTS) {
    const out = sh(`lsof -ti tcp:${port} -sTCP:LISTEN 2>/dev/null`);
    for (const pid of out.split(/\s+/).filter(Boolean)) add(pid, port);
  }

  // Fallback pra Linux sem lsof: `ss` (iproute2, quase sempre presente).
  if (found.size === 0) {
    const out = sh('ss -ltnpH 2>/dev/null'); // Listen TCP numeric process, sem header
    for (const line of out.split(/\r?\n/)) {
      // ex.: LISTEN 0 511 0.0.0.0:5173 0.0.0.0:* users:(("node",pid=1234,fd=20))
      const port = Number((line.match(/[:.](\d+)\s/) || [])[1]);
      if (!PORTS.includes(port)) continue;
      for (const m of line.matchAll(/pid=(\d+)/g)) add(m[1], port);
    }
  }

  return found;
}

/** PIDs de watchers de dev, por linha de comando. */
function pidsByPattern() {
  const pids = new Set();
  if (isWindows) {
    // wmic está sendo removido do Windows; usa PowerShell/CIM.
    const filter = PROCESS_PATTERNS.map((p) => p.replace(/\\/g, '\\\\')).join('|');
    const ps =
      `Get-CimInstance Win32_Process | ` +
      `Where-Object { $_.CommandLine -and $_.CommandLine -match '${filter}' } | ` +
      `ForEach-Object { $_.ProcessId }`;
    const out = sh(`powershell -NoProfile -NonInteractive -Command "${ps}"`);
    for (const pid of out.split(/\s+/).filter(Boolean)) pids.add(pid);
  } else {
    for (const pattern of PROCESS_PATTERNS) {
      const out = sh(`pgrep -f ${JSON.stringify(pattern)}`);
      for (const pid of out.split(/\s+/).filter(Boolean)) pids.add(pid);
    }
  }
  pids.delete(SELF_PID);
  return pids;
}

log(`liberando portas de dev (${PORTS.join(', ')})...`);

const onPorts = pidsOnPorts();
if (onPorts.size === 0) {
  log('nenhuma porta de dev ocupada.');
} else {
  for (const [pid, ports] of onPorts) {
    log(`matando PID ${pid} (porta ${[...ports].join(', ')})`);
    killTree(pid);
  }
}

const byPattern = pidsByPattern();
if (byPattern.size > 0) {
  log(`matando ${byPattern.size} watcher(s) de dev remanescente(s)...`);
  for (const pid of byPattern) killTree(pid);
}

log('limpeza concluída.');
process.exit(0);
