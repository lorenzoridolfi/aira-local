# 42. Construir o backend da Flint sobre a develop: frentes, ordem e o que sobe junto

03/11/2026. Ponto de partida: a develop em `de2b3f1cc`, cuja head de migrations é
`v4_0017_attachment_summary` e cujas decisões do motor vão até a AD-35. Nesta branch o front
(`apps/web`) já é o da Flint e chama as rotas abaixo. O backend está como na develop, e o
conteúdo autoral já está no repositório:

- `apps/api-ai-squad/corpus/library/**`: os 40 contratos de componente (`modulos/*/contrato.json`),
  os 4 `*.layout.json` dos templates e a base do readout. A `v4_0025` carrega esse conteúdo no
  banco (nota 40).
- `apps/api-ai-squad-old/crew_data/library/visual-artifacts/**`: a mesma família de contratos
  e layouts no corpus antigo, que o `scripts/seed_readouts.py` lê.

Cada frente tem a sua nota, que se lê sozinha. Esta nota junta o que só aparece na soma:
dependências, a cadeia de migrations, a ordem de deploy e a numeração das decisões.

Caminhos do motor relativos a `apps/api-ai-squad/`.

## 1. As frentes

| Nota | Frente | Serviço | Migrations | Depende de |
|---|---|---|---|---|
| **39** | Contrato por componente: o componente é `visual_artifact` `modulo`, e a síntese é montada pelas abas | motor | `v4_0020` | — |
| **40** | Estrutura do entregável: `deliverable_layout` com nome e guardas no `PUT`, catálogo de componentes, `generates`, corpus no banco, migração dos squads de template composto | motor | `v4_0025` | 39 |
| **41** | Chat da sala: a voz da Flint, a trava da sessão por pessoa, o roteiro de chat (propor, gravar, ensaiar) | motor | `v4_0021`, `v4_0022` | 43 só para o `destino` do ensaio (41 R19, com modo de transição) |
| **43** | Chat da sessão até o run: classificador, contexto novo, ajuste no gate, run derivado, versões, SSE (CHT-01..18) | motor | `v4_0023`, `v4_0024` | 41 (as colunas da `v4_0021`/`v4_0022` vêm antes na cadeia) |
| **44** | Studio no v4: compositor (`/squad/studio/propose`), fichas dos processos, leituras da aba do cliente, extração de texto do dossiê, script de ingestão | motor | — | 40 (catálogo e layout do template) |
| **45** | Provedor Anthropic (`LLM_PROVIDER=anthropic`) e harness de avaliação de qualidade | motor | — | 41 e 44 só para o harness (ensaio e fichas); tem `--sem-fichas` |
| **46** | Documentos do espaço: Office e texto em markdown sem Textract, novos formatos no upload, prévia, razão da falha da indexação | `api-app` | — | — |

A 45 (provedor) e a 46 são independentes e podem andar em paralelo com qualquer outra. Para a
tela, a ordem que mais destrava é: 39 → 40 → 44, e em paralelo 41 → 43.

## 2. Cadeia de migrations

Os números seguem a ordem em que a cadeia fica na develop. Quem implementar fora dessa ordem
ajusta a `down_revision` para a head do momento e mantém o nome.

**Renumerada em 16/11/2026.** Depois desta nota, duas migrations de outras frentes entraram na
develop e ocuparam os números 0018 e 0019:

| Revision | `down_revision` | O que faz | Origem |
|---|---|---|---|
| `v4_0018_slice_description` | `v4_0017_attachment_summary` | `dossier_slice_version.description text NULL` | fix/dossiers |
| `v4_0019_run_paused` | `v4_0018_slice_description` | `orch_run.status` aceita `PAUSED`, e o índice `uq_orch_run_tenant_em_andamento` passa a cobri-lo | spec `api-ai-squad-v4-pausar-sessao` |

Por isso a cadeia da Flint começa na `v4_0020` e desce da `v4_0019_run_paused`. As notas 39, 40,
41 e 43 foram atualizadas no mesmo dia. Para quem tiver um texto anterior (cópia, MR, conversa),
a correspondência é:

| Número antigo | Vale |
|---|---|
| `v4_0018_visual_artifact_modulo` | `v4_0020_visual_artifact_modulo` |
| `v4_0019_session_lock` | `v4_0021_session_lock` |
| `v4_0020_squad_chat_script` | `v4_0022_squad_chat_script` |
| `v4_0021_session_lineage` | `v4_0023_session_lineage` |
| `v4_0022_lineage_version_unique` | `v4_0024_lineage_version_unique` |
| `v4_0023_deliverable_corpus` | `v4_0025_deliverable_corpus` |

A cadeia planejada, já com os números novos:

| Revision | `down_revision` | O que faz | Nota |
|---|---|---|---|
| `v4_0020_visual_artifact_modulo` | `v4_0019_run_paused` | `ck_visual_artifact_category` aceita `modulo` | 39 §4 |
| `v4_0021_session_lock` | `v4_0020_visual_artifact_modulo` | `orch_run.lock_sub`, `lock_name`, `lock_until`, nulas | 41 §4 |
| `v4_0022_squad_chat_script` | `v4_0021_session_lock` | `squad_version.chat_script jsonb NOT NULL DEFAULT '[]'` | 41 §4 |
| `v4_0023_session_lineage` | `v4_0022_squad_chat_script` | linhagem em `orch_run`, `copied_from_step_id` em `orch_run_step`, `moment`/`intent`/`effect` em `orch_chat`, tabela `orch_run_context` | 43 §4 |
| `v4_0024_lineage_version_unique` | `v4_0023_session_lineage` | índice único parcial `uq_orch_run_lineage_version` | 43 §4 |
| `v4_0025_deliverable_corpus` | `v4_0024_lineage_version_unique` | `ck_visual_artifact_category` aceita `layout` e o corpus do entregável entra no banco | 40 §4 |

Todas são aditivas. A `v4_0024` falha se houver versão repetida numa linhagem (só acontece se
a `v4_0023` rodou sozinha e alguém criou run derivado entre as duas). O `api-app` (nota 46)
não tem migration: usa `documents.metadata`, que já existe.

## 3. Ordem de deploy

1. `alembic upgrade head` no motor, do container. A imagem passa a levar `corpus`
   (`COPY --chown=app:app corpus ./corpus` no `Dockerfile`, nota 40 §8): a `v4_0025` lê os
   contratos de lá. O `seed_readouts --force-env` deixa de ser passo de deploy; ele fica para o
   ambiente local ou para um corpus mudado entre migrations.
2. Só onde houver squad de template composto sem estrutura:
   `python -m scripts.migrate_deliverable_layouts --dry-run --force-env`, ler a lista e rodar
   sem `--dry-run` (nota 40 §8). Idempotente.
3. Subir **API e worker do motor juntos**: o ORM dos dois lê as colunas novas de `orch_run`,
   `orch_chat` e `squad_version`.
4. `api-app` a qualquer momento (nota 46 §8). Pede `s3:ListBucket` no IAM e a conferência do
   binário do `@napi-rs/canvas` na imagem alpine.
5. Provedor Anthropic, se for usado no ambiente: só pelo secret (`LLM_PROVIDER`,
   `ANTHROPIC_*`, `MODEL_PRICING`), sempre de forma aditiva (nota 45 §8).

As guardas do `PUT` da ficha (40 R1, R2) e a carga do corpus sobem no mesmo deploy. Guarda sem
corpus é 422 `invalid_reference` em todo salvamento de squad que tenha estrutura.

## 4. Gateway e limites

- O gateway repassa `/squad/*` e `/app/*` inteiros (`apps/api-gateway/src/app.ts`): nenhuma
  rota nova precisa ser registrada.
- `TIMEOUTS.SQUAD` = 120 s (`apps/api-gateway/src/config/constants.ts`). Pesa na proposta e no
  ensaio do roteiro (41 §3) e no compositor (44). O ensaio aceita até 12 linhas, 4 em paralelo.
- O `POST /squad/v1/session/{id}/chat` em SSE (43) passa com JWT, como o JSON. O proxy não pode
  bufferizar `text/event-stream` nessa rota.
- `POST /squad/v1/rag/extract-text` (44) recebe o corpo cru, como o upload de anexo da AD-35.
- `TIMEOUTS.APP` = 15 s. A primeira página de um PDF grande na prévia (46) pode passar disso.

## 5. O que o front supõe do `PUT` da ficha

O header do Studio grava por um botão só, e ele depende de como o `PUT` da ficha trata
versão publicada e rascunho (`app/modules/admin/application/use_cases/entities.py`, `_save`).
Esse comportamento já existe na develop e **não pode mudar** com as frentes acima:

| Botão | Chamadas | Por que funciona |
|---|---|---|
| Salvar squad, squad ativo | `PUT /squad/v1/squads/{slug}` | sobre a versão publicada o `PUT` grava versão nova já publicada |
| Salvar squad, rascunho | `PUT` e `POST /squad/studio/squads/{slug}/publish` | sobre o rascunho o `PUT` só o reescreve |
| Salvar rascunho, squad ativo | `POST …/unpublish` e depois o `PUT` | o unpublish deixa um rascunho, e o `PUT` reescreve esse rascunho em vez de publicar |

Se o `PUT` sobre a versão ativa deixar de publicar, ou o unpublish deixar de criar o rascunho,
o botão quebra em silêncio. O `deliverable_layout` (40) e o `chat_script` (41) entram nesse
mesmo `PUT`: os dois seguem "chave presente substitui, ausente mantém".

## 6. Decisões de arquitetura

As notas descrevem as decisões a registrar em `apps/api-ai-squad/docs/decisions.md`. Para os
números não colidirem entre frentes, use esta numeração:

| AD | Decisão | Nota |
|---|---|---|
| AD-36 | Com abas declaradas, a síntese é montada pelos componentes, e o entregável existe sem template | 39 §6 |
| AD-37 | A estrutura do entregável é do squad: tem nome e é validada no `PUT` contra os componentes publicados | 40 §6 |
| AD-38 | A sessão tem trava por pessoa, em `orch_run` | 41 §6 |
| AD-39 | O squad guarda o roteiro de chat; a Flint o propõe e o autor o valida | 41 §6 |
| AD-40 | O roteiro de chat se ensaia contra uma sessão concluída, com um juiz | 41 §6 |
| AD-41 | O chat da sala fala como a Flint e trata anexo, artefato e conversa como dado | 41 §6 |
| AD-42 | O "Sugerir squad" do Studio tem compositor no v4 | 44 §6 |
| AD-43 | Toda mensagem do chat passa por um classificador | 43 §6 |
| AD-44 | Contexto novo durante a execução entra na primeira fase que ainda não começou | 43 §6 |
| AD-45 | Refazer cria um run derivado; cada run da linhagem é uma versão do entregável | 43 §6 |
| AD-46 | `LLM_PROVIDER=anthropic` fala com a Claude API pelo SDK oficial | 45 §6 |
| AD-47 | O ensaio do roteiro passa pelo classificador, e a premissa é só fato de partida errado | 41 §6 e 43 §6 |
| AD-48 | Os ajustes menores da revisão do chat | 43 §6 |
| AD-49 | O compositor recebe o squad da tela e tem três modos; a sugestão de elenco é o modo completar | 44 §6 |
| AD-50 | O corpus do entregável entra no banco pela `v4_0025`, e o template diz os próprios componentes | 40 §6 |

A avaliação de qualidade (45) e a nota 46 (fora do motor) não têm AD. Se a develop ganhar
outra AD antes, desloque a tabela inteira.

## 7. Pontos abertos que atravessam as notas

- **CHT-16.** A spec de produto (`docs/planning/ai-squads-interacoes-do-chat.md`) não define
  um CHT-16 que o motor precise atender; a nota 43 não o cita. Confirmar com o produto.
- **Prévia de documento do espaço (46).** As rotas `GET …/documents/:id/text` e `…/pages`
  ainda não têm tela no `apps/web`. Só a razão da falha (`metadata.indexError`) é consumida
  hoje. Prioridade baixa até a tela existir.
- **Slug do ensaio (41).** O ensaio compara o `squad_slug` da sessão com o slug do Studio.
  Conferir que os dois têm a mesma forma (o prefixo `squad-` da AD-20) antes de fechar a rota.
- **Texto do cartão de refazer (43).** O motor muda a frase da proposta de refazer, mas o
  `ProposalChatCard.tsx` ainda escreve a frase antiga, e o teste dele a fixa. É ajuste de front.

## 8. Fora desta integração

- O que as seções 9 de cada nota listam.
- As rotas do mapa (nota 00) marcadas ❌ que nenhuma nota desta série cobre (busca web,
  comportamentos, cópia do squad do cliente).
