# `suggest-experts` com o prompt de composição do mock — Specification

**Escopo:** Medium (3 arquivos de produção + testes). Decisões em [`context.md`](context.md).

## Problem Statement

`POST /squad/studio/squads/{slug}/suggest-experts` pede à LLM quem senta em cada papel com
um prompt curto e genérico ("escolha um agente por papel"). O mock (`studio_compose.py`,
handoff 10) já escreveu o prompt que a equipe validou: a **decisão** filtra os assentos, o
**contexto** escolhe o domínio (agente de setor errado não entra por ter nome parecido) e a
**lacuna** é declarada em vez de preenchida. Hoje a rota também só manda decisão e contexto,
e deixa de fora objetivo e verdade, que o banco já guarda.

## Goals

- [ ] A rota usa as regras de escolha e o formato de acervo do `studio_compose`, sobre os dados do banco.
- [ ] A LLM recebe o bloco 1 inteiro (decisão, objetivo, verdade, contexto, descrição) e TODOS os agentes.
- [ ] Papel sem agente vira lacuna explícita (`gaps`) em vez de sumir.
- [ ] O contrato atual (`suggestions`) segue compatível: o front não muda.

## Out of Scope

| Feature | Reason |
|---|---|
| Fases, entregável, módulos, templates, primitivas, `baseado_em` | D-1: só o elenco (decisão de 23/09 + D-1 do sync 24/09) |
| `POST /squad/studio/propose` | D-1 do sync 24/09 |
| Ler o acervo do disco (`load_corpus`) | D-1: fonte é o banco `ai_crew` |
| Exibir `gaps` na tela do Estúdio | D-3: campo aditivo, a tela fica para outra entrega |
| `require_mjv` | D-4 |
| Dossiê de outro tenant no elenco | D-5: a regra liberada é a do agente |

---

## User Stories

### P1: Elenco escolhido pelas regras do mock ⭐ MVP

**User Story**: Como autor de squad no Estúdio, quero que a sugestão escolha agentes que
mudam a decisão, no domínio do meu contexto, para podar menos.

**Acceptance Criteria** (SES = studio-experts-suggest):

1. **SES-01** WHEN a rota monta o prompt THEN o *system* SHALL conter as regras do `SYSTEM`
   do mock adaptadas ao elenco: a decisão manda; o contexto escolhe o domínio; só slugs do
   acervo; lacuna em `novo`; `motivo` de uma frase em PT-BR; ninguém em dois papéis.
2. **SES-02** WHEN o squad tem `objective_decision`, `objective_goal`, `objective_truth`,
   `context` e `description` THEN o prompt do usuário SHALL trazer cada um com o rótulo do
   mock ("Decisão que o squad ajuda a tomar", "Objetivo maior", "O que precisa ser verdade
   ao final", "Contexto…", "Descrição do squad"), omitindo os vazios.
3. **SES-03** WHEN o prompt lista agentes THEN SHALL ser uma linha por agente
   (`slug — nome [arquétipo]: descrição · tensões`), com a descrição cortada por `_linha`
   (220 chars), e SHALL NOT conter `persona` nem `model`.
4. **SES-04** WHEN o prompt lista papéis THEN SHALL trazer `role_id`, arquétipo e `hint` de
   cada `squad_role`, na ordem do `ordinal`.

### P1: Acervo completo, sem recorte por tenant ⭐ MVP

5. **SES-05** WHEN a rota lê os agentes THEN SHALL incluir os compartilhados e os de
   **todos** os tenants (D-2).
6. **SES-06** WHEN o mesmo slug existe em mais de um dono THEN o prompt SHALL ter uma linha
   só: do tenant da requisição > compartilhado > outro tenant (desempate por `tenant_id`).
7. **SES-07** WHEN não há nenhum agente no banco THEN SHALL responder 502 sem chamar a LLM.

### P1: Validação no molde do `validar` do mock ⭐ MVP

8. **SES-08** WHEN a LLM indica agente do acervo para papel do processo THEN a sugestão
   SHALL ter `roleId`, `slug` e `name` lidos do **banco** e `motivo` do modelo.
9. **SES-09** WHEN a LLM indica slug fora do acervo, ou um agente que já ocupa outro papel,
   THEN o papel SHALL virar lacuna (como no mock: "agente desconhecido vira lacuna"), com
   `nome`/`descricao` do `novo` se veio, ou o `hint`/`role_id` do papel.
10. **SES-10** WHEN a LLM devolve `agente` nulo com `novo` THEN o papel SHALL ir para `gaps`.
11. **SES-11** WHEN a LLM cita papel que o processo não tem, ou repete um papel THEN a
    escolha SHALL ser descartada (vale a primeira).
12. **SES-12** WHEN um papel do processo não aparece em escolha nenhuma THEN SHALL NOT entrar
    em `gaps` (a LLM não declarou lacuna, e o autor vê o assento vazio na tela).

### P1: Contrato e bordas ⭐ MVP

13. **SES-13** WHEN há sugestões THEN a resposta SHALL ser
    `{suggestions: [{roleId, slug, name, motivo}], gaps: [{roleId, nome, descricao, motivo}]}`,
    com `extra="forbid"` e sem nenhum campo de provider, modelo ou endpoint.
14. **SES-14** WHEN `suggestions` e `gaps` saem ambos vazios THEN SHALL responder 502
    ("nenhum agente do acervo serviu…"). WHEN só `gaps` tem itens THEN SHALL responder 200.
15. **SES-15** As bordas atuais SHALL continuar: 401 sem identidade · 404 squad que o cliente
    não enxerga (o SQUAD continua recortado por tenant) · 422 squad sem papéis · 502 LLM fora
    com mensagem opaca · 503 banco fora · evento de custo `squad_studio_experts` publicado
    com o `medindo()` dentro do callable do threadpool.

---

## Onde muda (inline design, Medium)

| Arquivo | Mudança |
|---|---|
| `src/studio_compose.py` **(novo)** | Porte do mock restrito ao elenco: `Entrada`, `SYSTEM` (regras de elenco), `_linha`, `texto_dos_agentes`, `prompt_do_usuario`, modelos da resposta da LLM (`EscolhaModel{role_id, agente, novo, motivo}`) e `validar` → `(sugestoes, lacunas)`. Sem import de `corpus.graph`, porque os dados chegam por dataclasses lidas do banco. |
| `src/ai_crew/scoping.py` | `experts_do_acervo(conn, schema, tenant_id)`: todos os experts com a ordem de desempate da SES-06. `experts_visiveis` fica (tem testes e é o recorte certo para outros usos). |
| `src/routes/studio.py` | `_ler_alvo` passa a ler `objective_goal`/`objective_truth` e a usar `experts_do_acervo`; `_prompt_do_sistema`/`_prompt_do_usuario`/`_validar`/`_EscolhasDaLlm` saem e dão lugar ao `studio_compose`; `RespostaDaSugestao` ganha `gaps: list[LacunaSugerida] = []`. |
| `tests/test_studio_compose.py` **(novo)** | Unit, sem banco: prompt (SES-01..04) e `validar` (SES-08..12). |
| `tests/test_pg_routes_studio_experts.py` | `test_o_agente_de_outro_cliente_nao_entra_no_prompt` **inverte** (SES-05); casos de `gaps`, de slug alucinado virando lacuna e de 200 só com lacunas (SES-09/10/14). |
| `tests/test_pg_ai_crew_scoping.py` | `experts_do_acervo` e `resolver_para_elenco`: todos os tenants e o desempate (SES-05/06). |
| `src/ai_crew/writer.py` | `_ref` resolve `expert` com `scoping.resolver_para_elenco` (SES-16/17); dossiê segue no `resolver`. |
| `src/ai_crew/validators.py` | INV-13, ramo `squad_expert`: só squad compartilhado → agente de cliente é violação (SES-18). |
| `tests/test_pg_ai_crew_gravar_squad.py`, `tests/test_pg_ai_crew_posse.py` | Os dois testes que provavam a recusa **invertem**; slug inexistente segue 422. |

**Tarefas implícitas:** T1 posse (`scoping.resolver_para_elenco`, writer, INV-13 + testes) → T2 `studio_compose.py` + unit →
T3 `scoping.experts_do_acervo` + rota + testes pg → T4 gate (`ruff` + `pytest` default + `-m pg` dos arquivos tocados). Um commit por T1 e por T2+T3.

**Gate:** baseline do default = 2 falhas conhecidas; do `-m pg` = 59 pré-existentes. Comparar por
nome de teste, não por contagem.

---

### P1: Agente de qualquer tenant senta em squad de qualquer tenant ⭐ MVP (D-5)

16. **SES-16** WHEN o `PUT /studio/squads/{slug}` traz um membro cujo agente pertence a OUTRO
    tenant THEN a gravação SHALL aceitar (não é mais 422), resolvendo o slug com a mesma ordem
    da SES-06 (do tenant > compartilhado > outro tenant).
17. **SES-17** WHEN o slug do agente não existe em dono nenhum THEN SHALL continuar 422
    (`ReferenciaDesconhecida`), desfazendo a gravação inteira.
18. **SES-18** WHEN `validators.check` roda THEN a INV-13 SHALL NOT acusar squad de um cliente
    sentando agente de outro cliente, e SHALL continuar acusando squad COMPARTILHADO
    (`tenant_id IS NULL`) sentando agente de cliente.
19. **SES-19** Dossiê do membro (`dossier_slug`) SHALL continuar recortado por tenant.

## Success Criteria

- [ ] SES-01..19 cobertos por teste nomeado (unit em `test_studio_compose.py`, pg em `test_pg_routes_studio_experts.py`)
- [ ] `apps/web` sem nenhuma mudança, e `studio-api.test.ts` verde
