# Decisões — persistir o squad autorado do Estúdio

Decisões do usuário (23/09/2026) e as que decorrem delas. Cada uma cita o que a
sustenta no código, para que contrariá-la depois exija ler a mesma evidência.

---

## D-1 — Destino: só `ai_crew`. O squad é guardado, não executado.

**Origem:** usuário, 23/09/2026.

**Correção de premissa que a precede.** O pedido dizia "as tabelas `crew_*` que se
encontram no schema `ai_crew`". São dois schemas distintos, com metadatas separadas:

- `src/models.py:52` — `CREW_DB_SCHEMA` (`crew`): as 14 tabelas `crew_*`
  (`crew_squad_manifests`, `crew_recipe_phases`, `crew_agents`…). **É daqui que o motor
  lê** (`store_corpus.py` / `engine/loader.py`, conforme `CREW_CORPUS_SOURCE`).
- `src/ai_crew/models.py:65` — `AI_CREW_DB_SCHEMA` (`ai_crew`): 21 tabelas **sem
  prefixo** (`squad`, `squad_version`, `squad_role`, `squad_phase`, `squad_expert`,
  `expert`…), com `status draft|published`, um rascunho por identidade (INV-08) e
  trigger que recusa alterar versão publicada.

O `ai_crew` é o schema desenhado para autoria — e é uma **ilha**: `find src scripts
alembic -name "*.py" | xargs grep -l ai_crew` devolve só o próprio pacote, o
`scripts/ingest_ai_crew.py` e o Alembic. Nenhuma rota, nenhum store, nenhum motor.

**Consequência aceita:** o squad gravado sobrevive e é editável, mas **não aparece na
vitrine e não executa**. Projetar `ai_crew` → `crew.crew_*` é entrega seguinte, e terá de
enfrentar a semântica de espelho do `scripts/ingest_crew_data.py:1-8` (o que não está em
`crew_data/` é removido do banco — um squad autorado seria apagado no próximo ingest).

**Alternativas recusadas:** gravar direto em `crew.crew_*` (roda já, mas não tem
draft/published e o ingest apaga); gravar nos dois com projeção ao publicar (escopo
muito maior).

---

## D-2 — O `Sugerir` grava e a LLM sugere **só o elenco**.

**Origem:** usuário, 23/09/2026.

O `plan/PlanContent.tsx:440` chama `propor`, que hoje é `proporDoAcervo`
(`plan/propose.ts:232`) e devolve **processo + elenco + entregável** inteiros. Depois
desta decisão: papéis, fases e entregável continuam saindo do stub local; só o elenco
passa a vir da LLM, sobre os experts do banco.

**Consequência de desenho.** `ai_crew.squad_expert` tem FK composta
`(squad_version_id, role_id)` → `squad_role` (INV-05, `models.py:514`): **não existe
assento sem papel**. Logo a ordem é obrigatória — o front calcula o processo localmente,
grava squad + papéis + fases, e só então pede os experts para aqueles papéis. A LLM
recebe os papéis e o universo de experts; devolve quem senta em cada um.

---

## D-3 — Tenant dono em **squad, expert, método e dossiê**, não só no squad.

**Origem:** usuário, 23/09/2026 (a primeira resposta pedia só o squad; o usuário ampliou
em seguida para as quatro entidades).

Nenhuma das 35 tabelas de corpus (14 em `crew`, 21 em `ai_crew`) tem coluna de tenant,
cliente, dono ou autor — verificado lendo `src/models.py:282-645` e
`src/ai_crew/models.py:141-661`. A única coluna de tenant do serviço é
`crew.sessions.tenant_id` (`models.py:120`).

Sem dono não há como listar "os squads que este cliente criou" nem impedir vazamento
entre tenants — e o histórico do repositório tem incidente exatamente desse tipo
(persona nascendo no tenant `0000`).

**Modelo:** `tenant_id NULL` = acervo compartilhado da MJV (o corpus ingerido de
`crew_data/`, visível a todos); `tenant_id` preenchido = do cliente, só ele vê. A coluna
vai na **identidade**, não na versão: posse não muda entre versões, pelo mesmo argumento
que põe `category` na identidade de `visual_artifact` (`models.py:220-224`).

Três consequências que não são opcionais, e estão detalhadas na spec:

1. **A unicidade de slug tem de virar por tenant.** `uq_expert_slug` e irmãs são UNIQUE
   de coluna única, globais — com elas, o cliente B não consegue criar um expert com
   slug que o cliente A já usou. Viram dois índices parciais (o idioma de `_um_rascunho`).
2. **Referência não pode cruzar tenant** (INV-13). As FKs das 6 tabelas de associação são
   por `id`: hoje nada impede o squad de A sentar o expert de B. Não é expressável em
   `CHECK` nem em FK — vira consulta no `validators.check()` e guarda no escritor.
3. **O universo enviado à LLM é recortado por tenant.** Sugerir um expert de outro
   cliente vazaria o acervo alheio pelo próprio texto da justificativa.

**Fora:** `visual_artifact` (é template de renderização, não conteúdo de cliente, e
nenhuma tela o cria) e as 14 tabelas `crew_*` do schema `crew` (só fazem sentido com a
projeção, que é D-1). `dossier_slice` herda o dono do `dossier` pai — é composição
(`dossier_id` CASCADE), não tem coluna própria.

---

## D-4 — Duas rotas, não uma. *(decisão do agente, não do usuário)*

O usuário descreveu **um** clique. A implementação usa duas chamadas em sequência:

1. `PUT /squad/studio/squads/{slug}` — persiste (idempotente).
2. `POST /squad/studio/squads/{slug}/suggest-experts` — sugere o elenco.

**Por quê:** se fossem uma só, a falha da LLM (502 é o modo de falha esperado e
frequente) perderia a gravação, ou obrigaria a comitar a gravação e responder erro — uma
resposta que é meio sucesso. Separadas, o autor que clica e vê "a sugestão não veio"
**já teve o trabalho salvo**. Também segue a forma do serviço: a triagem é rota própria.

Do lado do usuário nada muda: continua um clique.

**Se você preferir uma rota só, diga — é uma troca de 20 linhas, não de desenho.**

---

## D-5 — O escritor tem de sair de `scripts/` para `src/`.

Toda a mecânica de escrita em `ai_crew` vive hoje em `scripts/ingest_ai_crew.py`
(`_garantir_identidade:172`, `_gravar_versao:202`, `_apontar_publicada:228`,
`aplicar:236`, `_arestas:262`) — um CLI, fora do `sys.path` do app (`pytest.ini` declara
`pythonpath = src alembic`; `scripts/` não está lá).

`src/ai_crew/versioning.py::plan()` já é **puro** e reusável tal como está. O que falta é
o executor. A tarefa é **extrair** de `scripts/` para `src/ai_crew/`, e o CLI passa a
importar de lá — não duplicar. Duplicar faria as duas cópias divergirem na primeira
mudança de schema, e o ingestor é o que popula o banco hoje.

---

## D-6 — A `objectiveChain` precisa de coluna; os demais campos locais, não.

`ai_crew.squad_version` (`models.py:389-435`) não tem onde guardar
`objectiveChain.{goal,decision,truth}` nem `contextStrategic`. A `decision` é **a
resposta da primeira pergunta do fluxo** ("Qual a decisão esta squad ajuda a tomar?") e o
insumo principal da sugestão — descartá-la esvaziaria o pedido.

Os demais campos que `studio-types.ts` já marca como "rascunho local"
(`orchestratorRights`, `briefing`, `rationale`, `deliverableTabs`, `validationState`,
`scope`, `orchestratorType`, `orchestratorModel`, níveis de raciocínio) **serão
descartados na gravação**, sem coluna nova. É o regime que o próprio arquivo declara, e
inventar coluna para campo sem leitor é dívida.

⚠ **Ponto aberto para você:** guardar a cadeia em três colunas (`objective_goal`,
`objective_decision`, `objective_truth`) ou uma `objective_chain JSONB`. Três colunas
consultam melhor e casam com o resto da tabela, que é plana. Vou de três colunas +
`context_strategic`, salvo objeção.

---

## D-7 — Slug em conflito responde 409, não renomeia.

O slug nasce no cliente (`use-create-squad.ts:10`; `freeSquadSlug` só olha a loja local),
então dois autores **do mesmo tenant** podem criar `squad-novo` e colidir. Depois de D-3
a colisão é por tenant, não global — autores de clientes diferentes passam os dois.

Renomear no servidor faria a URL do autor (`/canvas/studio/squads/squad-novo`) apontar
para outra coisa em silêncio. 409 com o slug em conflito deixa o front resolver
visivelmente.

---

## D-8 — O slug do tenant vence o compartilhado na resolução.

Decorre de D-3: um cliente pode criar `especialista-de-setor-financeiro` tendo o corpus
da MJV um com o mesmo slug. Isso é a funcionalidade, não o acidente — é o que torna
"personalizar um expert da MJV" possível sem renomear.

A regra de desempate é uma só, e vale em toda leitura: **existindo os dois, o do tenant
vence.** Escrever essa resolução em um lugar só (uma função no `src/ai_crew/`) é o que
impede que cada rota futura invente a sua e divirjam — que é como o acervo de um cliente
acabaria aparecendo para outro.
