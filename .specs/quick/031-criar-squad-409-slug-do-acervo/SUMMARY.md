# 031 — resumo
- Arquivos: `apps/web/src/features/aira-squad/studio/lib/{criar-squad-v3,use-create-squad}.ts`
  + testes (`criar-squad-v3.test.ts`, `use-create-squad.test.tsx`, `create/*.test.tsx`).
- Verificação: vitest dos 5 arquivos 34/34; `tsc --noEmit` sem erros nos arquivos tocados.
  ESLint não instalado no `apps/web` — não rodou.
- Limite conhecido: slug arquivado (`squad-novo-N` arquivado) ainda gera um 409 tratado.
