# Porte da `flint-squads` (aira-squad-mock) de 15/10 após 18:00

**Escopo:** Complex. **Branch:** `feat/web-port-flint-squads-15-10` (de `develop` @ `70964b5b`).
**Fonte:** `aira-squad-mock`, branch `flint-squads`, commits de 15/10/2026 depois das 18:00.

## Triagem dos 9 commits

| Commit | Assunto | Decisão |
|---|---|---|
| `ae48d6f` | DS: Chip com `action="custom"` | Já está na platform: nada a fazer |
| `803b691` | DS: checkbox desmarcado com traço de 1,5px | **PFS-01**: portar |
| `f5d4134` | artes renomeadas para `h-NNN`/`m-NNN`, um dono por arte | **PFS-02/03**: portar o front e escrever uma migration na v4 |
| `919aa8e` | ferramentas, papéis e settings "seguem a develop" | Fica de fora: o mock só estava se atualizando com a develop, e a platform já está à frente (D-1) |
| `235cf64` | Personas e Quali "seguem a develop" | Fica de fora (D-1) |
| `a65fdb4` | Studio: arquivar e excluir em lote, aba Arquivados | **PFS-04/05**: portar o front e criar as rotas na v4 |
| `06ff71d` | o gate da sala vira modal; a sessão abre no estado real | **PFS-06**: portar |
| `8ce8394` | logo da Flint para e-mails | Já está na platform |
| `4f8fa43` | remove as figuras e08–e23 | Já está na platform (ela nunca teve essas figuras) |

## Requisitos

- **PFS-01**: o checkbox desmarcado do `@aira/ui` tem traço de 1,5px nos dois tamanhos (igual ao `803b691`).
- **PFS-02**: as artes de agente em `apps/web/public/assets/experts-aira-squad/webp/` passam a ter nome genérico `h-NNN`/`m-NNN`, com rosto em `avatars/<código>-avatar.webp` e corpo em `<código>.webp`. Também:
  - entram as artes novas;
  - o manifesto `avatar-library.ts` diz o dono de cada arte;
  - o diálogo mostra o nome do dono, ou o código quando a arte está livre;
  - toda referência a um caminho antigo no front (código, mocks, testes) passa para o novo.
- **PFS-03**: uma migration `v4_0007` na v4 regrava os `avatar_url` antigos com o `DE_PARA`/`DONOS` da nota 22 do mock, em toda tabela da v4 que guarda `avatar_url`. Ela tem downgrade. Se houver trigger de imutabilidade, ela o suspende só durante o UPDATE dessa coluna.
- **PFS-04**: a v4 ganha, para squads e agentes do acervo compartilhado (mjv-admin):
  - a lista dos arquivados (`GET …/archived`);
  - a exclusão definitiva (`DELETE …/{slug}/purge`), que só vale para um item arquivado (senão 409) e leva todas as versões.

  As rotas ficam no namespace que o front da platform já usa.
- **PFS-05**: no Squad Studio, squads e agentes ganham checkbox, "Arquivar" e "Excluir" em lote e a aba "Arquivados" (com restaurar e excluir). A ficha passa a usar ícones com tooltip, e o card de um squad disponível para todos os clientes mostra o globo. Tudo sobre as rotas `/squad/v1/*` atuais.
- **PFS-06**: o gate da sala de sessão vira modal: o véu escurece o canvas e o cabeçalho, e o cartão no centro leva à pergunta no chat ou só se fecha. Responder devolve a sala aos Arquivos. A sessão e a triagem abrem com o painel fechado, e a primeira fala diz o estado real.

## Fora do escopo

- Os commits `919aa8e` e `235cf64` (D-1).
- O patch de backend da nota 22 para o motor antigo (`api-ai-squad-old`) e o da nota 21 (`287330697`): servem só de referência de regra.
- As notas `docs/handoff-backend/21` e `22` do mock: não são copiadas.

## Status (16/10/2026)

Branch `feat/web-port-flint-squads-15-10` (local, sem push).

| Req | Estado | Notas |
|---|---|---|
| PFS-01 | ✅ | `fd42efa6` |
| PFS-02 | ✅ | `84d4f9dd`. `withSeedPresentation` saiu do `LibraryView` para `lib/corpus-agents.ts` |
| PFS-03 | ✅ | `4c8346a1`, `v4_0007`. DONOS só regrava avatar vazio ou caminho do acervo (URL externa fica). **Não aplicada em nenhum banco** |
| PFS-04 | ✅ | `3ca2e78f`. `GET /squad/v1/{squads,agents,methods,dossiers}/archived`, `DELETE /squad/v1/{squads,agents}/{slug}/purge` (as mesmas rotas em `/api/v1/admin`). Migration `v4_0008` reescreve `ai_crew.recusa_alterar_publicada()`. O purge **recusa** (409 `purge_blocked`) um squad com `orch_run` e um agente escalado em qualquer versão de squad |
| PFS-05 | ✅ | `d6ebad36` |
| PFS-06 | ✅ parcial | `ea67aeb4`. O card do gate só ganhou foco e anel (a platform não tem pergunta com opções). O delta do TriageView ficou de fora (depende de `use-squad-sessions-summary`, que a platform não tem) |

**Pendente no deploy:** `alembic upgrade head` (v4_0007 + v4_0008) em dev e homolog antes do front ou junto com ele.
**Testes:**
- Backend: 49 passaram (migrations e purge).
- Web: 387 de 396; `tsc` limpo.
- Falhas que já existem na develop:
  - `AgentsExplorer`: 2 de "método".
  - `ComposeView`: timeouts de 15s e o "despublicar"; a develop sozinha dá 5 falhas.
