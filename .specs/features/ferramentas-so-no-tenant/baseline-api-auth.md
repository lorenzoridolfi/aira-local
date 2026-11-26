# Baseline — api-auth (T11)

Base: `1566db69`, Node v24.15.0, 2026-09-30.

## Antes das mudanças

| Comando | Resultado |
|---|---|
| `pnpm test` (`apps/api-auth`) | 22 arquivos, 205 testes, **0 falhas** |
| `pnpm typecheck` (`apps/api-auth`) | **0 erros** de `tsc` |

Falhas pré-existentes: nenhuma.

## Depois da T11

| Comando | Resultado |
|---|---|
| `pnpm test` | 22 arquivos, 206 testes (+1: `tenantTools` no login Google), **0 falhas** |
| `pnpm typecheck` | **0 erros** |

Conjunto de falhas: igual ao baseline (vazio). `grep -rn planTools apps/api-auth/src` = 0.
