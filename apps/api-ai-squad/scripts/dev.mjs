// `pnpm dev` do api-ai-squad: ocupa a porta 5803 do api-ai-squad-old, que fica FORA do
// `pnpm dev` da raiz (`--filter=!api-ai-squad-old`) — os dois na mesma porta colidiriam.
// Ambiente: ver local-env.mjs.
import { spawn } from 'node:child_process';
import { appRoot, buildLocalEnv, syncVenv } from './local-env.mjs';

const env = buildLocalEnv();
const uv = syncVenv();

// `--reload` (só em dev): sem ele o processo segue servindo o código de quando subiu, e uma
// rota nova ou renomeada responde 404 até reiniciar o `pnpm dev` inteiro. `create_app()` sem
// argumentos lê o Settings do ambiente — é o mesmo que `python -m app.main` faz.
// `forwarded-allow-ips` vai por env: no Windows o launcher do uvicorn expande um `*` no argv
// como glob (vira a lista de arquivos do cwd → "Got unexpected extra arguments").
const args = [
  'run', 'uvicorn', 'app.main:create_app', '--factory',
  '--reload', '--reload-dir', 'app',
  '--host', '0.0.0.0', '--port', env.API_PORT,
  '--proxy-headers',
];
const child = spawn(uv, args, {
  cwd: appRoot,
  env: { ...env, FORWARDED_ALLOW_IPS: '*' },
  stdio: 'inherit',
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('exit', (code, signal) => process.exit(signal ? 1 : (code ?? 0)));
