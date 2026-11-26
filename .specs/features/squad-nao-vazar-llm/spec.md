# O cliente nunca conhece a LLM do backend — Specification

## Problem Statement

`POST /squad/triage/suggest` devolvia `{"model": "azure:gpt-5.4"}`. A varredura a partir daí
mostrou que **não era um campo isolado**: o serviço publicava provider e modelo em quatro lugares
diferentes, e um deles (`/health`) está exposto na internet.

O agravante é o roteamento: a regra de prioridade 10 do ALB entrega `/squad/*` direto ao
`api-ai-squad`, **desviando do gateway e sem middleware de auth no app**
(`project_squad_alb_bypassa_gateway_sem_auth`). Ou seja, qualquer um na internet lia qual
fornecedor de LLM a plataforma usa, qual modelo, e — pelo `POST /squad/sessions` — conseguia
*escolher* o modelo que iria rodar.

**Regra primordial declarada pelo produto:** o frontend JAMAIS deve conhecer a LLM executada
pelo backend.

## Goals

- [ ] Nenhuma resposta HTTP revela provider, modelo, endpoint ou deployment.
- [ ] Nenhuma MENSAGEM DE ERRO revela o mesmo pela porta dos fundos.
- [ ] Rastreabilidade ("qual modelo produziu isto") preservada onde só o operador lê: log do
      servidor e coluna persistida.
- [ ] Teste que trava a regra, para ela não voltar num schema futuro.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Fechar o bypass de auth do ALB | É infra (papel SSO read-only) e pendência própria já registrada. Esta feature reduz o dano, não a causa. |
| Rotação de credenciais de LLM | Nenhuma credencial vazou — o que vazava era o NOME do provider/modelo. |
| `GET /squad/models` e o override `models` do `POST /sessions` | **Decisão pendente do usuário** — ver "Superfície restante". |

---

## Inventário do vazamento (verificado no código)

| # | Onde | O que saía | Situação |
| --- | --- | --- | --- |
| 1 | `POST /squad/triage/suggest` → campo `model` | `"azure:gpt-5.4"` | **Corrigido** — campo removido do `SuggestResponse` |
| 2 | `GET /health` e `GET /squad/health` | `{"provider": "azure", "model": "gpt-5.4"}` | **Corrigido** — devolve só `{"status": "ok"}` |
| 3 | `GET /squad/sessions/{id}` → `models_effective` | `{"geral": "azure:gpt-5.4", …}` | **Corrigido** — `response_model_exclude`; segue persistido para auditoria |
| 4 | 502 da triagem | `detail` com a exceção do provider (endpoint, deployment) | **Corrigido** — detalhe fixo; causa só no log |
| 5 | 422 de `models` inválido | `detail` com a exceção de `build_provider` | **Corrigido** — a validação inteira saiu com o campo (item 7) |
| 6 | `GET /squad/models` | catálogo de providers/modelos configurados | **Removido** — rota e `available_models()` apagados |
| 7 | `POST /squad/sessions` campo `models` | cliente ESCOLHE provider/modelo; 200×422 vira oráculo | **Removido** — campo fora do contrato, com `extra="forbid"` |

O front do produto (`apps/web`) **não consome** nada de 6 e 7 (`grep` por `squad/models` e
`models_effective` em `apps/web/src` sai vazio). O único consumidor é a **lab UI** em
`apps/api-ai-squad/static/index.html` (`fetch("/squad/models")`, linha 210), servida pelo próprio
app na raiz — e portanto também pública pela mesma regra do ALB.

---

## Acceptance Criteria

1. WHEN qualquer rota responde THEN o corpo NÃO SHALL conter provider, modelo, endpoint ou
   deployment.
2. WHEN a chamada de LLM falha THEN o `detail` do 502 SHALL ser fixo e a causa completa SHALL ir
   para o log do servidor.
3. WHEN o cliente manda um spec de modelo inválido THEN o 422 SHALL ecoar apenas o valor que o
   próprio cliente enviou.
4. WHEN uma sessão é lida THEN `models_effective` NÃO SHALL sair na resposta, e SHALL continuar
   gravado na coluna correspondente.
5. WHEN o health check é chamado THEN a resposta SHALL ser `{"status": "ok"}` — o ALB avalia
   código HTTP, não corpo.

## Requirement Traceability

| ID | Item | Status | Prova |
| --- | --- | --- | --- |
| LLM-01 | Triagem sem `model` na resposta | Implementado | `test_routes_triage.py::test_resposta_nao_revela_provider_nem_modelo` |
| LLM-02 | `/health` sem provider/modelo | Implementado | `test_nao_vaza_llm.py::test_health_nao_expoe_provider_nem_modelo` |
| LLM-03 | `GET /sessions/{id}` sem `models_effective` | Implementado | `test_nao_vaza_llm.py::test_get_session_nao_expoe_models_effective` |
| LLM-04 | 502 da triagem não vaza a causa | Implementado | `test_routes_triage.py::test_erro_de_llm_nao_vaza_a_causa_para_o_cliente` |
| LLM-05 | 422 de modelo não ecoa a config | Implementado | `test_nao_vaza_llm.py::test_422_de_modelo_invalido_nao_ecoa_a_config_do_servico` |
| LLM-06 | `GET /squad/models` removido | Implementado | `test_nao_vaza_llm.py::test_rota_de_catalogo_de_modelos_nao_existe` |
| LLM-07 | Override `models` fora do contrato | Implementado | `test_nao_vaza_llm.py::test_escolher_modelo_e_rejeitado_sem_revelar_a_config`; `test_create_contract.py` |

---

## O que a remoção de LLM-06/07 arrastou

Decisão do usuário: **remover os dois**. O cliente não escolhe mais modelo, em nenhuma
circunstância.

- `GET /squad/models` apagado, e com ele `available_models()` + `_configured_providers()` em
  `llm/provider.py` — o único chamador era a rota.
- `CreateSession.models` fora do contrato, com `model_config = ConfigDict(extra="forbid")`: quem
  ainda mandar o campo recebe **422**, não um descarte em silêncio.
- `_validate_models` apagada (sem campo, não há spec a validar) e `_effective_models()` passou a
  ler só a config — continua gravado como auditoria.
- `_run_session` perdeu o parâmetro `models`: `CrewRunner()` usa `get_llm_provider()` /
  `get_synth_provider()`, ambos fail-loud no boot.
- `store.create_session` não grava mais a coluna `models`, e `get_resume_info` não a devolve —
  **retomar uma sessão antiga que tenha override gravado passa a rodar na config do operador**,
  deliberadamente, para não reanimar escolha de modelo feita por cliente. A coluna continua na
  tabela (sessões históricas); nenhuma migration foi necessária.
- Lab UI (`static/index.html`): os dois selects de modelo e o `loadModels()` saíram. O lab agora
  roda no que o operador configurou — mesma regra do resto do serviço.

**Único custo funcional:** não há mais como trocar o modelo por sessão pela lab UI. Trocar modelo
virou operação de ambiente (env + restart), que é o que o serviço já exige para tudo o mais.

## Success Criteria

- [ ] `pytest` verde nos casos novos (5 asserções de não vazamento).
- [ ] Varredura manual das respostas das rotas de `/squad/*` sem nenhuma pista de LLM.
- [ ] UAT: `curl` do `/health` e do `/squad/triage/suggest` **pelas duas entradas** (gateway com
      Bearer e ALB direto) confirmando que nenhum corpo cita provider/modelo.
