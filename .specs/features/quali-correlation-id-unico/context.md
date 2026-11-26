# Context — decisões do usuário (discuss)

Registrado em 2026-08-26. Estas decisões resolvem as áreas cinzentas levantadas ao detalhar a
abordagem e estão referenciadas na `spec.md` como D-01 a D-04.

Esta feature **reverte conscientemente a D-02** de `.specs/features/llm-usage-cobertura-total/context.md`.
A D-02 original resolvia o problema com dois `correlation_id` ligados por uma coluna de ponte
(`entrevistas.setup_correlation_id`). Um teste manual em 2026-08-26 confirmou o efeito prático:
`quali_questionnaire` cai num `correlation_id` diferente das outras quatro etapas, e toda pergunta
de auditoria exige um join. A reversão é o objetivo, não um efeito colateral.

---

## D-01 — quem cunha o id da pesquisa

**Pergunta**: o front gera o id (como já faz com o `setup_id`) ou o backend cunha e devolve?

**Decisão**: **o backend cunha**, via endpoint novo no início do setup.

**Por quê**: `entrevistas.id` é PK (`models.py:103`, `String(36)`). Um id vindo do cliente pode
colidir com entrevista existente — inclusive de outro tenant — e virar `500` na `INSERT`. Cunhar
no servidor permite amarrar o id ao tenant que o pediu e concentra a normalização num lugar só,
eliminando a assimetria de validação atual (`questionarios.py:31-35` valida UUID e cai em
fallback; `entrevista_service.py:626` grava a string crua).

**Custo aceito**: um round trip a mais no início do setup.

**Alternativa descartada**: front gera com `crypto.randomUUID()` — mudança menor (a infra do
front já existe em `setup-session.ts`), mas deixa o id da PK sob controle do cliente.

---

## D-02 — granularidade do id

**Pergunta**: um id por sessão de setup, ou um por grupo?

**Decisão**: **um id por grupo**.

**Por quê**: `/questionarios/gerar` já é chamado uma vez por grupo
(`use-criar-questionario.ts:40-49`, um `objectives.map`), e cada pesquisa é de um grupo só
(`QualiFormsView.tsx:120`, `scope: group.id`). Um id por grupo alinha a emissão com a unidade
real de trabalho: o custo do roteiro do grupo B fica na pesquisa do grupo B.

Isso **corrige um vínculo hoje quebrado**: `useCriarQuestionario` gera roteiro para todos os
grupos sob um `setup_id` só, mas `use-iniciar-pesquisa.ts:118` chama `resetSetupId()` no `finally`.
A segunda pesquisa (outro grupo) recebe um `setup_id` novo, sem nenhum evento `quali_questionnaire`
embaixo — `setup_correlation_id` aponta para o vazio.

**Custo aceito**: o front passa a guardar um `Map<grupoId, pesquisaId>` em vez de um singleton, e
o reset deixa de ser global (RN-016).

**Alternativa descartada**: um id por sessão de setup — mais simples no front, mas com 3 grupos o
custo dos 3 roteiros ficaria atribuído à primeira pesquisa iniciada.

---

## D-03 — validação do id na volta

**Pergunta**: cunhar e devolver basta? Sem registro, o cliente ainda pode mandar qualquer UUID
no `/entrevistas/v2/gerar`.

**Decisão**: **registrar em Redis**, e validar na adoção.

> Revisado em 2026-08-27: o TTL deixou de ser o mecanismo de fim de vida da chave, e a adoção
> deixou de consumi-la. Ver **D-05**.

**Por quê**: sem registro, D-01 não entrega nada — o id continua efetivamente vindo do cliente.
Com `pesquisa_setup:{id} → tenant_id` e TTL, o `/v2/gerar` recusa id não registrado ou de outro
tenant. Redis já é dependência da app (`adapters/messaging/redis_provider.py`, singleton com
`lru_cache`) e o padrão de chave com TTL já existe nos tickets SSE
(`sse_ticket_ttl_seconds`, `gerar_direto_ticket_ttl_seconds`).

**Custo aceito**: uma chave nova por grupo por sessão de setup, e um caminho de degradação a
definir quando o Redis falha (resolvido em D-04).

**Alternativa descartada**: validar só formato UUID + PK inexistente + tenant do JWT — sem estado
novo, cobre o caso comum, mas aceita UUID arbitrário do cliente.

---

## D-04 — destino da coluna `setup_correlation_id`

**Pergunta**: remover via migration, manter nullable deprecada, ou popular com o próprio id?

**Decisão**: **remover via migration, na mesma entrega**.

**Por quê**: com um `correlation_id` único a coluna não tem função, e schema com coluna morta
convida a alguém reintroduzir o join antigo.

**Custo aceito, registrado explicitamente**: as pesquisas **já criadas** com o vínculo antigo
perdem a auditoria do custo de setup. Não há migração possível para o modelo novo — o
`correlation_id` dos eventos `quali_questionnaire` antigos é o `setup_id`, e nada no ledger o liga
ao `entrevista_id` depois que a coluna sai. O `downgrade` recria a coluna, mas **não** os dados.

**Mitigações aplicadas na spec** (não estavam na pergunta; foram acrescentadas ao decidir):

1. Exportar os pares antes do drop (RN-011) — passo operacional obrigatório da task da migration.
2. Sequenciar a migration **por último**, depois de o front estar em produção (Phase 4 do
   `tasks.md`). Rodá-la antes abriria uma janela em que nem a coluna nem o id unificado existem,
   e nessa janela o custo de setup seria irrecuperável.

**Alternativa descartada**: manter nullable deprecada — risco zero de perda, ao custo de uma
coluna morta no schema e de duas formas de auditar coexistindo.

---

## D-05 — fim de vida da chave de setup

Registrado em 2026-08-27, revisando o TTL de 2 h decidido em D-03 (RN-002).

**Pergunta**: o vínculo entre setup e pesquisa deve expirar por tempo?

**Decisão**: **não**. A chave vive até a pesquisa terminar e é apagada lá. O TTL passa a **7 dias**
e vale só como rede de segurança.

**Ciclo de vida resultante**:

| Momento | Operação | Valor da chave |
| --- | --- | --- |
| `POST /pesquisas/setup` | `SET pesquisa_setup:{id} {tenant} EX 604800` | `tenant_id` |
| `/questionarios/gerar` (xN) | — (não lê Redis, RN-006) | `tenant_id` |
| início da pesquisa | CAS `tenant_id` → `adotado:{tenant_id}`, TTL renovado | `adotado:{tenant_id}` |
| fim da síntese geral | `DEL` (RN-020) | — |
| descarte da review, id nunca adotado | `DELETE /pesquisas/setup/{id}` (RN-022) | — |
| nenhum dos dois chega | expira em 7 dias | — |

**Por quê**: 2 h é um prazo arbitrário contra um comportamento que não é temporal. Um setup pode
ficar aberto de um dia para o outro, e perder o vínculo por isso é perder auditoria **sem que nada
tenha dado errado** — justamente o problema que esta feature existe para resolver. Encerrar no
evento real (a pesquisa acabou; o usuário descartou) mede a coisa certa.

**Consequência sobre D-03**: a adoção deixa de ser `GETDEL`. Como a chave precisa sobreviver ao
início da pesquisa, o uso único passa a ser garantido por um compare-and-set atômico que a marca
como `adotado:` (RN-010) — mesma garantia contra dois inícios concorrentes, mesma atomicidade,
sem apagar.

**Custo aceito**:

1. Um endpoint a mais (`DELETE`) e um ponto de escrita a mais no Redis (o `finally` dos streams
   que fecham a síntese).
2. Depois de adotada, a chave existe sem que nada a leia — nessa fase seu único papel é ser a
   marca de reivindicação do id. É o preço de mover o fim de vida para o fim da pesquisa.
3. Uma pesquisa que morre de forma anômala (processo derrubado antes do `finally`) deixa a chave
   órfã até os 7 dias. Inofensivo: nada a consulta depois da adoção.

**Alternativa descartada**: TTL zero absoluto, sem rede de segurança. Qualquer `DELETE` perdido
viraria chave imortal, e o ganho sobre 7 dias é nulo — ninguém retoma um setup de uma semana
atrás.
