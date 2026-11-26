# Decisões do usuário — CRUD de métodos do Estúdio

Coletadas em 2026-09-25, antes da spec. Cada uma fecha uma bifurcação que mudava
materialmente o trabalho.

| # | Pergunta | Decisão |
|---|---|---|
| **D-1** | De onde a tela lê a lista? | **Acervo compartilhado do banco** (`ai_crew.method`, `tenant_id IS NULL`). Os 43 já ingeridos + os novos, por uma rota nova autenticada do estúdio. A tela mostra o mesmo conteúdo de hoje, lido do banco em vez da fixture. |
| **D-2** | Quem autora, e de quem é o método? | **Só `mjv-admin`, acervo compartilhado.** Todo método nasce e permanece com `tenant_id IS NULL`. Ler é de todo mundo; escrever exige o papel. Gate de UI **e** gate de servidor. |
| **D-3** | O corpo do card entra na tela? | **Sim: a vista Código passa a ser o card REAL** (frontmatter + corpo), e o Salvar grava o corpo. Fecha a pendência §1 de `pendencias-backend.md`, que a própria tela declara em comentário. |
| **D-4** | O que significa excluir? | **Arquivar (soft) + bloquear se em uso.** Some das listas; agentes e squads que o referenciam seguem íntegros. Método referenciado por `expert_method` ou `squad_method` responde **409** com a lista de quem bloqueia. |
| **D-5** | `sources[]` e `visual-artifact` | **Round-trip, sem UI.** O `GET` devolve, o front carrega opaco, o `PUT` devolve igual. Salvar um método do corpus não apaga a bibliografia nem desfaz o vínculo do artefato visual. |
| **D-6** | Ingestor × painel: quem vence? | **`ingest_ai_crew.py` para de escrever `method`.** A carga inicial dos 43 já está no banco; os `.md` ficam como legado (o motor em `CREW_CORPUS_SOURCE=files` ainda os lê). Espelha o D-10 de `studio-agentes-crud`. |
| **D-7** | Gestos de modo e de tipo | **Só editar os `modes` da ficha.** Mover de modo passa a ser editar os modos. `Novo modo`, `Renomear modo`, `Apagar modo` e `Criar tipo` continuam recusando — modo é faceta do card, e `kind` tem `CHECK` no banco. |
| **D-8** | A aba "Componentes" (`gera:`) | **Modelar no banco:** coluna `generates TEXT[]` em `method_version`, sem FK, com backfill dos 9 métodos que a fixture conhece. A ficha ganha edição; a aba passa a ler do banco. |
| **D-9** | Como popular o `gera` | **Backfill literal dos 9 pares na migration.** Os 40 módulos seguem em `modulos-corpus.json`, que passa a ser só o catálogo do *preview* do componente — não mais a fonte do vínculo. |
| **D-10** | O "cadastrar método novo" do `PickMethodDialog` | **O passo some para quem não é `mjv-admin`.** A lista de escolha continua para todos; só a porta de cadastro fica atrás de `useCanCurateLibrary()`. |
| **D-11** | Sequenciamento com as entregas irmãs | **Independente.** Nada aqui bloqueia nem é bloqueado por `studio-agentes-crud`. |
| **D-12** | (2026-10-01, substitui a D-2 **na criação**) De quem é o método criado pelo Estúdio? | **Do tenant resolvido do chamador** (`tenant.get_resolved_tenant_id`): com cliente selecionado (`x-customer-id`), do cliente; sem cliente, do tenant MJV do token, que nenhum cliente vê. Continua só `mjv-admin`. Rota própria, `POST /squad/studio/methods` (`routes/studio_methods.py` → `escrita.criar_metodo_do_tenant`); `POST /squad/v3/methods` segue gravando no compartilhado. Criar **recusa (409)** slug que o tenant já enxerga — o dele ou o compartilhado, ativo ou arquivado: a cópia venceria o card da MJV em `scoping.resolver`, e isso é personalizar, não criar. ⚠ Leitura, edição e arquivamento ainda são `tenant_id IS NULL` (v3) — o que esta rota grava não aparece em lista nenhuma até a rota de leitura nascer. |
| **D-13** | (2026-10-02, revoga a D-12 **na criação**) O método criado pelo Estúdio não chegava ao seletor da ficha do agente | **Acervo compartilhado (`tenant_id NULL`), com ou sem cliente selecionado** — só `mjv-admin` cria. O agente é sempre compartilhado (`/squad/v3/agents`), a gravação do repertório só aceita método compartilhado (`leitura.ids_ativos`) e a INV-13 proíbe agente compartilhado → método de cliente: criado no tenant, o método nunca podia ser declarado. O `POST` ignora o `x-customer-id` e recusa (409) slug existente em **qualquer** dono. Leitura, uso e arquivar seguem pelo tenant resolvido (D-12), para os métodos de tenant já gravados. |

## Consequências que as decisões impõem, e que a spec precisa tratar

1. **D-11 ficou mais barato do que parecia.** A pergunta foi feita supondo que
   `require_mjv_admin` e `routes/_contratos.Corpo` ainda não existissem. Eles **existem**,
   entregues pela T6 de `studio-dossies-crud`, que está na árvore de trabalho e não
   commitada. Esta entrega **consome** os dois e não cria nenhum: o "quem chegar primeiro
   cria" já foi resolvido pelos dossiês.

2. **D-6 muda o significado de `created_by IS NULL` para método.** Em dossiê, a origem é
   um **cadeado**: `writer.DossierDeOutraOrigem` recusa escrita no que veio do ingestor,
   porque o ingestor continua escrevendo `dossier` e sobrescreveria o painel em silêncio.
   Aqui o ingestor **sai**, então não há disputa e não há cadeado: `origin` vira
   informação de procedência, e o painel edita os 43 do corpus livremente. Uma cópia do
   `DossierDeOutraOrigem` para método seria proteção contra um risco que D-6 removeu.

3. **D-3 é o que torna esta entrega maior que a de dossiês na camada do front.** O corpo
   não é um campo a mais: `method-card.ts` hoje **fabrica** o `.md` (`methodCard()`) e o
   relê (`lerMethodCard()`). Com o card real, os dois passam a serializar e parsear um
   documento que tem corpo, `sources` e `visual-artifact` no frontmatter — e o
   round-trip de D-5 acontece dentro deles, não em volta.

4. **D-8 introduz a única coluna desta entrega sem par no corpus.** `generates` não existe
   em `corpus.entities.MethodDoc`, não existe em card nenhum de
   `crew_data/library/knowledge/methods/` e não tem tabela de módulo à qual apontar. A
   coluna é `TEXT[]` sem FK por falta de destino, não por escolha de modelagem — e isso
   precisa estar escrito na migration, ou o próximo leitor vai tentar "corrigir".

5. **D-2 + D-10 tiram um gesto de quem hoje o tem.** Qualquer autor do Estúdio cadastra
   método pela ficha do agente hoje (`ComposeView:1168`). Depois desta entrega, só
   `mjv-admin`. É perda deliberada de alcance, não regressão.
