# Decisões — modelo de dados do acervo conforme o vault

> 2026-10-22. O usuário mandou seguir as recomendações da spec (D-1..D-8).

| ID | Decisão | Nota |
|---|---|---|
| D-1 | Vínculos apontam para a **identidade** da peça; o run **pina** as versões publicadas no START | Reprodutibilidade é da sessão, não do vínculo |
| D-2 | Participante da fase = **assento (ordinal)** | O slug de agente fica ambíguo com agente repetido |
| D-3 | Nomes físicos `expert*` **ficam**; o domínio fala agente | P13: protege o usuário, não o código |
| D-4 | Metadados de acervo (`validation_state`, `scope`, `owner`) **não** entram agora; só `copied_from` no squad | Sem leitor |
| D-5 | ⚠ **Ajustada.** A recomendação era FK para `participant_deployment`, mas ele é uma env única (`AZURE_OPENAI_PARTICIPANT_DEPLOYMENT`, `llm/routing.py`), não tabela. Aplicada a intenção — alinhar ao motor v4: **o assento não ganha coluna de motor**; todo participante roda no deployment único. `orchestrator_model` também fica fora | Reabrir quando houver motor por assento no v4 |
| D-6 | 4º elo do objetivo (na fase) **fica fora** até N2.7 | |
| D-7 | Linha de dossiê com N arquivos sob 1 propósito: **adotada** (fiel ao vault) | Reverte a recusa de 22/10 na feature `agente-dossie-ordem-das-linhas`, por instrução "siga as recomendações" |
| D-8 | Sem tabela de modelo de fase; só `copied_from` | |
| D-9 | **Assento absorve o papel** (escolha do usuário, 22/10): `squad_role` vira assento `(squad_version, ordinal)` com agente **nulo enquanto rascunho**, arquétipo e foco (o antigo `hint`). A sugestão de elenco preenche assentos vazios; publicar exige agente em todo assento; a fase referencia assento; o Studio troca "papel" por "assento" | O vault pede `especialista` obrigatório — vale na publicação, não no rascunho |

## Fatos medidos no banco local (22/10) que o design respeita

| Fato | Consequência |
|---|---|
| 29 squad_version · 37 squad_role · 47 squad_expert · 50 squad_phase | volume pequeno: backfill em SQL na migration |
| `participants` das fases: 70 refs a `role_id`, 6 a slug de agente, 0 `all` | o backfill expande `role_id` para todos os assentos daquele papel |
| 4 papéis com >1 membro; 2 papéis sem membro | papel vazio vira assento com agente NULL |
| 8 de 9 grupos (agente, dossiê) têm `purpose` diferente por arquivo | D-7 sem perda: uma linha por `(agente, dossiê, purpose)`, ordenada pelo menor ordinal |
| `tensions` é `text[]` vazio nas 50 versões | `agent_tension` nasce vazia; nada a migrar |
| `squad_method` só tem `link_kind = quality_gate_rubric` (7) | é a rubrica; vira `quality_gate.rubrica` |
| `orch_run` já pina `squad_version_id`; `orch_phase_settings` → FK `(squad_version_id, phase_id)` RESTRICT | PK da fase não muda; D-1 só precisa pinar agente/método/dossiê |
| front: 24 arquivos com `role_id` em `features/aira-squad/studio` | contrato muda numa onda própria, com o front junto |
