# Exportar o relatório de uso da LLM pelo card da sessão

Pedido (16/10/2026): "no front-end adicione ao card de sessão de trabalho uma opção para exportar
o relatório que será gerado pela api-ai-squad". Base: feature `api-ai-squad-v4-relatorio-uso-llm`
(AD-28; `orch_llm_call` + `scripts/llm_usage_report.py`).

Decisões do usuário (16/10): **só `mjv-admin`**; **sem modelo/deployment** na exportação HTTP
(regra "nunca expor a LLM ao cliente"); **download `.md`**.

## Problema

O relatório só existe como script de servidor (`DATABASE_URL`). Quem está na tela não tem como
obtê-lo; e a regra do produto proíbe que resposta HTTP revele provider/modelo/deployment.

## Dois assuntos, duas entregas

| Entrega | Escopo | Branch |
| --- | --- | --- |
| Backend | rota `GET /squad/v1/session/{id}/llm-report` na v4 | `feat/api-ai-squad-v4-relatorio-uso-llm` (mesma feature) |
| Front | item "Exportar relatório de LLM" no menu ⋮ do card | `feat/web-squad-exportar-relatorio-llm` (commit só com confirmação — skill aira-front) |

## Requisitos — backend

- **EX-01** `GET /squad/v1/session/{id}/llm-report` (compat router, JWT `ReadPrincipal`) devolve
  `200 text/markdown; charset=utf-8` com `Content-Disposition: attachment;
  filename="relatorio-llm-<AAAA-MM-DD>-<id curto>.md"`, o mesmo relatório do script.
- **EX-02** Só `mjv-admin` (por **papel**, nunca por scope — mesma regra do `require_mjv_admin`);
  outro papel → 403. O guarda sai de `admin/_common.py` para `app/shared/application` e os dois
  módulos o usam (sem duplicar).
- **EX-03** Escopo de tenant como as outras rotas da sessão: run de outro tenant → 404 (mjv-admin
  com `x-customer-id` vê o cliente escolhido; sem cliente — `unscoped` — vê qualquer um).
- **EX-04** Exportação HTTP **não** contém modelo/deployment: sem coluna "Modelo" no índice, sem
  campo "Modelo" na chamada, sem `model_id` dos metadados, e o `error` vira só a **classe** da
  exceção (a mensagem do provider pode trazer endpoint/deployment). O script segue completo
  (operador). Uma flag `for_client` (ou equivalente) no render decide.
- **EX-05** Sessão sem chamadas gravadas → 404 com detalhe fixo
  "Relatório indisponível: esta sessão não tem chamadas registradas." (sem nome de flag/config).
- **EX-06** Uma só implementação do relatório: render + leitura vão para o `app` (application:
  render puro e tipos; infrastructure: leitura SQL na sessão do container). O script vira casca
  fina sobre eles. Nada de cópia.

## Requisitos — front

- **EX-07** No menu ⋮ do `SquadSessionCard`, item "Exportar relatório de LLM" (ícone de download/
  arquivo), **só para mjv-admin** (escondido, não desabilitado — convenção de `app-role.ts`),
  oculto enquanto a sessão está rodando (o menu já some com `canCancel`).
- **EX-08** Clique → `GET` da rota com token e `x-customer-id` (o mesmo `tenantHeaders` das
  outras ações) → baixa o `.md` com o nome do `Content-Disposition` (fallback
  `relatorio-llm-<id>.md`) usando o helper existente `baixarTexto`.
- **EX-09** Enquanto baixa, o item não dispara de novo; erro → toast no padrão da lista
  ("Não foi possível exportar o relatório. Tente novamente."); 404 → toast com o detalhe do
  backend.
- **EX-10** Testes no padrão vizinho (`SquadSessionCard.test.tsx` e um teste de lista): item
  visível só para mjv-admin, chama o serviço com id/token/cliente, baixa com o nome certo, erro
  vira toast.

## Fora do escopo

| Item | Motivo |
| --- | --- |
| Reaproveitar "Baixar auditoria" (`AUDIT_EXPORT`, rota `logs.md` inexistente) | outro assunto; fica como está |
| Exportar para usuário do cliente | decisão do usuário: só mjv-admin |
| PDF/HTML | decisão do usuário: `.md` |
| Exportação no detalhe/canvas da sessão | pedido é o card |

## Rastreabilidade

| ID | Status |
| --- | --- |
| EX-01..06 (backend) | Done |
| EX-07..10 (front) | Done |
