---
tipo: "fase"
tags: ["acervo/fase", "forma/fanout"]
aliases: ["Comitê de Oportunidades · Refinamento e Viabilidade"]
squad: "opportunity-committee"
ordinal: 5
primitiva: "parallel-inquiry"
forma_de_interacao: "fanout"
consolidar: "transpose"
artefato: "04-refinamento"
fonte: "squads/opportunity-committee/fases/refinamento-e-viabilidade.yaml"
---
# Refinamento e Viabilidade

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `squads/opportunity-committee/fases/refinamento-e-viabilidade.yaml`.
> Não edite esta nota — edite a fonte e regenere.

Fase **5 de 7** do squad [[opportunity-committee|Comitê de Oportunidades]] · [[fase|o que é uma fase]]

← [[opportunity-committee--clustering-de-ideias|Clustering de Ideias]] · [[opportunity-committee--priorizacao|Priorização]] →

## Forma de interação

**Em paralelo, sem se ver** — família `fanout`, slug `parallel-inquiry` · [[forma-de-interacao|sobre as formas]]

## Quem participa

Declarado: `especialista-de-setor-financeiro`, `pesquisador-de-design`, `analista-de-mercado`, `especialista-em-parcerias-e-ecossistema`

Resolvido para o elenco de hoje:

- [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]]
- [[pesquisador-de-design|Pesquisador de Design]]
- [[analista-de-mercado|Analista de Mercado]]
- [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]]

Pausa: **Auto** — segue para a próxima

## Tarefa

_Sem `tarefa:` da fase — o motor cai no `tarefa_por_especialista` e depois no genérico da forma._

**Por especialista** (nuance; vence quando existe):

- [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]]: Para CADA UM dos conceitos sintetizados na fase 3, um por vez e sem pular nenhum, explique como ele funcionaria na prática pela lente setorial — mecanismo em termos de regulação e dinâmica de mercado, não o resumo já existente no cluster. Registre riscos regulatórios/competitivos e mitigação. Comentários adicionais: o que mais só essa lente enxerga neste conceito — e qual oportunidade de inovação ou diferenciação ainda não explorada ela abre.
- [[pesquisador-de-design|Pesquisador de Design]]: Para CADA UM dos conceitos sintetizados na fase 3, um por vez e sem pular nenhum, explique como ele funcionaria na prática pela lente do cliente — a mecânica da jornada, qual dor resolve, maior barreira de adoção. Registre riscos de adoção/experiência e mitigação. Comentários adicionais: o que mais só essa lente enxerga neste conceito — e qual oportunidade de inovação ou diferenciação ainda não explorada ela abre.
- [[analista-de-mercado|Analista de Mercado]]: Para CADA UM dos conceitos sintetizados na fase 3, um por vez e sem pular nenhum, explique como ele funcionaria na prática pela lente de negócio — mecânica de monetização e unit economics. Registre riscos de execução/monetização e mitigação. Comentários adicionais: o que mais só essa lente enxerga neste conceito — e qual oportunidade de inovação ou diferenciação ainda não explorada ela abre. Além disso, e só você — as outras três lentes não registram estes campos —, para CADA conceito: maturida…
- [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]]: Para CADA UM dos conceitos sintetizados na fase 3, um por vez e sem pular nenhum, explique como ele funcionaria na prática pela lente de ecossistema — arquitetura de parceria, se precisa de parceiro e qual, e o que a parceria destrava que a organização não faria sozinha: o acesso, o dado, o canal ou a capacidade que vira diferencial. Parceria aqui não é só requisito de execução, é caminho de inovação. Se um conceito não depende de parceria, declare explicitamente 'nenhum parceiro necessário' de…
- `orchestrator`: Você não cria conteúdo nesta fase: funcionamento, riscos, mitigação, maturidade, sizing e próximo passo já foram registrados pelas lentes e serão gravados na íntegra abaixo do que você escrever. O que você escreve é o resumo de cada conceito, conforme a definição do campo no formato de saída. Ele sai das quatro lentes daquele conceito lidas juntas — não acrescente mecanismo, risco, número nem ação que nenhuma delas registrou, e não escolha entre elas quando divergirem: relate a divergência. Ref…

## Leitura (o que entra no prompt)

[[04-injecao|A chain de injeção]] explica o tri-estado de cada chave.

| Chave | Valor | Leitura |
|---|---|---|
| `dossie` | `2` | ausente = todo o dossiê do card · false = nada · N = os N primeiros arquivos |
| `metodos` | `false` | ausente = todos os métodos do card · false = nada · N = os N primeiros |
| `registro` | `true` | ausente/false = só o cabeçalho consolidado · true = cabeçalho + registro na íntegra |
| `anterior` | `["setup-e-enquadramento", "clustering-de-ideias"]` | só estas fases compõem o insumo (ausente = todas) |

## Contrato (o que fecha a fase)

- Unidades: `5` · herdadas de `prior`
- Rótulo da unidade: `"conceito"`
- Orçamento: 1100 palavras (sobrepõe o da forma)
- Por unidade: `{"especialista-de-setor-financeiro": ["conceito", "funcionamento", "riscos", "mitigacao", "comentarios_adicionais"], "pesquisador-de-design": ["conceito", "funcionamento", "riscos", "mitigacao", "comentarios_adicionais"], "especialista-em-parcerias-e-ecossistema": ["conceito", "funcionamento", "riscos", "mitigacao", "comentarios_adicionais"], "analista-de-mercado": ["conceito", "funcionamento", "riscos", "mitigacao", "comentarios_adicionais", "maturidade", "sizing", "proximo_passo"]}`
- Nível da fase (só o orquestrador escreve): `["resumo_do_conceito"]`
- Notas por campo:
  - `conceito`: o id e o nome do conceito da fase 3, exatamente como o synthesizer os escreveu, ex.: 'G1, Conferência de endereço antes da rota'
  - `funcionamento`: como este conceito funcionaria na prática pela SUA lente: o mecanismo concreto, não o resumo que já está no cluster
  - `riscos`: o que pode dar errado neste conceito, pela sua lente, nomeado e específico
  - `mitigacao`: o que fazer a respeito de cada risco acima
  - `comentarios_adicionais`: o que mais só a sua lente enxerga neste conceito e qual oportunidade de inovação ou diferenciação ele ainda não explorou; 'não disponível' quando não houver
  - `maturidade`: o estágio de prontidão deste conceito, exatamente um destes três valores: exploratório, validável ou pronto para piloto
  - `sizing`: o tamanho da oportunidade com a premissa central declarada junto e a tag [fonte: …] ou [premissa: …] que a sustenta — nunca número solto
  - `proximo_passo`: UMA ação concreta que destrava este conceito, não uma lista de frentes
  - `resumo_do_conceito`: o conceito explicado para quem não estava na sessão: o que é, para quem, como funciona e por que importa, lendo as quatro lentes juntas. Linguagem simples, sem jargão e sem sigla; tem de bastar para…
- Exemplo colado no contrato:

  **especialista-de-setor-financeiro**

  ```
  ### G1, Conferência de endereço antes da rota
  **funcionamento:** a transportadora cruza o endereço da nota com o histórico de falha da região e marca o pacote na doca, antes do carregamento.
  **riscos:** marcação em excesso trava a doca e atrasa a saída da rota inteira, não só do pacote suspeito.
  **mitigacao:** limitar a marcação aos endereços com falha repetida e medir o tempo de doca antes de ampliar.
  **comentarios_adicionais:** a marcação vai acumulando um histórico de endereço ruim que hoje ninguém tem; devolvido a quem contrata o frete, esse histórico deixa de ser custo de operação e vira serviço que a concorrência não oferece.
  ```

  **pesquisador-de-design**

  ```
  ### G1, Conferência de endereço antes da rota
  **funcionamento:** a transportadora cruza o endereço da nota com o histórico de falha da região e marca o pacote na doca, antes do carregamento.
  **riscos:** marcação em excesso trava a doca e atrasa a saída da rota inteira, não só do pacote suspeito.
  **mitigacao:** limitar a marcação aos endereços com falha repetida e medir o tempo de doca antes de ampliar.
  **comentarios_adicionais:** a marcação vai acumulando um histórico de endereço ruim que hoje ninguém tem; devolvido a quem contrata o frete, esse histórico deixa de ser custo de operação e vira serviço que a concorrência não oferece.
  ```

  **especialista-em-parcerias-e-ecossistema**

  ```
  ### G1, Conferência de endereço antes da rota
  **funcionamento:** a transportadora cruza o endereço da nota com o histórico de falha da região e marca o pacote na doca, antes do carregamento.
  **riscos:** marcação em excesso trava a doca e atrasa a saída da rota inteira, não só do pacote suspeito.
  **mitigacao:** limitar a marcação aos endereços com falha repetida e medir o tempo de doca antes de ampliar.
  **comentarios_adicionais:** a marcação vai acumulando um histórico de endereço ruim que hoje ninguém tem; devolvido a quem contrata o frete, esse histórico deixa de ser custo de operação e vira serviço que a concorrência não oferece.
  ```

  **analista-de-mercado**

  ```
  ### G1, Conferência de endereço antes da rota
  **funcionamento:** a transportadora cruza o endereço da nota com o histórico de falha da região e marca o pacote na doca, antes do carregamento.
  **riscos:** marcação em excesso trava a doca e atrasa a saída da rota inteira, não só do pacote suspeito.
  **mitigacao:** limitar a marcação aos endereços com falha repetida e medir o tempo de doca antes de ampliar.
  **comentarios_adicionais:** a marcação vai acumulando um histórico de endereço ruim que hoje ninguém tem; devolvido a quem contrata o frete, esse histórico deixa de ser custo de operação e vira serviço que a concorrência não oferece.
  **maturidade:** validável
  **sizing:** cerca de um terço das rotas urbanas da base passa por endereço com falha repetida [premissa: proporção estimada do histórico de reentrega, não medida].
  **proximo_passo:** medir numa praça só quanto do atraso de doca vem de pacote marcado, antes de ampliar a marcação para a base inteira.
  ```


## Saída

- Consolidação: **transpose** — transpõe (reagrupa por unidade, em código, sem modelo)
- Artefato (o trilho): `04-refinamento`
- Blocos do entregável que esta fase alimenta: `["conceitos", "riscos.por_conceito", "bastidores.pressao"]`
  - `conceitos` → [[modulo--cartoes-de-oportunidade|Cards de oportunidade]]
  - `riscos.por_conceito` → [[modulo--riscos-por-oportunidade|Riscos por oportunidade]]
  - `bastidores.pressao` → [[modulo--percurso-do-comite|Percurso do comitê]]
- Linhagem: copiada de `opportunity-committee/refinamento-e-viabilidade@8953e4ac`
