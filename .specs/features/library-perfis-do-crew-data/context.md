# Perfis da biblioteca vindos do crew_data — Decisões do usuário

Registradas na abertura da spec (2026-07-31). Cada uma resolve uma área cinzenta que
mudaria materialmente o trabalho.

---

## D-1 — A página de Perfis lista **só os 22 agentes do `crew_data`**

**Alternativas descartadas:** mesclar os 22 com os 31 experts inventados do seed (a lista
continuaria misturando corpus real com ficção de vitrine); ou substituir *e* limpar os
squads "preview" que dependem dos inventados (escopo maior).

**Consequência aceita:** os 31 experts que existem só em `src/catalog_seed.py` deixam de
aparecer na aba **Perfis**. Eles continuam existindo no catálogo (`GET
/squad/catalog/experts`), que segue alimentando a aba **Times**, o Canvas e a Triagem —
esta spec **não** mexe nesse endpoint. Sem isso, os 12 squads "preview" da vitrine
perderiam os membros em silêncio (o `expertsOf` do provider filtra membros não resolvidos)
e o Canvas perderia o dono do entregável em sessões antigas.

**Verificado:** os 6 manifestos de `data/squads/*.yaml` (os squads *live*) referenciam
**apenas** agentes que estão entre os 22. O caminho de execução real não depende de nenhum
dos 31.

## D-2 — Backend lê pela porta `corpus_source`, em rota nova

**Alternativas descartadas:** re-semear a tabela `crew.experts` a partir do `crew_data/`
(criaria uma terceira cópia dos mesmos dados, fadada a sair de sincronia com o corpus que o
motor lê); front lendo os `.md` direto (o front não alcança o filesystem do `api-ai-squad`
em nenhum ambiente — só via gateway).

**Consequência:** a leitura respeita `CREW_CORPUS_SOURCE=db|files` de graça, porque a porta
já é quem decide a origem. Editar um `.md` em `crew_data/` com `CREW_CORPUS_SOURCE=files`
passa a refletir na página sem ingestão.

## D-3 — Campos de vitrine vêm do seed, mesclados por slug

O `crew_data` não tem `role`, `traits`, `group`, `sexo`, `idade`, `tone` nem `avatarUrl`.
O corpus manda em `id`, `name`, `description`, `archetype`, `kind` e `skills`; a tabela
`crew.experts` continua fornecendo os campos de apresentação **onde o slug bate**.

**Alternativas descartadas:** expor só o que o corpus tem (perderia os avatares oficiais e
o agrupamento por área nos 17 que já os têm); derivar tudo por hash do slug (jogaria fora
curadoria que já existe).

**Consequência aceita:** 5 dos 22 agentes não existem no seed — `cliente-usuario`,
`diretor-financeiro`, `lider-de-operacoes`, `parceiro-comercial` e `regulador-compliance`.
Eles caem no avatar DiceBear (o fallback já existe) e ficam sem `role`, `traits` e `group`.
Nenhum dos cinco tem `.webp` em `apps/web/public/assets/experts-aira-squad/`.

## D-4 — Habilidade = método vinculado do corpus

`crew_agent_methods` → `crew_methods`. É a lista que o motor de fato usa: o
`design-thinker` passa de 3 skills curadas para os 11 métodos reais. O `purpose` do
vínculo (a coluna "Para que serve" da tabela do agente) vira a `description` da skill.

**Alternativa descartada:** manter as skills do seed (a página continuaria mentindo sobre o
que o agente faz).

**Consequência:** precisa de um mapa `método → SkillIconKey`. **36 dos 42** métodos
vinculados já têm ícone atribuído em `catalog_seed.py` e são reaproveitados; só **6**
precisam de mapeamento novo: `affinity-diagram`, `backcasting`,
`balancing-feedback-loop`, `design-fiction`, `experience-map`, `sensorial-brainstorming`.

---

## Restrição herdada (não é decisão — é regra do projeto)

`crew_agents.model` e `crew_agents.persona` **nunca** podem ser serializados para o
cliente. `/squad/*` é publicado pelo ALB sem passar pelo gateway e sem middleware de auth
(regra prio 10). O aviso está no `models.py`, no rodapé de `routes/squads.py` e coberto por
`tests/test_nao_vaza_llm.py`. Rota nova sobre `crew_agents` é exatamente o cenário que
aquele teste vigia.
