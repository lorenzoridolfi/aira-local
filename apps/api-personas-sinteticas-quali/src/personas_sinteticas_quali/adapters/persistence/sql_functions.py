"""DDL de objetos de banco não-tabela (funções) do schema `personas`.

Fonte única da função `f_resultado_entrevista` — usada pela migration `l2f3a4b5c6d7`
(estado versionado) E pelo harness de teste (`conftest`, que monta o schema via
`metadata.create_all` e precisa da função para `resultados_entrevista`). Como é
`CREATE OR REPLACE` (objeto substituível, sem dados), manter uma fonte única evita
drift entre migration e testes.
"""

# "View com argumento" no Postgres = FUNÇÃO (view comum não recebe parâmetro).
# Retorna TODO o resultado da pesquisa num único JSONB (1 round-trip):
#   entrevista, respostas (ordenadas, com persona_nome via LEFT JOIN), personas
#   DISTINTAS (dados 1×), sinteses, sinteses_perguntas, sintese_geral.
# Colunas texto-JSON (dados/citacoes/payload/roteiro) voltam como string JSON e são
# parseadas na aplicação (mesma semântica de `safe_json_load`).
F_RESULTADO_ENTREVISTA = r"""
CREATE OR REPLACE FUNCTION personas.f_resultado_entrevista(p_entrevista_id varchar)
RETURNS jsonb
LANGUAGE sql
STABLE
AS $func$
    SELECT jsonb_build_object(
        'entrevista', (
            SELECT to_jsonb(e)
            FROM personas.entrevistas e
            WHERE e.id = p_entrevista_id AND e.deletado_em IS NULL
        ),
        'respostas', COALESCE((
            SELECT jsonb_agg(t ORDER BY COALESCE(t.persona_nome, ''), COALESCE(t.criado_em, ''))
            FROM (
                SELECT r.persona_id, r.bloco, r.pergunta, r.resposta, r.criado_em,
                       p.nome AS persona_nome
                FROM personas.respostas_entrevista r
                LEFT JOIN personas.personas p ON p.id = r.persona_id
                WHERE r.entrevista_id = p_entrevista_id
            ) t
        ), '[]'::jsonb),
        'personas', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'dados', p.dados))
            FROM personas.personas p
            WHERE p.id IN (
                SELECT DISTINCT r.persona_id
                FROM personas.respostas_entrevista r
                WHERE r.entrevista_id = p_entrevista_id AND r.persona_id IS NOT NULL
            )
        ), '[]'::jsonb),
        'sinteses', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'bloco', s.bloco, 'sintese', s.sintese, 'citacoes', s.citacoes))
            FROM personas.sinteses_entrevista s
            WHERE s.entrevista_id = p_entrevista_id
        ), '[]'::jsonb),
        'sinteses_perguntas', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'bloco', sp.bloco, 'pergunta', sp.pergunta, 'sintese', sp.sintese)
                ORDER BY sp.bloco, sp.criado_em)
            FROM personas.sinteses_perguntas sp
            WHERE sp.entrevista_id = p_entrevista_id
        ), '[]'::jsonb),
        'sintese_geral', (
            SELECT sg.payload
            FROM personas.sinteses_gerais_entrevista sg
            WHERE sg.entrevista_id = p_entrevista_id
            LIMIT 1
        )
    );
$func$;
"""

F_RESULTADO_ENTREVISTA_DROP = (
    "DROP FUNCTION IF EXISTS personas.f_resultado_entrevista(varchar)"
)
