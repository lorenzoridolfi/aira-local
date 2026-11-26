---
tipo: entidade
tags: [entidade, recorte, conhecimento, v4]
aliases: [Recorte, Recortes, Documento, Documento do dossiê, Slice, dossier_slice]
data: 2026-11-02
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/tables.py (dossier_slice, dossier_slice_version)
  - apps/api-ai-squad/app/modules/admin/domain/entities.py (DossierSlice)
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_catalog.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/toolbox.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/prompts.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/prompts/session/material_tools_dossier.v1.txt
  - apps/api-ai-squad/app/modules/orchestration/application/engine/prompts/session/material_dossier.v1.txt
  - apps/api-ai-squad/app/modules/orchestration/domain/step.py (lens_citable_refs)
  - apps/api-ai-squad/migrations/versions/20261023_v4_0015_dossier_slice_removed.py
  - apps/web/src/features/aira-squad/studio/lib/dossier-to-knowledge.ts
  - D:\Git\aira-v1\skills\aira-ux-writing\KNOWLEDGE.md (04/09: documento, nunca slice)
---
# Recorte

> [!abstract] Em uma frase
> O recorte é um documento dentro de um dossiê, um texto sobre um tema só, e é a unidade que o agente abre, lê e cita.

## Para que serve

Um dossiê de setor pode ter dezenas de temas: regulação, comportamento do consumidor, concorrentes, fraude. O agente não precisa de tudo para cada tarefa. O recorte deixa ele abrir **só o tema que interessa** e citar a fonte com precisão (`[fonte: comportamento-pme.md]`).

Na tela o recorte se chama **documento**. "Recorte" é o nome que o vault e a especificação usam; "slice" é só o nome no código.

## Como funciona

```mermaid
flowchart LR
  A["Agente declara:<br/>dossiê + propósito<br/>+ documentos (opcional)"] --> B["Assento pode restringir<br/>a um dossiê"]
  B --> C["Catálogo da lente na fase<br/>dossiê/arquivo.md: propósito"]
  C -->|abrir_dossie| D["Texto do documento<br/>(versão fixada na sessão)"]
  D --> E["Registro: o que a lente abriu"]
  D --> F["Texto da lente com<br/>[fonte: arquivo.md]"]
  E --> G["Entregável confere<br/>a fonte citada"]
  F --> G
```

1. **Declaração.** No cadastro do [[agente]], cada linha de dossiê pode listar documentos. Com lista, só eles entram; sem lista, entram todos os documentos publicados do dossiê.
2. **Catálogo.** Na fase, a lente recebe a lista dos documentos que pode abrir, cada um com o propósito escrito pelo admin. O texto não vem junto.
3. **Abertura.** A lente abre um documento por chamada. Cada abertura gasta do orçamento: até 45 mil caracteres por documento (o excesso chega cortado com `[…]`) e 100 mil por lente. Pedido fora do catálogo, repetido ou acima do orçamento recebe uma recusa em texto.
4. **Versão fixa.** A sessão fixa a versão de cada documento que leu. Se alguém editar o documento no meio da sessão, a retomada continua lendo a mesma versão.
5. **Registro.** O passo da lente guarda os documentos que ela de fato recebeu. O entregável usa esse registro para conferir se a fonte citada foi mesmo lida (ver [[05-procedencia]]).

### Exemplo

No acervo gerado em 21/09, o dossiê [[setor-financeiro]] tinha 26 recortes, como `comportamento-pme.md` e `estrutura-e-regulacao.md`. Um especialista de setor que declara `setor-financeiro` com o propósito "dimensionar o mercado PME" vê no catálogo `setor-financeiro/comportamento-pme.md: dimensionar o mercado PME` e abre só esse arquivo quando a tarefa pede.

## O que a pessoa vê na tela

- Em **Dossiês** (Studio e Biblioteca), o dossiê aberto lista os **documentos**; cada um com **Tema**, **Descrição**, **Tags** e o texto, em modo **Preview** ou **Código**.
- Ações do documento: **Renomear**, **Excluir**, **Mover para…** (diálogo **Dossiê de destino**), **Baixar**. Toasts no passado: **Documento movido**, **Documento excluído**.
- Na ficha do agente, a lista de dossiês e documentos que ele lê.

## Limites de hoje

| O quê | Estado | Nota |
|---|---|---|
| Abrir só o documento que a tarefa pede | ✅ | `abrir_dossie`, com catálogo fechado e orçamento |
| Pré-injeção (texto no prompt, sem escolha) | 💤 | só com `SESSION_SPAWN_TOOLS=false`; o padrão é a escolha |
| Versão do documento fixada por sessão | ✅ | vale para a abertura; a busca por trechos lê todas as versões indexadas |
| Excluir e mover documento | ✅ | desde 23/10; o histórico fica, a versão antiga continua apontável |
| Cortar o repertório por fase (`leitura.dossie`) | 🪦 | não existe na v4; o corte é o orçamento de caracteres |
| Fonte estruturada por documento | 🟡 | só o texto da citação é gravado (`sources_v2` = `{"ref": ...}`) |

## Relações

- [[dossie]]: a pasta a que o recorte pertence.
- [[agente]]: declara quais recortes sabe consultar e por quê.
- [[assento]]: pode restringir a lente a um dossiê no squad.
- [[corpus-do-cliente]]: cada versão de recorte também vira trechos no índice de busca.
- [[02-repertorio]], [[04-injecao]], [[05-procedencia]]: como o recorte chega ao prompt e como a citação volta.
- [[chaves-do-dossie]]: os campos do recorte.

> [!example]- Para devs e agentes de IA
> **Tabelas.** `ai_crew.dossier_slice` (`id`, `dossier_id`, `filename`, `published_version_id`, `removed_at`) e `ai_crew.dossier_slice_version` (`slice`, `sources`, `body`, `ordinal`, `sources_v2`, cabeçalho de versão com `status` e `content_hash`). `UNIQUE (dossier_id, filename)` é parcial sobre os vivos desde `v4_0015`.
>
> **Endereço.** A referência citável é `'<slug-do-dossiê>/<arquivo>.md'`; o dispatch aceita também só `'<arquivo>.md'` quando não é ambíguo (`_slice_index`). A ferramenta usa `enum` fechado com o catálogo (sem ele o modelo inventa nomes).
>
> **Leitura.** `SqlAlchemySessionMaterial.open_slice` (`session_catalog.py`): dossiê por slug com `tenant_first`, recorte vivo (`removed_at IS NULL`), corpo da versão em `orch_run_pin` (`kind='dossier_slice'`), senão a publicada; `clean_slice_body` limpa. Cache por `(tenant, ref, run)` em `session_cache.py`.
>
> **Bloco que o modelo lê.** `slice_block`: `### <arquivo>\n<corpo>`, cortado por `cap_file` em `DOSSIER_FILE_MAX_CHARS` com `\n[…]`. Catálogo: `material_tools_dossier.v1.txt` ("Seu dossiê (até N aberturas nesta fase)…"). Pré-injeção: `material_dossier.v1.txt` ("Estas são as ÚNICAS fontes que você pode citar em [fonte: …]").
>
> **Registro.** `MaterialInventory.opened_slices` vira `orch_run_step.citations` do passo `LENS` nas duas formas (`slug/arquivo.md` e `arquivo.md`), por `lens_citations`. `lens_citable_refs(steps)` une os passos `SUCCEEDED` e alimenta `fontes_injetadas` do entregável.
>
> **Armadilha.** `title` do `orch_document` de dossiê é o `filename`; a busca devolve `[fonte: dossiê · arquivo.md]`, um rótulo diferente do que o catálogo ensina a citar.
