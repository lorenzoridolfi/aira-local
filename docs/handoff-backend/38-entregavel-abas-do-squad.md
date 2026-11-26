# 38. O entregável do squad: abas declaradas, montagem pelas abas e a forma na sessão

26/10/2026. O que a `ai-squad-admin` do PC passou a fazer de ponta a ponta no motor antigo
(`apps/api-ai-squad/src`), e o que o v4 precisa receber para o front do PC continuar
funcionando depois do porte. Pareia com a spec
`docs/superpowers/specs/2026-10-26-entregavel-mora-no-squad-design.md`, que desenha o
alvo no v4; esta nota é o que já existe aqui, como referência de porte.

Caminhos do front relativos a `apps/web/src/features/aira-squad/`; do motor antigo,
relativos a `apps/api-ai-squad/src/`.

> **Estado em 30/10.** O porte ao v4 está feito nas notas 39 e 40: abas em
> `squad_version.deliverable_layout` (com `value`/`label` e `nome`, não `valor`/`rotulo`),
> contrato por componente em `visual_artifact` de `category='modulo'`, montagem pelas abas e
> `meta.forma` no `build_meta`. O `PUT` com `entregavel` desta nota não existe no v4; o
> Studio manda `deliverable_layout` no `PUT /squad/v1/squads/{slug}`, com a ficha inteira.
> Esta nota fica como referência do motor antigo; para integrar com a develop, valem a 39, a
> 40 e a 42.

## 1. O que mudou, em uma frase

O squad declara as abas do entregável (`entregavel.abas` no `squad.yaml`), o motor monta o
contrato da síntese por elas, grava a forma usada em `deliverable.data.meta.forma`, e a
sala desenha por essa forma em vez de adivinhar pela chave do JSON. O Studio grava as abas
pelo `PUT /squad/studio/squads/{slug}`.

## 2. A chave no corpus (`corpus/squad_parser.py`, `corpus/entities.py`)

```yaml
entregavel:
  template: library/visual-artifacts/readout-crisis-committee.html
  modulos: [cabecalho-da-crise, recomendacao-estrategica, mapa-de-impactos]   # a lista plana, como antes
  abas:
    - valor: leitura
      rotulo: Leitura
      modulos: [recomendacao-estrategica, [mapa-de-impactos, leitura-transversal]]   # item que é lista é grupo
```

- `abas` é opcional. Sem ela, tudo segue como antes (as abas vêm do `layout.json` do
  template).
- Sem `modulos` escrito, o parser deriva a lista plana das abas. Com os dois, o grafo
  exige que batam (ver §4).
- `SquadDoc.deliverable_tabs: list[DeliverableTabDoc]` (`valor`, `rotulo`, `modulos`);
  `VisualArtifactDoc.layout_cabecalho` (o `cabecalho` do `layout.json`); `slugs_das_abas()`.
- O serializer escreve `abas` de volta (round-trip provado em
  `tests/test_corpus_entregavel_abas.py`).

## 3. O motor (`v2/engine/deliverable.py`, `models.py`, `loader.py`)

- `Squad.deliverable_tabs: list[dict]`, copiado do documento pelo loader.
- `_exemplo_montado(rel, escolha, abas)`: com `abas`, o contrato é o do **cabeçalho do
  layout** mais os módulos das abas; o layout continua ordenando o que conhece (é a ordem
  do `<schema>` do prompt), e o que as abas pedem fora do layout entra no fim, na ordem das
  abas. Módulo sem `contrato.json` fica fora com warning. Sem `abas`, byte a byte o
  comportamento anterior.
- `_forma_do_entregavel(rel, abas)` → `meta.forma`:

```json
{
  "template": "library/visual-artifacts/readout-crisis-committee.html",
  "cabecalho": "cabecalho-da-crise",
  "abas": [{ "valor": "leitura", "rotulo": "Leitura", "modulos": ["recomendacao-estrategica", ["mapa-de-impactos", "leitura-transversal"]] }],
  "origem": "squad"
}
```

  `origem` é `squad` quando o squad declarou as abas e `template` quando vieram do
  `layout.json`. Sai em **toda** sessão com template composto, copiada no momento da sessão;
  sem `layout.json` (template fechado) não sai. Testes em
  `tests/test_v2_deliverable_build.py` e `tests/v2/test_v2_exemplo_montado.py`.

## 4. As guardas do grafo (`corpus/graph.py::_violacoes_das_abas_do_entregavel`)

Erro na ingestão, não aviso:

1. todo slug das abas existe em `library/visual-artifacts/modulos/`;
2. um slug não aparece em duas abas;
3. com `modulos` declarado, as abas cobrem a lista, e só o `cabecalho` do layout fica fora;
4. abas exigem template com `layout.json`.

O `requer` dos módulos **não** é guarda: medido em 26/10, 7 dos 14 squads reais mostram
módulos cujo `requer` aponta para peças de outro template (`veredito-do-comite` requer
`matriz-de-priorizacao`, e os templates de outubro usam `matriz-de-impacto`;
`riscos-por-oportunidade` requer `cartoes-de-oportunidade`; `dispersao-impacto-esforco`
requer `matriz-de-priorizacao`; `premissas-da-estimativa` requer
`estimativa-por-melhoria`). O `requer` desses quatro módulos está defasado e merece
revisão no corpus. No front ele vira ajuda do editor e aviso da revisão (§6).

## 5. O `PUT /squad/studio/squads/{slug}` (`routes/studio.py`, `ai_crew`)

O corpo ganha `entregavel`, opcional (sem ele, tudo vazio = herdado do template):

```json
"entregavel": {
  "template": "library/visual-artifacts/readout-crisis-committee.html",
  "modulos": ["cabecalho-da-crise", "recomendacao-estrategica", "mapa-de-impactos"],
  "abas": [{ "valor": "leitura", "rotulo": "Leitura", "modulos": ["recomendacao-estrategica", ["mapa-de-impactos"]] }]
}
```

- 422 quando um componente aparece em duas abas, quando `abas` não é lista de mapas, ou
  quando há chave desconhecida (`extra="forbid"`). 422 também quando `template` não existe
  no acervo (`visual_artifact` de categoria `readout`), como o agente inexistente.
- Onde grava: `template` como ligação `squad_visual_artifact` (a mesma do ingestor);
  `modulos` em `squad_version.deliverable_modules TEXT[]`; `abas` em
  `squad_version.deliverable_tabs JSONB`. Migration `e7a1c2d3b4f5_ai_crew_entregavel_do_squad`.
- Salvar de novo sem editar continua `inalterado` (o hash do payload inclui os três).
- O CRUD compartilhado da v3 (`v3/routes/_crud.py`, `leitura.CAMPOS["squad"]`) **não** foi
  estendido: é outro contrato.
- O front manda isso em `studio/lib/studio-payload.ts` (`montarPayload`), com
  `templateDoSquad` e `deliverableTabs` traduzidos para `valor`/`rotulo`/`modulos`.

**O que faltava na branch do PC (26/10):** o Studio gravava em memória e o PUT só rodava
no "Sugerir squad". Na `flint-squad-completo` isso está resolvido: o Salvar squad grava a
ficha inteira, `deliverable_layout` incluído, pelo `PUT /squad/v1/squads/{slug}` (nota 42 §5).

## 6. A sala e o editor (front)

- `readout-modules/forma.ts`: `layoutDaForma(forma, base)` converte `meta.forma` para o
  layout da tela, herdando do `LAYOUTS[kind]` só o que é de tela (`rotulos`, `grupos`,
  `className`), e descarta módulo que o front não conhece. `layoutDoEntregavel(data)`:
  forma vence; sem forma, `LAYOUTS[deliverableKind(data)]`.
- `components/DeliverableReadout.tsx` desenha por `layoutDoEntregavel`;
  `SquadSessionCanvas` abre em tela sempre que há `meta.forma`.
- Bloco 4 do Workflows: o `Editar` (ghost) liga a Estrutura editável ali mesmo; adicionar
  traz o que o componente requer e o squad alcança; tirar um de que outros dependem
  pergunta e tira juntos; cada disponível diz qual fase o alimenta; mover é arrastar e
  soltar. A revisão do Salvar squad avisa (não bloqueia) a dependência que falta.

## 7. Para o porte ao v4 (o que §3.2 da spec cobre e o que esta nota adianta)

| Peça | Nesta branch | No v4 (feito em 29/10) |
|---|---|---|
| Contratos por módulo + `layout.json` | existem | `visual_artifact` `modulo` (v4_0018) e os quatro `layout.json` (notas 39 §3, 40 §5) |
| `entregavel.abas` no squad | parser, serializer, grafo | `squad_version.deliverable_layout` (v4_0013), com `nome` e as guardas do PUT (nota 40 §3) |
| Montagem pelas abas | `_exemplo_montado(rel, escolha, abas)` | `deliverable_catalog.load` e `domain/deliverable/componentes.py` (nota 39 §5) |
| `meta.forma` | `_forma_do_entregavel` em `_build_meta` | `build_meta(forma=...)`, codec do cache `d2` (nota 39 §5) |
| PUT com `entregavel` | aceito e gravado | `deliverable_layout` em `PanelSquadIn`/`merged_into` e no `PUT /squad/v1/squads` (nota 40 §3) |
| Sala por `meta.forma` | feito | igual: o front é o mesmo |

Fora, de propósito: o download em `.md` pela forma (outra sessão mexe em
`lib/readout-markdown.ts`), a apresentação por abas, tirar os templates exclusivos da
biblioteca, e a reescrita dos 14 `squad.yaml` com `abas` (hoje herdam, e `meta.forma` sai
com `origem: template`).
