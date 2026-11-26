---
tipo: arquitetura
tags: [arquitetura, negocio, v4]
aliases: [Visão geral, O produto em uma página, AI Squads]
data: 2026-11-03
versao: v4
fontes: [apps/web/src/components/shared/AppSidebar.tsx, apps/web/src/lib/ui/glossary.ts, apps/web/src/features/aira-squad/library/library-nav.ts, apps/api-ai-squad/docs/decisions.md, apps/api-ai-squad/app/modules]
---
# Visão geral: o produto em uma página

> [!abstract] Em uma frase
> Os **AI Squads** da Flint juntam um time de especialistas de IA, cada um com o seu repertório, para trabalhar num desafio de negócio por etapas, com uma pessoa validando os pontos que importam, e entregar um documento pronto para decisão.

## Para que serve

A Flint é a plataforma de inovação e estratégia da MJV. Ela tem duas frentes: **Personas** (personas sintéticas e pesquisa qualitativa) e **AI Squads**. Este vault trata dos AI Squads.

Um squad é como um comitê de consultoria montado sob medida. Em vez de uma IA genérica respondendo a uma pergunta, o squad tem:

- **um elenco**: especialistas com papéis diferentes (um analista de mercado, um especialista em risco, um designer de serviço), cada um com o seu jeito de pensar e os métodos que domina;
- **um processo**: as fases pelas quais o trabalho passa (enquadrar o problema, gerar opções, avaliar, priorizar, sintetizar);
- **um entregável**: a forma do resultado final (uma matriz de decisão, um mapa de oportunidades, um relatório de pesquisa).

Quem conduz é o [[orquestrador]], uma IA que coordena o elenco fase a fase. Quem decide o que vale é a pessoa: o squad pode parar numa fase e pedir validação antes de seguir ([[validacao-humana]]), e ela pode conversar com a sessão a qualquer momento ([[chat-da-sessao]]).

## Quem usa e para quê

| Quem | O que faz | Onde |
|---|---|---|
| **Cliente** (usuário de uma empresa atendida pela MJV) | descreve um desafio, escolhe um squad, acompanha, valida, conversa e recebe o entregável | home, sala da sessão, histórico de sessões |
| **Consultor da MJV** (`mjv-member`) | faz o mesmo que o cliente, dentro dos clientes que atende | as mesmas telas |
| **Curador da MJV** (`mjv-admin`) | monta e publica squads, agentes, métodos e dossiês; prepara cada cliente; acompanha o custo | **Squad Studio**, a aba do cliente, o relatório de uso |

## As quatro superfícies

```mermaid
flowchart LR
  H["<b>Home</b><br/>descrever o desafio,<br/>anexar documentos,<br/>receber sugestões"] --> S["<b>Sala da sessão</b><br/>acompanhar as fases,<br/>validar, conversar,<br/>ler o entregável"]
  S --> L["<b>Sessões</b><br/>histórico, versões,<br/>voltar a uma sessão"]
  ST["<b>Squad Studio</b><br/>montar e publicar squads,<br/>preparar clientes"] -.publica o que a home sugere.-> H
```

| Superfície | No menu | Para que serve | Nota |
|---|---|---|---|
| Home e triagem | **Novo chat** | a pessoa escreve o desafio, anexa documentos e recebe sugestões de squad | [[triagem]], [[anexo]] |
| Sala da sessão | abre ao executar | o squad trabalha à vista: fases, progresso, pausas para validar, chat, entregável | [[sessao]], [[validacao-humana]], [[chat-da-sessao]], [[entregavel]] |
| Sessões | **Sessões** | o histórico; cada linha vai ser uma linhagem com as versões do entregável (🎯, nota 43 de `docs/handoff-backend/`) | [[linhagem]] |
| Squad Studio | **Squad Studio** (só MJV) | onde se compõe um squad: elenco, processo, estrutura do entregável, roteiro de chat, cliente. A tela existe; o roteiro de chat e o "Sugerir squad" dependem de motor 🎯 (notas 41 e 44) | [[squad-studio]], [[compositor]], [[camada-do-cliente]] |

A biblioteca (**Minhas Squads**, perfis, conhecimento) mostra o que existe no [[acervo]].

## Como um desafio vira um entregável

1. **Descrever.** Na home, a pessoa escreve o desafio ("devemos entrar em crédito para pequenas empresas pelo Open Finance?") e pode anexar documentos.
2. **Escolher.** A [[triagem]] sugere os squads do cliente que mais servem ao desafio. A pessoa escolhe um e executa.
3. **Esperar a vez.** Cada cliente roda uma sessão por vez; as outras esperam na fila, por ordem de chegada ([[executor]]).
4. **Trabalhar por fases.** O [[orquestrador]] enquadra o desafio, convoca os especialistas de cada fase, consolida o que eles produziram e passa adiante ([[03-execucao]]).
5. **Validar.** Se o autor do squad marcou uma fase para validação, a sessão para ali, mostra uma pergunta objetiva sobre o que a fase produziu e só segue quando a pessoa aprova, com ou sem ajuste ([[validacao-humana]]).
6. **Entregar.** No fim, a síntese vira o entregável, conferido por um juiz quando o squad pede ([[entregavel]], [[verificacao]]). Hoje o motor monta pelo template; montar na estrutura que o squad declarou é 🎯 (nota 39).
7. **Conversar e refazer.** Com o entregável na tela, a pessoa pergunta. Pedir ajustes ou mandar refazer a partir de uma fase é 🎯 (nota 43): refazer vai criar uma nova versão, e a anterior fica guardada ([[linhagem]]).

## O que torna o resultado confiável

- **Cada especialista sabe só o que precisa.** Quem trabalha numa fase recebe a tarefa e o contexto comum; o objetivo estratégico fica só com o orquestrador, para que ninguém escreva em direção à resposta esperada ([[04-injecao]]).
- **O conhecimento é do cliente e fica com o cliente.** Diretrizes, documentos e anexos de um cliente nunca chegam a outro ([[camada-do-cliente]], [[corpus-do-cliente]]).
- **Dá para saber de onde veio.** Os especialistas citam o material que consultaram, e o entregável preserva a autoria por fase ([[05-procedencia]]).
- **A pessoa decide nos pontos que importam.** A pausa é desenhada pelo autor do squad, fase a fase, e não depende de alguém lembrar de ligar um modo ([[validacao-humana]]).
- **O custo é medido.** Toda chamada de IA fica registrada por cliente, sessão e operação, e o cliente nunca vê qual modelo roda por trás ([[consumo-de-llm]]).

## Onde ir a seguir

| Quero | Vá para |
|---|---|
| entender a arquitetura em uma leitura | [[arquitetura]] |
| o nome certo de cada coisa | [[glossario]] |
| saber o que já funciona e o que ainda é promessa | [[alvo-x-hoje]] |
| ver as jornadas na tela | [[criar-um-squad]] · [[preparar-um-cliente]] · [[rodar-uma-sessao]] · [[validar-e-conversar]] |
| saber como chegamos aqui | [[linha-do-tempo]] |

> [!example]- Para devs e agentes de IA
> O serviço dos AI Squads é o `apps/api-ai-squad/` (a v4), com o front em `apps/web/src/features/aira-squad/`. O mapa completo está em [[mapa-do-codigo]]. Os rótulos da tela vêm de `apps/web/src/lib/ui/glossary.ts` (`AI_SQUADS = "AI Squads"`, `SQUAD_STUDIO = "Squad Studio"`) e da navegação em `components/shared/AppSidebar.tsx` (**Novo chat** leva à home `/`; **Minhas Squads** a `/canvas/library/squads`; **Squad Studio** a `/canvas/studio`; **Sessões** a `/canvas/library/sessions`). A triagem mora em `/canvas/triage`, a sala em `/canvas/:sessionId`.
