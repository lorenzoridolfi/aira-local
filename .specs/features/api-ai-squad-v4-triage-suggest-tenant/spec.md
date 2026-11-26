# api-ai-squad-v4 — sugestão de times só do cliente selecionado

Escopo: **Medium** (filtro do leitor + contrato do vazio + header no front). Altera
`api-ai-squad-v4-triage-suggest` (TSG-04).

## Contexto

`POST /squad/v1/session/suggestions` oferecia à LLM os squads publicados **visíveis** ao tenant
(D-4): o acervo compartilhado (`tenant_id IS NULL`) + os do tenant, com o do tenant vencendo pelo
slug. Um cliente recebia, então, sugestões de times que não são dele.

Dois agravantes:

- o front (`suggestSquads`) não mandava `x-customer-id`: para o `mjv-admin`, o tenant efetivo
  da sugestão era o do próprio MJV, e não o do cliente selecionado. O início da sessão
  (`createSquadSession`) já mandava esse header;
- sem candidato, a rota respondia 502, que é erro de servidor, para o que na verdade é estado do
  catálogo do cliente.

Não existe tabela de associação squad↔cliente no `ai_crew`: "associado ao cliente" = a linha
`squad.tenant_id` = tenant efetivo.

## Decisões (do usuário, 14/10/2026)

- **Só squads do próprio tenant**: `squad.tenant_id = :tenant`, ativo (`archived_at IS NULL`) e
  com versão publicada. O compartilhado nunca entra. Isso **restringe o D-4 só na sugestão**:
  `start_run` continua resolvendo pelo D-4 (um squad do cliente sempre é achado por ele).
- **Sem squad do cliente → 200 `{suggestions: []}`**, sem chamar a LLM (sem gasto de token).
- **Front manda `x-customer-id`** (cliente selecionado) na sugestão. A execução já mandava.

## Requisitos

| ID | Requisito |
|---|---|
| TST-01 | Candidatos = squads com `tenant_id` = tenant efetivo, não arquivados, com versão publicada; o compartilhado (`tenant_id IS NULL`) e os de outros tenants ficam de fora |
| TST-02 | Nenhum candidato → 200 `{suggestions: []}` e nenhuma chamada à LLM (substitui o 502 `catálogo sem time executável` do TSG-04) |
| TST-03 | Tenant efetivo = claim `tenant_id`; `mjv-admin` com `x-customer-id` → o cliente do header (TD-3, sem mudança) |
| TST-04 | Front: `suggestSquads` envia `x-customer-id` com o cliente selecionado (header AUSENTE sem cliente) |
| TST-05 | Front: lista vazia → erro na fase de match com "Nenhum time associado a este cliente para esse desafio." |

Inalterados: TSG-01/02/03/05/06/07/08.

## Rastreabilidade

| Requisito | Status |
|---|---|
| TST-01 | ✅ integração do leitor (`tests/integration/catalog/test_triage_candidates.py`) |
| TST-02 | ✅ unit do caso de uso + e2e |
| TST-03 | ✅ coberto pelo auth existente (sem mudança) |
| TST-04 | ✅ `triage-suggest.test.ts` |
| TST-05 | ✅ `triage-agent` (mensagem) |
