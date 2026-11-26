# Context — decisões do usuário (gray areas)

Capturadas antes do design, em 2026-07-25.

## D1 — Formato da sugestão: top N com ranking

O endpoint devolve **até N times ordenados** (default de contrato `limit = 3`), com justificativa
por time. O 1º vem pré-selecionado; o usuário alterna entre os **sugeridos**.

**Por quê:** o pedido fala em "TIMES SUGERIDOS" (plural). E o "Alternar time" atual pega
`alternatives[0]` do catálogo inteiro — trocar por navegação dentro do ranking real remove o último
ponto do fluxo onde o front escolhe um time sozinho.

**Descartado:** devolver só o melhor (esvazia o "Alternar time") e ranquear o catálogo inteiro
(prompt mais caro, payload maior, sem consumidor).

## D2 — Falha: fail-loud, sem executar

LLM fora / serviço fora / nenhum time aderente ⇒ mensagem de erro explícita + "Tentar novamente".
**Sem time sugerido não existe botão Executar.** Zero fallback para default ou para o ranking por
keywords.

**Por quê:** é a mesma disciplina de `api-ai-squad-sem-defaults`. O modo de falha que custou caro
neste serviço foi exatamente o fail-soft: default silencioso que só aparece como entregável vazio
lá na frente.

**Descartado:** manter `selectSquad()` como rede de segurança — contraria o pedido (voltaria a
sugerir time sem LLM).

## D3 — Payload do Executar: só o time, sem fallback

Envia o `engineSlug` **real** do time selecionado. Sem `engineSlug` ⇒ erro na tela, nunca
`DEFAULT_ENGINE_SQUAD`. Cabe no contrato atual do backend (`CreateSession.squad`, já sem default).

**Por quê:** enviar também os `expertIds` exigiria estender `CreateSession` e ensinar o
`CrewRunner` a rodar um subconjunto de membros — feature própria, não pré-requisito desta.
Registrado em **Out of Scope** do `spec.md`.

## D4 — Narração amarrada à chamada real

As fases refletem o estado real da requisição (em voo → concluída/erro). Saem do fluxo de triagem o
timer de passos (`STEP_DURATION_MS = 900`) e o `mockErrorRate()`. O `triage-script` do catálogo
continua sendo a fonte do **texto** dos passos.

**Por quê:** manter timer sobre chamada real reproduz a mentira de UI que a feature corrige — a
fase "conclui" antes de existir resposta.

## Premissas assumidas (não perguntadas, registradas para revisão)

- **A sugestão mora no `api-ai-squad`.** É quem tem o catálogo persistido (`store_catalog`), o
  provider LLM (`llm/provider.py`) e já atende `/squad/*` para o front. Nenhum serviço novo.
- **Sem env nova obrigatória.** A triagem usa `get_llm_provider()` — o provider de fases já
  configurado e validado no boot. Uma env nova obrigatória quebraria o deploy antes de o secret ser
  atualizado (precedente: `API_PORT` em `api-ai-squad-sem-defaults`).
- **A escolha manual pelo menu `/` continua válida** e vence o ranking: é decisão explícita do
  usuário, não default do front.
