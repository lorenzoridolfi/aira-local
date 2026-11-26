# Agentes do Squad Studio sem mock — Specification

**Escopo:** Large (2 apps — `api-ai-squad` + `apps/web` —, 1 migration, 1 integração nova
com `api-personas-sinteticas-quali`)
**Decisões do usuário:** `context.md` (D-1 a D-4)
**Data:** 2026-09-28
**Antecedentes:** `studio-agentes-via-v3` (leitura da lista, 25/09) · `squad-v3-crud-ai-crew`
(as 24 rotas, 25/09) · `studio-agentes-crud` (absorvida pela anterior, parou na T2) ·
`studio-dossies-crud` (o molde de CRUD-via-rota a reusar)

---

## Mapa da tela

`/canvas/studio/agents` é o branch `tab === "agents"` de
`apps/web/src/features/aira-squad/studio/compose/ComposeView.tsx:1031-1236`. Ela monta um
`AgentsExplorer` com quatro sub-abas (`Todos`, `Especialistas`, `Stakeholders`,
`Personas`) e uma ficha à direita.

### As cinco fontes que a tela une hoje

| # | Fonte | O que traz | Escrita |
|---|---|---|---|
| 1 | `GET /squad/v3/agents` | slug, nome, descrição, arquétipo, versão dos **23 agentes do banco** | nenhuma |
| 2 | `src/mocks/studio-corpus.json` → `state.agents` (`studio-store.tsx:116`) | prosa, tensões, vínculos de método, avatar escolhido | `dispatch`, some no F5 |
| 3 | `MOCK_EXPERTS_ALL` (`mocks/aira-squad-mock-data.ts:58`) | **avatar, grupo/lente e traços** do crachá, casados por nome | nenhuma |
| 4 | `MOCK_PERSONA_GROUPS` + `MOCK_USERS` | os 5 grupos e as pessoas da sub-aba Personas | nenhuma |
| 5 | `MOCK_KNOWLEDGE_DOCS` (`agent-repertoire.ts:26`) | catálogo de dossiês do repertório | nenhuma |

Mais duas coleções da mesma fixture que a ficha consome: `state.methods`
(`studio-store.tsx:117`), que é o catálogo do seletor de métodos, e `state.squads`, que
alimenta "Squads que usam este agente" (`studio-store.tsx:444`).

### O que a tela faz, e onde cada gesto morre

**Todas** as escritas da aba e do editor são reducer em memória. O código nomeia isso como
"Trava 1" em seis arquivos, e a ficha diz ao usuário, em toast:
*"Válido nesta aba até a rota de escrita do painel existir."*
(`AgentEditorView.tsx:153-155`).

### O que o backend já tem, e não precisa ser construído

As seis rotas de `/squad/v3/agents` existem desde 25/09 (`src/v3/routes/agents.py:6` →
`src/v3/routes/_crud.py`): listar, ler, criar, atualizar, arquivar e restaurar. Com
portão `mjv-admin` de servidor (`v3/auth.py`), ordem de portões 401→403→422 pinada em
teste, tradução de erro por status, e o 409 de arquivamento com `referenciado_por`
estruturado. `GET /squad/v3/methods` e `GET /squad/v3/dossiers` idem.

**A "Trava 1" está desatualizada em relação ao backend há três dias.** O que falta é o
front parar de falar com um reducer.

### A quarta fonte de verdade, que ninguém citou até aqui

`avatar_url`, `group` e `traits` **não existem em `ai_crew`**. Eles existem na vitrine
`crew.experts` (`src/models.py:158-177`), tabela semeada por migration
(`b2c3d4e5f6a7_catalog_tables_and_seed.py`) e reconciliada por
`scripts/sync_catalog_vitrine.py`, que nunca sobrescreve curadoria. É de lá que
`GET /squad/catalog/profiles` os tira — e é justamente a rota que a AV3-02 baniu do
Studio. O mock do front (`MOCK_EXPERTS_ALL`) é uma **cópia congelada** dessa vitrine.

---

## Problem Statement

A tela de agentes mostra dados de cinco fontes, três delas mockadas, e **nenhum dos seus
gestos de escrita chega ao banco**. Criar um agente, renomeá-lo, trocar o avatar, escrever
a lente, ligar um método: tudo vive num `useState` e morre no F5.

Ao mesmo tempo, o backend tem o CRUD completo de pé desde 25/09 e ninguém o chama. O
resultado é uma tela que promete autoria e não entrega, e um acervo cujo único caminho de
escrita é um CLI.

## Goals

- [ ] **G1** — Nenhum `MOCK_*` nem `studio-corpus.json` alimenta a tela de agentes. Toda
      célula visível vem de rota.
- [ ] **G2** — As seis operações de agente (listar, abrir, criar, editar, excluir,
      restaurar) existem na tela e gravam no banco, sobrevivendo ao F5, ao logout e ao
      próximo deploy.
- [ ] **G3** — Avatar, grupo e traços passam a ser **autorados e persistidos**, não
      adivinhados por nome.
- [ ] **G4** — A sub-aba Personas lê o produto real de personas sintéticas, no escopo do
      cliente selecionado.
- [ ] **G5** — Excluir **arquiva** e **recusa** com 409 quando algum squad escala o
      agente, dizendo quais.
- [ ] **G6** — Nenhum identificador de LLM (`model`) sai do serviço em nenhuma rota.

## Out of Scope

| Item | Razão |
| --- | --- |
| CRUD da aba **Métodos** | **D-3.** Só a *leitura* do catálogo entra. A escrita é a spec `studio-metodos-crud`, que já tem baseline medida. |
| `onCreateMethod` de dentro da ficha | **D-3.** Sai da tela (ASM-14) em vez de ganhar rota: cadastrar método é gesto da aba Métodos. |
| CRUD de **persona** | **D-2.** Outro serviço, outro produto, tela própria em `/personas`. A sub-aba do Studio é leitura. |
| Mudar `scripts/ingest_ai_crew.py` | **D-4.** Só documentar e corrigir o texto do R-1. |
| Fazer o agente autorado **rodar** numa sessão | O motor lê `crew.crew_*` ou arquivos, nunca `ai_crew` (`src/v3/__init__.py:17`). Projeção `ai_crew → crew` é entrega própria. Ver R-2. |
| Gesto de "Publicar" (draft → published) | Salvar publica direto, como a v3 já faz. |
| Detecção de edição concorrente (`If-Match` / `version` no corpo) | `AgentCorpo` não carrega `version`; a serialização é pessimista (`SELECT ... FOR UPDATE`). Ver R-6. |
| Agente com dono de cliente (`tenant_id` preenchido) | O acervo do Studio é o compartilhado. O escritor carimba `NULL`. |
| `/canvas/library/profiles` (superfície `Experts*` legada) | Continua em `/squad/catalog/profiles` com `MOCK_PERSONA_GROUPS`. Outra tela, outro assunto. |
| Upload de imagem de avatar | A biblioteca de artes é servida de `public/assets/`; o que se persiste é a **referência**. |

---

## Mapa das ações (CRUD)

Todas as ações alcançáveis na tela, o que cada uma faz hoje e para onde passa a falar.
`—` = não existe.

### Agente

| ID | Gesto | Onde | Hoje | Depois |
|---|---|---|---|---|
| **A1** | Listar | galeria + lateral | `GET /squad/v3/agents` **+ overlay da fixture + filtro `daFixture`** (`ComposeView.tsx:360-376`) | `GET /squad/v3/agents` puro |
| **A2** | Abrir ficha | card → painel | loja (`state.agents`), sobreposta por `comAutoriaDoCorpus` | `GET /squad/v3/agents/{slug}` |
| **A3** | Criar agente | botão do header + card fantasma | `agent/create` (reducer) | `POST /squad/v3/agents` → 201 |
| **A4** | Criar stakeholder | idem, na sub-aba Stakeholders | `agent/create` + `kind` | `POST` com `archetype: "stakeholder"` |
| **A5** | Salvar ficha | botão Salvar | `agent/update` (reducer) + toast de ressalva | `PUT /squad/v3/agents/{slug}` |
| **A6** | Cancelar criação | Cancelar / descartar | `agent/remove` (reducer) | **continua local** — nunca chegou ao servidor |
| **A7** | **Excluir** | — | — | `DELETE /squad/v3/agents/{slug}` → 204, ou 409 com `referenciado_por` |
| **A8** | **Restaurar** | — | — | `POST /squad/v3/agents/{slug}/restore` |

### Campos da ficha — todos viajam dentro do `PUT` de A5

| ID | Campo | Hoje | Coluna de destino |
|---|---|---|---|
| **A9** | Avatar (`AvatarLibraryDialog`) | `rascunho.avatarUrl` → reducer | **`avatar_url` (nova)** |
| **A10** | Lente e raciocínio (prosa) | `comPerspectiva` reescreve seções markdown de `persona` | `persona` |
| **A11** | Tensões (`TensionsField`) | reducer | `tensions` (já existe, hoje sempre `[]`) |
| **A12** | Classe expert ↔ stakeholder | reducer | `archetype` |
| **A13** | Repertório de métodos (`PickMethodDialog`) | `methodSlugs` → reducer | `methods[{method_slug, purpose, modes, ordinal}]` |
| **A14** | Nome, descrição, slug | reducer | `name`, `description`, `slug` |
| **A15** | Grupo/lente e traços do crachá | `MOCK_EXPERTS_ALL` por nome | **`group` e `traits` (novas)** |

### Vizinhos consumidos pela ficha

| ID | Gesto | Hoje | Depois |
|---|---|---|---|
| **A16** | Catálogo do seletor de métodos | `state.methods` (fixture) | `GET /squad/v3/methods` |
| **A17** | Painel de dossiês do repertório | `MOCK_KNOWLEDGE_DOCS` + store | só o store (`GET /squad/studio/dossiers`, já ligado) |
| **A18** | "Squads que usam este agente" | `state.squads` (fixture) | `GET /squad/v3/squads` (a estante já carrega) |
| **A19** | Cadastrar método pela ficha | `method/create` (reducer), `kind:"technique"` fixo | **removido da tela** (D-3) |

### Personas (leitura apenas)

| ID | Gesto | Hoje | Depois |
|---|---|---|---|
| **A20** | Listar grupos | `MOCK_PERSONA_GROUPS` | `GET /personas/grupos` com `x-customer-id` |
| **A21** | Listar pessoas de um grupo | `MOCK_USERS` filtrado por `clusterId` | `GET /personas/grupos/{id}/personas` (N chamadas) |
| **A22** | Abrir ficha da persona | mock | a mesma resposta de A21 — `detalhe()` bate 1:1 com `PersonaProfile` |
| **A23** | Criar / editar / excluir persona | — | **— (permanece inexistente)**: produto próprio em `/personas` |

---

## User Stories

### P1: O agente autorado é gravado e sobrevive ⭐ MVP

**User Story**: Como `mjv-admin`, quero que o agente que criei ou editei no Estúdio seja
gravado, para não perder o trabalho ao recarregar a página.

**Acceptance Criteria**:

1. WHEN o `mjv-admin` confirma `Criar agente` THEN o sistema SHALL chamar
   `POST /squad/v3/agents` e, na resposta 201, recarregar a lista — o agente novo aparece
   na galeria sem F5.
2. WHEN o `mjv-admin` salva uma ficha existente THEN o sistema SHALL chamar
   `PUT /squad/v3/agents/{slug}` com o corpo inteiro e recarregar a lista.
3. WHEN o salvamento retorna `acao: "inalterado"` THEN o sistema SHALL tratar como
   sucesso, sem mensagem de erro.
4. WHEN o usuário recarrega a página THEN o sistema SHALL mostrar exatamente o que foi
   gravado — nenhum campo volta ao valor da fixture.
5. WHEN a rota falha THEN o sistema SHALL manter a ficha aberta com o rascunho intacto e
   mostrar o erro traduzido, nunca um toast de sucesso.

**Independent Test**: criar um agente, recarregar, ver que ele continua lá com o nome, o
avatar e os métodos escolhidos.

---

### P1: Excluir arquiva, e recusa se em uso ⭐ MVP

**User Story**: Como `mjv-admin`, quero remover um agente do acervo e ser impedido quando
algum squad o escala, para não quebrar um squad em produção sem saber.

**Acceptance Criteria**:

1. WHEN o `mjv-admin` confirma a exclusão THEN o sistema SHALL chamar
   `DELETE /squad/v3/agents/{slug}` e, no 204, tirar o agente da lista.
2. WHEN o servidor responde 409 THEN o sistema SHALL abrir um **diálogo** (não um toast)
   listando os `referenciado_por` por nome, e o agente SHALL permanecer na lista.
3. WHEN o agente é arquivado THEN ele SHALL sumir da listagem e das sugestões de elenco,
   e suas versões e arestas SHALL permanecer íntegras no banco.

**Independent Test**: tentar excluir um agente escalado por um squad e ver o diálogo com o
nome do squad; excluir um não escalado e vê-lo sumir.

---

### P1: Só o `mjv-admin` autora, e o gate é de servidor ⭐ MVP

**User Story**: Como responsável pelo acervo compartilhado da MJV, quero que apenas a
curadoria escreva, e que o bloqueio não dependa da UI.

**Acceptance Criteria**:

1. WHEN um usuário sem `mjv-admin` abre a aba THEN os gestos de criar, editar e excluir
   SHALL estar ausentes da interface.
2. WHEN uma requisição de escrita chega sem `mjv-admin` em `x-app-roles` THEN o servidor
   SHALL responder **403**, independentemente da UI.
3. WHEN a requisição chega sem `x-user-sub` THEN o servidor SHALL responder **401**, antes
   do 403 e antes de validar o corpo.

**Independent Test**: os três já são cobertos por `tests/test_routes_v3_borda.py`; o que
esta entrega adiciona é o recorte de UI.

---

### P1: Avatar, grupo e traços são autorados, não adivinhados ⭐ MVP

**User Story**: Como `mjv-admin`, quero escolher a arte e escrever o grupo e os traços do
agente, para que o crachá dele seja meu e não o resultado de um casamento por nome.

**Acceptance Criteria**:

1. WHEN o `mjv-admin` escolhe uma arte no diálogo de avatares e salva THEN o sistema SHALL
   persistir a referência em `expert_version.avatar_url`, e ela SHALL sobreviver ao F5.
2. WHEN um agente não tem `avatar_url` THEN o card SHALL cair na ilustração derivada do
   nome, e depois no DiceBear determinístico — sem consultar mock.
3. WHEN a lista é carregada THEN `GET /squad/v3/agents` SHALL devolver `avatar_url`,
   `group` e `traits` no resumo, para o card não precisar de uma chamada por agente.
4. WHEN um agente é criado pelo painel THEN ele SHALL nascer com crachá próprio, sem
   depender de linha na vitrine `crew.experts`.

**Independent Test**: criar um agente novo, escolher uma arte, recarregar, e ver o mesmo
crachá — algo impossível hoje para quem não está em `MOCK_EXPERTS_ALL`.

---

### P1: A sub-aba Personas mostra as personas do cliente ⭐ MVP

**User Story**: Como usuário do Estúdio, quero ver na aba de agentes as personas
sintéticas do cliente em que estou, e não cinco grupos de demonstração.

**Acceptance Criteria**:

1. WHEN a sub-aba Personas abre com um cliente selecionado THEN o sistema SHALL listar os
   grupos de `GET /personas/grupos` e as pessoas de cada grupo, enviando `x-customer-id`.
2. WHEN o usuário é `mjv-admin` e **nenhum cliente está selecionado** THEN o sistema SHALL
   mostrar um estado vazio que peça a seleção de cliente — nunca "Nenhuma persona
   sintética gerada ainda.".
3. WHEN o usuário troca de cliente THEN a lista SHALL refazer as chamadas e mostrar as
   personas do novo cliente.
4. WHEN as chamadas estão em voo THEN a sub-aba SHALL ter estado de carregando, e de erro
   se falharem — nenhum dos dois existe hoje.
5. WHEN o cliente não tem grupo nenhum THEN o sistema SHALL mostrar o estado vazio do
   produto, sem quebrar as outras sub-abas.

**Independent Test**: trocar de cliente no seletor e ver a lista de personas mudar — a
falha mais perigosa segundo a própria definição de pronto do front.

---

### P2: A tela deixa de falar com a fixture

**User Story**: Como quem mantém este código, quero que a fixture pare de alimentar a
tela, para que não haja duas verdades sobre o mesmo agente.

**Acceptance Criteria**:

1. WHEN o store é semeado THEN `state.agents` SHALL nascer **vazio**, como já acontece com
   `dossiers`.
2. WHEN a lista é montada THEN o sistema SHALL **não** aplicar `comAutoriaDoCorpus` nem o
   filtro `daFixture` — a resposta da rota é a lista.
3. WHEN o catálogo de métodos é pedido THEN ele SHALL vir de `GET /squad/v3/methods`.
4. WHEN o painel de dossiês do repertório é montado THEN ele SHALL usar apenas o acervo já
   carregado por rota, sem `MOCK_KNOWLEDGE_DOCS`.
5. WHEN um grep por `MOCK_EXPERTS_ALL`, `MOCK_PERSONA_GROUPS`, `MOCK_KNOWLEDGE_DOCS` ou
   `loadStudioCorpus` roda sobre o caminho da aba Agentes THEN ele SHALL não retornar
   nada.

**Independent Test**: o próprio grep, rodado na verificação.

---

### P2: O que a tela não sabe fazer some da tela

**User Story**: Como usuário, não quero botões que prometem o que o sistema não cumpre.

**Acceptance Criteria**:

1. WHEN a ficha é aberta THEN o toast *"Válido nesta aba até a rota de escrita do painel
   existir."* SHALL não existir mais.
2. WHEN a ficha é aberta THEN o gesto de cadastrar método a partir dela SHALL estar
   ausente (D-3).
3. WHEN um agente que o servidor não conhece é aberto THEN o sistema SHALL dizer isso, em
   vez de abrir uma ficha editável que não salva.

---

### P3: A limpeza que a entrega deixa possível

**Acceptance Criteria**:

1. WHEN a entrega fecha THEN o import morto `useCorpusAgents` (`ComposeView.tsx:57`) SHALL
   estar removido.
2. WHEN a entrega fecha THEN o texto do R-1 em `src/v3/__init__.py` SHALL descrever o
   mecanismo verificado, não o suposto (D-4).

---

## Rotas

### Já existem — só ligar

| Método | Caminho | Quem pode | Uso nesta entrega |
|---|---|---|---|
| GET | `/squad/v3/agents` | autenticado | A1 — a lista |
| GET | `/squad/v3/agents/{slug}` | autenticado | A2 — a ficha |
| POST | `/squad/v3/agents` | `mjv-admin` | A3, A4 |
| PUT | `/squad/v3/agents/{slug}` | `mjv-admin` | A5 |
| DELETE | `/squad/v3/agents/{slug}` | `mjv-admin` | A7 |
| POST | `/squad/v3/agents/{slug}/restore` | `mjv-admin` | A8 |
| GET | `/squad/v3/methods` | autenticado | A16 |
| GET | `/personas/grupos` | autenticado, por tenant | A20 |
| GET | `/personas/grupos/{id}/personas` | autenticado | A21, A22 |

**Nenhuma rota nova.** O gateway já proxia `/squad` e `/personas` por prefixo, sem
allowlist, com JWT obrigatório — não precisa de mudança.

### Mudança de contrato

| O quê | Onde | Por quê |
|---|---|---|
| `avatar_url: str \| None` | `AgentCorpo`, `AgentFicha`, `AgentResumo` | D-1 / A9 |
| `group: str \| None` | idem | D-1 / A15 |
| `traits: list[str]` (default `[]`) | idem | D-1 / A15 |

Os três entram também em `leitura.CAMPOS["expert"]` — e com isso a **escrita vem de
graça**, porque `escrita.gravar` monta as colunas a partir de `CAMPOS`. No resumo eles
entram por `_RESUMO_EXTRA["expert"]`, para o card não exigir uma chamada por agente
(a mesma razão da D-3 de `studio-agentes-via-v3`).

### Migration

`ai_crew.expert_version` ganha `avatar_url TEXT NULL`, `group TEXT NULL`,
`traits TEXT[] NOT NULL DEFAULT '{}'`.

⚠ **`group` é palavra reservada em SQL.** `leitura.py` monta os `SELECT` por f-string a
partir de `CAMPOS`, e `escrita._gravar_versao` monta `UPDATE ... SET {c} = :{c}` do mesmo
jeito. Uma coluna chamada `group` exigiria aspas em todos esses pontos. **Recomendação:
nomear a coluna `group_label`** e mapear para `group` no schema pydantic — decisão de
design a confirmar no `design.md`.

---

## Requisitos

| ID | Requisito | Story | Ações |
|---|---|---|---|
| ASM-01 | A lista da aba vem só de `GET /squad/v3/agents`, sem overlay e sem filtro de fixture | P2 | A1 |
| ASM-02 | A ficha é lida de `GET /squad/v3/agents/{slug}` | P1 | A2 |
| ASM-03 | Criar agente/stakeholder chama `POST` e recarrega a lista no 201 | P1 | A3, A4 |
| ASM-04 | Salvar chama `PUT` com o corpo inteiro e recarrega no sucesso | P1 | A5, A9-A15 |
| ASM-05 | `acao: "inalterado"` é sucesso silencioso | P1 | A5 |
| ASM-06 | Excluir chama `DELETE`; 409 abre diálogo com `referenciado_por` | P1 | A7 |
| ASM-07 | Restaurar chama `POST /{slug}/restore` | P1 | A8 |
| ASM-08 | `expert_version` ganha `avatar_url`, `group`, `traits`; entram em `CAMPOS` e nos três schemas | P1 | A9, A15 |
| ASM-09 | O resumo da lista traz os três campos novos — sem N+1 | P1 | A1 |
| ASM-10 | Sem `avatar_url`, o card cai na derivação determinística por nome/slug, sem mock | P1 | A9 |
| ASM-11 | `state.agents` nasce vazio; a rota semeia via action `agents/loaded` | P2 | A1 |
| ASM-12 | O catálogo de métodos vem de `GET /squad/v3/methods` | P2 | A16 |
| ASM-13 | O painel de dossiês do repertório usa só o acervo de rota | P2 | A17 |
| ASM-14 | O gesto de cadastrar método pela ficha sai da tela | P2 | A19 |
| ASM-15 | "Squads que usam este agente" vem da v3 | P2 | A18 |
| ASM-16 | Personas vêm de `GET /personas/grupos` + `/grupos/{id}/personas` com `x-customer-id` | P1 | A20-A22 |
| ASM-17 | `mjv-admin` sem cliente vê estado vazio que pede seleção de cliente | P1 | A20 |
| ASM-18 | Trocar de cliente refaz as chamadas de personas | P1 | A20, A21 |
| ASM-19 | A sub-aba Personas tem estado de carregando e de erro | P1 | A20, A21 |
| ASM-20 | Escrita recortada na UI por `mjv-admin`; o gate de servidor já existe | P1 | A3-A8 |
| ASM-21 | O toast de ressalva da "Trava 1" deixa de existir | P2 | A5 |
| ASM-22 | Nenhum `MOCK_*` nem `loadStudioCorpus` no caminho da aba Agentes | P2 | todas |
| ASM-23 | Import morto `useCorpusAgents` removido | P3 | — |
| ASM-24 | Texto do R-1 em `src/v3/__init__.py` corrigido para o mecanismo verificado | P3 | — |

**Cobertura:** 24 requisitos, 23 ações mapeadas. Status inicial: todos `Pending`.

---

## Riscos

| # | Risco | Mitigação |
|---|---|---|
| **R-1** | **O ingestor deixa um rascunho fantasma.** `ingest_ai_crew.py` cria `vN+1` `draft` a partir do `.md` quando o hash diverge. **Não reverte a edição** (verificado: `writer.aplicar:265-266` só reaponta o ponteiro quando `status == "published"`, e `plan` nunca devolve isso para identidade existente). Mas ocupa a vaga do INV-08, e o próximo Salvar **promove esse rascunho** em vez de criar versão nova. | **D-4:** documentado aqui e corrigido no texto de `src/v3/__init__.py`. Não é bloqueador. A prova empírica (teste `-m pg`) ficou de fora por escolha. |
| **R-2** | **O que a tela grava não roda sessão.** O motor lê `crew.crew_*` ou arquivos, nunca `ai_crew`. Editar a lente de um agente não muda o comportamento dele numa execução. | Fora de escopo, declarado. É a limitação mais provável de gerar reclamação de usuário — vale dizer na UI se o time achar necessário. |
| **R-3** | `/squad/*` é publicado pelo ALB **sem passar pelo gateway**, e `x-app-roles` pode ser forjado ali. O gate de `mjv-admin` é contornável. | Pendência já aceita (D-3 de `squad-sessoes-tenant-real-do-token`). Esta entrega **aumenta** o custo dela: abre escrita de acervo compartilhado a partir da UI. Levar ao time de infra junto com a entrega. |
| **R-4** | **N+1 nas personas**: uma chamada por grupo. O gateway tem rate limit de 100/min por IP. | D-2 aceita. Um cliente com dezenas de grupos pode encostar no limite — medir na UAT e, se doer, pedir um endpoint em lote. |
| **R-5** | `GET /personas/grupos/{grupo_id}/personas` **não valida tenant nem dono** — quem conhece o uuid do grupo lê as personas dele. | Achado de segurança **fora do escopo** desta entrega. Registrado para virar issue própria. Não é introduzido aqui: a rota já é assim. |
| **R-6** | **Sem trava de concorrência do cliente.** `AgentCorpo` não carrega `version`; dois `mjv-admin` editando o mesmo agente → o último salvamento vence, em silêncio. | Aceito e declarado fora de escopo. Vale um aviso na UI se o time quiser. |
| **R-7** | **`PUT` substitui as arestas por inteiro.** Omitir `methods` apaga os vínculos daquela versão. | O cliente sempre envia o corpo completo lido da ficha. Precisa de teste que prove. |
| **R-8** | **`group` é palavra reservada em SQL** e o código monta SQL por f-string a partir de `CAMPOS`. | Recomendação de nomear `group_label` no banco. Decidir no `design.md`. |
| **R-9** | **Dois escopos na mesma tela**: agentes sem `x-customer-id`, personas com. Fácil de alguém "uniformizar" por engano depois. | Comentário explícito no código, no ponto onde os headers divergem. |

---

## Arquivos

### `apps/api-ai-squad`

| Arquivo | Verbo |
|---|---|
| `alembic/versions/<nova>.py` | criar — 3 colunas em `expert_version` |
| `src/ai_crew/models.py` | editar — `ExpertVersion` ganha os 3 campos |
| `src/ai_crew/leitura.py` | editar — `CAMPOS["expert"]` e `_RESUMO_EXTRA["expert"]` |
| `src/v3/schemas.py` | editar — `AgentCorpo` e `AgentResumo` |
| `src/v3/__init__.py` | editar — texto do R-1 (ASM-24) |
| `tests/test_pg_routes_v3_agents.py` | editar — os 3 campos no round-trip |

`escrita.py` **não muda**: monta as colunas a partir de `CAMPOS`.

### `apps/web` (tudo 🟢, dentro de `features/aira-squad`)

| Arquivo | Verbo |
|---|---|
| `studio/lib/agents-api.ts` | criar — transporte puro, molde de `dossiers-api.ts` |
| `studio/lib/agent-ficha-v3.ts` | criar — `AgentFicha` ↔ `StudioAgent`, molde de `squad-ficha-v3.ts` |
| `studio/lib/use-studio-agents.ts` | criar — `useFetch` + `useMutation`, molde de `use-studio-dossiers.ts` |
| `studio/lib/use-studio-personas.ts` | criar — grupos + N× pessoas, com `customerHeaders` |
| `studio/lib/use-studio-agents-v3.ts` | editar ou absorver pelo hook novo |
| `studio/lib/studio-store.tsx` | editar — `agents/loaded`, `agentesCarregados`, `seed()` vazio |
| `studio/lib/studio-to-vitrine.ts` | editar — larga `FACET_BY_NAME` |
| `lib/expert-avatar.ts` | editar — larga `MOCK_EXPERTS_ALL`; a biblioteca de artes vira manifesto próprio |
| `lib/agent-repertoire.ts` | editar — larga `MOCK_KNOWLEDGE_DOCS` |
| `studio/compose/ComposeView.tsx` | editar — o branch `tab === "agents"` inteiro |
| `studio/agent/AgentEditorView.tsx` | editar — salvar por rota, sem o toast de ressalva |
| os `*.test.ts(x)` vizinhos | editar/criar |

⚠ `lib/expert-avatar.ts` e `lib/agent-repertoire.ts` são consumidos por outras telas
(`LibraryView`, superfície `Experts*`). Confirmar o alcance com `grep` antes de editar —
se o uso cruzar feature, a mudança vira 🟡 e pede revisão.

---

## Verificação

### Portões (o CI do front não roda testes — conferir `apps/web/buildspec.yml`)

```bash
pnpm --filter web typecheck
pnpm --filter web test
cd apps/api-ai-squad && pnpm test          # ruff + pytest sem banco
```

E, com Postgres descartável:

```bash
AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=postgresql://... .venv/bin/pytest -q -m pg
```

**Baseline obrigatória antes de tudo** (T0), como nas specs irmãs: o `-m pg` tem falhas
pré-existentes e o front tem 2 falhas conhecidas em `SquadSessionCard`.

### Prova de que o mock saiu (ASM-22)

```bash
grep -rn "MOCK_EXPERTS_ALL\|MOCK_PERSONA_GROUPS\|MOCK_KNOWLEDGE_DOCS\|loadStudioCorpus" \
  apps/web/src/features/aira-squad/studio apps/web/src/features/aira-squad/components
```

Deve retornar vazio, ou só ocorrências em `*.test.tsx`.

### Tela (`pnpm --filter web dev`)

- caminho feliz, estado vazio e estado de erro em cada sub-aba
- **trocar de cliente muda as personas e NÃO muda os agentes** — a prova do R-9
- `mjv-admin` sem cliente: estado vazio pedindo seleção (ASM-17)
- sem requisição duplicada na aba Network
- tema claro e escuro; navegação por teclado

---

## Critérios de sucesso

- [ ] Um agente criado na tela sobrevive ao F5, ao logout e ao próximo deploy.
- [ ] O grep de mock volta vazio.
- [ ] As seis operações existem na tela e cada uma tem teste.
- [ ] Excluir um agente escalado mostra o nome de quem o escala.
- [ ] Trocar de cliente troca as personas e preserva os agentes.
- [ ] Nenhuma suíte ganha falha acima da baseline da T0.
