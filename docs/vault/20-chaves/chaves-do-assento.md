---
tipo: chaves
tags: [composicao, assento, chaves, v4]
aliases: [Chaves do assento, Campos do assento, squad_seat, Elenco]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/domain/entities.py (SquadSeat, SquadRole, SquadMember)
  - apps/api-ai-squad/app/modules/admin/domain/acervo.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/tables.py (squad_seat, squad_role, squad_expert)
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/writer.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/schemas.py (SquadSeatIn, SquadRoleIn)
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_catalog.py
  - .specs/features/acervo-modelo-de-dados-vault/context.md (D-5, D-9)
  - apps/web/src/features/aira-squad/studio/compose/sections/CastSection.tsx
  - apps/web/src/features/aira-squad/studio/lib/salvar-fases-v3.ts (mesaParaFicha)
---

# Chaves do assento

O [[assento]] é um lugar no elenco do squad. Cada assento é uma linha de `squad_seat`, identificada pela versão do squad e pela posição (`ordinal`). Edita-se no bloco 2 do plano, **Agentes**: cada linha da mesa é um assento, e o **Continuar** do bloco grava a mesa inteira.

Legenda: ✅ funciona · 🟡 parcial · 💤 existe e ninguém usa · 🎯 alvo, ainda não existe · 🪦 saiu (só no motor antigo).

| Campo na tela | Onde fica no banco | Quem lê | Estado | Para que serve / default |
|---|---|---|---|---|
| (a posição na mesa) | `squad_seat.ordinal` | motor, fases | ✅ | A identidade do assento; a fase convoca por ela |
| Quem senta (**Escalar agente**, **Substituir**, **Remover**) | `squad_seat.expert_id` | motor, publicação | ✅ | Agente do acervo. Nulo = vago, aceito só no rascunho |
| **Foco do assento** | `squad_seat.focus` | convocação, sugestão de elenco | ✅ | O que se espera deste lugar |
| Arquétipo (crachá do agente) | `squad_seat.archetype` | motor, compositor 🎯 | ✅ | `expert`, `thinking-lens`, `stakeholder`, `evaluator`, `synthesizer` |
| (sem controle na tela; a tela preserva o valor) | `squad_seat.dossier_id` | motor (restringe o que o agente abre) | 🟡 | Vazio: o agente usa os dossiês do próprio card. A proposta do compositor (🎯, AD-42, `docs/handoff-backend/44`) vai gravar vazio. Ver [[dossie]] |
| (sem tela) | `squad_seat.legacy_role_id` | motor (chave dos passos) | ✅ | O papel antigo de onde o assento veio; mantém as chaves de sessões em andamento |
| Menu do nível de raciocínio | não existe | ninguém | 🎯 | A tela mostra; todo agente roda no mesmo deployment |
| (sem tela) | `squad_seat.sustain` | ninguém | 💤 | Sustentação diante da divergência; nada grava |
| (revisão da tela) | `squad_role.min_count`, `max_count` | ninguém na v4 | 🪦 | Aceitos no corpo antigo e descartados |
| (forma antiga, derivada) | `squad_role`, `squad_expert` | motor `loop`, leituras antigas | 🟡 | Escritas a partir dos assentos; o agente repetido fica só no primeiro |
| O que a lente entrega, tipado | não existe | ninguém | 🎯 | Sem campo |

O que **não** mora no assento, porque é do agente e vale em todo squad: persona, lente, repertório de métodos, linhas de dossiê do card. Ver [[agente]] e [[chaves-do-agente]].

> [!example]- Para devs e agentes de IA
> **Gravação** (`writer._squad_seats`): `squad_seat` por assento (`expert_id` e `dossier_id` resolvidos por slug no escopo, `legacy_role_id = acervo.role_key(seat)`), depois `squad_phase_seat`. Antes, `_squad_v3_cast` grava `squad_role` (sem `min_count`/`max_count`) e `squad_expert` (um por agente, o primeiro assento).
>
> **Corpo**: `seats: [{ordinal, agent_slug, archetype, focus, dossier_slug, legacy_role_id}]` (`SquadSeatIn`). O front ainda manda `roles` + `members` (`mesaParaFicha`), que o servidor converte com `acervo.seats_from_roles`.
>
> **Leitura** (`session_catalog`): assentos ocupados em ordem; o dossiê do assento restringe o agente às linhas daquele dossiê no card (ou ao dossiê inteiro, sem linha).
>
> **Referências**: agente ou dossiê inexistente ou arquivado no escopo → 422 `invalid_reference` antes de gravar. Agente usado por assento de squad ativo não arquiva (409 `referenced_by`).
>
> **Decisões**: D-2 (participante da fase = assento), D-5 (sem motor por assento), D-9 (assento absorve o papel; vago só no rascunho).
