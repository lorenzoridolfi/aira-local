---
tipo: chain
tags: [composicao, chain, autoria, v4]
aliases: [Chain 1, Autoria, Composição, O que se compõe]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/admin/domain/entities.py
  - apps/api-ai-squad/app/modules/admin/domain/rules.py
  - apps/api-ai-squad/app/modules/admin/domain/acervo.py
  - apps/api-ai-squad/app/modules/admin/application/use_cases/entities.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/writer.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/references.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/workflow_versions.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_catalog.py
  - apps/api-ai-squad/docs/schema-mapping.md
  - apps/api-ai-squad/docs/decisions.md (A-1 a A-6, AD-15, AD-16, AD-21)
  - docs/handoff-backend/42-integrar-a-flint-na-develop.md (AD-36, AD-37, AD-39, AD-42, AD-49, a criar; specs nas notas 39, 40, 41 e 44)
  - .specs/features/acervo-modelo-de-dados-vault/context.md (D-1, D-2, D-9)
  - apps/web/src/features/aira-squad/studio/plan/PlanContent.tsx
  - apps/web/src/features/aira-squad/studio/lib/studio-validate.ts
  - apps/web/src/features/aira-squad/studio/lib/salvar-fases-v3.ts
---

# Chain 1 · Autoria

> [!abstract] Em uma frase
> A autoria é o caminho que vai da decisão que o squad apoia até um squad publicado: o autor escolhe agentes do acervo para os assentos, desenha as fases que convocam esses assentos, escolhe o que o entregável mostra e publica; nada roda ainda.

🎯 = alvo nesta branch, ainda não existe no motor; a spec de cada peça está em `docs/handoff-backend/`.

## O grafo

O que aponta para o quê dentro de uma versão do squad, e de fora para dentro do [[acervo]]:

```mermaid
flowchart LR
  subgraph SQ["Versão do squad"]
    OBJ["Objetivo central<br/>decisão · objetivo · resultado · contexto"]
    SE["Assentos"]
    FA["Fases"]
    ES["Estrutura do entregável"]
    VF["Verificação final"]
    RC["Roteiro de chat 🎯"]
  end
  subgraph AC["Acervo"]
    AG["Agente"]
    ME["Método"]
    DO["Dossiê"]
    CO["Componente"]
  end
  SE -- "quem senta" --> AG
  SE -. "dossiê do assento" .-> DO
  FA -- "convoca" --> SE
  AG -- "repertório" --> ME
  AG -- "conhecimento" --> DO
  ME -- "gera" --> CO
  ES -- "mostra" --> CO
  VF -- "critério" --> ME
  RC -- "testa o gate de" --> FA
```

Três regras do grafo:

- **O squad contém fases, assentos, estrutura e réguas.** Copiar ou adaptar qualquer um é adaptar só este squad.
- **O squad aponta para o acervo, nunca copia.** Agente, método, dossiê e componente moram no acervo e valem para todo squad que os usa. A sessão fixa as versões publicadas no momento em que começa.
- **Nada entre fase e agente.** A fase convoca assentos; o assento aponta o agente. O papel do motor antigo foi absorvido pelo assento.

Detalhe de cada peça: [[squad]], [[assento]], [[fase]], [[entregavel]], [[modulo]], [[verificacao]], [[roteiro-de-chat]]. O que é do agente (lente, persona, repertório) é a [[02-repertorio|chain 2]].

## Passo a passo

A ordem em que se compõe no [[squad-studio|Squad Studio]] é a ordem dos cinco blocos do plano.

1. **Criar.** **Criar squad** pede a decisão ("Que decisão este squad ajuda a tomar?") e oferece **Montar do zero** ou **Copiar e adaptar squads**. O squad nasce como rascunho e vai ao banco na primeira gravação, com o endereço tirado do nome.
2. **Objetivo central (bloco 1).** A decisão, o objetivo final, o resultado esperado e o contexto. O contexto vai a todos os agentes; a decisão e o objetivo formam o contexto estratégico, que só o [[orquestrador]] lê. Aqui mora o **Sugerir squad** ([[compositor]]; a tela existe, o motor é 🎯, nota 44), que propõe os blocos 2, 3 e 4 de uma vez. Com processo já escolhido, ele só vai completar os assentos vagos (🎯, AD-49).
3. **Agentes (bloco 2).** A mesa: o título do orquestrador, um assento por agente escolhido do acervo, e as regras do squad, que todos leem.
4. **O processo (bloco 3).** As fases, em ordem. Para cada uma: nome, tarefa, quem participa, forma de interação, a validação humana (o interruptor **A fase tem validação humana (HITL)?**, ver [[validacao-humana]]) e quantos métodos as lentes recebem. Pode-se partir de um processo que já existe: as fases são copiadas.
5. **O que a sessão entrega (bloco 4).** A Estrutura do entregável: cabeçalho, abas e componentes. Um template serve de ponto de partida e é copiado para o squad. Componente de método só entra se alguém da mesa o traz.
6. **Quem confere o entregável (bloco 5).** A verificação final, com o critério, e o roteiro de chat (a tela existe; o motor é 🎯, nota 41), que a Flint vai propor a partir das fases e o autor valida linha a linha.
7. **Revisar e publicar.** Com algo obrigatório faltando, o header oferece **Salvar rascunho** e **Ver N pendências**, que abre a **Revisão da composição**. Com tudo preenchido, **Salvar squad** grava e põe no ar.

```mermaid
flowchart LR
  C["Criar"] --> B1["Objetivo central"] --> B2["Agentes"] --> B3["O processo"] --> B4["O que a sessão entrega"] --> B5["Quem confere"] --> P{"pendências?"}
  P -- "sim" --> R["Salvar rascunho"]
  P -- "não" --> A["Salvar squad · Ativa"]
  B1 -. "Sugerir squad" .-> B2
  B1 -. "Sugerir squad" .-> B3
  B1 -. "Sugerir squad" .-> B4
```

## O que se confere, e onde

| Conferência | Onde | Estado |
|---|---|---|
| Nome, slug, fases e assentos sem repetição, fase convocando só assento do elenco | servidor, a cada gravação | ✅ |
| Agente, dossiê, método e template existem no acervo | servidor, a cada gravação (422) | ✅ |
| Estrutura do entregável: cabeçalho, abas sem repetição, componente uma vez, componente existente no catálogo de componentes | servidor, a cada gravação | 🎯 (AD-37, nota 40) |
| Roteiro de chat: momento conhecido, textos preenchidos, fase só do próprio squad | servidor, a cada gravação | 🎯 (AD-39, nota 41) |
| Ao menos uma fase, agente em todo assento, peças citadas publicadas | servidor, ao publicar | ✅ |
| Squad sem nome, sem agentes, fase sem nome, componente que ninguém traz, verificação sem template | tela, **Revisão da composição** | ✅ |
| A síntese é a última fase | só o compositor 🎯 vai garantir na proposta | 🟡 |
| A tarefa da fase cita a decisão; a lente muda a decisão | ninguém (é julgamento do autor) | 🎯 |

## Limites de hoje

| Peça | Estado | Nota |
|---|---|---|
| Composição pelos cinco blocos e publicação | ✅ | |
| Sugerir squad pelo servidor | 🎯 | AD-42, nota 44; hoje só a proposta de exemplo da tela |
| Sugerir elenco para assentos vagos | 🎯 | AD-49, nota 44: é o modo completar do Sugerir squad; os vagos vêm do processo de origem |
| Modelo de fase reutilizável | 🎯 | Copiar processo inteiro existe; fase avulsa não |
| Linhagem da cópia | 💤 | A coluna existe; ninguém grava |
| Campos que a tela mostra e a v4 não guarda | 🎯 | Nível de raciocínio, sites de pesquisa, busca na web por fase, leitura e contrato da fase |

## Relações

- [[02-repertorio]]: o que o agente traz (métodos, dossiês, o que os métodos geram).
- [[03-execucao]]: o que a sessão faz com a versão ativa.
- [[04-injecao]]: o que cada fase lê do que veio antes.
- [[criar-um-squad]]: a mesma chain contada para negócio.
- [[chaves-do-squad]], [[chaves-da-fase]], [[chaves-do-assento]]: campo a campo.

> [!example]- Para devs e agentes de IA
> **Onde mora**: escrita no módulo `admin` (A-1); leitura para a sessão no `orchestration` (`session_catalog.py`, motor `graph`; `workflow_projection.py` + `mappers_catalog.py`, motor `loop`). O admin não importa o `orchestration`; as pontes (LLM do Studio, cache) estão em `app/bootstrap/`.
>
> **Corpo único**: `SquadBody` com `seats` e `phases` (forma do vault, `v4_0012`). O corpo v3 (`roles` + `members` + `participants` por nome) ainda é aceito e convertido por `acervo.seats_from_roles` e `acervo.convene`; as tabelas v3 (`squad_role`, `squad_expert`, `squad_phase.participants`) são reescritas a partir dos assentos (dual-write até a onda C).
>
> **Ordem de gravação** (`SaveEntityUseCase._save`): lock da identidade → existência → `references.resolve` (agentes, dossiês, rubrica, template, componentes `category='modulo'` 🎯 AD-37, nota 40 R2) → `content_hash` → `same_content` ("nada mudou") → `rewrite_draft` ou `insert_published` / `insert_draft` → arestas (`squad_role`, `squad_expert`, `squad_phase`, `orch_phase_settings`, `squad_seat`, `squad_phase_seat`, `squad_method`, `squad_visual_artifact`).
>
> **Validação** (`rules.validate_body`): todos os problemas num 422 só. Publicar: `publish_blockers`.
>
> **Pin** (D-1): o vínculo aponta a identidade; o run grava `squad_version_id` e, na primeira carga do plano, pina as versões publicadas de agentes, métodos e fatias (`orch_run_pin`).
>
> **🎯 Alvo × hoje**: AD-36/AD-37 (estrutura pelos componentes, nome, guardas no PUT, `v4_0018`; notas 39 e 40), AD-39/AD-40 (roteiro de chat e ensaio, `v4_0020`; nota 41) e AD-42 (compositor, nota 44) são a criar (numeração da `docs/handoff-backend/42` §6). O código desta branch é o da develop (`de2b3f1cc`), que vai até a AD-35 e a `v4_0017`.
>
> **O que saiu do motor antigo** 🪦: `squads/<slug>/squad.yaml` e `fases/*.yaml`, `corpus/graph.py`, `RecipeRole`, `session-recipes/*.md`. A v4 não lê arquivos de squad: o acervo entra pelo Studio e pelo `seed_catalog`. A vista Code do Studio ainda desenha os caminhos antigos, como forma de ler o rascunho.
