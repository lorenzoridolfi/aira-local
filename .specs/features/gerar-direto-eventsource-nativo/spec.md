# Spec — gerar-direto via EventSource nativo (staging POST + ticket)

**Escopo:** Large — backend (rotas + serviço + DI) + frontend + remoção de dependência.

## Motivação

O usuário quer que a requisição de geração apareça como **`eventsource`** no browser
(DevTools › Network › Type). `@microsoft/fetch-event-source` usa `fetch` por baixo →
aparece como `fetch`. Só o `EventSource` **nativo** produz Type=`eventsource`.

`EventSource` nativo é **GET-only, sem corpo e sem headers**. Como `gerar-direto`
precisa enviar payload (instruções + `atributos` aninhado) e autenticar, adota-se o
padrão já existente no projeto (SSE de grupos): **ticket JWT de uso único**. Para não
esbarrar em limite de URL nem vazar payload na query, o payload é **staged** no Redis.

## Decisões (discuss)

- Transporte front: **EventSource nativo**.
- Entrega de payload: **staging POST + ticket** (payload no Redis por `jti`).
- Reconexão: **fechar no terminal / drop = erro** (sem retry). Reforçado pelo ticket de
  uso único: reconexão nativa re-tentaria o mesmo ticket → 401 → o browser para (não
  regera).

## Requisitos

- **RF-01 — Ticket + stash:** POST `/personas/gerar-direto/ticket` (autenticado, Bearer)
  recebe o payload de geração, emite ticket JWT (jti, sub=user_id, TTL das settings SSE)
  e guarda o payload no Redis `gerar_direto_payload:{jti}` (TTL). Retorna `{ticket, expires_in}`.
- **RF-02 — Stream por ticket:** GET `/personas/gerar-direto/stream?ticket=…` (SEM guard,
  auth só por ticket). Valida ticket (uso único), carrega payload do Redis por `jti`,
  roda `PersonaGenerationService.gerar_direto_sse(**payload, user_id)` e devolve SSE.
- **RF-03 — Uso único:** ticket já usado → 401 (não regera na reconexão). Payload ausente
  no Redis (expirado/já consumido) → 401.
- **RF-04 — Front nativo:** front faz (1) POST criarGrupo [inalterado], (2) POST ticket,
  (3) `new EventSource(stream?ticket=…)`. Sucesso só com terminal `concluido`; fecha o ES
  no terminal; `onerror`/drop sem terminal → `interrompido`; abort externo → `cancelado`.
- **RF-05 — Remover dependência:** desinstalar `@microsoft/fetch-event-source`; remover o
  `gerarDiretoStream` baseado em fetch.
- **RF-06 — Sem regressão:** contrato de eventos (`progresso|concluido|erro`) e o mapeamento
  de progresso inalterados; grupo continua criado por POST separado antes do stream.

## Fora de escopo

- `gerarPersonas`/`confirmarPreview`/`gerarAtributosSSE` (sem consumidor).
- Backend resumível/idempotente (decisão foi "drop = erro"; uso único já cobre duplicação).
- CORS: assume-se paridade com `/personas/grupos/stream` (já funciona com EventSource).

## Verificação

- `tsc --noEmit` + `ReviewAttributesView.test.tsx` verdes no apps/web.
- Testes unitários do novo serviço (emitir/validar/carregar, uso único, payload ausente)
  verdes (pytest, padrão de `test_grupos_stream.py`).
- Manual/UAT: Network mostra Type=`eventsource`; geração completa navega; drop no meio →
  toast de interrompido sem navegar; reconexão não regera (segundo GET → 401).
