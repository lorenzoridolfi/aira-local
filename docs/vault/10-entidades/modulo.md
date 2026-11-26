---
tipo: entidade
tags: [entregavel, v4]
aliases: [Componente, Componentes, Componente do entregável, Módulo, Módulo do entregável, modulo, ModuloDoc, MODULOS, visual_artifact modulo]
data: 2026-11-03
versao: v4
fontes:
  - docs/handoff-backend/39-contrato-por-componente-no-v4.md
  - docs/handoff-backend/40-estrutura-do-entregavel.md
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/deliverable_catalog.py
  - docs/handoff-backend/44-compositor-ficha-e-cliente-no-v4.md
  - apps/api-ai-squad/app/modules/admin/domain/rules.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/reader.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/v3_router.py
  - apps/api-ai-squad/scripts/seed_readouts.py
  - apps/api-ai-squad-old/crew_data/library/visual-artifacts/modulos/
  - apps/web/src/features/aira-squad/readout-modules/registro.ts
  - apps/web/src/mocks/modulos-corpus.json
  - apps/web/src/features/aira-squad/studio/lib/modulos.ts
  - apps/web/src/features/aira-squad/studio/lib/studio-validate.ts
  - apps/web/src/features/aira-squad/studio/deliverable/DeliverableStructure.tsx
  - apps/web/src/features/aira-squad/studio/modulos/ComponentesDoMetodo.tsx
  - D:/Git/aira-v1/skills/aira-ux-writing/knowledge/termos.md
  - D:/Git/aira-v1/skills/aira-ux-writing/knowledge/library.md
---

# Componente (módulo)

> [!abstract] Em uma frase
> O componente é a menor peça do entregável: um pedaço do que a síntese precisa preencher, junto com o bloco que sabe desenhá-lo na tela.

> [!todo] Alvo nesta branch
> O motor ainda não faz isto; a spec está em `docs/handoff-backend/39-contrato-por-componente-no-v4.md` (e o catálogo em `40-estrutura-do-entregavel.md`).

## Para que serve

O [[entregavel]] de um squad é uma combinação de componentes, organizados em abas. Exemplos: a matriz de priorização, os cartões de oportunidade, o plano de ação, o veredito do comitê, o percurso da sessão. Cada componente diz duas coisas:

- **o que o dado precisa ter** (o contrato): por exemplo, a matriz pede critérios, linhas e notas;
- **como aparece na tela** (o bloco): por exemplo, uma tabela com cores por nota.

O autor do squad escolhe os componentes e os distribui em abas na **Estrutura** do entregável. O motor junta os contratos dos escolhidos e pede à síntese que os preencha; a sala desenha cada um com o seu bloco.

> [!note] Componente ou módulo?
> Na tela é sempre **componente** (aba **Componentes** do método, seção **Componentes** da aba Entregável, **Adicionar componente**). O vault antigo e o corpus de arquivos chamavam de **módulo**. Na v4 os dois nomes convivem: o banco vai guardar o componente como `visual_artifact` de categoria `modulo` 🎯, o motor vai montá-lo pelos componentes 🎯 e o catálogo vai responder em `/squad/v1/componentes` 🎯; o front os desenha pelo registro `MODULOS`, em `readout-modules/`.

> [!warning] Onde cada parte já está
> 🎯 = **alvo nesta branch**, ainda não existe no motor. O componente com contrato no banco, a montagem da síntese pelos componentes e o catálogo `/squad/v1/componentes` são 🎯. Hoje (a develop, `de2b3f1cc`), o componente existe só no front (registro e fixture) e a síntese segue o contrato inteiro do template.

## Como funciona

Exemplo do [[opportunity-committee|Comitê de Oportunidades]]: a aba **Mapa de oportunidades** tem os componentes critérios de priorização, [[modulo--matriz-de-priorizacao|matriz de priorização]], cartões de oportunidade, descartados e mapa impacto × esforço. Na sessão:

1. O motor vai ler a estrutura do squad e juntar os contratos do cabeçalho e de cada componente, na ordem das abas 🎯.
2. A síntese devolve um dado com uma seção para cada contrato.
3. A sala desenha a aba com o bloco de cada componente, sobre esse dado.

```mermaid
flowchart LR
  C1["Contrato do componente<br/>no banco 🎯"] --> M["Contrato montado<br/>pela Estrutura"]
  C2["Contrato de outro componente"] --> M
  M --> S["Síntese preenche"]
  S --> D["Dado da sessão"]
  D --> B["Bloco do front<br/>registro MODULOS"]
  B --> T["Aba do entregável na sala"]
```

### A régua de origem, e o que restou dela

O corpus antigo classificava cada componente pela origem do conteúdo:

| Origem | De onde sai o conteúdo | Exemplos | Como entrava no squad |
|---|---|---|---|
| método | um procedimento que alguém do elenco aplica | matriz, ranking, critérios, cartões, riscos | só se algum agente do elenco tem um método que o gera |
| orquestrador | um julgamento sobre o conjunto | veredito, plano de ação, cabeçalho | pela síntese |
| sistema | a mecânica do motor, sem repertório | percurso, verificação, uma entrada por participante | pelo motor |

Na v4 **a origem não está no banco**. O que restou:

| Onde | O que faz | Estado |
|---|---|---|
| Fixture do front (40 componentes com origem: 18 de método, 14 do orquestrador, 8 do sistema) | o Studio agrupa os disponíveis em **Trazidos por {agente}** e **Da síntese e do sistema**, e a revisão bloqueia publicar com "Ninguém do elenco traz o componente…" | 🟡 |
| [[compositor]] | troca a origem pelo "gera" dos métodos: componente que algum método gera só entra se o elenco o traz; os outros, se o template o mostra | 🎯 |
| Gravação do squad no servidor | vai conferir só que o componente existe (nota 40) | 🎯 |
| Motor | não usa a origem: vai montar o que a Estrutura pede (nota 39) | 🎯 |

### Herdar é poder, não obrigar

Um squad cujo elenco tem alguém com [[decision-matrix]] **pode** ter a matriz no entregável. Só tem se o autor a puser na Estrutura. O encadeamento antigo tinha quatro verbos: o método **gera**, o elenco **traz**, o squad **escolhe**, a fase **alimenta**. Na v4 os três primeiros existem (o "gera" é dado do método; o "traz" é calculado pelo Studio; o "escolhe" é a Estrutura). O "alimenta", a fase dizendo qual componente produz, não é lido por ninguém.

## O que a pessoa vê na tela

- **Aba Entregável, seção Componentes:** a grade de miniaturas (o bloco real desenhado sobre o exemplo do contrato) e o nome; a ficha à direita, com nome, descrição, prévia e os arquivos do componente.
- **Aba Entregável, seção Estrutura:** os componentes de cada aba e **Adicionar componente** no pé.
- **Detalhe do método, aba Componentes · N:** os componentes que o método preenche, com prévia.

## Limites de hoje

| O quê | Estado | Detalhe |
|---|---|---|
| Contrato do componente no banco | 🎯 | Vai ser carregado a partir do corpus (notas 39 e 40); fora da escrita do admin |
| Identidade do componente no banco (nome, descrição, origem, modos, dependências) | 🎯 | Só existe na fixture do front |
| Regras declaradas no contrato | 🪦 | Descartadas na montagem; valem as regras embutidas do motor |
| Fase que alimenta o componente | 💤 | A coluna existe; ninguém lê |
| Blocos de apresentação (capa, veredito e título em slide) | 🪦 | A apresentação não existe na v4 |
| Componente que o front não sabe desenhar | 🟡 | O registro do front tem 91 blocos; a sala só desenha os que conhece |
| Criar componente pela tela | 🎯 | Componente nasce no código (contrato no corpus, bloco no front) |

## Relações

- [[entregavel]]: a combinação de componentes em abas.
- [[metodo]]: o "gera" diz quais componentes o método sabe preencher.
- [[agente]]: traz os componentes dos métodos que domina.
- [[squad]]: escolhe os componentes na Estrutura.
- [[compositor]]: propõe a Estrutura e confere quem traz cada componente.
- [[chaves-do-modulo]]: os campos do componente, da Estrutura e da forma gravada.
- [[verificacao]]: um dos componentes do sistema mostra o resultado da conferência.

> [!example]- Para devs e agentes de IA
> **No banco** 🎯 (AD-36 e `v4_0018`, a criar; `docs/handoff-backend/39` §4): `visual_artifact` com `category='modulo'` e `path = library/visual-artifacts/modulos/<slug>/contrato.json` (`component_contract_path`, nota 39); o contrato em `visual_artifact_version.context_schema`, `html` vazio. Carga: a `v4_0023` e o `scripts/seed_readouts.py` reescrito vão ler os 40 contratos de `apps/api-ai-squad/corpus/library/visual-artifacts/modulos/` (nota 40 §4, R10); hoje o seed não lê componentes. Catálogo: `GET /squad/v1/componentes` → `[{slug, path, contrato}]`, só `mjv-admin` (AD-37 🎯, nota 40 §3.2).
>
> **Montagem** 🎯 (nota 39 §5): `slugs_do_layout`, `montar_contratos`, `forma_do_layout`; leitura em `deliverable_catalog.py` (`_contratos`). Log `deliverable_component_without_contract` para slug sem linha publicada.
>
> **Front.** Registro `readout-modules/registro.ts` (`MODULOS`, 91 entradas: chave = slug, `componente`, `adapter`, `aba`, `rotulo`). Fixture `apps/web/src/mocks/modulos-corpus.json` (`modulos[]` com `slug`, `nome`, `descricao`, `origem`, `modes`, `requer`, `contrato`, `capacidade`, `arquivos`; e `gera`, `layouts`), lida por `studio/lib/modulos.ts`. Revisão: `studio-validate.ts` (erro quando ninguém do elenco traz componente de origem `metodo`).
>
> **Compositor** 🎯 (AD-42, `docs/handoff-backend/44` §5): `ComposeLibrary.method_components` = os componentes que algum método do acervo gera; `_valid_deliverable` aceita um componente se o elenco o traz, ou se o template o mostra e ele não é de método. O leitor (`reader.py`, `composition_library`, a criar) vai achar o que cada template mostra pelas estruturas dos squads publicados (`deliverable_layout`, senão `deliverable_modules`).
>
> **Divergência de vocabulário.** A skill de UX writing (`termos.md`, 07/09) pede "módulo" em código e notas, e "componente" só na tela. As specs da v4 usam os dois: `componentes.py`, `/squad/v1/componentes`, `list_componentes`, ao lado de `category='modulo'` e `CATEGORIA_MODULO`.
