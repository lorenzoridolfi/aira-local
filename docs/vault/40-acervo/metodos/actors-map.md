---
tipo: "metodo"
tags: ["acervo/metodo", "kind/technique", "modo/inquiry"]
slug: "actors-map"
kind: "technique"
modos: ["inquiry"]
usado_por: 5
fonte: "library/knowledge/methods/actors-map.md"
---
# actors-map

> [!info] Gerado em 2026-09-23 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/methods/actors-map.md`.
> Não edite esta nota — edite a fonte e regenere.

**Método** `actors-map` · kind **technique** · modos: análise · [[metodo|o que é um método]]

> Mapeia as relações entre stakeholders de um serviço ou sistema — quem se conecta com quem, como, onde e por quê.

Fontes:

- Morelli N., Tollestrup C. (2009) New representation techniques for designing in a systemic perspective. Nordes, 2.
- Design Method Kit

## Validação humana

**sugerida** · A rede desenhada é a esperada; só o usuário, que conhece os atores, diz qual é a real.

## Usado por (5)

| Agente | Para quê | Modos |
|---|---|---|
| [[arquiteto-de-dados-ia|Arquiteto de Dados e IA]] | Mapear o ecossistema de atores quando a rede de relações e incentivos é central para entender a oportunidade | análise |
| [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]] | Mapear o ecossistema de atores quando a rede de relações e incentivos é central para entender a oportunidade | análise |
| [[especialista-de-setor-telecom|Especialista de Setor Telecom]] | Mapear o ecossistema de atores quando a rede de relações e incentivos é central para entender a oportunidade | análise |
| [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]] | Mapear quem se conecta com quem no ecossistema do setor — a base para identificar parceiros potenciais e o canal de relação mais provável | análise |
| [[pesquisador-de-design|Pesquisador de Design]] | Mapear o ecossistema de atores quando a rede de relações importa tanto quanto o usuário central | análise |

## Card

# Actors Map

## O que é
Uma representação visual das relações entre os stakeholders de um serviço ou sistema, mostrando não apenas *quem* está envolvido, mas *como* e *por quê* se comunicam. Enquanto o `stakeholders-map` cataloga e prioriza atores, o Actors Map revela a rede de dependências e fluxos entre eles — essencial para entender o contexto sistêmico de um serviço.

## Quando usar
Em modo de **análise ou pesquisa**, quando o projeto envolve múltiplos atores com interações complexas e a equipe precisa visualizar a estrutura de relacionamentos antes de intervir em algum ponto do sistema.

## Como aplicar

1. **Prepare o espaço**: reserve uma sala com superfície grande (papel craft ou whiteboard) e tempo suficiente para trabalho em equipe (~2h).
2. **Liste os stakeholders centrais**: coloque os atores principais num grande papel — um nó por ator.
3. **Adicione os subgrupos**: para cada stakeholder central, liste os subgrupos que o compõem ou que se relacionam especificamente com ele.
4. **Conecte os atores**: trace linhas entre os nós para indicar relações. Use setas para indicar direção (unilateral vs. bilateral).
5. **Descreva as relações**: ao lado de cada conexão, escreva:
   - *Como* se comunicam (canal: reunião, plataforma, contrato, informal)
   - *Onde* ocorre a interação
   - *Por que* interagem (objetivo da relação)
6. **Documente**: fotografe ou passe a limpo o resultado final para distribuição.

## Armadilhas
- Mostrar apenas conexões formais e ignorar relações informais ou de influência — frequentemente as mais importantes.
- Desenhar a rede esperada em vez da real: converse com os próprios atores para validar as conexões mapeadas.
- Nós sem conexão: se um stakeholder listado não se conecta a ninguém no mapa, questione se ele é relevante ou se a conexão está oculta.
- Confundir com `stakeholders-map` (quem importa e por quê) ou `people-connections-map` (proximidade ao público-alvo): o Actors Map responde à pergunta "como o sistema funciona em rede".
