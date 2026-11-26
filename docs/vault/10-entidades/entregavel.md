---
tipo: entidade
tags: [entregavel, v4]
aliases: [Entregável, Entregável final, Readout, Estrutura, Estrutura do entregável, Template do entregável, deliverable_layout, readout_template]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/orchestration/application/engine/deliverable/service.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/deliverable_catalog.py
  - apps/api-ai-squad/app/modules/orchestration/domain/deliverable/contexto.py
  - apps/api-ai-squad/app/modules/orchestration/domain/deliverable_artifact.py
  - apps/api-ai-squad/app/modules/orchestration/domain/session_stream.py
  - apps/api-ai-squad/app/modules/orchestration/domain/session_knowledge.py
  - apps/api-ai-squad/app/modules/admin/domain/rules.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/v3_router.py
  - apps/api-ai-squad/migrations/versions/20261022_v4_0013_squad_deliverable_layout.py
  - apps/api-ai-squad/migrations/versions/20261022_v4_0012_acervo_aditivo.py
  - apps/api-ai-squad/scripts/seed_readouts.py
  - apps/api-ai-squad/docs/decisions.md (AD-25, AD-31, AD-34)
  - docs/handoff-backend/39-contrato-por-componente-no-v4.md (AD-36, v4_0018, a criar)
  - docs/handoff-backend/40-estrutura-do-entregavel.md (AD-37, AD-50, v4_0023, a criar)
  - apps/api-ai-squad-old/crew_data/library/visual-artifacts/readout-opportunity-committee.layout.json
  - apps/web/src/features/aira-squad/components/SquadSessionCanvas.tsx
  - apps/web/src/features/aira-squad/components/JanelaDaSessao.tsx
  - apps/web/src/features/aira-squad/CanvasView.tsx
  - apps/web/src/features/aira-squad/lib/readout.ts
  - apps/web/src/features/aira-squad/studio/deliverable/DeliverableView.tsx
  - apps/web/src/features/aira-squad/studio/deliverable/DeliverableStructure.tsx
  - apps/web/src/features/aira-squad/studio/deliverable/TemplateDetail.tsx
  - apps/web/src/features/aira-squad/studio/compose/ComposeView.tsx
  - D:/Git/aira-v1/skills/aira-ux-writing/knowledge/termos.md
---

# Entregável

> [!abstract] Em uma frase
> O entregável é o documento final da sessão: o que o squad produziu, organizado em abas e componentes que o autor escolheu, pronto para a pessoa ler, conversar e baixar.

## Para que serve

É o que a pessoa leva da sessão. Num comitê de oportunidades, por exemplo, é o "Mapa de oportunidades": a recomendação com plano de ação e riscos, a matriz de priorização, os cartões das oportunidades e o percurso do comitê.

A forma do entregável **é do squad**, decidida antes de qualquer sessão. Dois squads com o mesmo processo podem entregar documentos diferentes. Três peças se combinam para dar essa forma:

| Peça | Na tela | O que é |
|---|---|---|
| **Template** | "Template do entregável", na seção Estrutura | um ponto de partida da biblioteca, com nome genérico (Mapa de oportunidades, Mapa de impactos...). Pode ter um desenho em HTML |
| **Estrutura** | seção **Estrutura** da aba Entregável, com **Nome da estrutura** | o que o squad possui: um cabeçalho e as abas, cada aba com seus componentes. É ela que decide o que a síntese produz |
| **Componentes** | seção **Componentes** | cada pedaço do documento: o que o dado precisa ter (o contrato) e o bloco que o desenha. Ver [[modulo]] |

**Usar neste squad** copia o cabeçalho, as abas e os componentes de um template para a estrutura do squad. Daí em diante, a estrutura é do squad e se edita nele.

> [!warning] Onde cada parte já está
> Marcado com 🎯 = **alvo nesta branch**: o motor ainda não faz; a spec está em `docs/handoff-backend/39-contrato-por-componente-no-v4.md` e `40-estrutura-do-entregavel.md`. Hoje (a develop, `de2b3f1cc`), a estrutura do squad já é gravada e chega à sala, mas o motor ainda monta a síntese pelo contrato do template: um componente fora do template sai sem dado. A montagem pelos componentes, o entregável sem template, a forma gravada na sessão, o nome da estrutura com a conferência ao salvar e o catálogo de componentes são 🎯.

## Como funciona

Exemplo: a estrutura do [[opportunity-committee|Comitê de Oportunidades]] (vinda do template [[readout-opportunity-committee.html|Mapa de oportunidades]]) tem o cabeçalho do comitê e três abas: **Recomendação** (veredito, plano de ação, riscos, ideias descartadas), **Mapa de oportunidades** (critérios, matriz de priorização, cartões, descartados, mapa impacto × esforço) e **Processo** (enquadramento, percurso).

```mermaid
flowchart TD
  E["Estrutura do squad<br/>cabeçalho + abas + componentes"] --> M["Motor monta o contrato<br/>juntando o contrato de cada componente"]
  T["Template<br/>desenho em HTML, se houver"] -.-> R
  F["Fases fechadas<br/>registros e síntese"] --> S["Síntese estruturada<br/>preenche o contrato"]
  M --> S
  S --> V{"Verificação ligada?"}
  V -->|sim| J["Juiz, conferência de fontes<br/>e um reparo"]
  V -->|não| R
  J --> R["Entregável<br/>dado + forma, e HTML se houver template"]
  R --> SALA["Sala desenha<br/>abas e componentes"]
  R --> RAG["Corpus do cliente"]
  R --> CHAT["Chat do entregável"]
```

1. **As fases rodam.** O entregável só nasce depois da última fase. Uma sessão pausada num gate ainda não tem entregável.
2. **O motor monta o contrato.** Com estrutura declarada, junta os contratos do cabeçalho e dos componentes, na ordem das abas 🎯 (nota 39). Componente sem contrato no banco fica de fora (com aviso no log). Sem estrutura, vale o contrato do template (como na develop).
3. **A síntese preenche o contrato.** Uma chamada própria, com contexto limpo, lê os registros das fases e devolve o dado estruturado, por partes. Não é o orquestrador quem sintetiza.
4. **A verificação confere**, se o squad a ligou: regras embutidas, um juiz, a conferência das afirmações contra as fontes e um reparo. Ver [[verificacao]] e [[veredito]].
5. **O motor vai gravar a forma junto do dado** 🎯 (nota 39). O campo `meta.forma` copia o cabeçalho e as abas usados. Mudar o squad depois não redesenha sessões antigas.
6. **A sala desenha** o documento por essa forma, com os blocos do front.
7. **O entregável vira conhecimento:** entra no corpus do cliente e responde no chat.

### As combinações que existem hoje

| O squad tem | O que o motor entrega | Formato | O que a sala mostra |
|---|---|---|---|
| estrutura e template 🎯 | dado montado pelos componentes, e o HTML do template sobre esse dado | `html` | o documento nativo, pela forma gravada |
| só template | dado pelo contrato do template, e o HTML | `html` | o documento nativo quando reconhece o squad de origem; senão o HTML num quadro |
| só estrutura 🎯 | dado montado pelos componentes, sem HTML | `modulos` | o documento nativo, pela forma gravada |
| nem um nem outro | o texto da fase de síntese | `markdown` | um cartão "Entregável final" com o texto |

Hoje, um squad com estrutura e template entrega o dado pelo contrato do template, e a sala o desenha pela estrutura atual do squad; um squad só com estrutura não tem entregável estruturado.

O motor alternativo (`loop`, fora do padrão) não monta entregável: devolve os registros das fases em ordem (`artefatos`).

### Partes que nunca são apresentadas como inteiras

O entregável carrega o próprio estado: se é parcial (e por quê), quantos participantes responderam de verdade e quais seções ficaram sem fonte. Seção sem fonte fica marcada como não disponível, nunca inventada.

### Refazer é uma versão nova

Pedir ajuste depois da entrega cria uma sessão derivada, e cada sessão da linhagem é uma versão do entregável 🎯 (`docs/handoff-backend/43-chat-da-sessao-ate-o-run.md`). A anterior fica intocada. Ver [[linhagem]].

## O que a pessoa vê na tela

**No Squad Studio, aba Entregável** (`/canvas/studio/squads/:slug/deliverable`):

- Duas seções: **Estrutura** e **Componentes**.
- Em Estrutura, o template em uso abre como editor: o documento real desenhado sobre os exemplos dos contratos, o **Nome da estrutura** e, à esquerda, as abas com seus componentes e **Adicionar componente** no pé de cada aba. Os disponíveis aparecem agrupados por quem os traz (**Trazidos por {agente}**, ou **Da síntese e do sistema**); a tela pede a lista à rota de componentes do banco, que é 🎯 (nota 40). **Salvar estrutura** grava (toasts **Estrutura salva** e **Estrutura não salva**), e o nome vai ser gravado com o squad 🎯.
- Os outros templates aparecem só para leitura, até **Usar neste squad**. Com estrutura já declarada, o diálogo pergunta **Substituir a estrutura pela de {template}?** e confirma com **Substituir estrutura**.
- O bloco Entregável do plano grava pelo mesmo caminho no **Continuar**.

**Na sala da sessão** ([[sessao]]): a janela tem as abas **Arquivos · Entregável**. O entregável abre como documento navegável por abas. O menu **Baixar** tem **Baixar .md** (o texto adaptado do dado, ou o da síntese) e **Baixar PDF** (impressão do documento). Ao lado, o [[chat-da-sessao]] conversa sobre o entregável.

## Limites de hoje

| O quê | Estado | Detalhe |
|---|---|---|
| Estrutura do squad gravada e desenhada na sala | ✅ | Também na develop |
| Estrutura do squad monta a síntese | 🎯 | Desde que os componentes tenham contrato no banco |
| Entregável sem template | 🎯 | Formato `modulos`, sem HTML |
| Recusar componente sem contrato publicado ao salvar | 🎯 | A guarda da nota 40 vai conferir que o componente existe no banco, não que tem versão publicada |
| Componente de método só se alguém do elenco o traz | 🟡 | O Studio bloqueia publicar; o recorte do [[compositor]] é 🎯. O salvar do servidor não confere |
| Componente que o front não sabe desenhar | 🟡 | A sala só desenha os componentes do registro do front. O que faltar não aparece |
| Regras declaradas nos contratos | 🪦 | O motor antigo aplicava regras por componente. A v4 ignora e usa as regras embutidas |
| Corpus do cliente com o texto do documento sem template | 🎯 | Sem HTML, só entra o texto das fases |
| Apresentação em slides | 🪦 | Existia no motor antigo. A v4 não tem rota nem aba |
| Troca Tela · Documento na sala | 🪦 | A sala desenha o documento nativo; o HTML só aparece como reserva |
| Formato de abertura por squad | 💤 | A coluna existe no banco; ninguém lê nem grava |
| `.md` e PDF pela forma do squad | 🎯 | O download segue o reconhecimento por squad de origem (registrado como fora da AD-37) |

🎯 = alvo nesta branch; a spec está em `docs/handoff-backend/39` a `43`.

## Relações

- [[squad]]: dono da estrutura e do template.
- [[modulo]]: o componente, a menor peça do entregável; [[chaves-do-modulo]] para a estrutura e os contratos.
- [[fase]]: alimenta o entregável com os registros; a fase de síntese fecha o processo.
- [[verificacao]] e [[veredito]]: a conferência do entregável.
- [[sessao]] e [[linhagem]]: onde o entregável nasce e como ganha versões.
- [[chat-da-sessao]]: a conversa sobre o entregável pronto.
- [[corpus-do-cliente]]: onde o entregável é indexado para sessões futuras.
- [[squad-studio]] e [[compositor]]: onde a estrutura se edita e se propõe.
- [[05-procedencia]]: a ligação das afirmações às fontes.

> [!example]- Para devs e agentes de IA
> **Hoje × alvo.** Hoje (a develop, `de2b3f1cc`): AD-25 (template, Jinja, juiz), AD-31 (corpus), AD-34 (chat do entregável pelo RAG) e as migrations até `v4_0017`, inclusive a `v4_0013` (`deliverable_layout`, que só chega à sala). 🎯, a criar (numeração da `docs/handoff-backend/42` §6): AD-36 com `v4_0018` (componente como `visual_artifact` `modulo`, montagem pelos componentes, `readout_format="modulos"`, `meta.forma`, codec `d2`; nota 39), AD-37 e AD-50 com `v4_0023` (`nome` da estrutura, guardas do PUT, `GET /squad/v1/componentes`, `generates` na lista de métodos, script de migração dos layouts, `seed_readouts --force-env`, corpus no banco; nota 40), AD-42 (compositor, nota 44) e AD-45 (linhagem, nota 43).
>
> **As três peças no banco.**
> - Template: `visual_artifact` de `category='readout'` (`path` `library/visual-artifacts/readout-*.html`), com `visual_artifact_version.html` e o contrato em `context_schema`; parciais Jinja em `category='partial'`. O squad aponta o template por `squad_visual_artifact` com `link_kind='readout_template'` (no corpo, `readout_template`). Fora da escrita do admin (AD-25): entra por `scripts/seed_readouts.py`. Lista: `GET /squad/v1/templates`.
> - Estrutura: `squad_version.deliverable_layout` (v4_0013), `{nome, cabecalho, abas: [{value, label, modulos: (slug | slug[])[]}]}` (o `nome` e as guardas abaixo são 🎯, nota 40 R1 a R3). Item em lista é grupo. Entra no `content_hash`: mudar é versão nova do squad. Regras no domínio (`rules.deliverable_layout_problems`): cabeçalho não vazio e slug válido, `value` sem repetição, componente uma vez só (cabeçalho incluído), grupo não vazio. O resolvedor de referências exige `visual_artifact` de `category='modulo'` para o cabeçalho e cada componente (422 `invalid_reference`). `PanelSquadIn` aceita o campo: enviado substitui, `null` limpa, ausente mantém.
> - Componentes 🎯 (AD-36, nota 39 §4): `visual_artifact` de `category='modulo'` (v4_0018, a criar), `path` `library/visual-artifacts/modulos/<slug>/contrato.json`, contrato em `context_schema`, `html` vazio. Catálogo: `GET /squad/v1/componentes` (só `mjv-admin`; nota 40 §3.2).
>
> **Montagem** (a parte das abas é 🎯, AD-36, nota 39 §5). `SqlAlchemyDeliverableCatalog.load` (`deliverable_catalog.py`) devolve o `ReadoutBundle`: com abas que têm componente, o exemplo é `montar_contratos(slugs_do_layout(layout))` (nota 39 §5: seção inteira substitui, subchave entra no dict da seção, `_opcionais` somados à frente, `_regras` descartadas); componente sem linha publicada sai com `deliverable_component_without_contract`; nenhum, vale o `context_schema` do template. Sem template e com abas, `entry=None`: o serviço não chama o Jinja e `html` fica `None` sem ser falha. Sem bundle, não há passo `DELIVERABLE` (DLV-08).
>
> **Serviço.** `DeliverableService` (`application/engine/deliverable/service.py`): passo `DELIVERABLE` com cache (nunca refeito na retomada); estruturação em fragmentos (duas ondas, 4 em paralelo, 2 tentativas), reparo de headline, `_ensure_*`; com `quality_gate_enabled`, dentes, juiz strict com fallback de texto, grounding e UM reparo. Erro terminal do provedor na estruturação falha o run; no juiz, só perde a amostra. Falha no render não grava `html` nem `data` e o run fica com o markdown (E-8). Artefato: `DeliverableArtifactContent` (`html`, `data`, `degraded`, `degraded_reason`, `panel_ok`, `panel_total`, `missing_slots`). `DELIVERABLE_CODEC_VERSION = d1` (o `d2` é 🎯, nota 39).
>
> **`meta`** (`domain/deliverable/contexto.py`, `build_meta`): `squad`, `question`, `orchestrator`, `date`, `timestamp`, `members`, `recipe` (= `squad_version.recipe_origin`, que o front casa em `KIND_BY_RECIPE`, `lib/readout.ts`) e, 🎯 (AD-36, nota 39), `forma = {template, cabecalho, abas[{valor, rotulo, modulos}], origem: "squad"}` quando há abas. Atenção: o banco grava `value`/`label`, a `meta.forma` e o `layout.json` do corpus usam `valor`/`rotulo`.
>
> **Fim da sessão** (`domain/session_stream.py`, `_graph_ended`): `readout_format` `html` (renderizou), `modulos` (dado sem HTML, `readout` = markdown da síntese), `markdown` (sem entregável); `artefatos` no `loop`. O `modulos` é 🎯 (AD-36, nota 39).
>
> **Sala** (`components/SquadSessionCanvas.tsx`, `ReadoutView`), nesta ordem: dado sem `meta.forma` e squad com `deliverable_layout` → `ReadoutComposto` com a estrutura atual do squad (sessões antigas); dado com forma reconhecida (`meta.recipe`) ou com `meta.forma` → `DeliverableReadout`; `html` → `iframe` sandbox "Entregável final"; erro; markdown. Download em `CanvasView.tsx` (`handleDownload`: `deliverableToMarkdown` ou texto da síntese; `printDeliverable`, senão impressão do HTML).
>
> **Corpus e chat.** No `finish` do `graph`, `index_session` grava um documento `kind='deliverable'` no corpus do tenant: desafio, texto de cada fase fechada (com o ajuste do gate) e o texto do HTML (`html_to_text`); sem HTML, só as fases (fora da AD-36). Idempotente por run; falha não derruba a sessão (AD-31). O chat do entregável busca só nesse documento, com o contexto completo como reserva (AD-34).
>
> **Migração** 🎯 (AD-37, `docs/handoff-backend/40` R12 e §8). O script de migração dos layouts vai gravar a estrutura a partir dos quatro layouts de template que a `v4_0023` carrega de `apps/api-ai-squad/corpus` (`category='layout'`) nas versões correntes de squads com template e sem estrutura, sem versão nova (desliga o trigger de imutabilidade só na transação), com `--dry-run`; roda depois do `alembic upgrade head`. O `seed_readouts` fica para o ambiente local ou para um corpus mudado entre migrations.
>
> **Colunas sem dono.** `squad_version.deliverable_format` (`tela`/`documento`/`impressao`/`markdown`, padrão `tela`) e `squad_phase.deliverable_blocks` (v4_0012) não são lidas nem gravadas pelo código; `squad_version.deliverable_modules` só serve de reserva ao leitor do compositor.
