# Relatório de uso da LLM da geração de pesquisa (entrevista)

Pedido (09/11/2026): "a geração de pesquisa não está registrando os dados assim como foi realizado
na geração de personas. Crie o mesmo relatório de geração de personas para geração de pesquisa. E
somente o mjv-admin poderá baixar ambos os relatórios."

Base: `api-personas-relatorio-uso-llm` (PRL-01..24, !639) — tabela `personas.llm_call`,
`render_report`, rota e item no ⋮ do card de grupo. Branch `feat/api-personas-relatorio-llm-pesquisa`
(de `develop` fe969cad).

## Diagnóstico (banco local, 09/11)

As chamadas da pesquisa **são gravadas** (95 linhas `quali_*` hoje), mas:

| Campo | Personas | Pesquisa |
| --- | --- | --- |
| `user_name` | 100% | **0%** |
| vínculo com a unidade do relatório | `grupo_id` / `persona_id` | **nenhum** |
| persona da resposta | `persona_id` + "persona i/n · nome" | **ausente** |
| detalhe do motivo | sim | **ausente** (bloco/pergunta da síntese) |

O `correlation_id` de todas as `quali_*` (questionário, entrevista, sínteses) é o **id da
entrevista** — `generation_usage_scope(tenant, user, entrevista_id)` nas rotas. É o elo para o
relatório e para o backfill.

## Jornada da pesquisa

| Etapa | Operação |
| --- | --- |
| 1. Objetivo e público (setup) | sem LLM |
| 2. Questionário | `quali_questionnaire` |
| 3. Entrevista com cada persona | `quali_interview_persona` |
| 4. Síntese por bloco | `quali_synthesis_block` |
| 5. Síntese por pergunta | `quali_synthesis_question` |
| 6. Síntese geral | `quali_synthesis_overall` |

## Requisitos

### Gravação
- **PRP-01** `personas.llm_call` SHALL ganhar `entrevista_id` (text NULL, índice
  `(entrevista_id, created_at)`), em migration nova após `y5r6s7t8u9v0`, com backfill:
  `entrevista_id = correlation_id` onde `operation LIKE 'quali\_%'` e o `correlation_id` existe
  em `personas.entrevistas.id`.
- **PRP-02** O escopo da chamada (`LlmCallScope`) SHALL carregar `entrevista_id`; toda rota/serviço
  que abre `generation_usage_scope` com o id da entrevista SHALL abrir também o escopo da chamada
  com `entrevista_id` e `user_name` (`x-user-name`; nos streams por ticket, do payload do ticket).
- **PRP-03** A resposta de cada persona SHALL gravar `persona_id` e detalhe
  `persona i/n · <nome>`; as sínteses SHALL gravar detalhe do bloco / da pergunta quando o ponto
  de chamada o tiver.

### Relatório
- **PRP-04** Relatório por pesquisa: chamadas com `entrevista_id = :id` **ou**
  (`entrevista_id IS NULL` e `correlation_id = :id` e `operation LIKE 'quali\_%'`), ordem
  `(created_at, id)`.
- **PRP-05** Mesmo template e helpers do relatório de grupo (uma só implementação de formatação):
  cabeçalho (pesquisa, cliente, grupo, usuário, período), objetivo e roteiro quando houver, resumo
  pelas etapas da jornada acima, por tipo de chamada, **por persona entrevistada**, índice com
  âncoras, linha do tempo com prompt e resposta abertos, "Como ler".
- **PRP-06** Script: `--entrevista <id>` ao lado de `--grupo <id>` (exatamente um), stdout,
  `DATABASE_URL`.
- **PRP-07** Rota `GET /personas/entrevistas/{id}/llm-report` → `.md`
  (`relatorio-llm-pesquisa-<AAAA-MM-DD>-<id curto>.md`), sem modelo/deployment, erro só com a
  classe; pesquisa de outro tenant ou inexistente → 404; sem chamadas → 404 "Relatório
  indisponível: esta pesquisa não tem chamadas registradas."

### Só mjv-admin (os dois relatórios)
- **PRP-08** As duas rotas (`/grupos/{id}/llm-report` e `/entrevistas/{id}/llm-report`) SHALL
  responder 403 a qualquer papel que não seja `mjv-admin`, inclusive `mjv-member`.
- **PRP-09** Os dois itens "Exportar relatório de LLM" (card de grupo e card de pesquisa) SHALL
  existir só para `mjv-admin` (escondidos, não desabilitados).

### Front
- **PRP-10** Item "Exportar relatório de LLM" no ⋮ do `QualiCard`, via `apiFetch` blob (refresh
  no 401), toasts no padrão do card de grupo, trava de duplo clique.

## Fora do escopo
- Fluxo assíncrono de entrevista em lambda (se existir) — registrar se encontrado.
- Retenção/expurgo.

## Rastreabilidade
| ID | Status |
| --- | --- |
| PRP-01..03 | Done (sem commit) |
| PRP-04..07 | Done (sem commit) |
| PRP-08..09 | Done (sem commit) |
| PRP-10 | Done (sem commit) |

## Desvios da implementação (09/11)

- Não há stream por ticket nem lambda no fluxo da pesquisa: `user_name` vem de `x-user-name` em todas as rotas.
- Os services de entrevista e síntese também abrem `llm_call_scope(entrevista_id=...)`, sem depender da rota.
- Migration `z6s7t8u9v0w1` (entrevista_id + backfill) obrigatória antes do deploy; o relatório do grupo não depende dela.
- 404 de pesquisa inexistente/outro tenant/excluída: "Pesquisa não encontrada.".
- Questionário sem `pesquisa_id` UUID (ou com adoção rejeitada no /v2) fica fora do relatório daquela entrevista.
- Front: item só no card em grade (`QualiCard`), como no grupo; download comum em `src/lib/relatorio-llm.ts`.
- Validado com dado real (pesquisa 620ab5ae, 47 chamadas antigas ligadas pelo backfill); chamadas antigas não têm usuário nem persona.
