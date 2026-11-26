import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { execSync, spawn } from 'child_process';
import { createHash } from 'crypto';
import { platform } from 'os';

const isWindows = platform() === 'win32';
const root = join(import.meta.dirname, '..');

// Layout achatado (protótipo Crew Engine): módulos direto na raiz (main.py, config.py,
// engine/, routes/, llm/), deps em requirements.txt (sem pyproject/pacote), venv em .venv.
export const venvDir = join(root, '.venv');
export const binDir = isWindows ? join(venvDir, 'Scripts') : join(venvDir, 'bin');
export const python = join(binDir, isWindows ? 'python.exe' : 'python');
export const pip = join(binDir, isWindows ? 'pip.exe' : 'pip');
export const uvicorn = join(binDir, isWindows ? 'uvicorn.exe' : 'uvicorn');
export const alembic = join(binDir, isWindows ? 'alembic.exe' : 'alembic');

// O serviço exige 3.13. Não é preferência: em 3.14 o `pip install` morre compilando
// `pydantic-core` do zero (nenhuma wheel publicada), 131 linhas de erro de Rust abaixo do
// comando que o operador rodou. O `.python-version` deste diretório é o que faz gerenciador
// de versão (pyenv/asdf) selecionar o 3.13 automaticamente aqui dentro.
const REQUIRED_MINOR = '3.13';

/** Versão `maior.menor` que um executável reporta, ou null se ele não responde. */
function pythonMinor(cmd) {
  try {
    const out = execSync(`${cmd} --version`, { stdio: 'pipe' }).toString();
    return out.match(/Python (\d+\.\d+)\.\d+/)?.[1] ?? null;
  } catch {
    // Inclui o caso do shim do pyenv: `python3.13` existe no PATH mas sai 127 quando
    // 3.13 não é a versão ativa.
    return null;
  }
}

export function findSystemPython() {
  const candidates = isWindows ? ['python3.13', 'python3', 'python'] : ['python3.13', 'python3'];
  const encontrados = [];
  for (const cmd of candidates) {
    const minor = pythonMinor(cmd);
    if (minor === REQUIRED_MINOR) return cmd;
    if (minor) encontrados.push(`${cmd} = ${minor}`);
  }
  // Falha ALTO em vez de criar um venv na versão errada: o venv errado só quebra páginas
  // depois, na compilação de uma dependência, e o erro não aponta para a causa.
  throw new Error(
    `Python ${REQUIRED_MINOR} não encontrado.` +
      (encontrados.length ? ` No PATH: ${encontrados.join(', ')}.` : '') +
      `\n  O serviço não instala em outra versão (pydantic-core não publica wheel).` +
      `\n  Com pyenv:  pyenv install ${REQUIRED_MINOR}.12  (o .python-version daqui faz o resto)`
  );
}

// Selo do que está instalado no venv: hash do CONTEÚDO dos arquivos de requisitos.
// Sem ele não há como saber se o venv existente corresponde aos requisitos do disco.
const STAMP_FILE = join(venvDir, '.requirements.sha256');

/**
 * Arquivo que o pip recebe. `requirements-dev.txt` começa com `-r requirements.txt`,
 * então UM install cobre os dois — e é o único que traz pytest/pytest-asyncio/pytest-cov.
 * Até 2026-07-30 este arquivo não era lido por NADA (nem aqui, nem no Dockerfile, nem em
 * CI), então `pnpm test` em máquina limpa criava um venv sem pytest.
 */
function requirementsFile() {
  return existsSync(join(root, 'requirements-dev.txt'))
    ? 'requirements-dev.txt'
    : 'requirements.txt';
}

function requirementsHash() {
  const hash = createHash('sha256');
  // Os dois arquivos entram no hash: mudar requirements.txt também exige reinstalar,
  // e o `-r` faz o conteúdo dele valer para o install de dev.
  for (const name of ['requirements.txt', 'requirements-dev.txt']) {
    const path = join(root, name);
    if (existsSync(path)) hash.update(readFileSync(path));
  }
  return hash.digest('hex');
}

/**
 * Venv criado pelo `uv venv` (o `pyvenv.cfg` traz `uv = ...`) NÃO tem pip: chamar
 * `.venv/bin/pip` sai 127 e derruba o `pnpm dev` inteiro. Instala o pip pelo
 * `ensurepip` da própria stdlib antes de usar — e sempre via `python -m pip`, que não
 * depende do script `bin/pip` existir.
 */
function ensurePip() {
  try {
    execSync(`"${python}" -m pip --version`, { cwd: root, stdio: 'pipe' });
  } catch {
    console.log('pip ausente no .venv (venv criado pelo uv?) — instalando via ensurepip...');
    execSync(`"${python}" -m ensurepip --upgrade`, { cwd: root, stdio: 'inherit' });
  }
}

function installRequirements() {
  const file = requirementsFile();
  console.log(`Instalando dependências de ${file}...`);
  ensurePip();
  execSync(`"${python}" -m pip install -q --upgrade pip`, { cwd: root, stdio: 'inherit', shell: true });
  execSync(`"${python}" -m pip install -q -r ${file}`, { cwd: root, stdio: 'inherit', shell: true });
  writeFileSync(STAMP_FILE, requirementsHash());
}

export function ensureVenv() {
  if (!existsSync(python)) {
    const sysPython = findSystemPython();
    console.log(`Creating venv with ${sysPython}...`);
    execSync(`${sysPython} -m venv .venv`, { cwd: root, stdio: 'inherit' });
    installRequirements();
    return;
  }

  // Venv já existe. O early-return que vivia aqui (`if (existsSync(python)) return`) fazia
  // com que dependência NOVA nunca chegasse a quem já tinha `.venv` — e o sintoma aparecia
  // longe da causa (ex.: `pytest: error: unrecognized arguments: --cov`). Compara o selo:
  // requisitos iguais → nada a fazer e nenhuma saída; diferentes → reinstala.
  const stamp = existsSync(STAMP_FILE) ? readFileSync(STAMP_FILE, 'utf8').trim() : null;
  if (stamp === requirementsHash()) return;

  console.log('Requisitos mudaram desde a criação do .venv — reinstalando...');
  installRequirements();
}

export function runInVenv(bin, args, opts = {}) {
  const proc = spawn(bin, args, { cwd: root, stdio: 'inherit', ...opts });
  proc.on('exit', (code) => process.exit(code ?? 1));
  return proc;
}
