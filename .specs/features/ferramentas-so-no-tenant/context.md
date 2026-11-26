# Ferramentas só no tenant — Decisões do usuário

**Data:** 2026-09-30

| ID | Pergunta | Decisão |
|---|---|---|
| **D-1** | O que fazer com `plans.feature_flags`? | **Dropar a coluna** (migration Prisma). Sem volta: o dado sai do banco. |
| **D-2** | O plano continua como teto do tenant e dos usuários? | **Não.** Todo teto sai: some o `TOOL_NOT_IN_PLAN`, e trocar o plano do cliente não mexe mais em ferramentas. O painel de tools do cliente e a matriz do membro listam todas as ferramentas. |
| **D-3** | Quem decide o menu do sidebar? | **Só o tenant** (`tenants.tools_enabled` do cliente em contexto). A ferramenta do usuário não entra. Substitui o plano da regra de 25/09 (`sidebar-menus-so-pelo-plano`). |
| **D-4** | E as rotas acessadas por URL? | **Mesmo critério do sidebar.** Os guards de ÁREA passam a ler a ferramenta do tenant. |

## Decisões derivadas (do agente, a validar na revisão da spec)

| ID | Decisão | Por quê |
|---|---|---|
| **D-5** | Os guards de AÇÃO dentro de Personas/Quali (`/personas/new`, `/quali/setup`…, que hoje redirecionam para o modo leitura) **continuam** pela ferramenta do usuário. | É o modo leitura de `personas-somente-leitura-tool-do-usuario` (PRO-01): a área abre pelo contexto do cliente, e a ferramenta pessoal decide se o usuário cria. D-4 fala da área, não das ações. |
| **D-6** | A rota de Espaços passa a seguir a ferramenta `ai_squad` do tenant, a mesma que o card **Espaços** do sidebar já segue (SPP-09). | D-4 pede menu e rota com o mesmo critério. Hoje a rota segue `workspaces` do usuário, e o menu segue `ai_squad`. |
| **D-7** | `tools_enabled` NULL ou chave ausente no tenant = ferramenta **ligada**. | Essa já é a regra do backend e do `resolveToolsEnabled` do front. Cliente novo nasce com NULL e vê tudo. Antes, cliente sem plano não via nada (`TETO_ZERO`), mas agora o plano não carrega ferramenta. |
| **D-8** | As flags do usuário gravadas deixam de ser capadas na leitura (sem `aplicarTeto`/`fixarNoPlano`). O `mjv-*` com cliente usa as flags da própria atribuição. | Sem plano como teto (D-2), e o tenant não pode influenciar as ferramentas dos usuários (pedido). |

## Emenda (30/09/2026, validação no UAT)

**D-6 revista:** o card **Espaços** e a rota `/workspaces/*` seguem a ferramenta **`workspaces`** do tenant, não `ai_squad`. Motivo: no cliente *UAT Cliente Teste* (`workspaces: true`, `ai_squad: false`), o mjv-admin ligou Espaços e o menu não apareceu. "Novo chat" e o grupo AI Squads continuam em `ai_squad`.
