---
tipo: "fase"
tags: ["acervo/fase", "forma/converge"]
aliases: ["Comitê de Oportunidades · Priorização"]
squad: "opportunity-committee"
ordinal: 6
primitiva: "converge-decision-matrix"
forma_de_interacao: "converge"
participacao: "gate"
consolidar: "synthesize"
artefato: "05-priorizacao"
fonte: "squads/opportunity-committee/fases/priorizacao.yaml"
---
# Priorização

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/opportunity-committee/fases/priorizacao.yaml`.
> Não edite esta nota — edite a fonte e regenere.

Fase **6 de 7** do squad [[opportunity-committee|Comitê de Oportunidades]] · [[fase|o que é uma fase]]

← [[opportunity-committee--refinamento-e-viabilidade|Refinamento e Viabilidade]] · [[opportunity-committee--sintese-executiva|Síntese Executiva]] →

## Forma de interação

**Convergir** — família `converge`, slug `converge-decision-matrix` · [[forma-de-interacao|sobre as formas]]

## Quem participa

Declarado: `especialista-de-setor-financeiro`, `pesquisador-de-design`, `analista-de-mercado`, `especialista-em-parcerias-e-ecossistema`, `avaliador-critico`

Resolvido para o elenco de hoje:

- [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]]
- [[pesquisador-de-design|Pesquisador de Design]]
- [[analista-de-mercado|Analista de Mercado]]
- [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]]
- [[avaliador-critico|Avaliador Crítico]]

Pausa: **Manual** — a sessão para depois desta fase e espera você · checkpoint `winner`

## Tarefa

_Sem `tarefa:` da fase — o motor cai no `tarefa_por_especialista` e depois no genérico da forma._

**Por especialista** (nuance; vence quando existe):

- [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]]: Pontue cada conceito de 1 a 5 pela lente Setorial: ajuste e timing de mercado. Justificativa de 1 linha por nota. Termine com uma linha por conceito no formato EXATO: 'NOTA Setorial — <nome do conceito>: <número inteiro 1-5>'.
- [[pesquisador-de-design|Pesquisador de Design]]: Pontue cada conceito de 1 a 5 pela lente Cliente: aderência ao JTBD e fricção de adoção. Justificativa de 1 linha por nota. Termine com uma linha por conceito no formato EXATO: 'NOTA Cliente — <nome do conceito>: <número inteiro 1-5>'.
- [[analista-de-mercado|Analista de Mercado]]: Pontue cada conceito de 1 a 5 em duas lentes distintas: Crescimento (sizing, velocidade de captura) e Viabilidade (robustez de execução) — nunca colapsadas em uma. Justificativa de 1 linha por nota. Estime também, de forma independente e com justificativa própria, Impacto e Esforço (0-100) para o mapa de oportunidades — nunca derive por fórmula mecânica a partir das notas de Crescimento/Viabilidade; use-as como referência de direção, não como cálculo. Termine com duas linhas por conceito no for…
- [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]]: Pontue cada conceito de 1 a 5 pela lente Parceria: dependência ou benefício de parceiro externo. Justificativa de 1 linha por nota. Termine com uma linha por conceito no formato EXATO: 'NOTA Parceria — <nome do conceito>: <número inteiro 1-5>'.
- [[avaliador-critico|Avaliador Crítico]]: Primeiro, aplique o critério eliminatório: marque todo conceito com violação regulatória crítica sem mitigação — esse conceito sai da matriz e não recebe nota de nenhuma lente. Nos conceitos restantes, pontue cada um de 1 a 5 pela lente Regulatória: resistência a teste de compliance e fragilidade de premissas. Justificativa de 1 linha por nota. Termine com uma linha por conceito não-eliminado no formato EXATO: 'NOTA Regulatória — <nome do conceito>: <número inteiro 1-5>', e uma linha 'ELIMINADO…
- `orchestrator`: Registre os conceitos eliminados pela lente Regulatória numa lista própria (conceito + motivo), fora da matriz. Monte a matriz, com os conceitos restantes, com EXATAMENTE estas 6 lentes canônicas, nesta ordem — nunca renomear, fundir ou substituir: Setorial, Cliente, Crescimento, Viabilidade, Parceria, Regulatória. Todas com o mesmo peso, células SEMPRE na escala de 1 a 5; o total de cada conceito é o score normalizado de 0 a 100: round(100 × soma das células / (5 × número de lentes da matriz))…
- `orchestrator_auto`: Artefato ENXUTO, só resultado final. ORÇAMENTO de tamanho: cerca de 300 palavras por conceito não-eliminado da matriz, mais 250 para eliminados, ranking e justificativas — com os 5 conceitos típicos, cerca de 1.750 no total. Não é teto de corte: é orçamento para DISTRIBUIR entre TODOS os itens que a tarefa pede, para caberem todos. Faltando espaço, corte ESCOPO (menos detalhe por célula), nunca a completude da tabela: nunca raciocínio de bastidor ('espera', 'o prompt diz', notas implícitas, cor…

## Leitura (o que entra no prompt)

[[04-injecao|A chain de injeção]] explica o tri-estado de cada chave.

| Chave | Valor | Leitura |
|---|---|---|
| `dossie` | `0` | ausente = todo o dossiê do card · false = nada · N = os N primeiros arquivos |
| `registro` | `true` | ausente/false = só o cabeçalho consolidado · true = cabeçalho + registro na íntegra |
| `direto` | `2` | quantos artefatos recentes entram INTEIROS (os anteriores vão em resumo) |
| `anterior` | `["setup-e-enquadramento", "clustering-de-ideias", "refinamento-e-viabilidade"]` | só estas fases compõem o insumo (ausente = todas) |
| `lente` | `["especialista-de-setor-financeiro", "pesquisador-de-design", "analista-de-mercado", "especialista-em-parcerias-e-ecossistema"]` | estes participantes recebem só a própria lente (true = todos) |

## Contrato (o que fecha a fase)

- Unidades: `5` · herdadas de `prior`
- Rótulo da unidade: `"conceito"`
- Orçamento: 500 palavras (sobrepõe o da forma)
- Por unidade: `{"especialista-de-setor-financeiro": ["conceito", "score", "justificativa"], "pesquisador-de-design": ["conceito", "score", "justificativa"], "especialista-em-parcerias-e-ecossistema": ["conceito", "score", "justificativa"], "avaliador-critico": ["conceito", "score", "justificativa"], "analista-de-mercado": ["conceito", "score_crescimento", "score_viabilidade", "justificativa", "impacto", "esforco"]}`
- Nível da fase (só o orquestrador escreve): `["eliminados"]`
- Notas por campo:
  - `conceito`: o id e o nome do conceito como vieram da fase 3, ex.: 'G1, Conferência de endereço antes da rota'
  - `score`: SÓ o número inteiro de 1 a 5, sem barra, sem /100, sem percentual, sem tag e sem texto
  - `score_crescimento`: SÓ o número inteiro de 1 a 5 da lente Crescimento, isolado da Viabilidade
  - `score_viabilidade`: SÓ o número inteiro de 1 a 5 da lente Viabilidade, isolado do Crescimento
  - `justificativa`: por que essa nota, em 1 linha específica a este conceito
  - `impacto`: SÓ o número inteiro de 0 a 100, seguido de vírgula e a justificativa em 1 linha
  - `esforco`: SÓ o número inteiro de 0 a 100, seguido de vírgula e a justificativa em 1 linha
- Exemplo colado no contrato:

  **especialista-de-setor-financeiro**

  ```
  ### G1, Conferência de endereço antes da rota
  **score:** 4
  **justificativa:** a doca já é ponto de controle obrigatório, inserir a checagem ali custa pouco.
  ```

  **pesquisador-de-design**

  ```
  ### G1, Conferência de endereço antes da rota
  **score:** 4
  **justificativa:** ataca a reentrega, que é a falha que o destinatário sente primeiro.
  ```

  **especialista-em-parcerias-e-ecossistema**

  ```
  ### G1, Conferência de endereço antes da rota
  **score:** 3
  **justificativa:** depende da base de endereços de quem contrata o frete, mas a doca continua da transportadora.
  ```

  **avaliador-critico**

  ```
  ### G1, Conferência de endereço antes da rota
  **score:** 3
  **justificativa:** o ganho é plausível, mas nada no material mede a taxa de falha por região.
  ```

  **analista-de-mercado**

  ```
  ### G1, Conferência de endereço antes da rota
  **score_crescimento:** 4
  **score_viabilidade:** 3
  **justificativa:** corta reentrega na operação que já roda, sem depender de contrato novo.
  **impacto:** 78, atua sobre a rota existente e reduz o custo por entrega.
  **esforco:** 62, exige histórico de falha por região e disciplina de doca.
  ```


## Saída

- Consolidação: **synthesize** — sintetiza (o orquestrador reescreve num registro novo)
- Artefato (o trilho): `05-priorizacao`
- Blocos do entregável que esta fase alimenta: `["decisao", "conceitos[].score"]`
  - `decisao` → [[modulo--criterios-de-priorizacao|Critérios de priorização]], [[modulo--dispersao-impacto-esforco|Mapa impacto × esforço]], [[modulo--matriz-de-priorizacao|Matriz de priorização]], [[modulo--eliminados|Descartados fora do mapa]]
  - `conceitos[].score` → [[modulo--cartoes-de-oportunidade|Cards de oportunidade]]
- Linhagem: copiada de `opportunity-committee/priorizacao@8953e4ac`
