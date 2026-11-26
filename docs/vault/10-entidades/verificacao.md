---
tipo: entidade
tags: [execucao, verificacao, entregavel, v4]
aliases: [Verificação, Verificação final, Verificação independente, Quality gate, Juiz, Ancoragem, Grounding]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/orchestration/application/engine/deliverable/service.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/deliverable/judge.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/deliverable/structuring.py
  - apps/api-ai-squad/app/modules/orchestration/domain/deliverable/veredito.py
  - apps/api-ai-squad/app/modules/orchestration/domain/deliverable/reparo.py
  - apps/api-ai-squad/app/modules/orchestration/domain/deliverable/dentes.py
  - apps/api-ai-squad/app/modules/orchestration/domain/readout_bundle.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/deliverable_catalog.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/llm/routing.py
  - apps/api-ai-squad/app/bootstrap/settings.py
  - apps/api-ai-squad/app/modules/admin/domain/entities.py
  - apps/web/src/features/aira-squad/studio/compose/sections/QualityGateSection.tsx
  - apps/web/src/features/aira-squad/studio/lib/salvar-fases-v3.ts
  - apps/web/src/features/aira-squad/components/readout-viz.tsx
  - apps/web/src/features/aira-squad/readout-modules/compartilhados.tsx
  - apps/api-ai-squad/docs/decisions.md (MAP-3, AD-25)
  - docs/handoff-backend/39-contrato-por-componente-no-v4.md (AD-36 a criar)
---

# Verificação

> [!abstract] Em uma frase
> A verificação final é um juiz que, no fim da [[sessao|sessão]], lê o [[entregavel|entregável]] contra uma rubrica, confere se as afirmações principais têm lastro nas fases, manda corrigir uma vez o que reprovou e registra um [[veredito]].

## Para que serve

Quem escreveu um texto tende a não ver os próprios erros: o raciocínio que gerou o erro é o mesmo que o avaliaria. A verificação existe para que outra chamada, com outro papel e contra critérios declarados, confira o resultado antes de ele chegar ao cliente. Ela responde três perguntas: o entregável cumpre a rubrica? O que ele afirma está nas fases da sessão? O que reprovou foi consertado?

O PRD da plataforma pede três camadas de verificação. A v4 tem uma delas.

| # | Camada | Quando | Hoje na v4 |
|---|---|---|---|
| 1 | [[contrato-de-fase\|Contrato de fase]] | toda fase, conferência mecânica | 🎯 não existe como conferência; só a saúde da fase |
| 2 | **Verificação final** | quando o squad liga | ✅ juiz, ancoragem, dentes, um reparo |
| 3 | Rubrica por tipo de trabalho | por forma de interação | 🎯 há rubricas por tipo de entregável, nenhuma por forma |

## Como funciona

A verificação roda dentro da montagem do entregável, no motor `graph`, e só quando duas condições valem: o squad tem entregável (template ou, 🎯, abas de componentes) e o squad está com a verificação ligada.

> [!info] Legenda de branch
> 🎯 = alvo: o motor ainda não faz; o motor desta branch é o da `develop` (até a AD-35). A verificação em si (AD-25) já está na `develop`.

```mermaid
flowchart TB
  E[entregável estruturado] --> D[dentes: regras mecânicas<br/>matriz, mapa, fontes]
  E --> J[juiz: rubrica dimensão a dimensão<br/>e itens com citação]
  E --> G[ancoragem: afirmações-chave<br/>contra os registros das fases]
  D --> V{reprovou ou tem defeito?}
  J --> V
  G --> V
  V -->|sim| R[UM reparo: todas as partes<br/>reescritas com as correções obrigatórias]
  R --> J2[julga de novo]
  V -->|não| OK[veredito]
  J2 --> OK
  OK --> DEG{ainda reprovado?}
  DEG -->|sim| X[entregável marcado como degradado]
```

1. **Dentes.** Regras de código sobre o entregável estruturado: a matriz de decisão está completa e com notas de 1 a 5? O mapa de impacto tem os campos fechados? As fontes citadas estão no material recebido?
2. **Juiz.** Uma chamada ao modelo, no papel de juiz, lê o entregável e a rubrica e devolve cada dimensão (ok, ressalva, falha, não avaliado) e os itens a corrigir, cada um com severidade e citação. Sem rubrica de domínio, o juiz usa seis dimensões padrão: completude vs. contrato, consistência interna, diversidade de lentes preservada, grounding e proveniência, pontos cegos preservados, acionabilidade.
3. **Ancoragem.** As afirmações-chave do entregável (recomendação, notas, riscos) são conferidas contra os registros das fases. Afirmação sem lastro vira item de severidade alta.
4. **Reparo.** Se algo reprovou (ou um dente achou defeito), o motor manda reescrever todas as partes do entregável UMA vez, com as correções obrigatórias, e julga de novo.
5. **Veredito.** Derivado por regra, nunca pela opinião do juiz. Se continua reprovado, o entregável sai marcado como degradado, com o motivo.

A verificação nunca derruba a sessão: se o juiz falha (erro do provedor, resposta ilegível), a amostra se perde, e sem nenhuma amostra o veredito sai "não disponível". O entregável é entregue assim mesmo.

### Exemplo

No Comitê de Oportunidades ([[opportunity-committee]]), com a verificação ligada: o dente da matriz acusa uma ideia sem nota num critério; o juiz marca "Acionabilidade" com ressalva; a ancoragem não acha na fase de Priorização o número de impacto que a recomendação cita. O motor reescreve as partes com as três correções, julga de novo, e o veredito sai "Verificado com ressalvas".

## O que a pessoa vê na tela

- **Squad Studio**, bloco Verificação do plano: o interruptor **Verificação final** ("Um juiz confere o entregável no fim da sessão."), o seletor **Critério** (as rubricas do acervo ou **Dimensões padrão**), **Nível do juiz**, **Julgamentos** e a caixa **Conferir as fontes das afirmações**. Na v4 só o interruptor e o critério são gravados (ver os limites).
- **Sala**, no entregável: a seção **Verificação independente**, com o selo **Verificado**, **Verificado com ressalvas** ou **Reprovado na verificação**, a rubrica dimensão a dimensão e **O que corrigir** por severidade (Alta, Média, Baixa). Nos layouts que a declaram, ela mora na aba **Bastidores**. Com veredito "não disponível" a seção não aparece.

## Limites de hoje

| O quê | Estado |
|---|---|
| Juiz com rubrica, ancoragem, dentes e um reparo | ✅ |
| Veredito derivado por regra, com rebaixamento de acusação sem citação | ✅ |
| Verificação fora do motor `graph` | 🪦 o `loop` não tem entregável nem verificação |
| Squad sem entregável (sem template e sem abas) | 🟡 não é verificado: não há o que julgar |
| Verificar o entregável montado só por componentes, sem template | 🎯 (AD-36, a criar; spec `docs/handoff-backend/39`) |
| Nível do juiz, Julgamentos e Conferir as fontes na tela | 🟡 aparecem no Studio, mas não são gravados na v4: julgamentos vêm do ambiente (1), a ancoragem está sempre ligada |
| Juiz próprio (modelo diferente de quem escreveu) | 🟡 sem modelo declarado, o juiz roda no mesmo deployment da síntese: a armadilha de "quem escreveu julga" continua sendo o default, e o admin não grava o modelo do juiz |
| Contrato de fase como camada 1 | 🎯 |
| Rubrica por forma de interação (camada 3) | 🎯 |
| Cadeia de objetivo no julgamento | 🎯 o juiz não recebe o contexto estratégico |
| Verificar de novo sem refazer o entregável | 🎯 a verificação é parte do passo do entregável |

## Relações

- [[veredito]]: o resultado.
- [[chaves-da-verificacao]]: cada campo, onde mora e quem lê.
- [[entregavel]]: o que é verificado.
- [[artefato-de-fase]]: o corpus da ancoragem.
- [[metodo]]: a rubrica é um método do acervo.
- [[contrato-de-fase]]: a camada que falta.
- [[avaliacao-de-qualidade]]: a medição da qualidade do motor, que é outra coisa (avalia sessões, não um entregável na hora).
- [[05-procedencia]]: a ancoragem é parte do rastro de quem disse o quê.

> [!example]- Para devs e agentes de IA
> - **Fluxo** (`application/engine/deliverable/service.py`, AD-25): `verify = self._verify_fn(...) if bundle.gate.enabled else None`; `Assembly.run_gate(verify, ...)` em `structuring.py`: `teeth()` → `_verify` → `deve_reparar(...)` → `run_wave(fragments, extra=extra_gate_repair(fixes))` → `finaliza` → `ensure_all` → `teeth()` → `_verify` → `motivo_de_falha_do_gate`. Sem `verify`, `run_gate` devolve `("", None)` e os dentes também não rodam.
> - **Juiz** (`deliverable/judge.py`, `Judge.verify`): `LlmCallRole.JUDGE`, esquema estrito com fallback de texto (`DELIVERABLE_GATE_JSON_SCHEMA`), amostras `DELIVERABLE_GATE_SAMPLES` (1), temperatura 0 (0,3 com várias amostras; omitida em modelo de raciocínio). Ancoragem com operação `squad_grounding`; corpus por `grounding_corpus(inputs.artifacts, enabled=settings.gate_grounding)` (`gate_grounding` fixo em `True`, sem env). Fail-soft: erro, inclusive terminal, perde a amostra; só `RunStopped` atravessa.
> - **Regras puras**: `domain/deliverable/veredito.py` (`derive_verdict`, `majority`, `rebaixa_acusacao_sem_lastro`, `aplica_grounding`, `finaliza_veredito`, `CANONICAL_DIMENSIONS`), `reparo.py` (`deve_reparar`, `instrucoes_de_reparo`, `motivo_de_falha_do_gate`), `dentes.py` (`matrix_integrity_defect`, defeitos de mapa e fonte).
> - **Fonte da configuração** (`infrastructure/persistence/deliverable_catalog.py`): `squad_version.quality_gate_enabled`, `squad_version.quality_gate_judge_model`, rubrica = `squad_method(link_kind='quality_gate_rubric')` → `method_version.body` publicado. `samples` e `grounding` não estão no banco (`domain/readout_bundle.py`, `GateConfig`).
> - **Modelo do juiz** (`infrastructure/llm/routing.py`): papel `JUDGE` com `model_id=None` → deployment do orquestrador; com `quality_gate_judge_model` → `LLM_MODEL` quando definido, senão o próprio valor como deployment (MAP-3). O admin não grava `quality_gate_judge_model` (herdado, `admin/domain/entities.py`).
> - **Studio**: `salvar-fases-v3.ts` manda só `quality_gate_enabled` e `quality_gate_rubric` (nulo quando desligada); `QualityGateSection.tsx` ainda desenha `judgeLevel`, `samples`, `grounding` do motor antigo.
> - **Sem limite**: as chamadas do entregável passam por `guard(..., enforce_limits=False)`: só o cancelamento as corta (decisão de 23/10/2026).
> - **Branch**: a verificação é da AD-25 e está na `develop`. Verificar um entregável sem template, montado só por componentes, é 🎯 (AD-36, a criar; spec `docs/handoff-backend/39-contrato-por-componente-no-v4.md`).
