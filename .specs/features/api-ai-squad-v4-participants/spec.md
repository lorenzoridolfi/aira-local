# api-ai-squad-v4 — `GET /squad/v1/participants` (porta do `api-ai-squad`)

Origem: `apps/api-ai-squad/src/v3/routes/participants.py` + `src/ai_crew/participantes.py` +
view `ai_crew.v_participants` (migration `c5e8a1f4d7b2`) + `v3/schemas.py` (Participante).
O front do Estúdio chama `GET /squad/v1/participants` (galeria da aba Agentes).

## Requisitos
- PART-01: `GET /squad/v1/participants?kind=agent|persona` (opcional) → `{items:[...]}` no formato
  exato da v3: agente `{kind:"agent", ref:"agent:<id>", slug, archetype, name, description,
  avatar_url, group:{id:null,label,description:null}|null, tags (=traits), tenant_id}`; persona
  `{kind:"persona", ref:"persona:<uuid>", id, name, description:null, avatar_url:null,
  group:{id,label,description}, demographics:{idade:int|null,genero,profissao,cidade},
  tags:["<idade> anos", profissao, cidade] (só os não vazios), tenant_id}`. `kind` inválido → 422.
- PART-02 Escopo: `mjv-admin` sem `x-customer-id` → "tudo" (agentes de todos os tenants e
  compartilhados + todas as personas). Senão tenant T do principal (para mjv-admin = header):
  agentes compartilhados + de T (mesmo slug: o de T vence, DISTINCT ON slug) e personas de T.
  Autenticado com `runs:read`; 401 sem token.
- PART-03 Só colunas de card: nunca `persona`/`model` do agente nem `dados`/`prompt_simulacao`.
- PART-04 Versão vigente do agente = publicada corrente, senão maior `version`; agente
  arquivado fora. Persona: tenant = do GRUPO (`grupos_persona.tenant_id`); sem grupo, fora.
  `dados` text → jsonb só se `pg_input_is_valid`; demografia por COALESCE dos caminhos da view.
  `idade` vira int só se o texto for inteiro de 1–3 dígitos.
- PART-05 Ordem: alfabética com agentes e personas intercalados — `lower(name)` sob a collation ICU explícita `und-x-icu` (= `Intl.Collator` do front), `ref` desempata (AD-14 do v4; antes: agentes antes de personas).

## Design
Sem depender da view (AD-7: o v4 não cria objetos fora de `orch_*`): o SQL da view vira a
consulta do adaptador do v4, sobre as tabelas-base `ai_crew.expert/expert_version` e
`personas.personas/grupos_persona`. Regras de apresentação (ref, tags, idade, ordem,
precedência) no domínio, testáveis sem banco.

## Aceite
Testes unitários das regras e do caso de uso; e2e da rota com dublês de `personas.*` no
banco de teste; rodar só os testes novos/alterados + ruff/mypy/lint-imports.
