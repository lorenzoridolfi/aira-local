import { defineConfig } from 'vitest/config';
import swc from 'unplugin-swc';

export default defineConfig({
  plugins: [
    swc.vite({
      module: { type: 'es6' },
    }),
  ],
  test: {
    globals: true,
    include: ['test/integration/**/*.spec.ts'],
    environment: 'node',
    testTimeout: 30000,
    // ⚠️ NÃO cabear `./test/integration/setup.ts` como `globalSetup` aqui. Ele só é
    // referenciado pelo `jest.integration.config.ts` legado e, ao ser importado,
    // arrasta `prisma/seed.ts` — que executa o próprio `main()` como efeito colateral
    // do import e falha com `P1011 TlsConnectionError` contra o Postgres local.
    // A suíte de integração depende de um banco JÁ migrado; no CI isso é um passo
    // explícito (`prisma migrate deploy`) no buildspec, não um efeito escondido em
    // config de teste.
    setupFiles: ['./test/integration/load-env.ts'],
    pool: 'forks',
    // ⚠️ Era `poolOptions: { forks: { singleFork: true } }`, opção REMOVIDA no Vitest 4
    // — o runner só emitia um aviso de deprecação e rodava os arquivos em paralelo.
    // O sintoma: `users/internal-users.spec.ts` passa sozinho (8/8) e falha no run
    // completo, porque as suítes disputam o mesmo banco de teste.
    // O guia de migração mapeia `singleFork` para `maxWorkers: 1, isolate: false`;
    // aqui fica só o `maxWorkers: 1` (a serialização, que era a intenção). Sem
    // `isolate: false` não se herda a ressalva do guia sobre módulos não serem mais
    // resetados entre arquivos.
    maxWorkers: 1,
  },
});
