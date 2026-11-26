# Decisões — `suggest-experts` com o prompt do `studio_compose` do mock

Origem de todas: usuário, 24/09/2026 (respostas ao discuss).

Fonte portada: `aira-squad-mock/docs/handoff-backend/10-proposta-do-estudio/studio_compose.py`
(+ `10-proposta-do-estudio.md`). Alvo: `apps/api-ai-squad/src/routes/studio.py::sugerir_experts`.

## D-1 — Só o elenco; os dados vêm do banco

Entra do mock o que diz respeito a **quem senta à mesa**: as regras do `SYSTEM` (a decisão
manda, o contexto escolhe o domínio, só slugs do acervo, lacuna declarada em `novo`,
`motivo` de uma frase), a `Entrada` completa do bloco 1 e o formato "uma linha por peça"
(`_linha`, `texto_do_acervo`) aplicado aos agentes.

**Fica de fora:** fases, entregável, módulos, templates, primitivas e `baseado_em`. Isso
mantém a decisão de 23/09 ("a LLM sugere só o elenco") e a D-1 do sync de 24/09 (o
`/studio/propose` do mock não entra). O corpus da Plataforma também não tem `gera`, `modulos`,
`_MODOS_DA_PRIMITIVA` nem `layout_modulos`, então portar essa parte exigiria outra feature.

**Os dados vêm do banco `ai_crew`, e não do disco (`load_corpus`) como no mock.** O squad,
os papéis e a cadeia de objetivo saem de `squad_version`/`squad_role`, e os agentes de
`expert`/`expert_version`.

## D-2 — TODOS os agentes vão ao prompt, sem recorte por tenant

A LLM vê o acervo inteiro de `ai_crew.expert`: compartilhados e de **todos** os clientes.
Isso substitui `scoping.experts_visiveis` na rota.

**Slug repetido entre donos** fica com uma linha só, nesta ordem: do tenant da requisição,
depois compartilhado, depois o de outro tenant (desempate por `tenant_id`). A razão é a mesma
do `DISTINCT ON` atual: duas linhas com o mesmo slug fazem a LLM escolher "uma delas" sem
critério.

A consequência para a gravação foi resolvida pela D-5.

## D-3 — Lacuna volta em `gaps`, campo aditivo

Papel sem agente que sirva volta em `gaps: [{roleId, nome, descricao, motivo}]`, como na
regra 3 do mock. É um campo novo e opcional na resposta (default `[]`), então o front atual
ignora e continua funcionando. **Mostrar a lacuna na tela não entra nesta entrega.**

## D-4 — Sem gate MJV no backend

A rota continua com identidade e tenant (`get_resolved_tenant_id`, `get_current_user_id`),
como o `PUT` irmão. O `require_mjv` do mock não existe na Plataforma e não será criado aqui.

## D-5 — Agente pode sentar em squad de qualquer tenant

**Origem:** usuário, 24/09/2026, em resposta à Q-1: *"Remova a regra de que o agente escolhido
for de outro tenant ocorra 422. Um agente pode ser utilizado em squad de um ou mais tenants."*

Onde a regra morava, e o que muda:

| Onde | Antes | Depois |
|---|---|---|
| `writer._ref` (`writer.py:566`) | `scoping.resolver`: só do tenant ou compartilhado. Qualquer outro → 422 | para `expert`, `scoping.resolver_para_elenco`: qualquer dono, na ordem do tenant > compartilhado > outro tenant. Slug inexistente segue 422 |
| INV-13, ramo `squad_expert` (`validators.py`) | acusava qualquer cruzamento de dono | acusa só squad **compartilhado** sentando agente de cliente |

**O que NÃO muda, e por quê:**
- **Dossiê** (`dossier_slug` do membro) segue recortado: a frase do usuário é sobre agente.
- **Squad compartilhado → agente de cliente** segue violação. O acervo da MJV (vem do
  ingestor, nunca do painel, que sempre carimba o tenant do token) passaria a depender do
  conteúdo de um cliente e a mostrá-lo a todos. Isso não cabe na frase "squad de um ou mais
  tenants".
- As arestas `squad_method`, `expert_method` e `expert_dossier` da INV-13 ficam como estão.
