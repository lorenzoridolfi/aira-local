---
tipo: arquitetura
tags: [arquitetura, normativo, v4]
aliases: [Arquitetura do ai-squad, Arquitetura da v4, Cenário-alvo]
data: 2026-11-03
versao: v4
fontes: [apps/api-ai-squad/docs/especificacao.md, apps/api-ai-squad/docs/decisions.md, apps/api-ai-squad/docs/schema-mapping.md, apps/api-ai-squad/app/modules, apps/api-ai-squad/app/bootstrap, apps/web/src/features/aira-squad, PRD-CREW-PLATFORM.md §4 §6 §7 (01/09/2026)]
---
# Arquitetura dos AI Squads

> [!abstract] Em uma frase
> Um squad é uma composição versionada (elenco, processo em fases, estrutura do entregável) guardada no banco; uma sessão é essa composição encontrando um desafio, executada fase a fase por um motor que grava cada passo, para numa fase quando o autor pediu e conversa com a pessoa até a entrega.

> [!info] Legenda de branch
> Nesta branch o backend é o da `develop` (`de2b3f1cc`, 29/10/2026: até a decisão AD-35 e a migration `v4_0017`) e o front é o da Flint. 🎯 marca o que depende do backend da Flint, que ainda não existe aqui; a spec está em `docs/handoff-backend/` (comece pela 42).

## Para que serve esta nota

É a leitura única do sistema. Cada seção resume uma parte e aponta a nota que a aprofunda. Para o produto em linguagem de negócio, comece por [[visao-geral]]; para o que ainda é promessa, veja [[alvo-x-hoje]]; para onde cada coisa mora no código, [[mapa-do-codigo]].

## 1. A tese

> **A IA decide, o código garante.** O [[orquestrador]] e os especialistas escolhem dentro de um espaço legítimo (quem convocar, que método usar, o que escrever); o código garante o que não pode falhar: quem pode participar de cada fase, que a sessão retoma de onde parou, que a pausa acontece onde o autor marcou, que um cliente nunca vê o material de outro, que o custo é registrado.

A frase junta o princípio do PRD de setembro ("garantias nas ferramentas, liberdade no fluxo") com o da especificação da v4 ("o LLM decide, o código controla"). Tudo o que segue decorre dela.

## 2. As cinco camadas do conceito

A organização em camadas do PRD continua sendo o melhor mapa mental. Cada camada só conhece a de baixo, e é isso que deixa uma peça ser reusada por quantas quiserem.

```mermaid
flowchart BT
  R["<b>1 · Repertório</b><br/>métodos e dossiês"]
  I["<b>2 · Identidade</b><br/>agentes, cada um com o seu repertório"]
  X["<b>3 · Interação</b><br/>formas de interação"]
  C["<b>4 · Composição</b><br/>squads: elenco, processo, entregável"]
  E["<b>5 · Execução</b><br/>sessões"]
  R --> I --> C
  X --> C
  C --> E
```

| Camada | Peças | Onde mora na v4 | Nota |
|---|---|---|---|
| 1 · Repertório | [[metodo\|método]], [[dossie\|dossiê]], [[recorte]] | acervo no banco (`ai_crew`) | [[02-repertorio]] |
| 2 · Identidade | [[agente]] | acervo no banco | [[agente]] |
| 3 · Interação | [[forma-de-interacao\|forma de interação]] | um código na fase; o comportamento é do motor | [[forma-de-interacao]] |
| 4 · Composição | [[squad]], [[assento]], [[fase]], [[entregavel\|entregável]] e [[modulo\|componentes]], [[verificacao\|verificação]], [[roteiro-de-chat\|roteiro de chat]] 🎯 | versão do squad no banco | [[01-autoria]] |
| 5 · Execução | [[sessao\|sessão]], [[passo]], [[artefato-de-fase\|artefato de fase]], [[veredito]] | tabelas próprias da v4 (`orch_*`) | [[03-execucao]] |

**O modelo de IA não é uma camada.** Na v4 nenhum squad nem agente escolhe modelo: o serviço usa um modelo configurado por papel (orquestrador, especialista, juiz), e o cliente nunca vê qual é ([[consumo-de-llm]]).

## 3. As três relações entre peças

Confundi-las é a origem da maior parte dos erros de composição. Elas continuam valendo na v4.

**Contenção: o que vive dentro do quê.** A versão do squad contém o próprio processo e tudo o que é decisão daquele squad:

```
Squad (identidade, endereço, audiência)
└── Versão (rascunho ou ativa; a ativa é imutável)
    ├── Orquestrador         título e regras do squad
    ├── Objetivo e contexto  decisão, objetivo final, resultado esperado (só o orquestrador); contexto (todos)
    ├── Elenco               os assentos: quem senta, foco, dossiê
    ├── Processo             as fases, em ordem
    │   └── Fase             forma de interação, tarefa, quem participa, validação humana, métodos que as lentes recebem
    ├── Entregável           template e/ou estrutura (abas de componentes)
    ├── Verificação          liga o juiz e aponta o critério
    └── Roteiro de chat 🎯   as mensagens de teste do chat
```

**Referência: o que aponta sem conter.** O squad **só referencia** agentes: o [[assento]] aponta um agente do [[acervo]]; o agente aponta os métodos e documentos do seu repertório; a verificação aponta um método de critério. Trocar um especialista é trocar um ponteiro, e a troca alcança todas as fases em que aquele assento participa.

**Cópia: o que entra sem criar vínculo.** "Usar um processo que já existe" copia as fases para dentro do squad; duplicar um squad, ou criar a versão de um cliente ("Personalizado para"), copia o squad. Mudar a origem depois não mexe em quem copiou.

## 4. O serviço

```mermaid
flowchart LR
  subgraph Front["apps/web (React)"]
    H[Home e triagem]
    S[Sala da sessão]
    ST[Squad Studio]
  end
  GW[api-gateway]
  subgraph V4["apps/api-ai-squad (a v4)"]
    AD["<b>admin</b><br/>acervo: squads, agentes,<br/>métodos, dossiês, cliente"]
    OR["<b>orchestration</b><br/>sessões, motor, chat,<br/>entregável, triagem"]
    DO["<b>dossiers</b><br/>RAG: ingestão e busca"]
    BO["<b>bootstrap</b><br/>liga os módulos"]
  end
  PG[(Postgres<br/>ai_crew + orch_*)]
  RD[(Redis<br/>atalho, nunca a verdade)]
  LLM[Provedor de IA]
  APP[api-app<br/>ledger de custo]
  Front --> GW --> V4
  AD --- BO --- OR
  DO --- BO
  V4 --> PG
  V4 -.-> RD
  OR --> LLM
  OR --> APP
```

- **Um monólito modular com três módulos.** `admin` cuida do acervo (o que se compõe), `orchestration` cuida da execução (o que roda), `dossiers` cuida do conhecimento indexado (o que se busca). Um módulo nunca importa o outro: eles conversam por portas que o `bootstrap` liga. Isso é conferido no CI.
- **Arquitetura hexagonal em cada módulo.** Regra de negócio pura no centro, banco, IA e HTTP nas bordas. Trocar o provedor de IA ou o banco não mexe na regra.
- **O Postgres é a fonte da verdade.** O acervo mora no schema `ai_crew`; as tabelas que a v4 criou para executar sessões têm o prefixo `orch_`. A fila e a posse das sessões também ficam no Postgres. O Redis só acelera (acordar o worker, eventos ao vivo, cache) e, se cair, o serviço segue em modo degradado.
- **O front fala com a v4 pelo contrato que já conhecia.** Uma camada de compatibilidade serve as rotas que o Squad Studio e a sala usavam (`/squad/v1/*`, `/squad/studio/*`, `/squad/clients/*`).

Detalhe completo em [[mapa-do-codigo]].

## 5. Compor: do rascunho à versão ativa

O [[squad-studio|Squad Studio]] é a superfície de autoria, só da MJV. Quem compõe lida com metodologia (quem está na mesa, como o grupo trabalha, o que se entrega), nunca com a estrutura interna.

1. **Criar** nasce rascunho. A pessoa preenche a decisão, o elenco, o processo, a estrutura do entregável e o roteiro de chat 🎯, bloco a bloco. O [[compositor]] ("Sugerir squad") vai propor tudo a partir da decisão, conferido contra o acervo 🎯 (nota 44).
2. **Revisar.** A revisão de composição separa o que impede rodar do que é só recomendação.
3. **Publicar** torna a versão **Ativa** e imutável. Mudar um squad ativo cria a próxima versão; uma sessão sempre roda a versão que estava ativa quando começou, com as versões de agente, método e dossiê fixadas.
4. **Associar** a clientes define quem vê e roda o squad ([[audiencia]]).

Chain completa em [[01-autoria]]; jornada em [[criar-um-squad]].

## 6. Rodar: como uma sessão anda

```mermaid
flowchart TD
  A[Desafio + squad + pessoa] --> Q[Fila do cliente:<br/>uma sessão em andamento por vez]
  Q --> W[Um worker toma a posse]
  W --> EN[Enquadramento pelo orquestrador]
  EN --> F{Para cada fase}
  F --> CV[Convocação: quem do elenco trabalha]
  CV --> L[Lentes: cada especialista, em paralelo<br/>ou em turnos, escolhe o método e consulta material]
  L --> CO[Consolidação: o artefato da fase]
  CO --> G{A fase pede<br/>validação humana?}
  G -- sim --> P[Pausa com pergunta;<br/>a pessoa aprova, com ou sem ajuste] --> F
  G -- não --> F
  F -- fim --> SI[Síntese] --> EG[Entregável] --> VE[Verificação e veredito] --> FIM[Concluída]
```

- **Durável por construção.** Cada passo (a convocação, cada lente, a consolidação, a pergunta do gate, o entregável) é gravado no banco ao terminar. Se o processo cair, outro worker retoma do último passo concluído, sem refazer o que já foi feito ([[passo]], [[executor]]).
- **Um motor de fluxo.** As sessões do produto rodam no motor `graph`, que percorre as fases na ordem do squad. Existe um segundo motor, `loop`, em que o orquestrador decide a cada volta o próximo movimento; hoje nenhuma tela o usa ([[motor]]).
- **A pausa não segura um processo,** mas segura a vaga: enquanto a sessão espera a pessoa, outra sessão do mesmo cliente fica na fila.

Chain completa em [[03-execucao]]; jornada em [[rodar-uma-sessao]].

## 7. O que cada um vê

Um especialista que sabe aonde a sessão quer chegar escreve em direção àquilo. Por isso o contexto é dividido:

| Quem | Recebe |
|---|---|
| **Especialista numa fase** | a tarefa da fase (a do assento, se houver), o contexto comum, o desafio e o resumo dos anexos, o que as fases anteriores produziram, os ajustes de validação, o contexto novo do chat 🎯 (nota 43), o bloco do cliente (quando o squad personaliza), os métodos e o material que ele mesmo abre |
| **Orquestrador** | além do desafio e das fases, o **contexto estratégico** (decisão, objetivo final, resultado esperado) na hora de convocar |
| **Ninguém** | o material de outro cliente |

> [!note] Onde a v4 diverge do alvo
> O alvo diz que o contexto estratégico guia o orquestrador em todo o trabalho. Na v4 ele só entra na convocação; consolidação, síntese e pergunta do gate não o recebem ([[alvo-x-hoje]]).

Chain completa em [[04-injecao]].

## 8. A pessoa na sessão

Três mecanismos, desenhados para que a pessoa decida nos pontos que importam sem precisar vigiar:

- **[[validacao-humana|Validação humana]].** O autor do squad marca, fase a fase, onde a sessão para. A fase fecha, o orquestrador formula uma pergunta objetiva com 2 a 4 opções, e a sessão só segue quando a pessoa aprova, com ou sem ajuste. O ajuste entra no material das fases seguintes. Não existe mais modo Manual/Auto da sessão.
- **[[chat-da-sessao|Chat da sessão]].** Com o entregável pronto, a pessoa pergunta e a resposta vem do próprio entregável. 🎯 (nota 43) Toda mensagem vai passar por um classificador que decide o que fazer com ela conforme o momento: responder, acrescentar contexto às próximas fases, ajustar a fase em validação ou propor refazer.
- **[[linhagem|Refazer e versões]] 🎯 (nota 43).** Depois da entrega, um pedido de mudança vai virar proposta; confirmada, cria uma nova versão da sessão que copia as fases anteriores como prontas e roda o resto. A versão anterior fica guardada.

Chain completa em [[06-conversa]]; jornada em [[validar-e-conversar]].

## 9. O entregável e a verificação

A forma do resultado é do squad. Ele pode usar um **template** (o documento pronto, desenhado pela MJV) e/ou declarar uma **estrutura**: abas, cada uma com componentes, em que cada componente tem um contrato do que precisa conter 🎯 (nota 39). Na última etapa o motor monta a síntese pelo template; montá-la pela estrutura é 🎯 (nota 39) ([[entregavel]], [[modulo]]).

Verificar não é uma etapa no fim, é uma régua em camadas:

| Camada | O quê | Estado na v4 |
|---|---|---|
| **1 · Contrato da fase** | conferência mecânica do que a fase precisava produzir | 🎯 só a contagem de contribuições bem-sucedidas ([[contrato-de-fase]]) |
| **2 · Verificação final** | um juiz lê o entregável contra o critério do squad, confere se as afirmações têm lastro, aponta problemas, há um reparo; o [[veredito]] sai por regra | ✅ quando o squad liga ([[verificacao]]) |
| **3 · Critério por forma de trabalho** | rubrica própria para debate, para decisão | 🎯 |

## 10. O cliente

- **Quem vê o quê.** Cada squad tem uma [[audiencia]]: interno (só a MJV), todos os clientes ou uma lista. A triagem só sugere squads associados ao cliente.
- **O acervo do cliente.** Um cliente pode ter a sua própria cópia de um agente, método ou dossiê; ela vence a compartilhada no mesmo endereço.
- **A camada do cliente.** Diretrizes (tom e regras) e documentos do cliente, que o motor injeta nas sessões dos squads dele que personalizam ([[camada-do-cliente]]).
- **O conhecimento do cliente.** Anexos, dossiês e entregáveis indexados para busca, sempre isolados por cliente e em espaços separados ([[corpus-do-cliente]], [[anexo]]).

Jornada em [[preparar-um-cliente]].

## 11. Custo, rastro e segurança

- **Toda chamada de IA é registrada** com o prompt exato, a resposta, os tokens e o motivo, e vai ao ledger de custo da plataforma por cliente e operação. A MJV exporta o relatório de uma sessão; o cliente nunca vê o modelo ([[consumo-de-llm]]).
- **Tetos por sessão** de passos, tokens e dólares param uma sessão que sai do controle ([[chaves-da-sessao]]).
- **Material é dado, não instrução.** Documentos, anexos e trechos de busca chegam marcados como dado; o prompt manda ignorar instruções contidas neles.
- **De onde veio.** Os especialistas citam o material que abriram, a sessão fixa as versões do acervo que usou, e cada passo guarda a autoria ([[05-procedencia]]).
- **A qualidade é medida.** Um harness roda squads de referência e vai comparar com a linha de base 🎯 (nota 45) ([[avaliacao-de-qualidade]]).

## 12. Onde cada coisa está documentada

| Quero saber | Vá para |
|---|---|
| o produto em uma página | [[visao-geral]] |
| o nome certo de cada coisa | [[glossario]] |
| o que é verdade, o que é parcial, o que é alvo | [[alvo-x-hoje]] |
| onde mora no código | [[mapa-do-codigo]] |
| como chegamos aqui | [[linha-do-tempo]] |
| cada peça | [[squad]] · [[fase]] · [[assento]] · [[agente]] · [[metodo]] · [[dossie]] · [[recorte]] · [[entregavel]] · [[modulo]] · [[verificacao]] · [[forma-de-interacao]] · [[sessao]] · [[motor]] · [[orquestrador]] · [[validacao-humana]] · [[chat-da-sessao]] · [[linhagem]] |
| todos os campos | [[chaves-do-squad]] · [[chaves-da-fase]] · [[chaves-do-assento]] · [[chaves-do-agente]] · [[chaves-do-metodo]] · [[chaves-do-modulo]] · [[chaves-do-dossie]] · [[chaves-da-verificacao]] · [[chaves-da-sessao]] · [[chaves-do-cliente]] |
| as chains | [[01-autoria]] · [[02-repertorio]] · [[03-execucao]] · [[04-injecao]] · [[05-procedencia]] · [[06-conversa]] |
| as peças reais do acervo | [[_indice\|Acervo]] (retrato de 21/09/2026) |

> [!example]- Para devs e agentes de IA
> - **Código:** `apps/api-ai-squad/app/modules/{admin,dossiers,orchestration}/{domain,application,infrastructure,interfaces}`; composição em `app/bootstrap/container.py` e pontes `app/bootstrap/*_bridge.py`; contratos de import em `pyproject.toml` (`[tool.importlinter]`).
> - **Decisões:** `apps/api-ai-squad/docs/decisions.md`. As que mais pesam na arquitetura: D-2 (squad publicado = workflow), D-4 (leitura escopada por cliente), A-1 (o `admin` dono do acervo), A-7 (camada de compatibilidade), AD-24 e AD-25 (motor `graph`), AD-26 e AD-30 (convocação; a lente escolhe o método), AD-27 a AD-29 (custo), AD-31 e AD-35 (RAG do cliente), AD-32 (pergunta do gate), AD-33 (fila por cliente), e, a criar (🎯, numeração da nota 42 §6, fora do `decisions.md` desta branch), AD-36 e AD-37 (estrutura do entregável) e AD-43 a AD-45 (chat e linhagem).
> - **Motor padrão:** `RUN_ENGINE_DEFAULT` vale `graph` no `settings.py` (também na `develop`), embora a AD-24, o README e o `.env.example` digam `loop`. Quem copiar o `.env.example` roda `loop`. Ver [[motor]].
> - **Não confunda:** "v4" é o `apps/api-ai-squad/`; o motor antigo é o `apps/api-ai-squad-old/`, que não é importado pela v4. Documentos anteriores a 14/10/2026 descrevem o motor antigo ([[linha-do-tempo]]).
