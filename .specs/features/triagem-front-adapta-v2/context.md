---
name: triagem-front-adapta-v2-contexto
description: decisões da migração do front da triagem para /squad/triage/suggest/v2
metadata:
  type: project
---

# Contexto — decisões da migração do front para a triagem v2

Continuação de `.specs/features/triage-suggest-v2-dispatcher/` (backend, já implementado e
commitado). Esta spec é só o FRONT: apontar `suggestSquads()` para
`POST /squad/triage/suggest/v2`, mantendo o **contrato que o resto do front já consome**
idêntico ao de hoje (`Promise<SquadSuggestion[]>`) — instrução explícita do usuário.

---

## D1 — Onde a adaptação acontece: só no cliente HTTP, nada além dele

**Descoberta que muda o escopo**: investigado o código antes de especificar (Passo 1 da
Knowledge Verification Chain). `TriageView.tsx:239` (`canSwitchSquad`/`handleSwitchSquad`) e
`triage-agent.ts` (`MATCH_OK` pré-seleciona `suggestions[0]`, `SELECT_SUGGESTION` só troca
dentro de `suggestions[]`) **já implementam exatamente** o comportamento que o guardrail da
v2 precisa:

- 1 candidato (`selected`) → vira `suggestions` de 1 item — a UI já mostra 1 card, sem botão
  de alternar (`canSwitchSquad` exige `length > 1`).
- 2+ candidatos (`options` ambíguo) → vira `suggestions` de N itens — a UI já deixa o usuário
  clicar "Alternar time" para ciclar entre eles. **Nenhuma tela nova.**
- 0 candidatos (`options` = catálogo inteiro) → mesmo caminho de código do caso acima (é a
  mesma forma de resposta, `{prompt, options}`) — vira "navegue o catálogo inteiro" pelo
  mesmo botão de alternar. **Nenhuma tela nova.**

**Conclusão**: a migração é cirúrgica. Só `lib/triage-suggest.ts` muda (URL + mapeamento da
resposta). `triage-agent.ts`, `TriageView.tsx`, `use-triage-agent.ts` **não são tocados** —
o contrato que eles consomem (`SquadSuggestion[]`) não muda de forma nem de semântica de uso.

Isso também DESCARTA a suposição da spec anterior (`triage-suggest-v2-dispatcher/spec.md`,
D4) de que migrar o front exigiria "uma tela que hoje não existe" para o caso ambíguo — não
exige. A tela já existe e já faz exatamente isso.

---

## D2 — `options` (ambíguo e catálogo-inteiro) colapsam na MESMA regra de mapeamento

Os dois casos do guardrail em que a v2 devolve `{prompt, options}` têm formato idêntico no
JSON — a única diferença é a ORIGEM dos dados no backend (candidatos da LLM vs. catálogo
inteiro), que o front nunca precisa distinguir. Uma única função mapeia
`options[] → SquadSuggestion[]` nos dois casos.

**Efeito colateral bom, a registrar**: hoje, quando a v1 não acha nenhum candidato válido,
vira **502** e a tela mostra erro ("O orquestrador não conseguiu sugerir um time agora").
Com a v2, esse caso não é mais erro — é `200` com o catálogo inteiro como opções. O usuário
que hoje via um beco sem saída passa a poder navegar todos os squads. É uma melhoria de UX
que nasce de graça da mudança de contrato, não algo que este front precisou construir.

---

## D3 — Texto de `rationale` quando `selected` (sem razão da LLM)

O shape `{"selected": {squadId, engineSlug, name}}` não carrega `reason` (não há ambiguidade
a justificar). `SquadSuggestion.rationale` é `string` obrigatório no tipo do front.

**Verificado antes de decidir**: `rationale` **não é renderizado em lugar nenhum da UI atual**
(grep confirmado — só existe em `types.ts`/dados/testes). Isso reduz o risco da escolha do
texto a zero impacto visual imediato, mas o campo é dado, não só plumbing, e pode ganhar tela
depois.

**Decisão**: seguir o precedente que já existe no mesmo arquivo
(`use-triage-agent.ts:140`, escolha manual pelo menu "/" → `rationale: "Time escolhido por
você."`) e sintetizar um texto equivalente para a escolha automática:

> `"Único time identificado para esse desafio."`

Não é texto da LLM, é texto do adaptador — mesma natureza do precedente. Se quiser outra
redação (ou rodar pela skill `aira-ux-writing` antes de travar), é o único texto novo desta
spec; avise antes da fase Execute.

---

## D4 — `limit`/`SUGGEST_LIMIT` são removidos, não mantidos como vestígio

A v2 rejeita campo extra (`422`, `extra="forbid"` no backend). Como `suggestSquads()` é o
ÚNICO ponto do front que manda `limit`, e a v2 não tem para onde esse valor ir, `SUGGEST_LIMIT`
e o parâmetro `limit` do client saem — não viram parâmetro morto que ninguém lê. Confirmado
por grep: nenhum outro arquivo importa `SUGGEST_LIMIT` além do próprio teste do módulo.

---

## D5 — v1 do backend NÃO é removida nesta spec

Esta spec troca o CONSUMIDOR (o front), não decide o destino da rota `/squad/triage/suggest`
(v1). Depois desta migração, o front não chama mais a v1 — mas a rota continua existindo no
backend (outros consumidores futuros, rollback, comparação) até uma decisão separada de
descomissionamento.
