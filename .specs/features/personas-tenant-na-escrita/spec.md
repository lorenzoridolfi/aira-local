# Persona e preview nascem no tenant real do usuário

Continuação direta de `personas-identidade-via-jwt`, que resolveu a LEITURA do
tenant (401 sem identidade, ramo MJV por `x-customer-id`) mas deixou a ESCRITA
para trás. O SUMMARY daquela feature registrou a pendência textualmente:
*"personas e previews continuam nascendo no tenant `0000…`"*.

## Problema

Toda persona criada é gravada com `tenant_id = 00000000-0000-0000-0000-000000000000`,
o tenant constante de dev — nunca o tenant do usuário que a criou.

A causa não é falta do dado: as rotas **já** resolvem o tenant real via
`get_resolved_tenant_id` e o usam no escopo de consumo (`generation_usage_scope`).
O tenant simplesmente **não é repassado** para o caminho de persistência, e três
camadas conspiram para que a omissão seja silenciosa:

1. `mappers.persona_to_orm` aplica `tenant_id=p.tenant_id or DEV_TENANT_ID`;
2. `SQLAlchemyPreviewRepository.salvar` aplica `tenant_id or DEV_TENANT_ID`;
3. as colunas `tenant_id` têm `server_default=DEV_TENANT_ID` no ORM.

Hoje é inofensivo em tela porque personas e previews são lidas por `user_id`,
nunca por tenant. Deixa de ser no instante em que qualquer leitura, relatório de
consumo ou isolamento passar a escopar por tenant — e o acervo inteiro estará no
balde errado.

### Caminhos de escrita afetados

| ID | Entrada | Onde o tenant se perde |
|----|---------|------------------------|
| C1 | `POST /personas` | a rota não declara `get_resolved_tenant_id`; `PersonaService.salvar` não tem o parâmetro |
| C2 | `POST /personas/gerar` | `gerar_personas_sse` → `_worker_persona` monta `Persona(...)` sem tenant |
| C3 | `POST /personas/gerar-direto` | mesmo worker |
| C4 | `GET /personas/gerar-direto/stream` | o ticket **já carrega** o tenant; ele só chega ao usage scope |
| C5 | `POST /personas/confirmar-preview` | mesmo worker |
| C6 | `POST /personas/gerar-preview` | `previews.salvar(tenant_id=None)` |
| C7 | `POST /personas/interno/orquestracao/{job}/concluido` | o meta do Redis só guarda `user_id` (a lambda nunca recebeu tenant) |

Grupos e entrevistas já gravam o tenant correto — não são tocados.

## Requisitos

- **R1** — Persona criada por qualquer caminho (C1–C7) é gravada com o tenant
  efetivo do usuário que a criou, o mesmo que a leitura usaria.
- **R2** — Preview gerado (C6) é gravado com o tenant efetivo.
- **R3** — Quando o caminho de escrita não informa tenant (C7: o callback da
  lambda não tem request), o sistema resolve o tenant **consultando o usuário
  pelo id** em `public.users`.
- **R4** — A resolução por dono (R3) substitui o fallback `DEV_TENANT_ID` como
  rede de segurança: nenhuma escrita cai no tenant constante por omissão.
- **R5** — Sem tenant informado E sem dono resolvível, a escrita **falha alto**
  com erro de domínio explícito, em vez de gravar `0000…`.
- **R6** — As personas e previews já gravadas em `0000…` são remapeadas para o
  tenant do dono por migration idempotente, que pode rodar mais de uma vez e
  independe de a `n4g5b6c7d8e9` já ter sido aplicada.
- **R7** — Linha órfã (dono ausente de `public.users`, ou usuário sem tenant)
  permanece em `0000…` e é reportada no log da migration. Tenant não se inventa.

## Fora de escopo

- Propagar o tenant pela fila SQS / meta do Redis / lambdas (`apps/microservices`).
  Decisão do usuário: o callback resolve pelo dono. Consequência aceita: um MJV
  operando sobre outro cliente (`x-customer-id`) teria o job persistido no tenant
  próprio dele. Hoje sem caso real — `public.mjv_customer_assignments` está vazia
  e a orquestração assíncrona está inerte (nada deployado).
- O fallback `or DEV_TENANT_ID` de `grupo_to_orm`: grupos já recebem tenant em
  todos os caminhos; mexer ali é risco sem ganho nesta entrega.
- Escopar as LEITURAS de persona/preview por tenant. Elas seguem por `user_id`.

## Critério de aceite

- `tests/unit/test_tenant_na_escrita.py` passa: cada caminho C1–C7 grava o tenant
  informado, e o caminho sem tenant resolve pelo dono.
- Nenhuma escrita de persona/preview referencia `DEV_TENANT_ID` — a constante
  sobrevive só como valor histórico (migration + `server_default` da coluna).
- A migration de backfill roda duas vezes seguidas com o mesmo resultado final e
  não toca linha que já tem tenant real.
- Gate: `pytest -q` com `PERSONAS_QUALI_TEST_DB` apontado para o banco de teste
  (sem ele os testes de integração são *skipped* e não provam nada).
