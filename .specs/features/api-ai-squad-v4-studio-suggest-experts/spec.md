# api-ai-squad-v4 — `POST /squad/studio/squads/{slug}/suggest-experts` (porta do `api-ai-squad`)

Pedido (07/10/2026): na página `/canvas/studio/squads/{slug}/workflow`, "Sugerir participantes"
chama `POST /squad/studio/squads/{slug}/suggest-experts`, que dá **404** no v4. Portar do
`api-ai-squad` seguindo o padrão de implementação do v4 (hexagonal, como o PUT do Estúdio).

Origem: `apps/api-ai-squad/src/routes/studio.py` (`sugerir_experts`, `RespostaDaSugestao`) +
`src/studio_compose.py` (`SYSTEM`, `prompt_do_usuario`, `EscolhasModel`, `validar`).
Cliente: `apps/web/.../studio/lib/studio-api.ts:sugerirExperts` (POST sem corpo, sem
`x-customer-id`; lê `suggestions`).

## Requisitos
- SSE-01 Rota `POST /squad/studio/squads/{slug}/suggest-experts`, sem corpo. Resposta 200
  `{suggestions: [{roleId, slug, name, motivo}], gaps: [{roleId, nome, descricao, motivo}]}`,
  `extra="forbid"`, **sem** campo de provider/modelo/deployment.
- SSE-02 Squad lido na versão efetiva (publicada, senão a mais recente — a ficha do v4), da
  biblioteca do chamador. Não existe/arquivado → 404.
- SSE-03 Squad sem papéis → 422 ("o squad ainda não tem papéis — escolha um processo antes de
  montar a mesa").
- SSE-04 Acervo de agentes vazio → 502 ("não há agentes disponíveis no acervo") ANTES de chamar
  a LLM.
- SSE-05 Pedido = `SYSTEM` + prompt do usuário do original, byte a byte nos rótulos (bloco 1:
  nome, decisão, objetivo, verdade, contexto, descrição; papéis `role_id [arquétipo]: hint`;
  agentes `slug — nome [arquétipo]: descrição · tensões`, linhas cortadas em 220 com "…").
  Nada de `persona`/`model` de agente no prompt.
- SSE-06 Saída estruturada (JSON Schema estrito) `{escolhas: [{role_id, agente|null,
  novo|null {nome, descricao}, motivo}]}`; leitura tolerante (campo faltando = default).
- SSE-07 Conferência = `validar` do original: papel desconhecido/repetido descartado (vale o
  1º); agente do acervo ainda livre senta (nome/slug do BANCO); nulo/desconhecido/já sentado
  vira lacuna (nome = novo.nome | hint | role_id; descrição = novo.descricao |
  "Proposto para: {decisão|role_id}"); papel não citado fica fora das duas listas.
- SSE-08 Falha da LLM → 502 "não foi possível sugerir a mesa agora" (exceção só no log);
  nenhuma sugestão nem lacuna → 502 "nenhum agente do acervo serviu aos papéis deste squad".
- SSE-09 Padrão v4: só `mjv-admin` (401/403); biblioteca por `x-customer-id` (A-6). Uma
  chamada da LLM passa pelo limitador de concorrência (`LlmRateLimiter`).

## Desvios do original (documentados em AD-22)
- D-a Universo de agentes = os VISÍVEIS da biblioteca do chamador (compartilhado + o do
  cliente, o do cliente vence no slug), não "todos os tenants": é o que a gravação do v4
  (`ReferenceResolver`) aceita; sugerir agente de outro tenant daria 422 no PUT seguinte.
- D-b Sem evento de custo para o api-app (`OP_STUDIO_EXPERTS`): o v4 não tem publicador de
  uso. Deployment, tokens e custo vão para o LOG do servidor.
- D-c 401/403 do v4 (mjv-admin), não "qualquer usuário do tenant".
