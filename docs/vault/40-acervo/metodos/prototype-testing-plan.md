---
tipo: "metodo"
tags: ["acervo/metodo", "kind/technique", "modo/inquiry"]
slug: "prototype-testing-plan"
kind: "technique"
modos: ["inquiry"]
usado_por: 3
fonte: "library/knowledge/methods/prototype-testing-plan.md"
---
# prototype-testing-plan

> [!info] Gerado em 2026-09-23 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/methods/prototype-testing-plan.md`.
> Não edite esta nota — edite a fonte e regenere.

**Método** `prototype-testing-plan` · kind **technique** · modos: análise · [[metodo|o que é um método]]

> Estrutura um teste barato e rápido de uma hipótese central: formato, com quem, o que medir, critério de sucesso e primeira ação.

Fontes:

- Nesta (2011), Prototyping in Public Spaces
- Development, Impact & You

## Gera (componentes do entregável)

- [[modulo--plano-de-teste|Plano de teste]]

## Validação humana

**sugerida** · O teste é com pessoas reais, e o usuário decide com quem, quando e o que conta como sucesso.

## Usado por (3)

| Agente | Para quê | Modos |
|---|---|---|
| [[arquiteto-de-dados-ia|Arquiteto de Dados e IA]] | Estruturar o experimento mínimo que testa a hipótese técnica — definindo dado, modelo, critério de sucesso e quem valida | análise |
| [[especialista-de-viabilidade|Especialista de Viabilidade]] | Estruturar o teste do conceito: hipótese central, formato mais barato, com quem, o que medir, critério de sucesso — seu instrumento principal | análise |
| [[estrategista-de-negocio|Estrategista de Negócio]] | Estruturar plano de ação e acceptance finding — quando a tarefa é aterrissar a decisão em próximos passos | análise |

## Card

# Prototype Testing Plan (Plano de Teste de Protótipo)

## O que é
Uma forma **estruturada** de verificar que se tem uma solução eficiente e adequada **antes de lançá-la ou investir pesado**. Prototipar é experimentar uma ideia para ver como melhorá-la — barato, frequente e focado na oferta central, não no acabamento.

## Quando usar
Em modo de **análise/aterrissagem** (*solution finding* + *acceptance finding*), para validar uma ideia existente ou buscar melhorias. Os momentos mais valiosos são o estágio inicial e os estágios finais, pouco antes da implementação.

## Como aplicar
1. **Isole a hipótese central** — a crença que, se falsa, derruba tudo.
2. **Escolha a forma mais barata e rápida de testar:** desenho, mock, encenação ou piloto. O critério é experimentar, não só falar.
3. **Foque na oferta central**, não no acabamento.
4. **Defina o que observar/medir e o critério de sucesso _antes_ do teste** — protótipo sem critério é teatro.
5. **Registre os aprendizados** e a próxima iteração.
6. Termine com **a primeira ação concreta** (segunda de manhã): uma ação, um responsável, recursos que já existem.

**Estrutura do plano:** hipótese a testar · formato do protótipo · com quem testar · o que observar/medir · critérios de sucesso · aprendizados → próxima iteração.

## Armadilhas
- Polir o protótipo: tempo gasto em acabamento é tempo não gasto aprendendo.
- Testar sem critério de sucesso definido antes — qualquer resultado vira "deu certo".
- Não nomear a primeira ação concreta: o plano morre entre o post-it e a segunda-feira.
