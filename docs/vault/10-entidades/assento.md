---
tipo: entidade
tags: [composicao, assento, v4]
aliases: [Assento, Assentos, Elenco, Mesa, Especialista, Membro, Papel, squad_seat, squad_role, squad_expert]
data: 2026-11-02
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/domain/entities.py (SquadSeat, SquadRole, SquadMember)
  - apps/api-ai-squad/app/modules/admin/domain/acervo.py (seats_from_roles, legacy_roles, legacy_members)
  - apps/api-ai-squad/app/modules/admin/domain/rules.py (vacant_seat_problems, legacy_cast_problems)
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/tables.py (squad_seat, squad_role, squad_expert)
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/writer.py (_squad_v3_cast, _squad_seats)
  - apps/api-ai-squad/app/modules/admin/interfaces/http/schemas.py (SquadSeatIn, SquadRoleIn)
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/schemas.py (PanelRoleIn, PanelMemberIn)
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_catalog.py
  - apps/api-ai-squad/app/modules/orchestration/domain/convocation.py
  - apps/api-ai-squad/docs/schema-mapping.md (2, 3.3, MAP-3)
  - .specs/features/acervo-modelo-de-dados-vault/context.md (D-1, D-2, D-5, D-9)
  - apps/web/src/features/aira-squad/studio/compose/sections/CastSection.tsx
  - apps/web/src/features/aira-squad/studio/lib/assentos-vagos.ts
  - apps/web/src/features/aira-squad/studio/lib/salvar-fases-v3.ts (mesaParaFicha)
---

# Assento

> [!abstract] Em uma frase
> O assento é um lugar no elenco do squad: diz qual agente do acervo senta ali, com que foco e com que dossiê, e é o que as fases convocam.

## Para que serve

O elenco de um squad é a lista dos seus assentos, em ordem. O assento guarda o que é decisão **deste squad** sobre um agente, não o agente em si:

- **quem senta**: um agente do [[acervo]];
- **o foco do assento**: o que se espera dele nesta mesa;
- **o arquétipo**: que tipo de agente o lugar pede (especialista, stakeholder, pensador, avaliador, sintetizador);
- **o dossiê**: em que pasta de conhecimento este squad ancora aquele agente.

A persona, a lente e o repertório de métodos são do [[agente]] e valem em todo squad onde ele senta. O assento só aponta para ele.

## Como funciona

```mermaid
flowchart LR
  A["Agente<br/>no acervo"] -- "senta em" --> S1["Assento 0<br/>foco · dossiê"]
  A2["Outro agente"] -- "senta em" --> S2["Assento 1"]
  F1["Fase 2"] -- "convoca" --> S1
  F1 -- "convoca" --> S2
  F2["Fase 3"] -- "convoca" --> S2
```

- **O assento absorveu o papel.** No motor antigo havia um "papel" entre a fase e o agente. Na v4 a fase convoca o assento pelo número dele, e mais nada fica no meio.
- **Identidade pela posição.** O assento é "o lugar N do elenco desta versão do squad". O mesmo agente pode sentar em dois assentos.
- **Vago só no rascunho.** O banco aceita assento sem agente enquanto o squad é rascunho. Para publicar, todo assento precisa de alguém.
- **O agente é apontado, não copiado.** O assento aponta para a identidade do agente. A sessão, ao começar, fixa a versão publicada daquele agente, e a usa até o fim.

Na sessão, o [[orquestrador]] vê os assentos que a fase convocou, com o perfil e o repertório de cada um, e escolhe quem trabalha naquela rodada. Assento vago não roda.

## O que a pessoa vê na tela

No bloco 2 do plano, **Agentes**, a mesa é uma tabela: na primeira linha o orquestrador, com o campo **Título do orquestrador** e a coroa (**Conduz as fases**); depois uma linha por agente, com os botões **Editar**, **Substituir**, **Remover** e o menu do nível de raciocínio. **Escalar agente** abre a escolha de quem senta; **Adicionar assento** cria um lugar novo. Abaixo da mesa ficam as **Regras do squad** e os **Sites de pesquisa**.

A tela fala sempre **assento**, nunca "papel" nem "ocupante". O texto do foco é o **Foco do assento**.

## Limites de hoje

| Peça | Estado | Nota |
|---|---|---|
| Agente, foco, arquétipo | ✅ | Gravados e lidos pelo motor `graph` |
| Dossiê do assento | 🟡 | O motor lê e respeita; a tela não tem controle para escolher (a mesa só mostra os dossiês do card do agente) |
| Agente repetido em dois assentos | 🟡 | O banco de assentos aceita; a tabela antiga (`squad_expert`) guarda só o primeiro assento do agente |
| Assento vago no rascunho | 🟡 | O banco aceita; a tela não deixa (sem agente, o assento some da mesa e das fases) |
| Nível de raciocínio por assento | 🎯 | A tela mostra o menu; a v4 não grava. Todo agente roda no mesmo deployment |
| Sustentação diante da divergência | 🎯 | A coluna `sustain` existe; nada grava nem lê |
| Mínimo e máximo de agentes por papel (`min_count`, `max_count`) | 🪦 | A v4 aceita no corpo antigo e descarta. A revisão da tela ainda confere, com os valores do processo local |
| O que a lente entrega, tipado | 🎯 | Sem campo |

## Relações

- [[squad]]: o elenco é parte da versão do squad.
- [[agente]]: quem senta; persona, lente e repertório são dele.
- [[fase]]: convoca assentos.
- [[chaves-do-assento]]: cada campo, com tela, banco e leitor.
- [[dossie]]: o conhecimento que o assento pode restringir.
- [[compositor]]: propõe assentos e declara lacunas quando o acervo não cobre um (🧪 só na branch flint-squad-studio, ainda não na develop).
- [[orquestrador]]: escolhe, entre os assentos da fase, quem trabalha.

> [!example]- Para devs e agentes de IA
> **Forma atual** (`v4_0012_acervo_aditivo`, D-9): `ai_crew.squad_seat (squad_version_id, ordinal)` com `expert_id` (nulo = vago), `archetype`, `focus` (o antigo `hint`), `dossier_id`, `sustain` (não escrito), `legacy_role_id`. A fase aponta por `squad_phase_seat (squad_version_id, phase_id, seat_ordinal)` (D-2).
>
> **Forma v3, derivada** (dual-write até a "onda C", `writer._squad_v3_cast`): `squad_role (squad_version_id, role_id)` com `archetype`, `hint`, `ordinal`, e `min_count`/`max_count` **não escritos**; `squad_expert (squad_version_id, expert_id)` com `role_id`, `dossier_id`, `ordinal`. A PK de `squad_expert` só deixa o agente uma vez por versão: agente repetido fica só no primeiro assento ali. FK `fk_squad_expert_papel` exige `squad_role` antes.
>
> **Contrato**: o corpo da v4 fala `seats` (`SquadSeatIn`: `ordinal`, `agent_slug`, `archetype`, `focus`, `dossier_slug`, `legacy_role_id`). O corpo v3 (`roles` + `members`, `PanelRoleIn`, `PanelMemberIn`) ainda é aceito por uma versão e vira assentos em `acervo.seats_from_roles`: um assento por membro e um assento vago por papel sem membro, na ordem papel → membro. `min_count`/`max_count` entram e são descartados ("accepted so an old client's echo is not a 422"). **O front ainda manda `roles` + `members`** (`mesaParaFicha`).
>
> **Regras**: `validate_body` recusa ordinal repetido e o mesmo agente duas vezes no mesmo `legacy_role_id`; `legacy_cast_problems` recusa membro em papel inexistente; publicar recusa assento vago (`vacant_seat_problems`).
>
> **Leitura no motor** (`session_catalog`): assentos de `squad_seat` em ordem, vagos pulados; `Seat.role_id = legacy_role_id`, para as chaves de passo (`role_id/expert_key`) das sessões em andamento não mudarem. O dossiê do assento restringe o agente às linhas daquele dossiê. A chave do candidato na convocação é `'<role_id>/<expert_key>'` (`convocation.Candidate.key`).
>
> **Motor por assento**: não existe (D-5 ajustada). `expert_version.model` não é lido (MAP-3): todo agente usa `AZURE_OPENAI_PARTICIPANT_DEPLOYMENT`.
>
> **Comentário velho**: `convocation.py` diz que um papel pode sentar vários agentes por `squad_role.max_count`. Hoje `max_count` não é gravado; quem permite vários agentes por papel é o assento.
