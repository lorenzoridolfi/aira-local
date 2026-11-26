---
tipo: entidade
tags: [composicao, compositor, ia, v4]
aliases: [Compositor, Sugerir squad, Sugerir de novo, Assistente de composição, Proposta do motor, Sugerir elenco, Sugerir participantes, suggest-experts, studio_propose]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/domain/cast.py
  - apps/api-ai-squad/app/modules/admin/application/use_cases/cast.py
  - docs/handoff-backend/44-compositor-ficha-e-cliente-no-v4.md (AD-42, AD-49, a criar)
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/studio_squads_router.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/schemas.py (CastSuggestionOut)
  - apps/api-ai-squad/docs/decisions.md (AD-22, AD-27)
  - .specs/features/acervo-modelo-de-dados-vault/context.md (D-9)
  - apps/web/src/features/aira-squad/studio/plan/PlanContent.tsx
  - apps/web/src/features/aira-squad/studio/plan/propose-motor.ts
  - apps/web/src/features/aira-squad/studio/plan/aplicar-proposta.ts
  - apps/web/src/features/aira-squad/studio/plan/ProposalDialog.tsx
  - apps/web/src/features/aira-squad/studio/lib/ProporDoMotorProvider.tsx
  - apps/web/src/features/aira-squad/studio/plan/squad-da-tela.ts
---

# Compositor

> [!abstract] Em uma frase
> O compositor é o "Sugerir squad" do Squad Studio: a partir da decisão e do contexto do bloco 1, a IA propõe um squad inteiro (assentos, fases e entregável) escolhendo só peças que existem no acervo, o servidor confere tudo, e a tela aplica a proposta no rascunho para o autor podar. Quando o squad já tem processo, ele respeita o que o autor decidiu e só completa os assentos vagos.

> [!todo] Alvo nesta branch
> O motor ainda não faz isto; a spec está em `docs/handoff-backend/44-compositor-ficha-e-cliente-no-v4.md`.

🎯 = alvo, ainda não existe. **O compositor no servidor é 🎯** (AD-42, a criar). Hoje o botão **Sugerir squad** existe e chama a rota, que não responde: no modo compor a tela cai na proposta de exemplo que ela mesma monta.

## Para que serve

Montar um squad do zero pede escolher agentes, desenhar fases e decidir o entregável. O compositor dá um primeiro rascunho coerente em segundos, para o autor partir de algo e cortar o que não serve.

Três princípios guiam a proposta:

- **Comece pela decisão.** Cada assento existe porque muda a decisão. Assento que não muda a decisão não entra.
- **Só o que existe.** Agente, componente, template e forma de interação têm de estar no acervo. Se nenhum agente cobre um assento, a IA **declara a lacuna** (nome e descrição da lente que falta) em vez de sentar alguém parecido.
- **Cada escolha diz o motivo**, em uma frase, para quem vai podar.

Nada é gravado pela proposta. Quem grava é o autor, ao salvar.

## Os três modos

Pela AD-49 (a criar, nota 44), o botão manda junto o squad como está na tela: os assentos, quem já senta em cada um e as fases. O servidor vai escolher o modo pelo que recebe 🎯.

| Modo | Quando | O que acontece |
|---|---|---|
| **compor** | ainda não há fases | a IA propõe o squad inteiro, como abaixo; os agentes que o autor já sentou entram na proposta como obrigatórios |
| **completar** | há fases e algum assento vago | a IA escolhe só quem senta nos vagos; fases e assentos ocupados voltam como vieram |
| **completo** | há fases e nenhum assento vago | nada muda e a IA não é chamada; a tela avisa **Não há assento vago para sugerir** |

O rascunho da tela não guarda assento sem agente. Por isso o **assento vago** é o papel do processo de origem (o processo do acervo que o squad copiou) que a mesa ainda não ocupa. Um processo autorado do zero não tem origem e, portanto, não tem vago. Agente já sentado nunca é trocado, em nenhum modo.

## Como funciona

```mermaid
sequenceDiagram
  participant T as Tela (bloco 1)
  participant S as Servidor
  participant IA as LLM
  T->>S: grava o squad (cria, se é novo)
  T->>S: bloco 1 + o squad como está na tela
  S->>S: escolhe o modo (compor, completar, completo)
  S->>S: lê o acervo do banco
  S->>IA: regras + bloco 1 + acervo
  IA-->>S: proposta em JSON
  S->>S: confere contra o acervo
  S-->>T: proposta conferida
  T->>T: "Substituir a mesa e o processo?" (se há o que perder)
  T->>T: aplica no rascunho
```

### O que entra

Do bloco 1: a **decisão** (obrigatória), o objetivo final, o resultado esperado, o contexto e a descrição do squad.

Do acervo, lido do banco na hora:

| Peça | O que a IA vê |
|---|---|
| Agentes | nome, arquétipo, o começo da descrição, os métodos e os componentes que eles **trazem** (o que os métodos geram). Nunca a persona nem o modelo |
| Componentes | os componentes publicados do entregável |
| Templates | cada template, com os componentes que os squads publicados que o usam mostram |
| Formas de interação | as sete: `frame-challenge`, `parallel-inquiry`, `parallel-diverge`, `anonymous-peer-review`, `converge-cluster`, `converge-decision-matrix`, `synthesis` |
| Squads publicados | nome, descrição, template e fases, para a IA partir de um processo que já existe |

### As regras que a IA recebe

Entre 3 e 6 assentos. Entre 3 e 7 fases, tiradas dos verbos do pedido. O processo abre lendo, passa por confronto ou convergência e **termina sempre na síntese**, sem participantes. Se um squad do acervo já trabalha perto da decisão, a IA parte dele e diz qual. O entregável só mostra componentes que o elenco traz ou que o template escolhido já mostra, organizados em abas: uma aba por item que a pessoa pediu.

### O que a IA devolve

Um resumo, o squad em que se baseou (ou nenhum), os assentos (foco, arquétipo, agente ou lacuna, motivo), as fases (nome, forma, participantes, tarefa, motivo) e o entregável (template, componentes, abas, motivo).

### O que o servidor confere

A IA propõe; o servidor só deixa passar o que o acervo tem.

| Se a IA… | O servidor… |
|---|---|
| cita um agente que não existe, ou o mesmo agente duas vezes | transforma o assento em **lacuna** (lente nova a criar) |
| não devolve assento nenhum | cria três lentes genéricas como lacunas declaradas |
| usa um arquétipo inválido | usa o do agente, ou "especialista" |
| usa uma forma de interação desconhecida | troca pela leitura em paralelo |
| põe participantes que não são assentos da proposta | tira; fase sem ninguém passa a convocar todos |
| põe fases depois da síntese, ou esquece a síntese | corta o que vem depois; sem síntese, acrescenta uma no fim |
| não devolve fase nenhuma | cria "Leitura por lente" e "Síntese" |
| cita um template que não existe | fica sem template |
| escolhe um componente | aceita só se está no catálogo **e** algum agente do elenco o traz, ou o template o mostra e ele não é componente de método |
| devolve abas | mantém só as abas com componentes aceitos |
| diz que partiu de um squad | aceita só se o squad existe e está publicado |

### O que a tela faz com a proposta

1. **Sugerir squad** só acende com a decisão escrita. Antes de pedir, a tela grava o squad (cria no banco, se ainda é só da tela).
2. No modo **completar**, a proposta entra direto, sem diálogo: só os assentos vagos ganham agente, e cada papel volta às fases em que o processo de origem o punha. O aviso diz **Assentos vagos preenchidos**. No modo **completo**, nada muda.
3. No modo compor, se o squad já tem mesa, a tela pergunta **Substituir a mesa e o processo?**, mostrando **Sai da mesa:**, **Entra:** e **Processo:** (quantas fases antes e depois), com o botão **Substituir**. Sem nada a perder, aplica direto.
4. A mesa e o processo são **substituídos inteiros**: a proposta é uma composição coerente, não um complemento. O processo vira um processo próprio do squad.
5. A lacuna vira um agente novo em rascunho na tela (`especialista-<nome>`), sentado no assento.
6. O template proposto é copiado para a Estrutura do squad e recortado ao que o elenco traz; abas que esvaziam saem.
7. A fase nova nasce com a validação humana ligada quando alguém dela pode usar um método que pede validação do usuário.
8. Cada peça proposta fica marcada e mostra o motivo ao lado. O aviso diz **Agentes e processo propostos**: "Cada peça diz o motivo. Tire o que não serve." A tela desliza para o bloco 2.

No modo compor, se o servidor não responde, a tela monta uma **proposta de exemplo** com o acervo que ela já tem e avisa: "Proposta de exemplo · o assistente não respondeu agora, então ela saiu das palavras do bloco 1." Se nem isso sai, o aviso é **A sugestão não veio** ("Tente de novo."). Depois da primeira proposta, o botão vira **Sugerir de novo**. Nos modos completar e completo não há proposta de exemplo: ela reescreveria o squad inteiro. Se o servidor falha, o aviso é **A sugestão não veio** ("O rascunho ficou como estava. Tente de novo.").

### Completar o elenco

🎯 O modo completar é a antiga sugestão de elenco, agora com chamador (nota 44, AD-49). A IA recebe o bloco 1, os assentos vagos (número, arquétipo e foco), os assentos ocupados e as fases (como contexto) e os agentes livres do acervo (nome, arquétipo, descrição, tensões). Quem já senta não é oferecido de novo. O servidor confere: assento que não está vago sai, agente desconhecido vira lacuna, e o vago que a IA não citou também vira lacuna declarada, para nenhum assento voltar vazio. A rota antiga, que lê o squad gravado pelo slug, continua de pé e passa pelo mesmo caminho.

## O que a pessoa vê na tela

No bloco 1 do plano, **Objetivo central**, o botão **Sugerir squad** no canto do cabeçalho do bloco (gira com **Sugerindo…**). O resultado aparece nos blocos 2, 3 e 4. Ver [[squad-studio]] e [[criar-um-squad]].

## Limites de hoje

| Peça | Estado | Nota |
|---|---|---|
| Sugerir squad pelo servidor (proposta conferida contra o acervo) | 🎯 | A tela existe; o motor é 🎯 (nota 44, AD-42) |
| Proposta de exemplo da tela quando o servidor falha | ✅ | Hoje é o único caminho |
| Recorte do template ao que o elenco traz | ✅ | Na tela (corrigido em 01/11) |
| Abas propostas pela IA | 🎯 | O servidor devolve; a tela as ignora e recorta as abas do template |
| "Baseado em" | 🎯 | Só aparece no resumo; o processo proposto é sempre novo, nunca o do squad de origem |
| Agente novo da lacuna | 🟡 | Nasce como rascunho na tela; não verifiquei se ele é gravado no acervo antes do squad. O servidor recusa salvar assento com agente inexistente |
| Completar os assentos vagos | 🎯 | A tela existe; o motor é 🎯 (AD-49, nota 44); o vago vem do processo de origem. A rota `suggest-experts` (AD-22, também na develop) segue sem tela, pelo mesmo caminho |
| Agentes fixos no modo compor | 🎯 | AD-49, nota 44; voltam à proposta mesmo se a IA os esquecer |
| Completar um processo autorado do zero | 💤 | Sem origem não há vago; o modo é completo |
| Agentes do cliente na proposta | 🎯 | A proposta e o completar só usam o acervo compartilhado |

## Relações

- [[squad-studio]]: onde o botão mora.
- [[squad]], [[assento]], [[fase]]: o que a proposta preenche.
- [[acervo]], [[agente]], [[metodo]]: de onde vêm as peças e o que cada agente traz.
- [[entregavel]] e [[modulo]]: a Estrutura e os componentes que a proposta escolhe.
- [[forma-de-interacao]]: as sete formas que a IA pode usar.
- [[validacao-humana]]: a fase proposta que nasce com validação.
- [[consumo-de-llm]]: onde o custo da chamada é registrado.
- [[01-autoria]] e [[criar-um-squad]]: o compositor na composição.

> [!example]- Para devs e agentes de IA
> **Compositor** (AD-42 e AD-49, 🎯 a criar; spec `docs/handoff-backend/44-compositor-ficha-e-cliente-no-v4.md` §3.1 e §5): `POST /squad/studio/propose` (compat, fora do OpenAPI, só `mjv-admin`). Corpo `ProposeIn {decisao, objetivo?, verdade?, contexto?, descricao?, squad?}`, `extra="forbid"`, decisão em branco → 422. `squad` = `ProposeSquadIn {assentos[{agente|null, foco?, arquetipo?}], fases[{slug, nome?, primitiva?, participantes[índice]}]}`; participante fora dos assentos → 422. Com `squad`, a resposta ganha `modo` (`compor`, `completar`, `completo`) e os assentos voltam como `assento-N`; sem ele, a resposta é a de antes, chave por chave. Resposta `ProposalOut {resumo, baseadoEm, assentos[{assento, foco, arquetipo, agente, novo, motivo}], fases[{slug, nome, primitiva, participantes, tarefa, motivo}], entregavel{template, modulos, abas[{nome, modulos}], motivo}}`. 502 sem agente no acervo (antes da LLM) e com mensagem fixa na falha do modelo.
> - Domínio puro (nota 44 §5): `ComposeLibrary`, `SYSTEM_PROMPT`, `user_prompt`, `PROPOSAL_SCHEMA` estrito `studio_propose`, `parse_proposal` tolerante, `validate_proposal`. `PRIMITIVES` mora no admin porque o admin não importa o `orchestration`.
> - Caso de uso: `ProposeSquadUseCase` lê `LibraryReader.composition_library(LibraryScope.shared())` numa UoW **fechada antes da LLM**; chama `CastAdvisor.advise` (papel `LlmCallRole.AUTHORING`, ponte no bootstrap); ledger `squad_studio_compose`, cobrado ao `x-customer-id` ou ao tenant do admin.
> - Modos (AD-49): `compose_mode(ScreenSquad)` no domínio. **compor** passa os assentos ocupados a `user_prompt(..., fixed)` e a `validate_proposal(..., fixed)`, que devolve os esquecidos primeiro e os põe em toda fase que não é a síntese. **completar** chama `choose_cast` (`use_cases/cast.py`) com `vacant_seats`, `seated_agents` e `process_phases`, e monta a resposta em `completed_proposal`; sem override de operação, o ledger grava `squad_studio_experts` (papel `AUTHORING`). **completo** devolve `unchanged_proposal` sem ler o acervo.
> - Fake: no compor propõe os três primeiros agentes, leitura, matriz de decisão e síntese; no completar o `_cast` senta os agentes livres nos vagos, em ordem.
>
> **Sugestão de elenco** (AD-22, na develop também): `POST /squad/studio/squads/{slug}/suggest-experts`, sem corpo. `SuggestCastUseCase` lê a ficha corrente e `cast_candidates(LibraryScope.shared())` e chama o `choose_cast` (🎯 pela AD-49: ocupados e fases vão ao prompt, e quem já senta não é candidato); `admin/domain/cast.py` (`CHOICES_SCHEMA` `studio_cast`, `validate_choices`). Resposta `{suggestions[{ordinal, roleId, slug, name, motivo}], gaps[{ordinal, roleId, nome, descricao, motivo}]}`. 422 sem assento vago; 502 sem agente, falha do modelo ou nada aproveitável. Ledger `squad_studio_experts` (AD-27). Sem chamador no front: `sugerirExperts` saiu em 02/11.
>
> **Front**: `plan/squad-da-tela.ts` (`squadDaTela`, `modoDaTela`: o vago é o papel do processo de origem que a mesa não ocupa), `plan/PlanContent.tsx` (`sugerir`, `entrarComProposta`, usa `rascunhoRef` para aplicar sobre o rascunho atual, não o do clique), `plan/propose-motor.ts` (`proporDoMotor`, `completarDoMotor`; `comReserva` cai em `proporDoAcervo` de `plan/propose.ts` só no modo compor), `lib/ProporDoMotorProvider.tsx` (montado pela `AuthoringBoundary`), `plan/aplicar-proposta.ts` (`aplicarProposta` com o ramo `completar`, `diffDaProposta`), `plan/ProposalDialog.tsx`.
>
> **Divergências**:
> - A AD-42 (a criar) e a regra do servidor (nota 44) pedem "uma aba por item pedido", mas `PropostaDoMotor` (front) não lê `entregavel.abas`: as abas da IA se perdem.
> - A AD-22 e o docstring do `studio_squads_router.py` falam no acervo do `x-customer-id`, mas a sugestão de elenco lê o acervo compartilhado (D-9). A AD-49 (a criar, nota 44) corrige o registro.
> - `propose-motor.ts` cita `api-ai-squad/src/routes/studio.py` e `studio_compose.validar` do motor antigo; na v4 a rota vai ser a do admin (nota 44).
