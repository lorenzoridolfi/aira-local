"""ai_crew: view `v_participants` — agentes e personas numa lista só

A lista de participantes do Squad Studio (`GET /squad/v3/participants`) junta dois acervos que
moram em schemas diferentes do MESMO banco: os agentes do `ai_crew` e as personas sintéticas do
`personas`. Esta view é a projeção comum dos dois — mesmas colunas, uma coluna `kind` que diz
de qual acervo a linha veio. Spec, decisões e riscos em
`.specs/features/squad-studio-participants/` (D-2, R-1, R-2).

**A view não sabe de tenant.** Ela não recebe parâmetro: expõe o `tenant_id` de cada linha e
quem decide o recorte é `ai_crew/participantes.listar`, porque o recorte depende de quem chama
(D-3). A precedência "o do tenant vence o compartilhado de mesmo slug" também fica lá.

**Só colunas de card.** `model`, `persona` (o system prompt do agente), `dados` e
`prompt_simulacao` (o da persona) NÃO entram. É a regra de `ai_crew/leitura.py` levada um
passo antes: não é filtrar depois, é a coluna não existir na view.

**A versão vigente** é a MESMA ordenação de `leitura.vigente()` — a publicada corrente, senão a
de maior `version` —, escrita literalmente aqui porque migration não importa código do app
(o código muda; a migration aplicada não). O teste de paridade da rota (R-6) é quem pega uma
divergência entre as duas.

**O tenant da persona é o do GRUPO** (`grupos_persona.tenant_id`), não o de
`personas.tenant_id`, que tem default de dev (D-4). E o `JOIN` com o grupo é interno: persona
sem `grupo_id` não aparece em escopo nenhum.

**`dados` é `text`, não `jsonb`.** Um `::jsonb` direto sobre UMA linha inválida derrubaria a
consulta inteira. `pg_input_is_valid` (Postgres 16+) transforma a linha inválida em demografia
nula. Os caminhos do `COALESCE` são os de `resumo_fields`
(`api-personas-sinteticas-quali/.../domain/persona_dados.py:163`), com uma diferença aceita
(R-4): lá se escolhe o BLOCO inteiro, aqui cai-se campo a campo.

⚠ ACOPLAMENTO COM OUTRO SERVIÇO (R-2). A view lê, de `personas.*`, estas colunas:

    personas.personas:        id, nome, dados, grupo_id
    personas.grupos_persona:  id, label, description, tenant_id

O Postgres registra essa dependência: uma migration do `api-personas-sinteticas-quali` que
altere o tipo ou apague uma delas — ou apague a tabela — FALHA com
`cannot ... because other objects depend on it`. Procedimento, nessa ordem:

  1. aqui: `alembic downgrade b4d7f2e6c318` (este `downgrade()` remove a view e deixa o
     `alembic_version` coerente — um `DROP VIEW` à mão NÃO serve, o Alembic continuaria
     achando a migration aplicada e o `upgrade` não a recriaria);
  2. no personas: a migration dele;
  3. aqui: `alembic upgrade head`, com esta view ajustada se alguma coluna mudou.

Um `DROP SCHEMA personas CASCADE` rodado à mão, fora do Alembic, apaga esta view SEM aviso.

⚠ ORDEM DE MIGRATION (R-1): o schema `personas` precisa existir ANTES deste `upgrade`. Nos
ambientes, o personas migra no `entrypoint.sh` a cada boot. Na suíte `-m pg`, o
`conftest.prepared_db` cria dublês de `personas.*` antes do `upgrade head`.

Revision ID: c5e8a1f4d7b2
Revises: b4d7f2e6c318
"""

import os
from typing import Sequence, Union

from alembic import op

revision: str = "c5e8a1f4d7b2"
down_revision: Union[str, Sequence[str], None] = "b4d7f2e6c318"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SCHEMA = (os.environ.get("AI_CREW_DB_SCHEMA") or "").strip()
if not _SCHEMA:
    raise RuntimeError(
        "AI_CREW_DB_SCHEMA não definida: esta migration não assume um schema (o banco é "
        "compartilhado com o `crew` deste serviço, o `ai_squad` do legado e o `personas`)."
    )

#: Literal, e não configurável: é o nome fixo no Alembic do personas (`alembic/env.py`).
_PERSONAS = "personas"

#: Um caminho do JSON por fonte, na ordem de `resumo_fields`. `#>>` devolve texto; a
#: conversão de `idade` para número é do Python (`participantes.listar`).
_DEMO = "j.d #> '{identidade_completa,identity_core,demographics}'"


def upgrade() -> None:
    S, P = _SCHEMA, _PERSONAS
    op.execute(
        f"""
        CREATE OR REPLACE VIEW {S}.v_participants AS
        SELECT 'agent'::text         AS kind,
               i.id::text            AS ref_id,
               i.slug                AS slug,
               v.name                AS name,
               v.description         AS description,
               v.avatar_url          AS avatar_url,
               NULL::text            AS group_id,
               v.group_label         AS group_label,
               NULL::text            AS group_description,
               v.traits              AS traits,
               v.archetype           AS archetype,
               i.tenant_id           AS tenant_id,
               NULL::text            AS idade,
               NULL::text            AS genero,
               NULL::text            AS profissao,
               NULL::text            AS cidade
          FROM {S}.expert i
          JOIN LATERAL (
                SELECT * FROM {S}.expert_version x
                 WHERE x.expert_id = i.id
                 ORDER BY (x.id = i.published_version_id) DESC, x.version DESC
                 LIMIT 1
          ) v ON true
         WHERE i.archived_at IS NULL
        UNION ALL
        SELECT 'persona'::text,
               p.id::text,
               NULL::text,
               p.nome,
               NULL::text,
               NULL::text,
               g.id::text,
               g.label,
               g.description,
               '{{}}'::text[],
               NULL::text,
               g.tenant_id::text,
               COALESCE(j.d #>> '{{demografia,idade}}',
                        {_DEMO} ->> 'idade',
                        j.d #>> '{{perfil_basico,idade}}'),
               COALESCE(j.d #>> '{{demografia,genero}}',
                        {_DEMO} ->> 'genero',
                        j.d #>> '{{perfil_basico,genero}}'),
               COALESCE(j.d #>> '{{perfil_basico,profissao}}',
                        j.d #>> '{{demografia,socioeconomico,ocupacao}}',
                        {_DEMO} #>> '{{socioeconomico,ocupacao}}'),
               COALESCE(j.d #>> '{{demografia,localizacao,cidade}}',
                        {_DEMO} #>> '{{localizacao,cidade}}',
                        j.d #>> '{{perfil_basico,cidade}}')
          FROM {P}.personas p
          JOIN {P}.grupos_persona g ON g.id = p.grupo_id
          CROSS JOIN LATERAL (
                SELECT CASE WHEN pg_input_is_valid(p.dados, 'jsonb')
                            THEN p.dados::jsonb END AS d
          ) j
        """
    )


def downgrade() -> None:
    # Só leitura: a view não guarda dado, e descer não perde nada além da própria lista.
    op.execute(f"DROP VIEW IF EXISTS {_SCHEMA}.v_participants")
