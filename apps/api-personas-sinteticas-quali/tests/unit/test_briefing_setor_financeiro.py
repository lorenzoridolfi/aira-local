"""Regressão do incidente 19/08/2026 com um briefing REAL do setor financeiro.

Os testes de T1–T3 provam cada peça isoladamente com entrada sintética. Este arquivo
faz o caminho inteiro — resposta do LLM → parse do adapter → mapper → linha do ORM —
usando o briefing de segmentação que o produto de fato recebe, com acentuação,
percentual com vírgula e lista de regiões.

O byte NUL entra como ele entrou no incidente: pela sequência de escape JSON
`\u0000` no texto gerado, que `json.loads` decodifica em um NUL real e que o
Postgres recusa em coluna `text` (`CharacterNotInRepertoireError`).
"""

import json
from types import SimpleNamespace
from typing import ClassVar

import pytest

from personas_sinteticas_quali.adapters.llm.openai_client import _parse_json_response
from personas_sinteticas_quali.adapters.persistence.mappers import (
    grupo_to_orm,
    persona_to_orm,
)
from personas_sinteticas_quali.application.persona_generation import (
    _SUBETAPAS_PERSONA,
    PersonaGenerationService,
    _gerar_nome_grupo,
)
from personas_sinteticas_quali.domain.entities import GrupoPersona, Persona

NUL = "\x00"

# Briefing real de segmentação — entrada do usuário no campo de objetivo do grupo.
BRIEFING = (
    "Este grupo representa 26,3% do total da população brasileira. São aqueles que "
    "estão sempre correndo atrás para a conta fechar. Eles são os que menos conseguem "
    "poupar e seus gastos consomem tudo o que ganham, por isso acabam usando o cartão "
    "de crédito para esticar o orçamento e conseguir pagar as contas – como o crédito "
    "tem juros mais altos, a dívida acaba se tornando uma bola de neve, difícil de "
    "controlar. Este perfil é composto sobretudo por pessoas casadas que têm um "
    "emprego formal e uma renda mais baixa, moram nas regiões Norte, Nordeste e "
    "Centro-Oeste, e são menos escolarizadas."
)

# Trechos que NÃO podem ser alterados pelo saneamento — acento, cedilha, travessão,
# percentual com vírgula e hífen composto.
TRECHOS_SENSIVEIS = [
    "26,3%",
    "população brasileira",
    "cartão de crédito",
    "orçamento",
    "–",
    "dívida",
    "difícil",
    "Norte, Nordeste e Centro-Oeste",
    "escolarizadas",
]


def _resposta_do_llm(*, com_nul: bool) -> str:
    """JSON CRU como o provider devolve. `com_nul=True` injeta o escape no texto."""
    escape = r"\u0000" if com_nul else ""
    return json.dumps(
        {
            "nome_completo": "Edson Martins",
            "grupo": "Este grupo representa 26,3%",
            "prompt_simulacao": (
                "Voce e Edson Martins, 41 anos, casado, com emprego formal e renda "
                "mais baixa, morando no Nordeste."
            ),
            "narrativa": {
                "dores": [
                    "A conta nunca fecha no fim do mes",
                    "A divida do cartao virou bola de neve",
                ]
            },
        },
        ensure_ascii=False,
    ).replace("Nordeste.", f"Nordeste.{escape}")


# --- o caminho inteiro -------------------------------------------------------

def test_briefing_real_com_nul_atravessa_o_pipeline_e_chega_limpo_ao_orm():
    bruto = _resposta_do_llm(com_nul=True)

    # 1. É JSON válido, e sem saneamento produziria um NUL real (a causa do incidente).
    assert NUL in json.loads(bruto)["prompt_simulacao"]

    # 2. O adapter saneia na saída do parse (T2/RF-01).
    dados = _parse_json_response(bruto)
    assert NUL not in dados["prompt_simulacao"]

    # 3. E a linha do ORM sai limpa.
    orm = persona_to_orm(_persona_de(dados))
    assert NUL not in orm.prompt_simulacao
    assert NUL not in orm.nome
    assert NUL not in orm.grupo
    assert NUL not in orm.dados


def _persona_de(dados: dict) -> Persona:
    return Persona(
        id="p-briefing",
        nome=dados["nome_completo"],
        grupo=dados["grupo"],
        dados=dados,
        grupo_id="2caab558-5c0b-4594-994d-3ceef033b880",
        user_id="u1",
    )


def test_mapper_defende_mesmo_quando_o_adapter_deixa_passar():
    """Defesa em profundidade (T3/RF-02), isolada do adapter.

    Aqui o dict vem de `json.loads` CRU, sem passar por `_parse_json_response` — é o
    cenário de "algo escapou de T2", ou de texto que nem veio do LLM. Sem esta
    asserção o passo 3 do teste acima seria vacuoso: o adapter já teria limpado tudo.
    """
    sujo = json.loads(_resposta_do_llm(com_nul=True))
    assert NUL in sujo["prompt_simulacao"]  # confirma que o dublê está sujo mesmo

    orm = persona_to_orm(_persona_de(sujo))
    assert NUL not in orm.prompt_simulacao
    assert orm.prompt_simulacao.endswith("morando no Nordeste.")


def test_resposta_sem_nul_do_mesmo_briefing_nao_e_alterada():
    """Controle: o caminho feliz do mesmo briefing sai byte a byte igual."""
    bruto = _resposta_do_llm(com_nul=False)
    assert _parse_json_response(bruto) == json.loads(bruto)


@pytest.mark.parametrize("trecho", TRECHOS_SENSIVEIS)
def test_saneamento_nao_toca_no_texto_do_briefing(trecho):
    """RF-03: só o NUL sai. Acento, travessão e 26,3% seguem intactos."""
    p = Persona(id="1", nome=f"x{NUL}y", grupo=BRIEFING, prompt_simulacao=BRIEFING)
    orm = persona_to_orm(p)
    assert trecho in orm.grupo
    assert trecho in orm.prompt_simulacao
    assert orm.grupo.encode("utf-8") == BRIEFING.encode("utf-8")


def test_briefing_inteiro_sobrevive_no_label_do_grupo():
    g = GrupoPersona(
        id="g1",
        label="Este grupo representa 26,3%",
        description=BRIEFING,
        tipo="quali",
        user_id="u1",
        criado_em="2026-08-19T20:26:29",
    )
    orm = grupo_to_orm(g)
    assert orm.description.encode("utf-8") == BRIEFING.encode("utf-8")
    assert orm.label == "Este grupo representa 26,3%"


# --- o briefing como instrucoes da geração -----------------------------------

def test_nome_automatico_do_grupo_derivado_do_briefing():
    """Sem label explícito, o nome sai das 4 primeiras palavras longas do objetivo."""
    assert _gerar_nome_grupo(BRIEFING) == "Este grupo representa 26,3%"


class _FakeLLM:
    model = "gpt-5.4"

    def __init__(self, n):
        self._n = n

    def is_reasoning(self):
        return False

    async def chat(self, messages, **kw):
        return "{}"

    async def structured(self, messages, response_model, **kw):
        demo = {
            "nome_completo": "P", "genero": "M", "idade": 41, "cidade": "Recife",
            "estado": "PE", "escolaridade": "Fundamental completo", "classe_social": "C2",
            "estado_civil": "Casado", "profissao": "Auxiliar", "cargo": "",
            "renda_familiar": "R$ 2.400",
        }

        def persona(i):
            d = dict(demo, nome_completo=f"P{i}")
            return SimpleNamespace(
                demografia=SimpleNamespace(model_dump=lambda d=d: dict(d)),
                narrativa=SimpleNamespace(
                    frase_axioma="a", descricao="d", ganhos=[], dores=[], necessidades=[]
                ),
                atributos_comportamentais=[],
                b2b=SimpleNamespace(model_dump=dict),
            )

        return SimpleNamespace(personas=[persona(i) for i in range(self._n)])


class _ServicoComWorkerDuble(PersonaGenerationService):
    """Registra as instrucoes e o nome de grupo que chegam ao worker."""

    recebidos: ClassVar[list] = []

    async def _worker_persona(self, i, perfil, total, instrucoes, llm, grupo_final,
                              user_id, queue, *, skip_perfis=False, grupo_id=None,
                              tenant_id=None):
        type(self).recebidos.append((instrucoes, grupo_final, grupo_id))
        for key in sorted(_SUBETAPAS_PERSONA):
            await queue.put({"tipo": "progresso", "sub_etapa": key,
                             "persona_nome": f"P{i}", "progresso_percentual": 0})
        await queue.put({"_interno": True, "tipo": "resultado", "id": f"id{i}", "nome": f"P{i}"})
        await queue.put(None)


async def test_briefing_chega_intacto_a_todos_os_workers():
    """O objetivo digitado pelo usuário é o que orienta cada persona do lote."""
    _ServicoComWorkerDuble.recebidos = []
    svc = _ServicoComWorkerDuble(lambda: None, concurrency=5)
    grupo_id = "2caab558-5c0b-4594-994d-3ceef033b880"

    eventos = [
        json.loads(c[len("data: "):].strip())
        async for c in svc.gerar_direto_sse(
            12, BRIEFING, llm=_FakeLLM(12), grupo_id=grupo_id,
            atributos={"tipo_publico": "B2C"},
        )
    ]

    assert eventos[-1]["tipo"] == "concluido"
    assert eventos[-1]["quantidade"] == 12
    assert len(_ServicoComWorkerDuble.recebidos) == 12
    for instrucoes, grupo_final, gid in _ServicoComWorkerDuble.recebidos:
        assert instrucoes.encode("utf-8") == BRIEFING.encode("utf-8")
        assert grupo_final == "Este grupo representa 26,3%"
        assert gid == grupo_id
