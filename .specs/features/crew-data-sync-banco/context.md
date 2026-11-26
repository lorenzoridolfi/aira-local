# Decisões do usuário — `crew-data-sync-banco`

Coletadas em 2026-08-16, antes da especificação, sobre medição real do RDS de dev.

---

## D-0 — Alvo: RDS de dev, e a vitrine entra no escopo

**Pergunta:** qual banco, e o que conta como "atualizar o banco com os dados do `crew_data`"?

**Resposta:** RDS de **dev** (`airadb`, schema `crew`). Escopo: as 13 tabelas `crew_*` do
corpus **e** os dados de `experts` e `squads`.

**Por que importa:** a segunda metade dobra o trabalho. O ingestor que já existe cobre só o
corpus; `crew.experts`/`crew.squads` vêm do seed da migration `b2c3d4e5f6a7`, que é guardado
por idempotência e **não alcança banco já semeado**. Sem ferramenta, nenhuma mudança de
catálogo chega a um ambiente que já rodou o seed uma vez.

---

## D-1 — Os 5 cards `live` sem manifesto viram `preview`

**Alternativas oferecidas:** `preview` · soft-delete (`deleted=1`) · promover os manifestos
de volta para `crew_data/squads/`.

**Escolha:** **`preview`.**

**Por que:** é exatamente o estado que o `alembic/catalog_seed.py` do repositório já descreve
para instalação nova — o banco de dev é que ficou para trás. O card continua na vitrine com
selo "em breve" e sai do caminho de execução, o que encerra o 404. Soft-delete divergiria do
seed e sumiria com 5 cards que o time pode querer de volta; promover os manifestos mudaria o
repositório e contrariaria a decisão da MR !335.

---

## D-2 — `simulacao-de-impactos` ganha card `live`

**Escolha:** **criar o card.**

**Por que:** o manifesto está no disco e o motor o executa; sem linha em `crew.squads` o time
é invisível no hub. `name`, `mission` e `lead_title` saem do próprio manifesto;
`category`, `keywords` e `knowledgeIds` ficam vazios porque o corpus não tem esses campos —
preenchê-los é decisão de produto, e inventá-los seria pior do que deixá-los vazios.

**Consequência aceita:** sem `keywords`, a triagem por termo encontra este time pior que os
demais até alguém curar a lista.

---

## D-3 — Os 6 agentes sem vitrine ganham linha mínima

**Escolha:** **criar a linha**, com o que o corpus tem (nome, descrição, arquétipo) e o
resto nulo.

**Por que:** hoje já funciona — `catalog_profiles` cai no rótulo do arquétipo e no DiceBear
determinístico —, mas a linha existir é o que dá lugar para o design preencher avatar,
traços e grupo depois. Escrever palpite nesses campos atrapalharia essa curadoria.

---

## D-4 — Reconciliação por script versionado, não SQL de ocasião

**Escolha:** **`scripts/sync_catalog_vitrine.py`**, idempotente, com `--dry-run`, no mesmo
molde do `ingest_crew_data.py`.

**Por que:** homolog e produção têm exatamente a mesma divergência e vão precisar da mesma
operação. SQL manual resolveria dev hoje e obrigaria a refazer o raciocínio duas vezes, sem
deixar nada auditado nem testável. O script custa código e teste, e é o que transforma
"consertei o banco" em "existe um jeito de consertar qualquer banco".

---

## Assumido sem perguntar (dito na conversa, não contestado)

- **Os 31 experts sem agente no corpus ficam.** Eles sustentam os membros dos 14 cards
  `preview` e o `facilitador`, doador do avatar do lead sintético. Apagá-los esvaziaria os
  cards. Virou RN-1.
- **`lead_id = 'facilitador'`** no card novo, porque é a convenção das outras 20 linhas — o
  `lead_title`, esse sim, vem do manifesto.
