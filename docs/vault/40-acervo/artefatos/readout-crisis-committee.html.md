---
tipo: "artefato"
tags: ["acervo/artefato", "categoria/readout"]
path: "library/visual-artifacts/readout-crisis-committee.html"
categoria: "readout"
tem_contrato_json: true
fonte: "library/visual-artifacts/readout-crisis-committee.html"
---
# readout-crisis-committee.html

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/visual-artifacts/readout-crisis-committee.html`.
> Não edite esta nota — edite a fonte e regenere.

**Artefato visual** `library/visual-artifacts/readout-crisis-committee.html` · categoria **readout** · [[entregavel|o que é um entregável]]

Template do entregável de: [[comite-de-crise-comportamento-do-consumidor|Comitê de Crise: Sentimento do Consumidor]], [[comite-de-crise-pensadores|Comitê de Crise: Visão Estratégica]], [[comite-de-crise-risco|Comitê de Crise: Cenários e Risco]], [[simulacao-de-impactos|Simulação de Impactos]]

Tem contrato JSON (`.context.json`) — a síntese é estruturada contra ele, e é esse JSON (`Deliverable.data`) que o front lê.

No front: forma `crisis` → layout `CrisisCommitteeReadout` sobre o registro de [[modulo|módulos]]. O HTML deste template é gerado a cada sessão e **não aparece na tela** — é fallback (`<iframe srcDoc>`) para sessão antiga ou forma desconhecida.

## Layout (`readout-crisis-committee.layout.json`)

O exemplo da síntese é MONTADO destes módulos, nesta ordem (`deliverable._exemplo_montado`); o `.context.json` é o gêmeo conferido.

- **Recomendação**: [[modulo--recomendacao-estrategica|Recomendação estratégica]]
- **Mapa de impactos**: [[modulo--mapa-de-impactos|Mapa de impactos]] → [[modulo--leitura-transversal|Leitura transversal]] → [[modulo--deliberacao-por-especialista|Deliberação por especialista]]
- **Processo**: [[modulo--enquadramento-da-crise|Enquadramento do cenário]] → [[modulo--percurso-da-crise|Percurso da simulação]]
- cabeçalho: [[modulo--cabecalho-da-crise|Cabeçalho da simulação]]

Tamanho do HTML: 16185 chars.
