# SUMMARY — personas-tenant-na-escrita

## O que mudou

O tenant efetivo do usuário passa a chegar até a gravação de persona e de preview.
Antes, as rotas resolviam o tenant (`get_resolved_tenant_id`) e o usavam apenas no
escopo de consumo; o caminho de persistência não o recebia, e três camadas
transformavam essa omissão em gravação silenciosa no tenant constante de dev.

### Produção

| Arquivo | Mudança |
|---|---|
| `adapters/persistence/tenant_resolution.py` | **novo** — `tenant_do_dono()`: tenant por `public.users.id`, dentro de SAVEPOINT |
| `adapters/persistence/repositories.py` | `PersonaRepository.criar/inserir` e `PreviewRepository.salvar` resolvem o tenant efetivo (informado → dono → `TenantNaoResolvido`) |
| `adapters/persistence/mappers.py` | `persona_to_orm` deixa de aplicar `or DEV_TENANT_ID` |
| `domain/errors.py`, `domain/__init__.py` | `TenantNaoResolvido` |
| `adapters/http/error_handlers.py` | `TenantNaoResolvido` → 500 |
| `application/persona_service.py` | `salvar(..., tenant_id)` |
| `application/preview_service.py` | `gerar_preview(..., tenant_id)` |
| `application/persona_generation.py` | `tenant_id` em `_worker_persona`, `gerar_personas_sse`, `gerar_direto_sse`, `confirmar_preview_sse` |
| `adapters/http/routes/personas.py` | 5 rotas repassam o tenant; `POST /personas` ganhou a dependência |
| `adapters/http/routes/personas_gerar_stream.py` | o tenant do ticket vai para a geração |
| `ports/repositories.py` | contrato de tenant documentado |
| `alembic/versions/q7j8e9f0a1b2_…` | **novo** — rebackfill idempotente das 4 tabelas |

### Decisões do usuário

- **Caminho assíncrono (C7)**: sem tocar as lambdas. O callback interno não informa
  tenant e a resolução por dono cobre. Consequência aceita: um MJV operando para
  outro cliente teria o job persistido no tenant próprio — sem caso real hoje
  (`mjv_customer_assignments` vazia, orquestração inerte).
- **Fallback**: a consulta por dono substitui o `or DEV_TENANT_ID`. Não resolvendo,
  falha alto.
- **Backfill**: migration nova idempotente, que não depende de a `n4g5b6c7d8e9` já
  ter sido aplicada.

## Por que a resolução por dono roda em SAVEPOINT

A consulta usa a MESMA sessão da escrita em curso. No Postgres, um erro de SQL
aborta a transação inteira — um `user_id` que não é UUID, ou um banco sem o schema
`public`, derrubaria o INSERT seguinte com "current transaction is aborted", um
sintoma sem relação com a causa. Com `begin_nested()`, a falha fica contida e a
escrita segue para falhar (se for o caso) por `TenantNaoResolvido`.
`tests/integration/…::test_falha_de_resolucao_nao_aborta_a_transacao` fixa isso.

## Verificação por mutação

Cada teste foi validado contra o defeito que ele deve pegar:

| Mutação | Resultado |
|---|---|
| `persona_to_orm` volta a aplicar `or DEV_TENANT_ID` | falha `test_mapper_de_persona_nao_injeta_o_tenant_constante` |
| `POST /personas` deixa de repassar o tenant | falha `test_post_personas_repassa_o_tenant_do_request` |
| `_worker_persona` perde o parâmetro `tenant_id` | falha `test_worker_grava_o_tenant_no_objeto_persistido` |
| o worker recebe o tenant mas não o grava na `Persona` | falha o mesmo teste |
| a rede do repositório volta a ser o tenant constante | falham 6 testes de integração |
| `tenant_do_dono` perde o `begin_nested()` | falha `test_falha_de_resolucao_nao_aborta_a_transacao` |

⚠️ Duas mutações **escaparam na primeira rodada**:

1. A do worker: os testes de rota usam um fake de serviço que aceita qualquer
   kwarg, então nada provava o elo serviço → worker → objeto. Os dois testes
   finais do arquivo unitário existem por causa disso.
2. A do savepoint: o teste usava um `user_id` que não é UUID, e esse erro é do
   DRIVER — não abre transação abortada, então passava com ou sem `begin_nested()`.
   O teste passou a derrubar `public.users`, o que produz erro **do servidor**.

## Efeito colateral nos testes existentes

O fail-loud tornou 22 testes de integração vermelhos: eles criavam persona sem
tenant e com um dono ausente de `public.users` — um mundo que a FK
`fk_personas_user_id` não permite no banco real. O conftest de integração passou a
semear os donos das fixtures (com tenants distintos entre si e do tenant de dev), e
`test_routes.py` ganhou o override de `get_resolved_tenant_id`, que faltava.

Três dublês de `_worker_persona` nos testes tinham assinatura fixa e passaram a
receber `tenant_id`. O `TypeError` acontecia DENTRO da task do worker, então o
sintoma não foi falha e sim **travamento**: `_drenar_sequencial` espera a sentinela
`None` na fila para sempre. O worker de produção tem `finally: queue.put(None)`,
então isso é armadilha de teste, não defeito de runtime.

## Gate

- Com banco (`PERSONAS_QUALI_TEST_DB`): **638 passed, 0 falhas**.
- Sem banco (como o CI roda hoje): 544 passed, 94 skipped — os 94 são justamente
  os de integração, que é onde a gravação do tenant é provada de verdade.

## Pendências

- **A migration `q7j8e9f0a1b2` não foi aplicada em banco nenhum.** Ela roda no
  deploy (o entrypoint executa `alembic upgrade head`).
- A `n4g5b6c7d8e9` continua pendente conforme registrado na feature anterior; a
  ordem entre as duas é irrelevante — ambas convergem para o mesmo estado.
- `grupo_to_orm` mantém o `or DEV_TENANT_ID`. Grupos recebem tenant em todos os
  caminhos, então é código inalcançável hoje — mas é a mesma armadilha à espera
  de um caminho de escrita novo.
