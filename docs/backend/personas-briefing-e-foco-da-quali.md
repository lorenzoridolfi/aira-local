# Personas: briefing longo e foco da Quali

30/09/2026. O que esta branch muda no `api-personas-sinteticas-quali`, por quê, e como
convive com o que já estava na `develop` (`e7c421f0` e `d1ad3084`, de 29/09).

## 1. Briefing de 20.000 caracteres

**Antes.** O `e7c421f0` subiu os limites do `BriefingStep.tsx` de 4.000 para 20.000,
mas o backend seguia montando a entrada da etapa Resumo com um corte cego:
`json.dumps(dump, indent=2)[:14000]` em `application/geracao/camada_psicografica.py`.
O perfil vem primeiro no JSON e carrega o contexto do produto inteiro, então um
briefing longo empurrava a identidade e a calibração da persona para fora do prompt,
e o corte ainda caía no meio de uma string, deixando o JSON inválido. A tela aceitava
o texto, e a persona gerada a partir dele saía pior.

**Agora.** `application/geracao/entrada_do_resumo.py` (`montar_entrada_do_resumo`)
monta a mesma entrada com o mesmo teto de 14.000 caracteres, mas só o texto que veio
do briefing encolhe (`contexto_produto_servico` e `resumo_grupo`), em dois passos:

1. saem as citações literais longas (5 palavras ou mais entre aspas), e a marca de
   fonte entre colchetes fica;
2. se ainda não couber, o campo perde linhas inteiras do fim, e um parágrafo único é
   cortado na palavra.

O que as etapas anteriores geraram (identidade, calibração) nunca é cortado: é saída
de LLM com tamanho limitado pelo schema, e é o que o resumo existe para consolidar.
Testes em `tests/unit/test_entrada_do_resumo.py`.

**Front.** O `BriefingStep.test.tsx` ainda esperava "2.000 / 4.000 caracteres" e
falhava na `develop` (2 testes); passa a medir o limite de 20.000.

**Fora.** A cópia do mesmo corte na layer legada de `apps/microservices`.

## 2. Foco da pesquisa na Quali

**Antes.** O `d1ad3084` leva o foco escolhido no setup ao prompt único do roteiro, como
uma linha de texto ("FOCO DA PESQUISA: Percepção de marca"). É o mesmo processo para
os quatro focos, e a revisão metodológica de 19/05 ("Criar perguntas (NOVO)") pede
processos diferentes: um estudo de validação não se roteiriza como um exploratório.

**Agora.** O campo `foco` do `GerarQuestionarioPayload` continua o do `d1ad3084`
(texto de até 200 caracteres), e a rota decide pelo conteúdo:

| `foco` recebido | Caminho |
|---|---|
| uma das 4 chaves (`percepcao_marca`, `proposta_valor`, `comportamento_consumo`, `exploracao_livre`) | processo do foco (`QuestionarioService.gerar_por_foco`) |
| qualquer outro texto, como o rótulo do card | roteiro genérico do `d1ad3084`, com a linha FOCO DA PESQUISA |
| ausente ou vazio | roteiro genérico, como antes |

O processo do foco (`application/questionario_focos.py` e `questionario_prompts.py`):

- **Validação** (percepção de marca, proposta de valor): uma chamada adapta um template
  fixo (`GuiaValidacao`) e devolve também a `introducao`, o texto que apresenta marca
  ou conceito ao entrevistado.
- **Exploratório** (comportamento de consumo, exploração livre): três chamadas em
  sequência, porque cada uma lê a anterior: perguntas de pesquisa
  (`PerguntasPesquisa`), tópicos (`TopicosChave`) e o guia (`GuiaExploratorio`).
- **Dados do grupo:** resumo, tipo (B2B/B2C), atributos e contexto do produto são lidos
  do grupo pelo `grupo_id` e pelo tenant (`GrupoService.dados_para_roteiro`,
  `GrupoRepository.obter_do_tenant`). Grupo ilegível não impede o roteiro: segue só
  com o nome que veio do front.

A resposta passa a ser `RoteiroGeradoOut`: os mesmos `blocos` de antes (o contrato da
tela não muda) mais `foco`, `introducao` e `guia`, que a tela ainda não mostra e ficam
guardados para ela crescer sem gerar de novo. Todas as chamadas contam como roteiro no
ledger de custo.

**Uma decisão de compatibilidade.** A rota recebe o `GrupoService` por uma fábrica
(`get_grupo_service_factory`) e só o monta quando o foco é reconhecido. Montar o
serviço lê as settings do banco; com a dependência direta, a rota sem foco passava a
exigir banco, e os testes de rota do `d1ad3084` quebravam.

**Front.** Cada card do `templates.ts` ganha a chave, e a view manda
`focoDoTemplate(review.template)`. Os ícones trocam a paleta literal por tokens.

## 3. Testes

`tests/unit` do api-personas: 570 passam. A única falha,
`test_tenant_na_escrita.py::test_rotas_sse_repassam_o_tenant_do_request[/personas/gerar-direto...]`,
já falha na `develop` sem esta branch. No web, `tsc --noEmit` limpo, e os 8 arquivos de
teste de `quali-research` e do `BriefingStep` passam (53 testes).
