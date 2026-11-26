# Membros do card `live` reconciliados com o manifesto

## Problema

Em `/canvas/triage`, o squad sugerido anuncia uma composição **diferente da que o motor
executa**. Medido no ambiente de dev (2026-08-19):

```
== opportunity-committee
  manifesto (6): especialista-de-setor-financeiro, pesquisador-de-design, analista-de-mercado,
                 especialista-em-parcerias-e-ecossistema, avaliador-critico, analisador-de-padroes
  banco     (6): facilitador, especialista-de-setor-financeiro, pesquisador-de-design,
                 analista-de-mercado, avaliador-critico, analisador-de-padroes
  >>> SÓ no manifesto: especialista-em-parcerias-e-ecossistema
```

O `especialista-em-parcerias-e-ecossistema` (papel `partnership-specialist`) entrou no
manifesto em `d03da3b0` (2026-08-04, adoção V1.8). Já **existe** como linha em
`crew.experts` — a regra 3 do sync criou. Nunca virou membro do card. A triagem mostra
5 lentes; o motor spawna 6.

## Causa raiz

`scripts/sync_catalog_vitrine.py:198-201` — a regra 2 monta `squad_members` **apenas
quando o card não existe** (`if slug in cobertos: continue`). Em card já existente, o
único campo escrito é `status` (regra 1). Manifesto que muda depois da criação do card
nunca propaga.

O `squad-simulacao-de-impactos` está correto justamente porque o card dele foi **criado**
pelo script em 16/08; o `squad-opportunity-committee` vem do seed
(`alembic/catalog_seed.py:2591`) e está congelado na composição pré-V1.8.

## Escopo

Uma regra nova no `sync_catalog_vitrine.py`. Sem mudança no backend de rotas nem no front:
`/squad/catalog/squads` e a `TriageView` já leem o que o script escreve.

## Requisitos

- **R1** — Card `live`, não soft-deletado, cujo `engine_slug` tem manifesto no corpus tem a
  lista de membros **espelhada** no manifesto: o que falta é inserido, o que sobra é
  removido, e a ordem passa a ser a do manifesto (lead primeiro).
- **R2** — O espelho é a mesma composição que a regra 2 usa ao CRIAR um card:
  `[lead] + _agentes_do_manifesto(...)`, com o `synthesizer` de topo entrando ao final
  quando ainda não for membro.
- **R3** — O lead do card é o `lead_id` **da própria linha** (curadoria), não a constante
  `LEAD_ID`. Card sem `lead_id` é espelhado só com os agentes do manifesto.
- **R4** — `skill_ids` de membro que PERMANECE é preservado byte a byte. Membro novo
  recebe os métodos do corpus (`_skills_por_agente`), como na regra 2.
- **R5** — Fora do escopo da regra, e intocados: card `preview` (não tem manifesto por
  definição), card soft-deletado, e todo campo da linha `squads` — `name`, `mission`,
  `lead_title`, `category`, `keywords`, `knowledge_ids`.
- **R6** — Idempotente: segunda execução não produz alteração nenhuma.
- **R7** — O relatório nomeia, por card, quem entrou e quem saiu. Um `--dry-run` que
  remove membro sem dizer qual é inauditável.
- **R8** — Nenhum `DELETE` fora de `squad_members` de card que satisfaz R1. As tabelas
  `experts` e `squads` seguem sem remoção.

## Mudança de contrato (deliberada)

O script foi desenhado como **aditivo** e isso é testado:

- `tests/test_pg_sync_catalog_vitrine.py:288` `test_nao_mexe_nos_membros_dos_cards_que_ja_existiam`
- `tests/test_pg_sync_catalog_vitrine.py:301` `test_o_plano_nao_tem_campo_de_remocao`

Ambos mudam. O contrato novo é mais estreito, não mais frouxo: `squad_members` de card
`live` COM manifesto é dado **derivado** do corpus, e só ele passa a ser removível. A
docstring do módulo tem de dizer isso — hoje afirma "Nada aqui emite `DELETE`".

## Não-objetivos

- Reconciliar `lead_title` / `mission` / `name` (decisão D-2 do `context.md`).
- Reconciliar `skill_ids` de membro existente (decisão D-1).
- Resolver a divergência de 54 experts na vitrine × 23 agentes no `crew_data`: os 31
  excedentes sustentam os 19 cards `preview` e são decisão de produto, não defeito.
- Executar o script contra dev/homolog/produção.

## Critérios de aceite

- `tests/test_pg_sync_catalog_vitrine.py` roda com `-m pg` sem falha nova; os testes
  novos abaixo passam e falham sob mutação:
  - `test_card_live_com_manifesto_recebe_o_membro_que_faltava` — em banco recém-semeado,
    `squad-opportunity-committee` termina com `especialista-em-parcerias-e-ecossistema`
    entre os membros, na posição do manifesto.
  - `test_membro_que_saiu_do_manifesto_e_removido` — membro plantado que não está no
    manifesto some do card.
  - `test_preserva_skill_ids_de_membro_que_permanece` — o `facilitacao-sessao` curado do
    `facilitador` continua lá depois do espelho.
  - `test_nao_mexe_nos_membros_de_card_preview_nem_soft_deletado`.
  - `test_segunda_execucao_nao_altera_nada` (existente) continua verde.
- `.venv/bin/python scripts/sync_catalog_vitrine.py --dry-run` contra dev imprime a regra 4
  com `+ especialista-em-parcerias-e-ecossistema` em `squad-opportunity-committee` e
  **nenhuma** remoção.
