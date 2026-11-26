---
tipo: entidade
tags: [execucao, triagem, v4]
aliases: [Triagem, Sugestão de squads, Home de triagem, Seleção do squad, triage suggest]
data: 2026-11-02
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/orchestration/interfaces/http/compat_triage_router.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/triage.py
  - apps/api-ai-squad/app/modules/orchestration/domain/triage_suggestion.py
  - apps/api-ai-squad/app/modules/orchestration/domain/triage.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/triage_candidates.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/workflow_projection.py
  - apps/api-ai-squad/docs/decisions.md (D-4, D-5)
  - .specs/features/api-ai-squad-v4-triage-script/spec.md
  - .specs/features/api-ai-squad-v4-triage-suggest/spec.md
  - .specs/features/api-ai-squad-v4-triage-suggest-tenant/spec.md
  - .specs/features/api-ai-squad-v4-squad-audience/spec.md
  - .specs/quick/035-triage-suggest-so-associados/TASK.md
  - apps/web/src/features/home/HomeView.tsx
  - apps/web/src/features/aira-squad/TriageView.tsx
  - apps/web/src/features/aira-squad/lib/triage-agent.ts
  - apps/web/src/features/aira-squad/lib/triage-suggest.ts
---

# Triagem

> [!abstract] Em uma frase
> A triagem lê o desafio que a pessoa escreveu na home e sugere, entre os squads do cliente, os que mais servem, com uma frase de justificativa para cada um.

## Para que serve

A pessoa chega com um problema de negócio, não com o nome de um squad. A triagem faz a ponte: ela entende o pedido, confirma o entendimento com a pessoa e mostra o squad mais indicado, com a opção de ver os outros sugeridos. A pessoa escolhe e a [[sessao]] começa.

Duas regras de negócio:

- **Só os squads do próprio cliente.** A triagem nunca oferece squad de outro cliente nem um squad que a MJV não associou a ele. Se o cliente não tem nenhum, a tela diz que não há squad para o desafio, sem gastar chamada de IA.
- **A IA escolhe, não inventa.** O modelo só pode apontar squads da lista que recebeu. O nome e o identificador do squad vêm do catálogo; do modelo vem só a justificativa.

## Como funciona

```mermaid
sequenceDiagram
  participant P as Pessoa
  participant H as Home
  participant T as Triagem (tela)
  participant API as Serviço de squads
  P->>H: escreve o desafio, anexa arquivos
  H->>API: envia cada anexo (resumo em segundo plano)
  P->>H: envia
  H->>T: abre /canvas/triage com o desafio e os anexos
  T->>P: "Pelo que entendi, o desafio é ... Posso seguir?"
  P->>T: Continuar
  T->>API: pede sugestões (desafio + resumos dos anexos)
  API-->>T: até 3 squads, do mais ao menos aderente
  P->>T: Executar (ou Alternar time)
  T->>API: cria a sessão com o squad escolhido
  T->>P: abre a sala da sessão
```

1. **O pedido.** Na home, a pessoa escreve o desafio na barra "Qual desafio vamos trabalhar?" e pode anexar arquivos (PDF, DOCX, MD, TXT). Cada anexo sobe e é resumido antes do envio; enquanto algum processa, a barra não envia. Ver [[anexo]].
2. **A leitura.** A triagem narra a "Análise do desafio" e pergunta se entendeu certo. A pessoa pode **Continuar** ou **Reformular**.
3. **A sugestão.** Na "Seleção do squad", o serviço monta a lista dos squads do cliente (nome e missão de cada um), junta o desafio e o resumo dos anexos, e faz uma chamada ao modelo. Volta uma lista ordenada, de 1 a 5 itens (a tela pede 3).
4. **A escolha.** A tela mostra o primeiro squad sugerido com o cartão dele. **Alternar time** anda pelo ranking. **Executar** cria a sessão com o squad que está na tela.
5. **A preparação.** Na "Preparação do squad", a sessão é criada e a pessoa vai para a sala, na aba Arquivos, onde as fases começam a aparecer.

Exemplo: um banco pede "quais oportunidades do Open Finance e do Pix Automático valem investimento no crédito para pequenas empresas". Se o [[opportunity-committee|Comitê de Oportunidades]] está associado ao cliente, ele tende a vir primeiro, com uma justificativa como "prioriza oportunidades com tese, tamanho e plano de ação".

**Atalho.** Na barra, o menu "/" deixa a pessoa escolher o squad direto. Com o squad escolhido assim, a triagem pula as duas confirmações e já executa. Na triagem o menu lista os squads ativos do catálogo; na home ele ainda lista uma vitrine de exemplo (veja "Limites de hoje").

## O que a pessoa vê na tela

| Momento | Na tela |
|---|---|
| Sem desafio | "Descreva o desafio para começar a triagem." e "O orquestrador interpreta o pedido e sugere o squad de experts." |
| Leitura | bloco **Análise do desafio**, a pergunta "Pelo que entendi, o desafio é: ... Posso seguir com essa leitura para selecionar o squad?", botões **Reformular** e **Continuar** |
| Sugestão | bloco **Seleção do squad**, o cartão do squad sugerido (abre a ficha ao clicar), **Alternar time** (só com mais de uma sugestão) e **Executar** |
| Preparação | bloco **Preparação do squad** |
| Sem squad do cliente | "Nenhum time associado a este cliente para esse desafio." |
| Erro | a mensagem e **Tentar novamente** |

O campo da barra muda de dica conforme o momento: "Ajuste o pedido ou detalhe o desafio" nas confirmações, "Reescreva o desafio ou tente novamente" no erro, "Triagem em andamento…" enquanto a chamada roda.

## Limites de hoje

| Item | Estado | Nota |
|---|---|---|
| Sugestão por IA entre os squads do cliente | ✅ | |
| Squad "Todos os clientes" sem associação explícita entra na sugestão | 🎯 | não entra; só entra o squad associado ao cliente. A criação da sessão usa a audiência completa e aceitaria esse squad |
| Menu "/" da home com os squads reais | 🟡 | a home lista uma vitrine de exemplo (`MOCK_SQUADS`); o menu da triagem já usa o catálogo |
| Resumo dos anexos na sugestão | ✅ | o anexo precisa estar pronto; senão a sugestão recusa |
| Anexar na própria triagem | 🪦 | o anexo entra só na home; a barra da triagem não tem o `+` |
| Narração das etapas | 🟡 | as frases são fixas (um roteiro do servidor), não descrevem o raciocínio real do modelo |
| Escolher o modo Manual ou Auto antes de executar | 💤 | o seletor existe no código e está escondido na V1; a pausa é decidida pela fase. Ver [[validacao-humana]] |

## Relações

- [[sessao]]: a triagem termina criando a sessão.
- [[squad]] e [[audiencia]]: quais squads o cliente enxerga.
- [[anexo]]: os arquivos da home entram na sugestão e depois no desafio.
- [[orquestrador]]: a triagem fala com a voz do orquestrador e usa o mesmo modelo dele.
- [[consumo-de-llm]]: a sugestão é uma chamada própria, fora da sessão.
- [[rodar-uma-sessao]]: a jornada completa.

> [!example]- Para devs e agentes de IA
> **Rotas** (`compat_triage_router.py`, fora do OpenAPI):
> - `GET /squad/v1/session/triage` (TRI-01): as frases da narração (`analysis`, `match`, `finalize`, `checkpoint`), constante `TRIAGE_SCRIPT` em `orchestration/domain/triage.py`. Escopo `runs:read`.
> - `POST /squad/v1/session/suggestions` (TSG-01..08): corpo `{challenge, limit=3, attachment_ids?}` (até 20 anexos), resposta `{suggestions: [{squadId, engineSlug, name, rationale}]}` na ordem do modelo. Escopo `runs:write`. `challenge` vazio ou `limit` fora de 1..5 → 422; falha do provedor → 502 "não foi possível sugerir times agora"; nada válido → 502 "a triagem não indicou nenhum time válido do catálogo"; nenhum candidato → 200 com lista vazia, sem chamar o LLM. Anexo de outro cliente → 404; anexo ainda não pronto → 409.
>
> **Caso de uso.** `SuggestSquadsUseCase` (`application/use_cases/triage.py`). Prompt, schema estrito (`CHOICES_SCHEMA`), leitura tolerante e `validate_choices` em `domain/triage_suggestion.py`: id desconhecido ou repetido é descartado, corte em `limit`, `name` e `engine_slug` vêm do catálogo. Na v4, `squadId` = `engineSlug` = slug do squad. A chamada usa `LlmCallRole.TRIAGE` (deployment e esforço do orquestrador) dentro de `usage_scope` com correlação própria (`operation=squad_triage`) e `call_context(challenge=...)`, que grava o `challenge_digest` em `orch_llm_call` para o relatório da sessão achar a sugestão depois.
>
> **Candidatos.** `SqlAlchemyTriageCandidateReader.for_tenant` lê `squad` com versão publicada, ativo, e com linha em `ai_crew.squad_tenant` para o tenant (`squad_associated_to`, TSA-01). O `mjv-admin` sem `x-customer-id` (`unscoped`) vê todos os ativos. `start_run` usa outra regra, a audiência completa (com `all_clients`).
>
> **Regra "nunca expor a LLM".** A resposta não tem campo de provedor ou modelo; deployment, tokens, custo e latência vão só para o log (`triage_suggest_llm_call`).
>
> **Front.** `TriageView.tsx` (tela), `lib/triage-agent.ts` (máquina de estados: `idle → checkpoint → matching → review → finalizing → done`, mais `error`), `lib/use-triage-agent.ts` (efeitos), `lib/triage-suggest.ts` (cliente HTTP; manda `x-customer-id` só com cliente escolhido). A home navega para `/canvas/triage` com `{prompt, attachments, attachmentIds, squadId?, submissionId}` no `history.state`; o `submissionId` faz cada envio virar sessão nova (FILA-19).
>
> **Divergências.** A D-5 de `decisions.md` e a TST-01 da spec `triage-suggest-tenant` dizem "`squad.tenant_id = :t`". Essa coluna saiu na `v4_0004`; o código filtra por `squad_tenant` (quick 035, TSA-01). Vale o código.
>
> **Armadilha.** O `TriageView` ainda calcula `hitl: !autoRun` e o passa a `createSquadSession`, que não o envia: o contrato da v4 recusa campo desconhecido com 422.
