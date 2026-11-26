# Geração de personas: o briefing do grupo chega aos prompts

Pedido (09/11/2026), a partir da análise do relatório de LLM do grupo «Teste 3 bradesco dos
velhinhos» (`relatorio-llm-2026-11-09-295c0c95.md`, 17 chamadas). Branch
`fix/api-personas-briefing-na-geracao` (sobre `feat/api-personas-relatorio-uso-llm`).

## Problema (comprovado pelo relatório)

- A LLM vê o briefing **uma única vez**: na Fase 1 (`persona_attributes`). A Fase 2
  (`persona_profiles`, `_gerar_perfis_basicos`) e as 5 etapas da Fase 3 recebem só chips e o
  JSON da persona. "Bradesco", "QUEM SÃO" e o `resumo_grupo` aparecem 0 vezes nesses prompts.
- Efeito: ganhos, dores e necessidades genéricos; personas fora do público (João, renda
  R$ 7.400 sem investimento; Ana, 80+ e profissional liberal, contra "80+ vivem só da
  aposentadoria").
- `resumo_grupo` e o contexto da Fase 1 são descartados pelo front; na persona salva ficam `None`.
- O prompt da Fase 2 manda "Utilize o Contexto do Produto/Serviço" sem o contexto no texto.
- Porcentagens dos chips (56/31/13%) viram 1/1/1 para 3 personas: `_montar_bloco_distribuicao`
  existe e não é chamado; `_aplicar` usa `tags[i % len(tags)]`.
- `_adapter_v3_to_legacy` descarta `renda_familiar`, `presenca_de_filhos`, `geracoes`,
  `localizacoes.regioes` e `localizacoes.bairros` da Fase 1.
- Chips com vírgula se partem (`"Investe online, mas prefere validar com assessor"` → 2 tags):
  o front junta os valores com `", "` e parte na vírgula.
- O fluxo assíncrono (lambda) usa cópia própria do gerador e herda tudo isso.

## Decisões do usuário (09/11)

| Tema | Decisão |
| --- | --- |
| Tema da simulação | cherry-pick só do `47a869d4` (feito: `8aa636bb` + ajuste de teste `5c36bf87`; o episódio do `65a17d42e` segue fora) |
| Lambda | corrigir junto, com teste de paridade de prompt |

## Requisitos

### Contrato da geração
- **BG-01** `GeradorPayload` (e o payload do ticket e da orquestração assíncrona) SHALL aceitar
  os opcionais `resumo_grupo`, `resumo_contexto_produto` (já existe `nome_grupo`). Payload antigo
  sem eles continua válido.

### Fase 2 (perfis)
- **BG-02** `gerar_direto_sse`, `gerar_personas_sse` e o handler da orquestração SHALL passar a
  `_gerar_perfis_basicos` o perfil das personas (`instrucoes`), `resumo_grupo`, `nome_grupo` e o
  contexto do produto (`contexto_produto`, ou `resumo_contexto_produto` quando aquele faltar).
- **BG-03** O prompt da Fase 2 SHALL incluir, **só quando houver valor**, os blocos
  "PERFIL DAS PERSONAS (briefing do grupo)", "RESUMO DO GRUPO" e "CONTEXTO DO PRODUTO/SERVIÇO",
  com a regra explícita: os atributos do JSON são regra; em conflito, valem os atributos; o
  briefing serve para tornar demografia, ganhos, dores, necessidades e descrição específicos do
  público e para seguir as contagens que ele dá quando o JSON não as define. Sem contexto, a
  frase "Utilize o Contexto do Produto/Serviço" não aparece.
- **BG-04** Os perfis SHALL levar `perfil_grupo`, `resumo_grupo`, `nome_grupo` e
  `contexto_produto_servico` (já carimbados por `_agregar_metadata`, mais `perfil_grupo`), de
  modo que a Fase 3 — que serializa o perfil inteiro no prompt — os receba, e a persona salva
  não fique com `None`.

### Distribuição
- **BG-05** Tags com porcentagem (`"60 a 69 anos (56%)"`) SHALL virar cotas por maior resto
  para a quantidade pedida; sem porcentagem, round-robin. O bloco "DISTRIBUIÇÃO-ALVO" SHALL ir no
  prompt da Fase 2, sem as porcentagens nos valores. A correção determinística SHALL atribuir a
  tag pela cota (persona i → i-ésima posição da lista expandida), não por `i % len(tags)`, e
  nunca gravar o `(NN%)` no valor.

### Atributos da Fase 1
- **BG-06** `_adapter_v3_to_legacy` SHALL levar como chips demográficos, quando não vazios:
  renda familiar, presença de filhos, gerações, regiões e bairros. Eles orientam a LLM; a
  correção determinística NÃO SHALL sobrescrever campos do perfil com essas tags (faixa de renda
  não vira valor de `renda_familiar`).

### Front
- **BG-07** A tela de revisão SHALL guardar `resumo_grupo`, `nome_grupo` e
  `resumo_contexto_produto` da resposta da Fase 1 e enviá-los no payload da geração (síncrona e
  assíncrona).
- **BG-08** Valores de chip SHALL preservar vírgulas internas: separador próprio num helper
  único, com leitura do formato antigo (vírgula) para chips já gravados.

### Lambda
- **BG-09** A cópia em `apps/microservices/layers/aira-persona-domain-layer` e o handler da
  orquestração SHALL aplicar BG-02..06, e um teste de paridade SHALL garantir o mesmo prompt
  (system + user) da Fase 2 para o mesmo input nas duas versões.

## Fora do escopo
- Episódio marcante no prompt de simulação (`65a17d42e`) e os demais commits revertidos.
- Mudar os prompts das etapas da Fase 3 além do que o perfil carimbado já leva (BG-04).

## Critério de sucesso
- Gerar de novo um grupo com o briefing Bradesco e conferir no relatório de LLM: o prompt da
  Fase 2 traz os três blocos e a distribuição; as personas citam o público (porta de entrada,
  banco principal, visão do Bradesco); a persona salva tem `resumo_grupo`.

## Rastreabilidade
| ID | Status |
| --- | --- |
| BG-01..06 | Done (sem commit) |
| BG-07..08 | Done (sem commit) |
| BG-09 | Done (sem commit) |

## Desvios e extras da implementação (09/11)

- DISTRIBUIÇÃO-ALVO no prompt só para atributos com % em todas as tags (cota 0 omitida); sem %, round-robin só na correção determinística.
- `nome_grupo` só carimbado no perfil (fallback: nome final do grupo), não vira bloco do prompt.
- Regra de conflito só aparece com briefing ou resumo.
- Extra: o preview (`/gerar-preview`) também leva o briefing; a layer ganhou `rotulo` e o `return` do retry que faltava.
- Extra: faixa etária aberta ("80 anos ou mais", "80+", "acima de") virou (n, 120) na API e na layer — antes era (80, 80) e empurrava 82 → 80.
- Front: separador de valores de chip `" | "` (tag única com vírgula leva `" |"` no fim); `grupo_service._valor_do_chip` normaliza para `", "` no prompt.
