# Avaliações externas do entregável

Quatro avaliações **cegas e independentes** do entregável do Comitê de Oportunidades, feitas em
11/08/2026 sobre duas sessões seguidas (19h30 e 19h39) do mesmo desafio: usar dados do Open
Insurance para montar ofertas de cross-sell na base bancária.

Não saíram de ferramenta nossa — vieram de avaliador externo, sem acesso ao corpus nem ao código.
Por isso não são regeneráveis: se estes arquivos se perderem, a medição se perde junto.

## O que cada arquivo olha

| Arquivo | Lente | Pergunta que responde |
| --- | --- | --- |
| `2026-08-11-1930-executivo.md` | Executiva | O documento se sustenta sozinho para uma decisão de investimento? |
| `2026-08-11-1930-grounding.md` | Grounding | Cada afirmação tem lastro no corpus, ou foi inventada? |
| `2026-08-11-1939-executivo.md` | Executiva | idem, sessão seguinte |
| `2026-08-11-1939-grounding.md` | Grounding | idem, sessão seguinte |

A lente executiva julga tom, coerência entre seções, autossuficiência e honestidade epistêmica. A
lente de grounding confronta o texto contra as 8 slices do setor financeiro e classifica cada
afirmação em consta na fonte, contradiz a fonte ou órfã.

## Os defeitos que elas acharam

Estes são os apontamentos classificados como **problema** (não ressalva), e são a régua contra a
qual o motor foi consertado:

- **Pontuação diverge entre a matriz e a ficha.** O Conceito 3 aparece com nota diferente nas duas
  superfícies do mesmo documento, e a ordem da lista se inverte entre seções.
- **Arquivo interno vazando na seção de fontes.** O entregável citava literalmente
  `seguros-open-insurance-mercado.md` — um caminho de etapa intermediária, que o leitor não tem
  como abrir.
- **Dado órfão.** Métricas com precisão decimal apresentadas sem amostra, período ou fonte: a taxa
  de insucesso de consentimento de 14,1% e o OPEX mensal de R$ 150–300 mil são os dois casos
  citados.
- **Contradição com a fonte.** Afirmação de que a slice de PME não foi aberta quando havia sido, e
  atribuição da regulação de seguros só ao BCB.
- **Sizing sumido.** A ficha do Conceito 6 perdeu o cálculo que a matriz pressupunha.

## O relatório de auditoria de sessão

`2026-08-04-auditoria-de-sessao.md` é de outra natureza: não é avaliação externa, é a **medição
interna** que provou a troca da seleção de dossiê de `legacy` para `declared` — hoje o default em
`src/v2/config.py`.

O resultado contrariou a expectativa. Com o prompt 58% maior, a sessão ficou **mais rápida**:
464,3s contra 501,1s, com a mediana de spawn caindo de 9,6s para 4,9s. A causa está medida — com
dossiê real para ancorar, o modelo gera 36% menos texto, e é o volume gerado que domina o tempo
deste pipeline.

O número que mais importa é o de grounding: o modo antigo citou 8 slices, das quais **7 eram
fabricadas** — exatamente as que o índice anunciava e o motor nunca entregava.

Os caminhos de arquivo nesse documento são os do repositório de origem; ele abre com a tabela de
correspondência.

## O que elas já produziram

Duas correções no motor citam estas avaliações como origem:

- O aviso determinístico que confere a cadeia de multiplicação declarada no sizing — quando a
  premissa declara `50 mil × 3,0% × R$ 3.000 × 30,0%`, a conta passa a ser verificável por código
  em vez de depender do juiz (ver `src/v2/engine/deliverable.py`, bloco do aviso de sizing).
- A troca do ícone de citação nos bastidores, porque o glifo antigo imprimia em PDF como um "99"
  colado ao título.

## Por que vivem no repositório

Prova externa referenciada por comentário de código não pode existir só no disco de uma máquina.
Foram conferidas antes de entrar: sem caminho local, sem chave e sem credencial.

Vieram do repositório `aira-demo-febraban-squad` (commit `f111772`). Os nomes originais tinham
espaço e travessão; aqui seguem em `AAAA-MM-DD-HHMM-lente.md` para não quebrar script.
