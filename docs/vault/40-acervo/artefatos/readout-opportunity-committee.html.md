---
tipo: "artefato"
tags: ["acervo/artefato", "categoria/readout"]
path: "library/visual-artifacts/readout-opportunity-committee.html"
categoria: "readout"
tem_contrato_json: true
fonte: "library/visual-artifacts/readout-opportunity-committee.html"
---
# readout-opportunity-committee.html

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/readout-opportunity-committee.html`.
> Não edite esta nota — edite a fonte e regenere.

**Artefato visual** `library/visual-artifacts/readout-opportunity-committee.html` · categoria **readout** · [[entregavel|o que é um entregável]]

Template do entregável de: [[opportunity-committee|Comitê de Oportunidades]]

Tem contrato JSON (`.context.json`) — a síntese é estruturada contra ele, e é esse JSON (`Deliverable.data`) que o front lê.

No front: forma `opportunity` → layout `OpportunityCommitteeReadout` sobre o registro de [[modulo|módulos]]. O HTML deste template é gerado a cada sessão e **não aparece na tela** — é fallback (`<iframe srcDoc>`) para sessão antiga ou forma desconhecida.

## Layout (`readout-opportunity-committee.layout.json`)

O exemplo da síntese é MONTADO destes módulos, nesta ordem (`deliverable._exemplo_montado`); o `.context.json` é o gêmeo conferido.

- **Recomendação**: [[modulo--veredito-do-comite|Veredito do comitê]] → [[modulo--plano-de-acao|Plano de ação]] → [[modulo--riscos-por-oportunidade|Riscos por oportunidade]] → [[modulo--ideias-descartadas|Ideias descartadas]]
- **Mapa de oportunidades**: [[modulo--criterios-de-priorizacao|Critérios de priorização]] → [[modulo--matriz-de-priorizacao|Matriz de priorização]] → [[modulo--cartoes-de-oportunidade|Cards de oportunidade]] → [[modulo--eliminados|Descartados fora do mapa]] → [[modulo--dispersao-impacto-esforco|Mapa impacto × esforço]]
- **Processo**: [[modulo--enquadramento|Reenquadramento do desafio]] → [[modulo--percurso-do-comite|Percurso do comitê]]
- cabeçalho: [[modulo--cabecalho-do-comite|Cabeçalho do comitê]]

## Apresentação (`apresentacao.slides`, 21/09)

Os slides da apresentação do entregável, gerada sob demanda (`estruturar_apresentacao`). Um slide é um CONJUNTO de componentes, como uma aba: o bloco de apresentação (o texto adaptado, que só existe no slide) mais os módulos deste template que ele reaproveita. Os blocos ficam fora de `modulos` porque o exemplo do documento fatia toda chave de topo em fragmento da síntese. Ver [[entregavel|entregável]].

- **Capa**: [[modulo--capa-da-apresentacao|Capa da apresentação]]
- **Veredito**: [[modulo--veredito-em-slide|Veredito em slide]]
- **Ranking**: [[modulo--titulo-em-slide|Título em slide]] → [[modulo--dispersao-impacto-esforco|Mapa impacto × esforço]]
- **Evidência**: [[modulo--titulo-em-slide|Título em slide]] → [[modulo--matriz-de-priorizacao|Matriz de priorização]]
- **Ação**: [[modulo--titulo-em-slide|Título em slide]] → [[modulo--plano-de-acao|Plano de ação]]
- **Riscos**: [[modulo--titulo-em-slide|Título em slide]] → [[modulo--riscos-por-oportunidade|Riscos por oportunidade]]

Tamanho do HTML: 35251 chars.
