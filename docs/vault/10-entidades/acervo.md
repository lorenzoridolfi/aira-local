---
tipo: entidade
tags: [acervo, v4]
aliases: [Acervo, Biblioteca, Acervo compartilhado, Acervo do cliente, ai_crew, Corpus, crew_data]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/domain/entities.py
  - apps/api-ai-squad/app/modules/admin/domain/scope.py
  - apps/api-ai-squad/app/modules/admin/application/use_cases/entities.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/usage.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/tables.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/v3_router.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/catalog_router.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/workflow_projection.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_catalog.py
  - apps/api-ai-squad/scripts/seed_catalog.py
  - apps/api-ai-squad/scripts/seed_readouts.py
  - apps/api-ai-squad/scripts/ingest_ai_crew_dossiers.py
  - docs/handoff-backend/40-estrutura-do-entregavel.md (AD-36 vem da nota 39; AD-37 e v4_0023, a criar)
  - apps/api-ai-squad/migrations/versions/20261022_v4_0012_acervo_aditivo.py
  - apps/api-ai-squad/migrations/versions/20261016_v4_0008_purge_archived.py
  - apps/api-ai-squad/docs/decisions.md (D-4, D-5, A-1 a A-6, AD-1, AD-5, AD-8 a AD-11, AD-15 a AD-21, AD-25, TD-9, MAP-6)
  - apps/api-ai-squad/docs/schema-mapping.md
  - apps/web/src/features/aira-squad/studio/studio-routes.ts
  - apps/web/src/features/aira-squad/studio/lib/copia-do-cliente.ts
  - docs/vault/40-acervo/_indice.md
---

# Acervo

> [!abstract] Em uma frase
> O acervo é a biblioteca de peças reutilizáveis da plataforma (squads, agentes, métodos, dossiês, templates e componentes do entregável), guardada no banco com versão, dono e arquivamento.

## Para que serve

Tudo o que um squad usa vem do acervo: os [[agente|agentes]] que sentam nele, os [[metodo|métodos]] e [[dossie|dossiês]] do repertório deles, o template e os [[modulo|componentes]] do [[entregavel]]. A MJV monta e cuida dessas peças no Squad Studio.

O acervo tem dois donos:

- **Compartilhado:** as peças da MJV, que todo cliente enxerga.
- **Do cliente:** peças só daquele cliente. Quando o cliente tem uma peça com o mesmo nome (slug) de uma compartilhada, **a dele vence** nas leituras feitas para ele.

Cada peça tem **versões**. Uma versão publicada nunca muda: mudar o conteúdo cria a versão seguinte. Uma sessão fixa as versões em que começou, então mexer no acervo não muda uma sessão já em andamento.

## Como funciona

### O que é uma peça

| Peça | Onde se edita | Versão | Exclui de vez? |
|---|---|---|---|
| [[squad]] | Studio, aba Squads e Workflows | o Studio grava rascunho; publicar é outro passo | sim, depois de arquivado |
| [[agente]] | Studio, aba Agentes | grava direto como publicada | sim, depois de arquivado |
| [[metodo]] | Studio, aba Métodos | grava direto como publicada | não, só arquiva |
| [[dossie]] (com seus documentos) | Studio, aba Dossiês | grava direto como publicada | não, só arquiva |
| Template do entregável | não se edita na tela; entra por script | publicada a cada carga que muda o arquivo | não |
| Componente do entregável 🎯 | não se edita na tela; vai entrar pela carga do corpus | idem | não |

🎯 = alvo nesta branch, ainda não existe no motor (spec em `docs/handoff-backend/39` e `40`).

### As regras de versão

1. Cada peça é uma **identidade** (o nome e o dono) com uma lista de **versões**.
2. Existe no máximo **um rascunho** por peça. Gravar de novo reescreve o rascunho.
3. Uma versão **publicada é imutável**. Mudar o conteúdo cria a versão seguinte, publicada.
4. Gravar o mesmo conteúdo **não cria versão** ("nada mudou").
5. A peça aponta para a publicada vigente. Voltar a uma versão anterior é mover esse ponteiro.

### Arquivar e "em uso"

Arquivar tira a peça das listas e das sessões novas, e o nome continua reservado. **Uma peça em uso não se arquiva**: um agente que senta num squad vigente, um método que está no repertório de um agente, um dossiê ligado a um agente ou assento. Conta o uso por qualquer dono: um agente da MJV usado por um squad de cliente não pode ser arquivado. Antes de arquivar, o Studio mostra quem usa. Squad e agente arquivados podem ser excluídos de vez, o que libera o nome.

### Quem lê o quê

```mermaid
flowchart LR
  subgraph Banco["Banco: schema ai_crew"]
    C["Acervo compartilhado"]
    K["Acervo do cliente"]
  end
  C --> L{"Leitura para o cliente X"}
  K --> L
  L -->|"mesmo slug: o do cliente vence"| ST["Studio"]
  L --> MO["Motor da sessão"]
  MO --> P["Pino das versões<br/>na sessão"]
```

Exceção: a sugestão de squads da triagem só oferece squads do próprio cliente, nunca os compartilhados (ver [[triagem]]).

### O retrato `40-acervo/` deste vault

A pasta `40-acervo/` do vault ([[_indice]]) é um **retrato de 21/09/2026** do corpus de arquivos do motor antigo (`crew_data/`): 23 agentes, 43 métodos, 1 dossiê com 26 documentos, 7 squads e os componentes. Foi desse corpus que o banco do acervo foi carregado. **Na v4 a verdade é o banco.** Desde então o Studio edita o banco diretamente, então qualquer peça pode ter mudado: use o retrato como exemplo e mapa, não como estado atual.

## O que a pessoa vê na tela

- **Squad Studio** (`/canvas/studio`): as abas **Squads**, **Workflows** (com um squad aberto), **Agentes**, **Dossiês**, **Métodos** e **Entregável**, mais a aba do cliente quando há cliente escolhido.
- Cada seção abre com a trilha de contagem ("23 agentes / 16 especialistas", "N métodos / <modo>").
- O botão de vínculos reversos mostra quantos usam a peça ("1 squad usa", "N agentes usam") e trava o arquivar.
- Com um cliente escolhido, as listas somam as peças dele, e as cópias aparecem como **Personalizado para {cliente}**. Ver [[camada-do-cliente]].

## Limites de hoje

| O quê | Estado | Detalhe |
|---|---|---|
| Acervo no banco, com versão por peça | ✅ | |
| Leitura escopada por cliente, o do cliente vence | ✅ | |
| Escrita do acervo | ✅ | Só a role `mjv-admin`, com ou sem cliente escolhido |
| Rascunho de squad pelo Studio | ✅ | Publicar é a rota de workflows do admin |
| Templates e componentes pela tela | 🎯 | Entram só por script; o componente no banco também é 🎯 |
| Estado de validação e diário de mudanças por peça | 🎯 | O alvo do PRD; o banco guarda autor e datas, não um diário |
| Cópia do agente na aba do cliente | 🟡 | Ver [[agente]] |
| Sessão lê o acervo da versão em que começou | ✅ | Pino por sessão (agente, método, dossiê, documento) |
| Corpus em arquivos como fonte | 🪦 | O `crew_data/` do motor antigo não é lido pela v4, só pelos scripts de carga |

## Relações

- [[agente]], [[metodo]], [[dossie]], [[recorte]], [[squad]], [[entregavel]], [[modulo]]: as peças.
- [[camada-do-cliente]]: o que a MJV escreve por cliente, ao lado do acervo.
- [[squad-studio]]: onde o acervo se edita.
- [[participantes]]: a galeria que soma os agentes do acervo e as personas sintéticas.
- [[05-procedencia]]: o pino de versões que liga a sessão às peças usadas.
- [[_indice]]: o retrato de 21/09/2026.

> [!example]- Para devs e agentes de IA
> **Onde mora.** Schema `ai_crew` do Postgres. Identidades `squad`, `expert`, `method`, `dossier`, `dossier_slice`, `visual_artifact`; versões `<ent>_version`; arestas `expert_method`, `expert_dossier_line(_slice)`, `expert_tension`, `squad_seat`, `squad_phase_seat`, `squad_method`, `squad_visual_artifact`; tabelas próprias da v4 `orch_*` (`orch_expert_settings`, `orch_method_settings`, `orch_phase_settings`, `orch_run_pin`). Invariantes (`docs/schema-mapping.md` §2): INV-08 um rascunho (`uq_<ent>_version_um_rascunho`), INV-09 ponteiro da própria identidade, INV-10 publicada imutável (trigger `recusa_alterar_publicada`; exceção da `v4_0008` para o purge), slug único por dono (`uq_<ent>_slug_compartilhado`, `uq_<ent>_slug_do_tenant`).
>
> **Escopo.** D-4: leitura = `tenant_id IS NULL` + o tenant do token, o do tenant vence no slug; em SQL `archived_at IS NULL AND (tenant_id = :t OR tenant_id IS NULL) ORDER BY tenant_id NULLS LAST` (MAP-6, `visible_to`/`tenant_first` em `workflow_projection.py`). D-5: exceção na sugestão da triagem. A-6: no admin, sem `x-customer-id` = compartilhado, com ele = o acervo daquele cliente. O assento aponta a identidade (`squad_seat.expert_id`), então a precedência por slug vale onde a peça é resolvida por slug.
>
> **Versão.** A-4 (rascunho reescrito, publicada gera vN+1, "nada mudou" não grava). `action`: `created`, `new_version`, `draft_saved`, `draft_created`, `unchanged` (AD-2, AD-15); no compat, `acao` em português (`criar_identidade`, `nova_versao`, `salvar_rascunho`, `inalterado`; no painel do Studio, `draft_saved` vira `atualizar_rascunho` e `draft_created` vira `criar_rascunho`, `PANEL_ACAO`). AD-21: `POST /squad/v1/squads` nasce rascunho; agentes, métodos e dossiês publicam. Pino: `orch_run_pin(run_id, kind, version_id)` com `kind` em `expert`, `method`, `dossier`, `dossier_slice` (v4_0012).
>
> **Em uso** (`usage.py`): só a versão corrente de identidade não arquivada conta, de qualquer dono. agente ← `squad_seat.expert_id`, `synthesizer_fallback_expert_id`; método ← `expert_method`, `squad_method`; dossiê ← `expert_dossier`, `expert_dossier_slice`, `squad_seat.dossier_id`. Purge (PFS-04, só squad e agente) olha toda versão, inclusive `expert_tension` e `orch_run` do squad.
>
> **Módulo admin** (A-1, A-2, AD-1): `app/modules/admin`, casos de uso `SaveEntity`, `ArchiveEntity`, `GetUsage` (AD-9), rotas `/api/v1/admin/{agents,methods,dossiers,squads}` e `/api/v1/admin/workflows/{key}` (versões, publicar, ativar, visão executável; A-5). Listas por cursor (AD-5). Efeitos depois do commit são de melhor esforço: invalidação do cache do motor (geração global; o que for gravado por fora aparece no TTL de 10 min) e reingestão das fatias no RAG.
>
> **Camada de compatibilidade** (A-7, AD-8, AD-11): `admin/interfaces/http/compat/`, montada na raiz e fora do OpenAPI. `/squad/v1/{squads,agents,methods,dossiers}` com o contrato da v3 (`acao` em português, `referenciado_por` no 409), sempre no compartilhado, menos as leituras de métodos (AD-17, somam o cliente) e as de dossiês (AD-18). Ficha do squad no singular `/squad/v1/squad/{slug}`, sem o prefixo `squad-` (AD-19, AD-20). `/squad/studio/squads/{slug}` grava rascunho (AD-15, AD-16). Biblioteca de leitura `/squad/v1/catalog/{agents,profiles,squads}`. Galeria `/squad/v1/participants` (AD-12 a AD-14). `/squad/v1/templates` (na develop); `/squad/v1/componentes` 🎯 (AD-37, `docs/handoff-backend/40` §3.2); `/squad/v1/processes` 🎯 (ficha publicada de cada squad ativo; a loja do Studio vai se hidratar por ela; `docs/handoff-backend/44` §3.2).
>
> **Scripts** (`apps/api-ai-squad/scripts/`):
> - `seed_catalog.py`: um squad de exemplo publicado (2 fases, 2 participantes) no acervo compartilhado, pelos casos de uso do admin; idempotente. Só local.
> - `seed_readouts.py`: templates (`category='readout'`, com o `.context.json` como contrato), parciais Jinja, lidos de `apps/api-ai-squad-old/crew_data/library/visual-artifacts/`. Só `ENV=local`. 🎯: os componentes (`category='modulo'`, AD-36, nota 39) e o `--force-env`, que publica `max + 1` quando o hash muda (nota 40 R10).
> - `ingest_ai_crew_dossiers.py` (TD-9): cada `dossier_slice_version.body` publicada de dossiê visível vira um `orch_document` e é fatiado e indexado; dry-run por padrão, `--apply` grava; idempotente por checksum; escreve pelos repositórios porque dossiê compartilhado é só leitura pela API. Hoje quebra com `TypeError` (`IngestDocument` pede `storage`, `extractor` e `summarizer`); o conserto é da `docs/handoff-backend/44`.
> - Script de migração dos layouts 🎯 (AD-37, `docs/handoff-backend/40` R12): vai gravar a Estrutura dos squads com template a partir dos `layout.json` do corpus.
>
> **Origem dos dados.** O `ai_crew` compartilhado veio da ingestão do `crew_data/` pelo motor antigo (a "réplica" de `docs/schema-mapping.md`, dump de 05/10/2026). A v4 não lê `crew_data/`; só os scripts de carga leem `apps/api-ai-squad-old/crew_data/`. O vault `40-acervo/` foi gerado por `docs/vault/_scripts/gerar-acervo.py` a partir desse mesmo corpus.
