# Agentes do Studio sem mock — decisões do usuário

**Data:** 2026-09-28
**Rodadas:** uma, quatro perguntas, quatro respostas. Nada aqui foi assumido.
**Spec:** `spec.md` neste diretório.

---

## D-1 — Avatar, grupo e traços ganham coluna em `ai_crew.expert_version`

**Pergunta.** Avatar, crachá de grupo/lente e traços vêm de `MOCK_EXPERTS_ALL`. Não
existe coluna para eles em `ai_crew.expert_version`. Como persistir?

**Resposta.** Migration na v3: `avatar_url`, `group` e `traits` em `expert_version`.

**As alternativas recusadas.**

1. **Ler da vitrine `crew.experts`** (que já tem `avatar_url`, `group`, `traits`, `kind`,
   `sexo`, `idade`, `tone`, via `GET /squad/catalog/profiles`). Recusada por três motivos:
   reintroduziria no Studio a rota que a `studio-agentes-via-v3` baniu (AV3-02); a vitrine
   é **curada por script** (`scripts/sync_catalog_vitrine.py`, que nunca sobrescreve
   curadoria) e não é escrita pela tela; e um agente criado pelo painel nasceria **sem
   linha lá**, ou seja, sem avatar e sem crachá.
2. **Tirar da tela.** Recusada porque a ficha perderia três elementos que hoje existem.

**Consequência.** A entrega tem migration Alembic e mexe no contrato das quatro rotas de
agente. A escrita vem quase de graça: `escrita.gravar` monta as colunas a partir de
`leitura.CAMPOS[entidade]`, então incluir os campos ali já os faz gravar.

---

## D-2 — A sub-aba Personas passa a ler a API real, com escopo de cliente

**Pergunta.** Personas são de outro produto e por tenant, enquanto os agentes são acervo
compartilhado (`tenant_id IS NULL`, hoje sem header de cliente). Para `mjv-admin` sem
cliente selecionado a sub-aba fica vazia por construção. O que fazer?

**Resposta.** Ligar à API real com escopo de cliente.

**As alternativas recusadas.** Remover a sub-aba do Studio (eliminaria o mock apagando a
superfície, sem rede nova). Estender o `PersonaGruposProvider` por SSE para
`/canvas/studio/*` (mexeria em provider — área 🟡 — e o SSE traz só grupos; as pessoas
continuariam exigindo N chamadas).

**Consequências aceitas.**

- A tela de agentes passa a emitir `x-customer-id`, coisa que hoje não faz. O acervo de
  agentes **continua sem header** — são dois escopos convivendo na mesma tela, e isso
  precisa estar explícito no código.
- É **N+1 de rede**: não existe endpoint "personas de vários grupos". `GET /personas` é
  por `user_id` e devolve shape magro sem `grupo_id`; o caminho correto é
  `GET /personas/grupos/{id}/personas`, um por grupo.
- `mjv-admin` sem cliente selecionado (`useTenantScope().deferred === true`) vê a sub-aba
  **vazia por construção**, e precisa de estado vazio próprio — a mensagem atual
  ("Nenhuma persona sintética gerada ainda.") seria mentira nesse caso.

---

## D-3 — Métodos e dossiês do repertório entram, mas só na leitura

**Pergunta.** A ficha do agente consome dois mocks vizinhos, renderizados dentro dela: o
seletor de métodos (`state.methods`, da fixture) e o painel de dossiês
(`MOCK_KNOWLEDGE_DOCS`). Entram nesta entrega?

**Resposta.** Sim, só a leitura.

**Por quê.** Os dois são renderizados **dentro da ficha do agente**, não na aba Métodos
nem na aba Dossiês. Deixá-los de fora faria a entrega não cumprir o próprio objetivo:
sobraria mock visível na tela de agentes.

**O que NÃO entra.** O CRUD da aba Métodos continua sendo a spec `studio-metodos-crud`
(que já tem T0/baseline medida). O `onCreateMethod` disparado de dentro da ficha — hoje
`dispatch({type:"method/create"})` com `kind: "technique"` fixo — **sai da tela** nesta
entrega em vez de ganhar rota (ver ASM-14): cadastrar método é gesto da aba Métodos.

---

## D-4 — O ingestor não é tocado; o que se corrige é o texto do risco

**Pergunta.** `scripts/ingest_ai_crew.py` ainda ingere a família `expert`. O R-1
registrado em `src/v3/__init__.py` diz que rodá-lo depois de uma edição pela v3 reverte a
edição. Trato nesta entrega?

**Resposta.** Só documentar e corrigir o texto.

**O achado que mudou a pergunta.** Leitura do código (`versioning.plan`, `writer.aplicar`,
`writer.estado_atual`, `escrita._gravar_versao`) mostra que **o ingestor não reverte a
edição**:

- para uma identidade que já existe, `plan()` decide `criar_rascunho` com `status="draft"`
  (`versioning.py:6-19`);
- `aplicar` só reaponta `published_version_id` quando `d.status == "published"`
  (`writer.py:265-266`) — o que, para identidade existente, nunca acontece;
- `leitura.vigente()` ordena `(x.id = i.published_version_id) DESC` antes de
  `version DESC` (`leitura.py:67-74`), então a publicada ganha do rascunho de versão maior;
- `versioning.publish` **não tem chamador** — o `writer` importa só `plan` (`writer.py:32`);
- `archived_at` não é limpo por nada em `aplicar`: agente excluído no Estúdio não ressuscita.

**O estrago que de fato existe**, e que a spec registra como limitação conhecida:

1. a vaga de rascunho do INV-08 (um por identidade) passa a guardar conteúdo que ninguém
   autorou;
2. o próximo "Salvar" **sequestra esse rascunho**: `escrita._gravar_versao:246-259` acha
   `status='draft'`, faz `UPDATE ... SET <colunas>, status='published'` naquela linha e
   devolve `acao: "publicar_rascunho"` em vez de `"nova_versao"`. O conteúdo do usuário
   vence; o número de versão foi escolhido pelo ingestor.

**As alternativas recusadas.** Escrever o teste `-m pg` que prova isso (troca análise
estática por prova, ao custo de Postgres descartável e 10-22 min de suíte). Resolver no
`writer.aplicar` pulando identidades cuja versão vigente tenha `source_path IS NULL` —
backend puro, muda a semântica do ingestor para as quatro entidades, sem relação com tirar
mock da tela.

**Ressalva registrada.** A análise acima é **leitura estática**. Não foi executada contra
Postgres.
