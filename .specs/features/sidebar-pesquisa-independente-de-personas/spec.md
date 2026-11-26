# Sidebar: Pesquisa independente de Personas

**Pedido (01/10/2026):** no drill-in do cliente (`/settings/tenant/:id`), quando o
mjv-admin desliga a ferramenta Persona e a Pesquisa segue ligada, o sidebar mostra
o menu da Pesquisa — e vice-versa. Com as duas desligadas, o grupo "Personas
Sintéticas" some.

**Escopo:** Medium — design inline, tarefas implícitas.

## Decisões (usuário, 01/10/2026)

- **D-1 — menu E rota.** Cada item segue a sua ferramenta do TENANT, no menu e no
  guard de área (padrão "some e barra a rota" de Espaços/AI Squads):
  `personas_sinteticas` → `/personas/*`; `pesquisa_quali` → `/quali/*`.
- **D-2 — Pesquisa sem Persona cria normalmente.** A Persona do tenant desligada
  não entra nas ações da Quali: elas seguem nas flags do usuário
  (`useCanUseFeature`), como hoje.

Supera, para o menu e a rota, o "Quali desligada desabilita botões e nada some"
(`RECURSO_META.aoDesligar`): os botões de pesquisa fora de `/quali` (ex. na área
de Personas) seguem desabilitados.

## Requisitos

| ID | Requisito |
|---|---|
| SPQ-01 | A sessão (`tenantTools`) traz `pesquisa_quali` do `tools_enabled` do tenant — ausente/NULL = ligada; cliente inexistente = desligada. Não depende de `personas_sinteticas`. |
| SPQ-02 | Sidebar: "Minhas Personas" segue `personas_sinteticas` do tenant; "Pesquisas Quali" segue `pesquisa_quali` do tenant. |
| SPQ-03 | O grupo "Personas Sintéticas" (rótulo incluído) some quando as duas estão desligadas. |
| SPQ-04 | `/personas/*` barrada pela Persona do tenant; `/quali/*` barrada pela Pesquisa do tenant (toast + redirect). |
| SPQ-05 | Web: chave ausente num `tenantTools` presente vale ligada (backend anterior ao SPQ-01 não esconde a Quali). |

## Arquivos

- api-app: `resolve-user-feature-flags.ts` (+ tipo da sessão), `verify-credentials.use-case.ts`
- api-auth: `app-provision.port.ts` (`TenantTools`)
- web: `AuthProvider.tsx` (`TenantToolKey`, `useTenantTool`), `AppSidebarMVP.tsx`, `App.tsx`, `copy` do toast

## Verificação

Testes unitários de cada ponto + validação no browser em
`/settings/tenant/dcd8469b-…` alternando os dois toggles.
