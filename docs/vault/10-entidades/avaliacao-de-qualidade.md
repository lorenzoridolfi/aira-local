---
tipo: entidade
tags: [qualidade, motor, avaliacao, v4, so-flint-squad-studio]
aliases: [Avaliação de qualidade, Harness de qualidade, Linha de base do motor, avaliacao_qualidade, Regressão das squads]
data: 2026-11-03
versao: v4
fontes:
  - docs/handoff-backend/45-provedor-anthropic-e-avaliacao-de-qualidade.md (§5.2, §5.3; AD-46 a criar)
  - docs/handoff-backend/41-chat-da-sala-no-v4.md (ensaio do roteiro, AD-40 a criar)
  - docs/handoff-backend/43-chat-da-sessao-ate-o-run.md (AD-47 a criar; texto do refazer)
  - docs/handoff-backend/42-integrar-a-flint-na-develop.md (§6, numeração das ADs)
  - apps/web/src/features/aira-squad/components/ProposalChatCard.tsx
---

# Avaliação de qualidade

> [!abstract] Em uma frase
> A avaliação de qualidade vai ser um roteiro de teste que roda sessões de referência contra o serviço de pé, mede o que saiu e avisa quando uma mudança no motor ou no acervo deixou o resultado pior do que a linha de base.

> [!todo] Alvo nesta branch
> O motor ainda não faz isto; a spec está em `docs/handoff-backend/45-provedor-anthropic-e-avaliacao-de-qualidade.md`.

> [!info] Legenda de branch
> 🎯 Nota inteira é alvo nesta branch: o harness e as AD-46 e AD-47 são a criar (numeração da nota 42 §6); o motor desta branch é o da develop (até a AD-35). A rodada de 01/11/2026 foi feita na branch `flint-squad-studio` e fica aqui como registro do que a spec 45 deve reproduzir.

## Para que serve

Os testes automáticos do serviço usam um modelo falso: provam que a mecânica funciona, não que o entregável presta. Faltava uma régua que dissesse, entre duas versões do [[motor]] ou do [[acervo]], se a qualidade caiu.

A avaliação não dá nota absoluta ao entregável. Ela compara: roda sempre os mesmos pares de squad e desafio, guarda as medidas e aponta o que piorou em relação à rodada que virou base. Para medir, usa os dois juízes que o produto já tem, em vez de inventar um terceiro:

- o juiz da [[verificacao]] final do entregável (o veredito, as dimensões e as afirmações sem fonte);
- o ensaio do [[roteiro-de-chat]], que manda as mensagens do roteiro à sessão concluída e conta quantas respostas atendem.

## Como funciona

```mermaid
flowchart LR
  R["rodar<br/>sessões de referência"] --> J["um JSON por sessão<br/>rodadas/&lt;data&gt;/"]
  J --> B["linha-de-base<br/>pior caso de cada par"]
  J --> C["comparar<br/>sai 1 se piorou"]
  E["estimar<br/>custo antes de gastar"]
```

**O conjunto de referência.** Cada squad de referência tem um ou dois desafios fixos, escritos no próprio script. São desafios reais e anonimizados: priorizar oportunidades do Open Finance e do Pix Automático no crédito a pequenas empresas, o teto do rotativo do cartão, o erro de classe de bônus na cotação de seguro auto e o cartão único de benefícios para pequenas e médias empresas.

| Squad | Desafios |
|---|---|
| [[opportunity-committee\|Comitê de Oportunidades]] (`opportunity-committee`) | 2 |
| [[simulacao-de-impactos\|Simulação de impactos]] (`simulacao-de-impactos`) | 2 |
| `exemplo-comite` (squad de semente local, sem estrutura de entregável) | 1 |

O script só roda os squads que o ambiente lista como publicados. Trocar um desafio invalida a base daquele par.

**O que mede, por sessão.** O desfecho e o tempo; as fases fechadas e as degradadas; se o entregável veio e se veio degradado; o veredito do juiz, as dimensões em falha ou com ressalva, os itens de severidade alta e as afirmações sem lastro; as linhas do roteiro que atendem; e, com acesso ao banco, chamadas, tokens e custo.

**Quando é regressão.** Piora no desfecho, mais fases degradadas, entregável degradado ou ausente onde a base tinha, veredito pior, mais itens altos, mais afirmações sem lastro ou mais linhas do roteiro que não atendem. Custo e tempo entram no relatório, mas não reprovam.

**Com o modelo falso ou com um real.** Com o falso, a rodada custa zero e prova o caminho (rotas, leitura do consumo, comparação); o juiz falso aprova tudo, então a base útil é a de um modelo real. Com o real, a rodada custa o que o comando `estimar` calcula.

## O que a rodada de 01/11/2026 achou

Rodada de base com o Claude Sonnet 5.5 (via `LLM_PROVIDER=anthropic`, AD-46), na v4 local da branch `flint-squad-studio`; nesta branch o provedor e o harness são 🎯. Só o `exemplo-comite` estava publicado ali (2 fases, roteiro de chat de 2 linhas, sem estrutura de entregável). Foram 5 repetições do mesmo desafio.

| Medida | Resultado |
|---|---|
| Sessões | 5, todas concluídas |
| Fases degradadas | nenhuma |
| Tempo por sessão | de 60 s a 75 s, média de 69 s |
| Custo por sessão | de US$ 0,16 a US$ 0,19, média de US$ 0,18 |
| Linhas do roteiro que atendem | 2 de 2 em três sessões, 1 de 2 em duas |
| Gasto total com o Sonnet (rodada e verificação) | US$ 1,52, de US$ 25 aprovados |

Achados e o que aconteceu com cada um:

| Achado | O que mudou | Estado |
|---|---|---|
| A linha de gate do roteiro ("considere também o cenário de juros altos") falhava 2 vezes em 5: o ensaio respondia pelo Q&A, que não aceita contexto | o ensaio passa cada linha pelo classificador do chat, no momento dela, e responde como a sala responderia ao destino, sem o efeito (AD-47). Na verificação: 10 de 10 | ✅ na `flint-squad-studio`; 🎯 aqui (spec 43) |
| O classificador acertou 7 de 8; "refaça considerando só clientes MEI" saía como premissa errada | o prompt separa premissa (fato de partida errado) de ajuste de conteúdo (restringir ou redirecionar a análise) (AD-47). Na verificação: 12 de 12, com 4 casos ambíguos | ✅ na `flint-squad-studio`; 🎯 aqui (spec 43) |
| A proposta de refazer desde a fase 1 dizia "nada do que foi feito fica", que soa como perda | o texto do servidor passou a dizer que todas as fases rodam de novo e que a versão atual fica no histórico | 🟡 o cartão da tela ainda usa a frase antiga; o texto do servidor é 🎯 (spec 43) |
| O harness lia custo zero, porque o log de chamadas não guarda custo | o harness calcula pelos tokens e pelo preço informado na rodada | 🎯 (spec 45 §5.2) |
| A primeira prioridade do entregável muda de uma sessão para outra (o tema converge, a recomendação de topo não) | o harness passou a guardar resposta, destino e motivo de cada linha do ensaio, para medir concordância | 🟡 a instabilidade em si não foi corrigida; é decisão de produto |

## Limites de hoje

| Item | Estado | Nota |
|---|---|---|
| Rodar, fixar base, comparar e estimar | 🎯 | spec 45 §5.2 |
| Prova do caminho com o modelo falso | 🎯 | feita em 01/11/2026 na `flint-squad-studio` |
| Base com modelo real | 🎯 | na `flint-squad-studio`, só o `exemplo-comite`, só com o Sonnet 5.5 |
| Veredito do juiz e afirmações sem lastro medidos de verdade | 🎯 | pede os squads com estrutura de entregável, que estão no ambiente de dev |
| Base com o modelo de produção | 🎯 | a mesma rodada no provedor do dev |
| Medida de concordância entre repetições | 🎯 | os dados começam a ser guardados; a medida não existe |
| Rodar na CI | 🎯 | fora por decisão: custa dinheiro e demora |

## Relações

- [[motor]]: o que a avaliação protege.
- [[verificacao]] e [[veredito]]: o primeiro juiz.
- [[roteiro-de-chat]] e [[chat-da-sessao]]: o segundo juiz e o classificador.
- [[consumo-de-llm]]: de onde vêm tokens e custo.
- [[linhagem]]: o refazer cuja frase foi corrigida.

> [!example]- Para devs e agentes de IA
> **Onde vai morar.** 🎯 Nada disto existe nesta branch; a spec é `docs/handoff-backend/45-provedor-anthropic-e-avaliacao-de-qualidade.md` (§5.2 para o script, seus testes e a pasta de rodadas, com um JSON por sessão e a `linha-de-base.json`).
>
> **Comandos.**
> ```
> uv run python -m scripts.avaliacao_qualidade rodar --base-url http://localhost:5804 --token "$AIRA_JWT" [--squad X] [--desafio N] [--n 2] [--teto-s 1800] [--precos precos.json] [--customer <tenant>] [--sem-fichas]
> uv run python -m scripts.avaliacao_qualidade linha-de-base
> uv run python -m scripts.avaliacao_qualidade comparar      # sai 1 se houver regressão
> uv run python -m scripts.avaliacao_qualidade estimar --sessoes 12 [--precos ...] [--ficha ...]
> ```
> O script vai ler `GET /squad/v1/processes` (🎯, spec 44) (precisa de `mjv-admin`, ou `--sem-fichas`), cria sessões em `/squad/v1/session`, aprova os gates sem ajuste, lê o detalhe (`deliverable.data.verificacao`) e ensaia o roteiro em `POST /squad/studio/squads/{slug}/rehearse-chat-script` (🎯, spec 41). A spec 45 diz como o harness funciona sem essas duas rotas. O consumo vem de `orch_llm_call` quando `DATABASE_URL` está no ambiente; o custo é calculado com `--precos`.
>
> **Modelo real local** (🎯, spec 45 §8). `ANTHROPIC_API_KEY=... docker compose -f docker-compose.yml -f docker-compose.anthropic.yml up -d api`; volta ao falso com `docker compose up -d api`. O override põe `claude-sonnet-5-5` nos dois papéis, esforço `medium`, `MODEL_PRICING` do Sonnet (US$ 2 e US$ 10 por milhão), `DEFAULT_MAX_COST_USD=3.00` e um `API_APP_URL` que não responde (o ledger é fail-open).
>
> **AD-46** (a criar; spec 45 §5.1 e §6). Adaptador `infrastructure/llm/anthropic_gateway.py`, a criar: esquema estrito em `output_config.format`, ferramentas `strict` com escolha do modelo (o Sonnet 5.5 recusa `tool_choice` forçado), nunca `temperature`, esforço em `output_config.effort`, piso `ANTHROPIC_MIN_OUTPUT_TOKENS=8000`. O LiteLLM como ponte foi descartado.
>
> **AD-47** (a criar; specs 41 §6 e 43 §6). O ensaio vai classificar cada linha (`ChatClassifier.classify(gate_phase=…)` para `gate`; `entrega` como entregue) e responde pelo destino, sem efeito; só a pergunta vai ao Q&A. O resultado ganha `destino`. Prompt do classificador: o da spec 43 §5.
>
> **Divergência.** Na `flint-squad-studio` o texto do refazer do servidor foi corrigido ("todas as fases rodam de novo, e esta versão fica no histórico"; 🎯 aqui, spec 43), mas `apps/web/src/features/aira-squad/components/ProposalChatCard.tsx` ainda diz "Nada do que foi feito fica: o squad roda tudo de novo." (e o teste dele fixa a frase).
>
> **Armadilha.** A linha de base da `flint-squad-studio` (`rodada 20261101-214309`, não trazida para esta branch) marca `entregavel_ausente: true` para o `exemplo-comite`: o squad local não tem estrutura de entregável. Uma rodada futura num squad com estrutura precisa de base própria.
